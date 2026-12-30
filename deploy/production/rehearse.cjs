// No external connection arguments. Both servers are disposable, loopback-only PostgreSQL.
process.env.DOTENV_CONFIG_PATH = __dirname + '/no-environment-file';
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { execFileSync } = require('node:child_process');
const { randomBytes, randomUUID } = require('node:crypto');
const { Client } = require('pg');
const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const { temporaryPostgres } = require('../../test/support/temporary-postgres');
const { applyCatalog } = require('../../prisma/authorization-catalog');
const { healthApp, ready } = require('./health.cjs');
const read = (file) => readFileSync(join(__dirname, file), 'utf8');
const database = 'target_production';
const secret = () => randomBytes(24).toString('hex');
const migrationCount = readdirSync(
  join(__dirname, '../../prisma/migrations'),
).filter((n) => /^\d/.test(n)).length;
const clients = [];
async function connect(config) {
  const c = new Client({ ...config, connectionTimeoutMillis: 4000 });
  await c.connect();
  clients.push(c);
  return c;
}
async function setup(cluster) {
  const root = await connect(cluster.config);
  await root.query('CREATE DATABASE target_production');
  await root.query('CREATE DATABASE target_staging');
  const config = { ...cluster.config, database };
  const admin = await connect(config);
  const staging = await connect({ ...config, database: 'target_staging' });
  await assert.rejects(staging.query(read('roles.sql')), /Requires empty/);
  await staging.query('ROLLBACK');
  await admin.query(read('roles.sql'));
  await staging.query('REVOKE CONNECT ON DATABASE target_staging FROM PUBLIC');
  return { config, admin, staging };
}
const cleanEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(PATH|SYSTEMROOT|HOME|USERPROFILE|LOCALAPPDATA|APPDATA|TEMP|TMP|TMPDIR|WINDIR|COMSPEC|PATHEXT)$/i.test(
        k,
      ),
    ),
  );
function tool(name, config, input) {
  const cmd = join(
    process.env.PG_BIN || '',
    name + (process.platform === 'win32' ? '.exe' : ''),
  );
  const args = [
    '-h',
    '127.0.0.1',
    '-p',
    String(config.port),
    '-U',
    'postgres',
    '-w',
    '-d',
    database,
  ];
  return execFileSync(
    cmd,
    [
      ...args,
      ...(input
        ? ['--exit-on-error', '--single-transaction']
        : ['--format=custom']),
    ],
    {
      input,
      env: { ...cleanEnv(), PGPASSWORD: config.password },
      maxBuffer: 67108864,
      timeout: 90000,
    },
  );
}
async function migrate({ config, admin }) {
  const password = secret();
  await admin.query(
    "ALTER ROLE production_migrator LOGIN PASSWORD '" + password + "'",
  );
  const connectionString =
    'postgresql://production_migrator:' +
    password +
    '@127.0.0.1:' +
    config.port +
    '/' +
    database;
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString }),
  });
  try {
    execFileSync(
      process.execPath,
      [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
      {
        cwd: join(__dirname, '../..'),
        env: {
          ...cleanEnv(),
          DATABASE_URL: connectionString,
          PRISMA_HIDE_UPDATE_MESSAGE: 'true',
        },
        timeout: 120000,
      },
    );
    await prisma.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRawUnsafe('SELECT current_user AS owner');
        assert.equal(row.owner, 'production_owner');
        assert.equal(await tx.user.count(), 0);
        await applyCatalog(tx);
        assert.equal(await tx.userRole.count(), 0);
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
    await admin.query('SET ROLE production_owner');
    await admin.query(read('boundary.sql'));
    await admin.query('RESET ROLE');
  } finally {
    await prisma.$disconnect();
    await admin.query('ALTER ROLE production_migrator NOLOGIN PASSWORD NULL');
  }
}
async function one(c, sql) {
  return (await c.query(sql)).rows[0].value;
}
const generation = (c) =>
  one(c, 'SELECT generation AS value FROM deployment.boundary');
