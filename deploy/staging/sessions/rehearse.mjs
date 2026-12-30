// Local, self-cleaning rehearsal. Never accept a caller's database, project or deployment env.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { browserRun } from './browser-runner.mjs';
import { alerts } from './monitor.mjs';

const accounts = [
  '--accounts',
  '--accounts-register',
  '--accounts-only',
  '--accounts-off',
  '--accounts-paused',
].includes(process.argv[2]);
const submissions = ['--submissions', '--submissions-only'].includes(
  process.argv[2],
);
const mutations =
  submissions || ['--mutations', '--mutations-only'].includes(process.argv[2]);
const recordsOnly =
  (accounts &&
    !['--accounts', '--accounts-register', '--accounts-paused'].includes(
      process.argv[2],
    )) ||
  process.argv[2] === '--submissions-only' ||
  ['--records', '--mutations-only'].includes(process.argv[2]);
const workspace =
  accounts || mutations || recordsOnly || process.argv[2] === '--workspace';
const onboarding = workspace || process.argv[2] === '--onboarding';
const browser = !recordsOnly && (onboarding || process.argv[2] === '--browser');
if (process.argv.length !== (browser ? 4 : recordsOnly ? 3 : 2))
  throw new Error(
    'Usage: node rehearse.mjs [--accounts-paused <web>|--accounts-register <web>|--accounts-only|--accounts-off|--accounts <web>|--records|--mutations-only|--submissions-only | --submissions|--mutations|--browser|--onboarding|--workspace <path-to-web>]',
  );

const cwd = fileURLToPath(new URL('../', import.meta.url));
const hex = () => randomBytes(32).toString('hex');
const project =
  (workspace ? 'tf7ia-' : onboarding ? 'tf7h-' : browser ? 'tf7f-' : 'tf7e-') +
  hex().slice(0, 16);
const settings = {
  STAGING_IMAGE: 'target-firm-api:phase7e-local',
  POSTGRES_PASSWORD: hex(),
  APP_PASSWORD: hex(),
  SESSION_PASSWORD: hex(),
  SESSION_CLIENT_ID: hex().slice(0, 32),
  SESSION_CLIENT_SECRET: hex(),
  SESSION_BFF_KEY: hex(),
  ...(mutations ? { LOCAL_MUTATION_KEY: hex() } : {}),
  ...(onboarding ? { LOCAL_OTP_SECRET: hex() } : {}),
};
const env = { ...process.env, ...settings, COMPOSE_DISABLE_ENV_FILE: '1' };
// The disposable account policy never inherits real deployment switches.
for (const key of Object.keys(env))
  if (key.startsWith('FEATURE_') || key === 'TARGET_RELEASE_PROFILE')
    delete env[key];
if (accounts) {
  env.TARGET_RELEASE_PROFILE = 'accounts';
  if (process.argv[2] === '--accounts-register')
    Object.assign(env, {
      FEATURE_ACCOUNT_REGISTRATION: 'true',
      FEATURE_MOBILE_VERIFICATION: 'true',
    });
  if (!['--accounts-off', '--accounts-paused'].includes(process.argv[2]))
    Object.assign(env, {
      FEATURE_ACCOUNT_LOGIN: 'true',
      FEATURE_EMAIL_VERIFICATION: 'true',
      FEATURE_ACCOUNT_PROFILE: 'true',
      FEATURE_SESSION_MANAGEMENT: 'true',
    });
}
env.TARGET_ONBOARDING_MODE = onboarding ? 'local' : 'disabled';
env.TARGET_OTP_PROVIDER = onboarding ? 'local' : 'disabled';
if (!mutations) delete env.LOCAL_MUTATION_KEY;
if (!onboarding) delete env.LOCAL_OTP_SECRET;
env.ENABLE_ENROLLMENT = String(onboarding);
env.TARGET_CUSTOMER_MODE = workspace ? 'read-only' : 'disabled';
env.TARGET_CUSTOMER_MUTATIONS = mutations ? 'local' : 'disabled';
env.ENABLE_SUBMISSIONS = String(submissions);
env.TARGET_CUSTOMER_SUBMISSIONS = submissions ? 'local' : 'disabled';
env.ENABLE_MUTATIONS = String(mutations);
env.ENABLE_CUSTOMER = String(workspace);
for (const k of [
  'COMPOSE_FILE',
  'COMPOSE_PROFILES',
  'COMPOSE_ENV_FILES',
  'COMPOSE_PROJECT_NAME',
])
  delete env[k];
