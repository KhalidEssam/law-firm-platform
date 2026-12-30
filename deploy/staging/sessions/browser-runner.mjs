import { fork, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';

// Only these fixed operations are available to the browser test. The runner
// owns the disposable database. No connection string reaches the web process.
const changes = {
  removeOpinion: `UPDATE "RolePermission" SET "deletedAt"=now() WHERE "roleId"=(SELECT id FROM "Role" WHERE name='client') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='opinion:read')`,
  restoreOpinion: `UPDATE "RolePermission" SET "deletedAt"=NULL WHERE "roleId"=(SELECT id FROM "Role" WHERE name='client') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='opinion:read')`,
  addStaffGrant: `INSERT INTO "UserRole"("userId","roleId") SELECT u.id,r.id FROM "User" u CROSS JOIN "Role" r WHERE u.username='pilot' AND r.name='admin'`,
  dropStaffGrant: `DELETE FROM "UserRole" WHERE "userId"=(SELECT id FROM "User" WHERE username='pilot') AND "roleId"=(SELECT id FROM "Role" WHERE name='admin')`,
  resolveSecond: `UPDATE "SupportTicket" SET status='resolved',"resolvedAt"=now(),version=version+1 WHERE subject='Edited customer question' AND "subscriberId" LIKE '2222%'`,
  pauseWrites: `UPDATE customer_write.control SET enabled=false`,
  allowWrites: `UPDATE customer_write.control SET enabled=true`,
  expireApproval: `UPDATE customer_write.operation SET expires=now()-interval '1 second' WHERE state='approved'`,
  move: `UPDATE "SupportTicket" SET "subscriberId"=(SELECT id FROM "User" WHERE username='second') WHERE "ticketNumber"='pilot-101'`,
  restore: `UPDATE "SupportTicket" SET "subscriberId"=(SELECT id FROM "User" WHERE username='pilot') WHERE "ticketNumber"='pilot-101'`,
  removeGrant: `UPDATE "RolePermission" SET "deletedAt"=now() WHERE "roleId"=(SELECT id FROM "Role" WHERE name='user') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='read:support-tickets')`,
  restoreGrant: `UPDATE "RolePermission" SET "deletedAt"=NULL WHERE "roleId"=(SELECT id FROM "Role" WHERE name='user') AND "permissionId"=(SELECT id FROM "Permission" WHERE name='read:support-tickets')`,
  removeRole: `UPDATE "UserRole" SET "deletedAt"=now() WHERE "userId"=(SELECT id FROM "User" WHERE username='second') AND "roleId"=(SELECT id FROM "Role" WHERE name='user')`,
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

// Local operator simulation. The reviewer cookie never leaves the browser process.
// Only a strict digest crosses the pipe, never log the SQL or its arguments.
function decision(sql, approve, proof) {
  assert.ok(typeof proof === 'string' && /^[0-9a-f]{64}$/.test(proof));
  const sub = approve ? 'auth0|newcomer' : 'auth0|declined';
  const reason = approve ? 'verified' : 'policy';
  const reviewer = 'SET LOCAL ROLE enrollment_reviewer;';
  const decide = `SELECT enrollment.review('${sub}',${approve},'${reason}','${proof}');`;
  for (const revoke of [
    'UPDATE enrollment.reviewer SET enabled=false',
    'UPDATE "ApplicationSession" SET "mfaAt"=now()-interval \'6 minutes\' WHERE subject=\'auth0|staff\'',
    'UPDATE "UserRole" SET "deletedAt"=now() WHERE "userId" IN (SELECT uid FROM enrollment.reviewer)',
    `UPDATE "User" SET email=upper((SELECT email FROM enrollment.flow WHERE subject='${sub}')) WHERE username='staff'`,
    `UPDATE enrollment.flow SET uid=(SELECT uid FROM enrollment.reviewer) WHERE subject='${sub}'`,
  ])
    assert.equal(
      sql('BEGIN;' + revoke + ';' + reviewer + decide + 'ROLLBACK;'),
      'f',
    );
  assert.equal(
    sql(`BEGIN;${reviewer}
 SELECT count(*) FROM enrollment.review_queue('${proof}');
 SELECT enrollment.review('${sub}',${approve},'bogus','${proof}');
 ${decide}${decide}COMMIT;`),
    '1\nf\nt\nf',
  );
  if (approve) {
    const report = (roles) =>
      `SELECT enrollment.confirm_grants('${sub}','https://target-firm-staging.eu.auth0.com/',${roles});`;
    assert.equal(
      sql(`SET ROLE enrollment_reconciler;
   ${report("ARRAY['admin']")}${report('ARRAY[]::text[]')}
   SELECT failures FROM enrollment.outstanding;`),
      'f\nf\n2',
    );
    assert.equal(
      sql(
        `SELECT "profileStatus" FROM "User" WHERE email='newcomer@example.invalid'`,
      ),
      'pending',
    );
    const success = report("ARRAY['user']");
    assert.equal(
      sql('SET ROLE enrollment_reconciler;' + success + success),
      't\nf',
    );
  }
  console.log(
    '7H MFA reviewer, revoked privileges and duplicate decisions verified',
  );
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
  const onboarding = env.TARGET_ONBOARDING_MODE === 'local';
  if (onboarding) {
    sql(
      readFileSync(new URL('./enrollment-test.sql', import.meta.url), 'utf8'),
    );
    for (const query of [
      'SELECT * FROM enrollment.flow',
      "SELECT * FROM enrollment.review_queue('denied')",
      "SELECT enrollment.confirm_grants('fake','fake',ARRAY['user'])",
      'SELECT enrollment.emergency_stop()',
      'SELECT * FROM enrollment.decision',
      'SET ROLE enrollment_reviewer',
      "SELECT enrollment.review('auth0|pending',true,'verified','invalid')",
      'INSERT INTO "UserRole" DEFAULT VALUES',
    ]) {
      assert.throws(
        () =>
          sql(
            'BEGIN; SET SESSION AUTHORIZATION session_runtime; ' +
              query +
              '; ROLLBACK;',
          ),
        /permission denied|must be/i,
      );
    }
    sql(readFileSync(new URL('./reviewer-test.sql', import.meta.url), 'utf8'));
    console.log(
      '7G onboarding transaction, expiry, lockout and privilege checks passed',
    );
  }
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
      ...Object.fromEntries(
        Object.entries(env).filter(
          ([key]) =>
            key.startsWith('FEATURE_') || key === 'TARGET_RELEASE_PROFILE',
        ),
      ),
      TARGET_ONBOARDING_MODE: env.TARGET_ONBOARDING_MODE,
      TARGET_CUSTOMER_SUBMISSIONS: env.TARGET_CUSTOMER_SUBMISSIONS,
      TARGET_CUSTOMER_MUTATIONS: env.TARGET_CUSTOMER_MUTATIONS,
      TARGET_CUSTOMER_MODE: env.TARGET_CUSTOMER_MODE,
    },
    windowsHide: true,
    silent: true,
  });
  let sensitive = false;
  for (const stream of [child.stdout, child.stderr]) {
    createInterface({ input: stream }).on('line', (line) => {
      if (
        line.includes(env.SESSION_BFF_KEY) ||
        /ob1_|tf1_|[?&](code|state)=|PRIVATE-BODY|@example.invalid/.test(line)
      )
        sensitive = true;
      else if (/^7[FGHI] [\w .,:()/-]+$/.test(line)) console.log(line);
    });
  }
  let timeout;
  try {
    await new Promise((done, fail) => {
      timeout = setTimeout(() => fail(new Error('Browser timeout')), 540000);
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
            if (onboarding && ['otp', 'otpReject'].includes(msg.control)) {
              const phone =
                msg.control === 'otp' ? '+201100000011' : '+201100000012';
              const file =
                '/tmp/onboarding-' +
                createHash('sha256').update(phone).digest('hex');
              const code = dc('exec', '-T', 'sessions', 'cat', file).trim();
              assert.ok(/^\d{6}$/.test(code));
              child.send({ id: msg.id, status: 204, code });
              return;
            }
            if (onboarding && ['approve', 'reject'].includes(msg.control)) {
              decision(sql, msg.control === 'approve', msg.reviewer);
              child.send({ id: msg.id, status: 204 });
              return;
            }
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
    const accounts = env.TARGET_RELEASE_PROFILE === 'accounts';
    const register = accounts && env.FEATURE_ACCOUNT_REGISTRATION === 'true';
    const userCount = accounts
      ? register
        ? '8'
        : '7'
      : onboarding
        ? '9'
        : '6';
    assert.equal(sql('SELECT count(*) FROM "User"'), userCount);
    assert.equal(sql('SELECT count(*) FROM "UserIdentity"'), userCount);
    if (accounts) {
      assert.equal(
        sql(
          `SELECT count(*) FROM "AuditLog" WHERE action='onboarding.register'`,
        ),
        register ? '1' : '0',
      );
      assert.equal(
        sql(
          `SELECT count(*) FROM "AuditLog" WHERE action IN ('onboarding.approve','onboarding.reject')`,
        ),
        '0',
      );
      if (register)
        assert.equal(
          sql(
            `SELECT count(*) FROM "User" WHERE email='newcomer@example.invalid' AND "profileStatus"='pending'`,
          ),
          '1',
        );
    }
    if (onboarding && !accounts) {
      assert.equal(
        sql(`SELECT count(*) FROM enrollment.flow f JOIN "User" u ON u.id=f.uid
        JOIN "UserPhoneNumber" p ON p."userId"=u.id JOIN "UserRole" ur ON ur."userId"=u.id JOIN "Role" r ON r.id=ur."roleId"
        WHERE f.reviewed IS NOT NULL AND f.cred IS NULL AND f.proof IS NULL AND p."otpCode" IS NULL AND p."isVerified"
        AND f.accepted IS NOT NULL AND r.name='user' AND ((f.phase='active' AND u."profileStatus"='active')
        OR (f.phase='blocked' AND u."profileStatus"='deactivated'))`),
        '2',
      );
      assert.equal(
        sql(
          `SELECT count(*) FROM "AuditLog" WHERE action IN ('onboarding.register','onboarding.approve','onboarding.reject')`,
        ),
        '4',
      );
    }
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