async function verifyData(c) {
  assert.equal(
    await one(
      c,
      'SELECT count(*)::int AS value FROM _prisma_migrations WHERE finished_at IS NOT NULL',
    ),
    migrationCount,
  );
  for (const [table, count] of [
    ['Role', 19],
    ['Permission', 150],
    ['RolePermission', 401],
    ['UserRole', 0],
  ])
    assert.equal(
      await one(c, 'SELECT count(*)::int AS value FROM "' + table + '"'),
      count,
    );
}
async function enableHealth({ admin, config }) {
  const password = secret();
  await admin.query(
    "ALTER ROLE production_health LOGIN PASSWORD '" + password + "'",
  );
  const role = {
    ...config,
    user: 'production_health',
    password,
    options: '-c search_path=pg_catalog',
  };
  const client = await connect(role);
  return { client, role };
}
async function isolation(source, target) {
  const { admin } = source;
  const { client, role } = await enableHealth(source);
  const id = await generation(admin);
  assert.equal(
    (await client.query(read('ready.sql'), [id])).rows[0].ready,
    true,
    'Initial database permissions',
  );
  assert.equal(await ready(client, id), true);
  assert.equal(await ready(admin, id), false);
  assert.equal(await ready(client, randomUUID()), false);
  await assert.rejects(
    connect({ ...role, database: 'target_staging' }),
    (e) => e.code === '42501',
  );
  await assert.rejects(connect({ ...role, port: target.config.port }), (e) =>
    ['28P01', '28000'].includes(e.code),
  );
  for (const sql of [
    'SELECT email FROM public."User"',
    'DELETE FROM public."SessionCredential"',
    'UPDATE deployment.boundary SET generation=gen_random_uuid()',
    'CREATE TEMP TABLE blocked(i int)',
    'CREATE SCHEMA blocked',
    'SET ROLE production_owner',
    'SET ROLE production_migrator',
    'SET ROLE session_runtime',
  ])
    await assert.rejects(client.query(sql), (e) => e.code === '42501');
  const app = await healthApp(client, id);
  try {
    await app.listen(0, '127.0.0.1');
    const base = await app.getUrl();
    await require('./routes.cjs').verifyClosed(base, source.config);
    for (const [path, method, status] of [
      ['/infra/live', 'GET', 200],
      ['/infra/ready', 'GET', 200],
      ['/infra/ready?debug=1', 'GET', 404],
      ['/infra/live', 'POST', 404],
      ['/infra/live', 'HEAD', 404],
      ['/metrics', 'GET', 404],
      ['/users/me', 'GET', 404],
      ['/sessions/start', 'POST', 404],
      ['/docs', 'GET', 404],
    ]) {
      const r = await fetch(base + path, { method });
      assert.equal(r.status, status, path);
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    await admin.query('CREATE SEQUENCE public.drift_sequence');
    for (const [grant, revoke] of [
      [
        'GRANT USAGE ON SEQUENCE drift_sequence TO production_health',
        'REVOKE USAGE ON SEQUENCE drift_sequence FROM production_health',
      ],
      [
        'GRANT SELECT(email) ON "User" TO production_health',
        'REVOKE SELECT(email) ON "User" FROM production_health',
      ],
      [
        'GRANT USAGE ON SCHEMA public TO PUBLIC',
        'REVOKE USAGE ON SCHEMA public FROM PUBLIC',
      ],
      [
        'GRANT audit_reader TO production_health',
        'REVOKE audit_reader FROM production_health',
      ],
    ]) {
      await admin.query(grant);
      assert.equal((await fetch(base + '/infra/ready')).status, 503);
      await admin.query(revoke);
      assert.equal(await ready(client, id), true);
    }
    await admin.query('DROP SEQUENCE public.drift_sequence');
  } finally {
    await app.close();
  }
  console.log(
    'Health-only HTTP, wrong cluster, database, role and privilege drift checks passed',
  );
  return role;
}
async function recover(admin, sourceId, rollback = false) {
  await admin.query('BEGIN; SET LOCAL ROLE production_owner');
  try {
    await admin.query(
      "SELECT set_config('recovery.source_generation',$1,true)",
      [sourceId],
    );
    await admin.query(read('recover.sql'));
    await admin.query(rollback ? 'ROLLBACK' : 'COMMIT');
  } catch (e) {
    await admin.query('ROLLBACK');
    throw e;
  }
}
async function run() {
  const clusters = [];
  try {
    for (let i = 0; i < 2; i++) clusters.push(await temporaryPostgres());
    const source = await setup(clusters[0]),
      target = await setup(clusters[1]);
    await migrate(source);
    await verifyData(source.admin);
    console.log(
      migrationCount,
      'Prisma migrations and unassigned 19/150/401 catalog passed',
    );
    const originalRole = await isolation(source, target);
    const old = await generation(source.admin);
    await source.admin.query(read('fixture.sql'));
    await assert.rejects(recover(source.admin, old), /Unsafe restore/);
    const start = Date.now();
    const backup = tool('pg_dump', source.config);
    assert.ok(backup.length > 1024);
    tool('pg_restore', target.config, backup);
    const db = target.admin;
    await verifyData(db);
    assert.equal(await generation(db), old);
    const count = (c, t) =>
      one(c, 'SELECT count(*)::int AS value FROM "' + t + '"');
    assert.equal(await count(db, 'SessionCredential'), 1);
    await assert.rejects(recover(db, randomUUID()), /generation mismatch/);
    await recover(db, old, true);
    assert.equal(await generation(db), old);
    assert.equal(await count(db, 'SessionCredential'), 1);
    await recover(db, old);
    await assert.rejects(recover(db, old), /generation mismatch/);
    const fresh = await generation(db);
    assert.notEqual(fresh, old);
    const restored = await enableHealth(target);
    assert.equal(await ready(restored.client, old), false);
    assert.equal(await ready(restored.client, fresh), true);
    await assert.rejects(
      connect({ ...originalRole, port: target.config.port }),
      (e) => e.code === '28P01',
    );
    for (const table of ['LoginTransaction', 'SessionCredential', 'Session'])
      assert.equal(await count(db, table), 0);
    assert.equal(
      await one(
        db,
        `SELECT "revokedAt" IS NOT NULL AND "revocationReason"='restore' AS value FROM "ApplicationSession"`,
      ),
      true,
    );
    assert.equal(
      await one(db, `SELECT kind AS value FROM "SessionEvent"`),
      'restore',
    );
    assert.equal(
      await one(
        db,
        `SELECT version AS value FROM "SessionEpoch" WHERE key='account:local'`,
      ),
      1,
    );
    assert.equal(
      await one(db, `SELECT status AS value FROM "IdentityChallenge"`),
      'cancelled',
    );
    assert.equal(
      await one(
        db,
        `SELECT "otpCode" IS NULL AND "otpExpiry" IS NULL AS value FROM "UserPhoneNumber"`,
      ),
      true,
    );
    assert.equal(await count(db, 'User'), 1);
    assert.equal(await count(source.admin, 'SessionCredential'), 1);
    assert.equal(await generation(source.admin), old);
    console.log(
      'Independent dump/restore, rollback, session invalidation, secret rotation and source preservation passed in',
      Date.now() - start,
      'ms',
    );
  } finally {
    await Promise.allSettled(clients.map((c) => c.end()));
    for (const cluster of clusters.reverse()) cluster.close();
  }
}
// Build one deterministic empty-schema snapshot for the isolated Docker profiles.
async function benchmarkSnapshot() {
  const cluster = await temporaryPostgres();
  try {
    const source = await setup(cluster);
    await migrate(source);
    await verifyData(source.admin);
    return {
      generation: await generation(source.admin),
      dump: tool('pg_dump', source.config),
    };
  } finally {
    await Promise.allSettled(clients.map((c) => c.end()));
    cluster.close();
  }
}
module.exports = { benchmarkSnapshot };
if (require.main === module)
  run().catch((e) => {
    console.error(
      e.stack
        ?.split('\n')
        .filter((line) => line.includes('rehearse.cjs:'))
        .slice(0, 3),
    );
    console.error(
      String(e.message)
        .replace(/postgresql:\/\/[^\s]+/g, '[redacted]')
        .slice(-800),
    );
    process.exitCode = 1;
  });