const clean = (text) =>
  Object.values(settings)
    .reduce((s, k) => s.replaceAll(k, '[redacted]'), text)
    .replace(
      /DETAIL:.*|[a-f0-9]{64}|(?:ob|tf)1_[\w-]+|fixture\.[\w.-]+/g,
      '[redacted]',
    );
function run(cmd, args, input) {
  const r = spawnSync(cmd, args, {
    env,
    cwd,
    input,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 150000,
    maxBuffer: 8388608,
  });
  if (r.status !== 0)
    throw new Error(
      clean(
        (r.stdout ?? '') + (r.stderr ?? '') + (r.error?.message ?? ''),
      ).slice(-1600),
    );
  return r.stdout;
}
if (
  env.DOCKER_HOST ||
  !/^(npipe:\/\/|unix:\/\/)/.test(
    run('docker', [
      'context',
      'inspect',
      '--format',
      '{{.Endpoints.docker.Host}}',
    ]),
  )
)
  throw new Error('A local Docker socket is required');
const files = [
  'compose',
  '-p',
  project,
  '-f',
  'compose.yaml',
  '-f',
  'sessions/compose.local.yaml',
  ...(accounts ? ['-f', 'sessions/compose.accounts.yaml'] : []),
  '--profile',
  'sessions',
];
const dc = (...args) => run('docker', [...files, ...args]);
const sql = (query) =>
  run(
    'docker',
    [
      ...files,
      'exec',
      '-T',
      'db',
      'psql',
      '-XAtq',
      '-v',
      'ON_ERROR_STOP=1',
      '-U',
      'postgres',
      '-d',
      'target_staging',
    ],
    query,
  ).trim();
const publicChecks = () =>
  run(process.execPath, ['smoke.mjs', 'http://127.0.0.1:18087', '--demo']);
