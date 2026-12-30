// Local disposable Docker networks. No host ports, published images or real database URLs.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { readFileSync, mkdtempSync, rmSync } = require('node:fs');
const { benchmarkSnapshot } = require('./rehearse.cjs');
const read = (file) => readFileSync(join(__dirname, file), 'utf8');
const dbImage = 'postgres:16-bookworm';
const image = (arch) => 'target-firm:prod03a1-' + arch;
const alias =
  'target-production-bench01.fixture.eu-central-1.rds.amazonaws.com';
const random = () => randomBytes(24).toString('hex');
function docker(args, input, env = {}) {
  try {
    return execFileSync('docker', args, {
      input,
      env: { ...process.env, ...env },
      timeout: 240000,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 16777216,
      windowsHide: true,
    })
      .toString()
      .trim();
  } catch (e) {
    throw Error(
      'Docker ' +
        args[0] +
        ' failed ' +
        String(e.stderr || e.code)
          .replace(/[a-f0-9]{48,}/gi, '[omitted]')
          .slice(-700),
    );
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function measure(name, p, snapshot) {
  const id = 'prod03a1-' + random().slice(0, 12);
  const dir = mkdtempSync(join(tmpdir(), 'prod03a1-'));
  const db = id + '-db';
  const secret = random();
  const names = [];
  const arch = p.platform.split('/')[1];
  const warmArm = arch === 'arm64' && process.argv.includes('--warm-arm');
  const launchCPUs = warmArm ? 2 : p.cpu / 1024;
  const mib = p.dbSize === 'small' ? 2048 : 1024;
  const sql = (text) =>
    docker(
      [
        'exec',
        '-i',
        '-u',
        'postgres',
        db,
        'psql',
        '-X',
        '-v',
        'ON_ERROR_STOP=1',
        '-At',
        '-d',
        'target_production',
      ],
      text,
    );
  const launch = (label, cpus, memory, args, env) => {
    const container = id + '-' + label;
    const cid = docker(
      [
        'run',
        '-d',
        '--pull',
        'never',
        '--network',
        id,
        '--name',
        container,
        '--cpus',
        String(cpus),
        '--memory',
        memory + 'm',
        '--memory-swap',
        memory + 'm',
        ...args,
      ],
      undefined,
      env,
    );
    names.push(cid);
    const details = JSON.parse(docker(['inspect', cid]))[0];
    assert.equal(details.HostConfig.NanoCpus, cpus * 1e9);
    assert.equal(details.HostConfig.Memory, memory * 1048576);
    assert.equal(details.HostConfig.MemorySwap, memory * 1048576);
    assert.equal(
      (details.HostConfig.PortBindings &&
        Object.keys(details.HostConfig.PortBindings).length) ||
        0,
      0,
    );
    return Date.parse(details.State.StartedAt);
  };
  const peak = (c) =>
    Math.ceil(
      Number(
        docker([
          'exec',
          c,
          'sh',
          '-c',
          'cat /sys/fs/cgroup/memory.peak 2>/dev/null || cat /sys/fs/cgroup/memory/memory.max_usage_in_bytes',
        ]),
      ) / 1048576,
    );
  try {
    docker(['network', 'create', '--internal', id]);
    launch(
      'db',
      2,
      mib,
      [
        '--network-alias',
        alias,
        '-e',
        'POSTGRES_PASSWORD',
        '-e',
        'POSTGRES_DB=target_production',
        dbImage,
        '-c',
        'shared_buffers=' + mib / 4 + 'MB',
        '-c',
        'max_connections=60',
      ],
      { POSTGRES_PASSWORD: random() },
    );
    for (let i = 0; ; i++) {
      try {
        docker(['exec', db, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
        break;
      } catch {
        if (i >= 40) throw Error('Database startup timeout');
        await wait(400);
      }
    }
    sql(read('roles.sql'));
    docker(
      [
        'exec',
        '-i',
        '-u',
        'postgres',
        db,
        'pg_restore',
        '--single-transaction',
        '--exit-on-error',
        '-d',
        'target_production',
      ],
      snapshot.dump,
    );
    docker([
      'exec',
      '-u',
      'postgres',
      db,
      'openssl',
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      '-subj',
      '/CN=' + alias,
      '-addext',
      'subjectAltName=DNS:' + alias,
      '-keyout',
      '/tmp/test.key',
      '-out',
      '/tmp/test.crt',
    ]);
    sql(
      "ALTER SYSTEM SET ssl_cert_file='/tmp/test.crt'; ALTER SYSTEM SET ssl_key_file='/tmp/test.key'; ALTER SYSTEM SET ssl='on'; SELECT pg_reload_conf();",
    );
    docker(['cp', db + ':/tmp/test.crt', join(dir, 'ca.pem')]);
    sql("ALTER ROLE production_health LOGIN PASSWORD '" + secret + "';");
    assert.equal(sql('SHOW ssl;'), 'on');
    assert.equal(sql('SELECT count(*) FROM "User";'), '0');
    const starts = [];
    for (let i = 0; i < p.tasks; i++) {
      starts.push(
        launch(
          'app' + i,
          launchCPUs,
          p.memory,
          [
            '--network-alias',
            'app' + i,
            '--platform',
            p.platform,
            '--no-healthcheck',
            '--read-only',
            '--cap-drop',
            'ALL',
            '--security-opt',
            'no-new-privileges',
            '--mount',
            'type=bind,source=' +
              join(dir, 'ca.pem') +
              ',target=/app/rds.pem,readonly',
            '-e',
            'PG_HOST=' + alias,
            '-e',
            'PG_DATABASE=target_production',
            '-e',
            'PG_USER=production_health',
            '-e',
            'HEALTH_PASSWORD',
            '-e',
            'DB_GENERATION=' + snapshot.generation,
            '-e',
            'AWS_REGION=eu-central-1',
            image(arch),
          ],
          { HEALTH_PASSWORD: secret },
        ),
      );
    }
    const client = (mode) =>
      JSON.parse(
        docker(
          [
            'run',
            '--rm',
            '--network',
            id,
            '--pull',
            'never',
            '--read-only',
            '--cap-drop',
            'ALL',
            '--entrypoint',
            'node',
            '-i',
            image('amd64'),
            '-',
            mode,
            ...starts.map(String),
          ],
          read('load.cjs'),
        ),
      );
    // Emulated TLS setup can exceed the real 2s deadline. Never change the production timeout.
    const startup = client('startup');
    if (warmArm) {
      docker(['update', '--cpus', String(p.cpu / 1024), ...names.slice(1)]);
      for (const cid of names.slice(1))
        assert.equal(
          Number(
            docker(['inspect', '--format', '{{.HostConfig.NanoCpus}}', cid]),
          ),
          (p.cpu / 1024) * 1e9,
        );
    }
    const load = client('measure');
    assert.equal(
      sql(
        "SELECT count(*) FROM pg_stat_ssl s JOIN pg_stat_activity a USING(pid) WHERE a.usename='production_health' AND ssl",
      ),
      '6',
    );
    const memory = starts.map((_, i) => peak(id + '-app' + i));
    // Only the benchmark role can exercise synthetic login writes. The application remains read-only.
    sql(read('workload.sql'));
    docker(
      [
        'exec',
        '-i',
        '-u',
        'postgres',
        db,
        'sh',
        '-c',
        'cat > /tmp/transaction.sql',
      ],
      read('transaction.sql'),
    );
    const pg = docker([
      'exec',
      '-u',
      'postgres',
      db,
      'pgbench',
      '-n',
      '-M',
      'prepared',
      '-c',
      '8',
      '-j',
      '2',
      '-t',
      '125',
      '-f',
      '/tmp/transaction.sql',
      '-U',
      'postgres',
      'target_production',
    ]);
    assert.match(pg, /1000\/1000/);
    assert.equal(
      sql(
        'SELECT count(*) FROM "LoginTransaction" WHERE "consumedAt" IS NOT NULL;',
      ),
      '1000',
    );
    assert.equal(sql('SELECT count(*) FROM "User";'), '1000');
    const tps = Number(pg.match(/tps = ([\d.]+)/)?.[1]);
    assert.ok(tps > 0 && memory.every((m) => m > 0 && m <= p.memory));
    console.log(
      JSON.stringify({
        name,
        arch,
        launchCPUs,
        taskCPUs: p.cpu / 1024,
        dbMiB: mib,
        ...startup,
        ...load,
        appPeakMiB: memory,
        dbPeakMiB: peak(db),
        transactionsPerSecond: Math.round(tps),
      }),
    );
  } catch (e) {
    for (const cid of names.slice(1)) {
      console.error(
        docker([
          'inspect',
          cid,
          '--format',
          '{{.State.Status}} {{.State.ExitCode}} {{.State.OOMKilled}}',
        ]),
      );
      console.error(
        execFileSync('docker', ['logs', '--tail', '3', cid], {
          stdio: ['ignore', 'pipe', 'inherit'],
        })
          .toString()
          .slice(-150),
      );
    }
    throw e;
  } finally {
    try {
      if (names.length) docker(['rm', '-f', '-v', ...names]);
      docker(['network', 'rm', id]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
async function main() {
  const { profileNames, profile } = await import('./profiles.mjs');
  const requested = process.argv.slice(2).filter((a) => a !== '--warm-arm');
  // Native x86 controls isolate CPU and DB limits from ARM emulation. Never stack inputs.
  const select = (name) => {
    if (name === 'control-small' || name === 'control-micro') {
      return {
        ...profile(name === 'control-small' ? 'balanced' : 'lean'),
        architecture: 'X86_64',
        platform: 'linux/amd64',
      };
    }
    return profile(name);
  };
  const cases = (
    requested.length
      ? requested
      : [...profileNames, 'control-small', 'control-micro']
  ).map((name) => [name, select(name)]);
  for (const arch of new Set([
    'amd64',
    ...cases.map(([, p]) => p.platform.split('/')[1]),
  ])) {
    assert.equal(
      docker([
        'image',
        'inspect',
        image(arch),
        '--format',
        '{{.Architecture}}',
      ]),
      arch,
    );
  }
  const snapshot = await benchmarkSnapshot();
  for (const [name, p] of cases) await measure(name, p, snapshot);
}
main().catch((e) => {
  console.error(e.message.replace(/[a-f0-9]{48,}/gi, '[omitted]').slice(-900));
  process.exitCode = 1;
});
