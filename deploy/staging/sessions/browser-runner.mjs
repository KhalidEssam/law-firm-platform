import { fork, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Only these fixed operations are available to the browser test. The runner
// owns the disposable database. No connection string reaches the web process.
const changes = {
  move: `UPDATE "SupportTicket" SET "subscriberId"=(SELECT id FROM "User" WHERE username='second') WHERE "ticketNumber"='pilot-101'`,
  restore: `UPDATE "SupportTicket" SET "subscriberId"=(SELECT id FROM "User" WHERE username='pilot') WHERE "ticketNumber"='pilot-101'`,
  removeGrant: `UPDATE "RolePermission" SET "deletedAt"=now() WHERE "roleId"=(SELECT id FROM "Role" WHERE name='user') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='read:support-tickets')`,
  restoreGrant: `UPDATE "RolePermission" SET "deletedAt"=NULL WHERE "roleId"=(SELECT id FROM "Role" WHERE name='user') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='read:support-tickets')`,
  removeRole: `UPDATE "UserRole" SET "deletedAt"=now() WHERE "userId"=(SELECT id FROM "User" WHERE username='second')`,
  suspend: `UPDATE "User" SET "profileStatus"='suspended' WHERE username='second'`,
  revoke: `UPDATE "UserIdentity" SET "isPrimary"=false,"deletedAt"=now() WHERE "providerUserId"='auth0|linked'`,
  idle: `UPDATE "ApplicationSession" SET "idleExpiresAt"=now()-interval '1 second' WHERE subject='auth0|pilot' AND "revokedAt" IS NULL`,
  // Activity is capped at the absolute deadline. Keep the database invariant.
  absolute: `UPDATE "ApplicationSession" SET "idleExpiresAt"=now(), "absoluteExpiresAt"=now() WHERE subject='auth0|pilot' AND "revokedAt" IS NULL`,
};
function control(name, sql, dc) {
  if (Object.hasOwn(changes, name)) {
    assert.equal(
      sql(
        'WITH changed AS (' +
          changes[name] +
          ' RETURNING 1) SELECT count(*) FROM changed',
      ),
      '1',
      name,
    );
  } else if (name === 'gatewayDown') dc('stop', '--timeout', '2', 'private');
  else if (name === 'gatewayUp')
    dc('up', '--no-deps', '--no-recreate', '--wait', 'private');
  else if (name === 'databaseDown') dc('stop', '--timeout', '5', 'db');
  else if (name === 'databaseUp')
    dc(
      'up',
      '--no-deps',
      '--no-recreate',
      '--wait',
      '--wait-timeout',
      '45',
      'db',
      'sessions',
      'api',
    );
  else if (name === 'issuerDown') dc('stop', '--timeout', '2', 'relay');
  else if (name === 'issuerUp')
    dc('up', '--no-deps', '--no-recreate', '--wait', 'relay');
  else throw new Error('Unknown rehearsal operation');
}

export async function browserRun({
  webPath,
  files,
  env,
  cwd,
  sql,
  dc,
  publicChecks,
}) {
  const web = resolve(webPath);
  const script = resolve(web, 'tests/session-journey.mjs');
  assert.ok(
    existsSync(script) && existsSync(resolve(web, '.next/BUILD_ID')),
    'Build the Phase 7F web checkout first',
  );
  for (const suffix of ['', '.local', '.production', '.production.local'])
    assert.ok(
      !existsSync(resolve(web, '.env' + suffix)),
      'Use an isolated web checkout without env files',
    );
  sql(readFileSync(new URL('./browser.sql', import.meta.url), 'utf8'));
  const childEnv = Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(PATH|HOME|TEMP|TMP|TMPDIR|SYSTEMROOT|LOCALAPPDATA|PROGRAMFILES|PROGRAMFILES\(X86\)|USERPROFILE|APPDATA|BROWSER_CHANNEL|WINDIR|COMSPEC|PATHEXT)$/i.test(
        k,
      ),
    ),
  );
  const bridge = spawn(
    'docker',
    [...files, 'run', '--rm', '--no-deps', '-T', 'browser'],
    { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] },
  );
  const bridgeClosed = new Promise((resolve) => bridge.once('close', resolve));
  const child = fork(script, [], {
    cwd: web,
    env: {
      ...childEnv,
      NODE_ENV: 'production',
      NEXT_TELEMETRY_DISABLED: '1',
      SESSION_BFF_KEY: env.SESSION_BFF_KEY,
    },
    windowsHide: true,
    silent: true,
  });
  let sensitive = false;
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => {
      if (
        line.includes(env.SESSION_BFF_KEY) ||
        /tf1_|[?&](code|state)=|PRIVATE-BODY|@example.invalid/.test(line)
      )
        sensitive = true;
      else if (/^7F [\w .,:()/-]+$/.test(line)) console.log(line);
    });
  }
  let timeout;
  try {
    await new Promise((done, fail) => {
      timeout = setTimeout(() => fail(new Error('Browser timeout')), 420000);
      child.on('error', fail);
      bridge.on('error', fail);
      bridge.stdin.on('error', fail);
      bridge.on('exit', () => fail(new Error('Local transport exited')));
      child.on('close', (code) =>
        code === 0 ? done() : fail(new Error('Browser regression failed')),
      );
      createInterface({ input: bridge.stdout }).on('line', (line) => {
        try {
          if (child.connected) child.send(JSON.parse(line));
        } catch {
          fail(new Error('Invalid local transport response'));
        }
      });
      child.on('message', (msg) => {
        try {
          if (msg.control) {
            control(msg.control, sql, dc);
            if (msg.control === 'gatewayDown') publicChecks();
            child.send({ id: msg.id, status: 204 });
          } else bridge.stdin.write(JSON.stringify(msg) + '\n');
        } catch (error) {
          fail(error);
        }
      });
    });
    assert.ok(!sensitive, 'Web log privacy');
    assert.equal(sql('SELECT count(*) FROM "User"'), '6');
    assert.equal(sql('SELECT count(*) FROM "UserIdentity"'), '6');
    assert.equal(
      sql(
        'SELECT count(*) FROM "ApplicationSession" WHERE "revokedAt" IS NULL',
      ),
      '0',
    );
  } finally {
    clearTimeout(timeout);
    bridge.stdin.end();
    if (child.exitCode === null) child.kill();
    // Compose must release the one-off client's mounts before synchronous
    // teardown can remove the certificate volume and internal networks.
    const kill = setTimeout(() => bridge.kill(), 15000);
    const code = await bridgeClosed;
    clearTimeout(kill);
    assert.equal(code, 0, 'Local mTLS client did not exit cleanly');
  }
}