const logs = (...services) => dc('logs', '--no-color', ...services);
try {
  dc('config', '--quiet');
  console.log('Starting local disposable project', project);
  try {
    dc('up', '-d', '--wait', '--wait-timeout', '130', 'gateway', 'private');
  } catch (error) {
    console.log(clean(logs('bootstrap')).slice(-1200));
    throw error;
  }
  publicChecks();
  assert.equal(
    (await fetch('http://127.0.0.1:18087/onboarding/current')).status,
    404,
  );
  assert.equal(
    (await fetch('http://127.0.0.1:18087/sessions/current')).status,
    404,
  );
  console.log('Public preview smoke and session separation passed');
  for (const path of [
    ...[
      'documents',
      'invoices',
      'transactions',
      'refunds',
      'disputes',
      'notifications',
      'tickets',
    ],
    'dashboard',
    'profile',
    'membership',
    'quotas',
    'calls',
    'cases',
    'consultations',
    'opinions',
  ])
    assert.equal(
      (await fetch('http://127.0.0.1:18087/customer/' + path)).status,
      404,
    );
  if (workspace) {
    sql(readFileSync(new URL('./customer-test.sql', import.meta.url), 'utf8'));
    for (const query of [
      'SELECT "fullName" FROM "User"',
      'SET ROLE customer_reader',
      'SELECT "objectKey" FROM "Document"',
      'SELECT "reviewNotes" FROM "Refund"',
      'SELECT description FROM "SupportTicket"',
      'UPDATE "Notification" SET "isRead"=true WHERE false',
      'SELECT * FROM customer_private.refund_sources',
      'SELECT "recordingUrl" FROM "CallRequest"',
      'UPDATE "MembershipQuotaWindow" SET used=0 WHERE false',
      'SELECT city FROM "User"',
    ])
      assert.throws(
        () =>
          sql(
            'BEGIN; SET SESSION AUTHORIZATION session_runtime; ' +
              query +
              '; ROLLBACK;',
          ),
        /permission denied|must be/i,
      );
    console.log(
      '7I-A customer projection, owner checks and privilege drift passed',
    );
  }
  if (workspace && !submissions)
    sql(readFileSync(new URL('./services-test.sql', import.meta.url), 'utf8'));
  if (workspace) {
    sql(readFileSync(new URL('./records-test.sql', import.meta.url), 'utf8'));
    console.log(
      '7I-C owner, document visibility, settlement and destination checks passed',
    );
  }
  if (mutations) {
    sql(readFileSync(new URL('./mutations-test.sql', import.meta.url), 'utf8'));
    if (submissions) {
      sql(
        readFileSync(
          new URL('./submissions-test.sql', import.meta.url),
          'utf8',
        ),
      );
      console.log('7I-E local submission and quota checks passed');
    }
    console.log(
      '7I-D seven mutations, stale writes, ownership, receipts and audit rollback passed',
    );
  }
  if (browser) {
    await browserRun({
      webPath: process.argv[3],
      files,
      env,
      cwd,
      sql,
      dc,
      publicChecks,
    });
    publicChecks();
    if (mutations) {
      assert.equal(
        sql(`SELECT count(*) FROM customer_write.operation WHERE state='done'`),
        submissions ? '14' : '8',
      );
      assert.equal(sql(`SELECT count(*) FROM customer_write.challenge`), '0');
      assert.equal(
        sql(
          `SELECT count(*) FROM "SupportTicket" WHERE subject='Edited customer question' AND status='open'`,
        ),
        '1',
      );
      assert.equal(sql(`SELECT count(*) FROM "SupportTicketHistory"`), '3');
      assert.equal(
        sql(
          `SELECT count(*) FROM "Notification" WHERE "isRead" AND "userId" LIKE '1111%'`,
        ),
        '0',
      );
      console.log(
        '7I-D signed browser receipts, audit history and ownership verified',
      );
    }
    if (workspace) {
      if (submissions) {
        assert.equal(sql('SELECT count(*) FROM customer_write.intake'), '4');
        assert.equal(
          sql(
            'SELECT count(*) FROM customer_write.outbox WHERE delivered IS NULL',
          ),
          '8',
        );
        assert.equal(
          sql(
            "SELECT count(*) FROM customer_write.usage_event WHERE kind='consume' AND units=1",
          ),
          '3',
        );
        assert.equal(
          sql(
            'SELECT count(*) FROM "ServiceUsage" WHERE "chargedAmountMinor"=0',
          ),
          '3',
        );
        assert.equal(sql('SELECT count(*) FROM "RequestStatusHistory"'), '6');
        console.log(
          '7I-E all seven endpoints, one debit per final submission, receipts and history verified',
        );
      }
      assert.equal(
        sql('SELECT sum(used) FROM "MembershipQuotaWindow"'),
        submissions ? '14' : '11',
      );
      assert.equal(
        sql('SELECT count(*) FROM "Notification" WHERE "isRead"'),
        mutations ? '2' : '0',
      );
    }
  }
  assert.equal(
    sql('SET ROLE session_runtime; SELECT session_guard.ready();'),
    't',
  );
  for (const query of [
    'SELECT email FROM "User"',
    'SELECT "profileData" FROM "UserIdentity"',
    'SELECT description FROM "SupportTicket"',
    'UPDATE "User" SET username=username WHERE false',
    'UPDATE "UserIdentity" SET issuer=issuer WHERE false',
    'DELETE FROM "UserRole" WHERE false',
    'UPDATE "SupportTicket" SET status=status WHERE false',
    'DELETE FROM "SessionEvent" WHERE false',
    'UPDATE "ApplicationSession" SET roles=roles WHERE false',
    'SELECT * FROM "Session"',
    'CREATE TABLE public.forbidden(id int)',
    'SET ROLE session_locker',
  ])
    assert.throws(
      () =>
        sql(
          'BEGIN; SET SESSION AUTHORIZATION session_runtime; ' +
            query +
            '; ROLLBACK;',
        ),
      /permission denied|must be/i,
    );
  assert.throws(
    () => sql('SET ROLE preview; SELECT * FROM "ApplicationSession"'),
    /permission denied/i,
  );
  for (const drift of [
    'GRANT UPDATE ON "User" TO session_runtime',
    'GRANT UPDATE (roles) ON "ApplicationSession" TO session_runtime',
    'GRANT SELECT (subject) ON "SupportTicket" TO PUBLIC',
    'GRANT SELECT ON "Session" TO session_runtime',
    'REVOKE SELECT (id) ON "SessionEvent" FROM session_runtime',
    'REVOKE INSERT ON "SessionEvent" FROM session_runtime',
  ])
    assert.equal(
      sql(
        `BEGIN; ${drift}; SET ROLE session_runtime; SELECT session_guard.ready(); ROLLBACK;`,
      ),
      'f',
      drift,
    );
  console.log(
    'Restricted runtime and preview denials and privilege drift checks passed',
  );
  dc(
    'exec',
    '-T',
    'sessions',
    'node',
    '-e',
    `
    const assert=require('node:assert/strict');
    const host='https://target-firm-staging.eu.auth0.com';
    (async()=>{
      assert.equal((await fetch(host+'/.well-known/jwks.json')).status,200);
      for(const path of ['/authorize','/api/v2/users','/oauth/token','/.well-known/jwks.json?extra=1'])
        assert.equal((await fetch(host+path)).status,403);
      assert.ok(!require('node:fs').readFileSync('/proc/net/route','utf8').split('\\n').some(line=>line.split('\\t')[1]==='00000000'));
    })().catch(()=>process.exit(1))`,
  );
  console.log('Internal-only issuer relay and egress restrictions passed');
  if (accounts) {
    const { checkAccounts } = await import('./account-checks.mjs');
    checkAccounts(dc, env);
  } else console.log(dc('run', '--no-deps', '--rm', 'probe').trim());
  const inventory = [
    ...logs('api').matchAll(
      /Mapped \{(\/[^,]*), (GET|HEAD|POST|PATCH|PUT|DELETE|OPTIONS)\} route/g,
    ),
  ].map(([, path, method]) => [method, path]);
  // The HTTP contract suite counts 406 application handlers. Include Prometheus here too.
  assert.equal(
    inventory.length,
    407,
    'Public API route inventory including Prometheus',
  );
  const probe = [
    'run',
    '--no-deps',
    '--rm',
    '-T',
    'probe',
    'node',
    '/app/probe.mjs',
  ];
  console.log(
    run(
      'docker',
      [...files, ...probe, 'routes'],
      JSON.stringify(inventory),
    ).trim(),
  );
  if (!accounts) {
    sql('REVOKE INSERT ON "LoginTransaction" FROM session_runtime');
    console.log(dc(...probe, 'db-denied').trim());
    sql('GRANT INSERT ON "LoginTransaction" TO session_runtime');
    dc('stop', '--timeout', '2', 'issuer');
    console.log(dc(...probe, 'offline').trim());
    assert.equal(
      sql('SELECT count(*) FROM "SessionEvent" WHERE kind=\'reuse\''),
      browser ? '2' : '1',
    );
    dc('stop', '--timeout', '5', 'db');
    console.log(dc(...probe, 'db-offline').trim());
    dc('start', 'db');
    // Restore the isolated database before checking the original public preview.
    dc('up', '--no-deps', '--wait', '--wait-timeout', '45', 'db', 'api');
    if (onboarding && browser) {
      dc(
        'exec',
        '-T',
        'db',
        'sh',
        '-ec',
        'pg_dump -U postgres -Fc -d target_staging -f /tmp/test.dump && createdb -U postgres restore_test && pg_restore --exit-on-error -U postgres -d restore_test /tmp/test.dump',
      );
      assert.equal(
        dc(
          'exec',
          '-T',
          'db',
          'psql',
          '-XAtq',
          '-v',
          'ON_ERROR_STOP=1',
          '-U',
          'postgres',
          '-d',
          'restore_test',
          '-c',
          'SELECT count(*) FROM enrollment.decision; SET ROLE session_runtime; SELECT session_guard.ready() AND enrollment.ready()',
        ).trim(),
        '2\nt',
      );
      console.log('7H restored review history and database permissions');
      const health = JSON.parse(
        sql(
          'SET ROLE enrollment_operator; SELECT row_to_json(h) FROM enrollment.health h',
        ),
      );
      const expiry = dc(
        'run',
        '--rm',
        '--no-deps',
        'probe',
        'openssl',
        'x509',
        '-in',
        '/worker/worker.crt',
        '-enddate',
        '-noout',
      )
        .trim()
        .split('=')[1];
      const summary = alerts(logs('private').split('\n'), health, expiry);
      assert.ok(
        summary.alerts.includes('role_mismatch') &&
          summary.alerts.includes('certificate_critical'),
      );
      console.log('7H aggregate monitor', summary);
      dc('stop', '--timeout', '3', 'private');
      dc('run', '--rm', '--no-deps', 'rotate');
      // Starting dependencies again would reissue every certificate and re-run seed.sql.
      dc('up', '--no-deps', '--no-recreate', '--wait', 'private');
      console.log(dc(...probe, 'rotated').trim());
      dc('stop', '--timeout', '3', 'private', 'sessions');
      sql(
        readFileSync(new URL('./rollback-test.sql', import.meta.url), 'utf8'),
      );
      console.log('7H emergency revocation and retention checks passed');
    }
  }
  const audit = logs('sessions', 'private', 'relay');
  for (const marker of [
    ...(mutations
      ? [
          settings.LOCAL_MUTATION_KEY,
          'Edited customer question',
          'Reviewed Customer',
        ]
      : []),
    settings.SESSION_BFF_KEY,
    settings.SESSION_CLIENT_SECRET,
    ...(onboarding ? [settings.LOCAL_OTP_SECRET] : []),
    'ob1_',
    'newcomer@example.invalid',
    'Pilot Reader',
    'Second Reader',
    'untrusted-cookie',
    'untrusted-agent',
    'untrusted-id',
    'untrusted-correlation',
    'tf1_',
    'fixture.',
    'PRIVATE-BODY',
    'Private pilot consultation',
    'Private pilot case',
    'PRIVATE-SUBJECT',
    'pilot@example.invalid',
    'second@example.invalid',
    'linked@example.invalid',
  ])
    if (audit.includes(marker)) throw new Error('Log privacy check failed');
  dc('stop', '--timeout', '3', 'private', 'sessions', 'relay');
  publicChecks();
  console.log('Log privacy, replay audit and public-only rollback passed');
} catch (error) {
  for (const svc of [
    'certificates',
    'bootstrap',
    'private',
    'relay',
    'sessions',
    'api',
  ]) {
    const details = logs(svc)
      .split('\n')
      .filter((line) =>
        /error:|fatal|failure|denied|exception:|failed:|invalid/i.test(line),
      )
      .slice(-3);
    if (details.length) console.error(clean(details.join('\n')).slice(-650));
  }
  throw error;
} finally {
  dc('down', '--volumes', '--timeout', '3');
  for (const kind of ['container', 'volume', 'network']) {
    assert.equal(
      run('docker', [
        kind,
        'ls',
        ...(kind === 'container' ? ['-a'] : []),
        '-q',
        '--filter',
        'label=com.docker.compose.project=' + project,
      ]).trim(),
      '',
      'Cleanup incomplete for ' + project + ' ' + kind,
    );
  }
  console.log('Disposable containers, volumes and networks removed');
}
