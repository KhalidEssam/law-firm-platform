// Isolate ownership scenarios from the closed settlement boundary tested by ACCESS-01.
const simulatedEvidence = { requireSettlement() {}, requireEntitlement() {} };
import { MembershipAccessPolicy } from '../src/core/application/membership/policies/membership-access.policy';
import { PrismaMembershipUnitOfWork } from '../src/infrastructure/persistence/membership/prisma-membership.uow';
import {
  CreateMembershipUseCase,
  CancelMembershipUseCase,
  ToggleAutoRenewUseCase,
  CheckQuotaUseCase,
  ConsumeQuotaUseCase,
  CreatePaymentUseCase,
  CompletePaymentUseCase,
} from '../src/core/application/membership/use-cases/membership.use-cases';
import {
  ChangeMembershipTierUseCase,
  GetMembershipChangeHistoryUseCase,
} from '../src/core/application/membership/use-cases/tier-change.use-cases';
import {
  GetServiceUsageSummaryUseCase,
  RecordServiceUsageUseCase,
} from '../src/core/application/membership/use-cases/service-usage.use-cases';
import { QuotaResource } from '../src/core/domain/membership/value-objects/quota-resource.vo';

import { inventory, review } from '../scripts/auth0/identity-history';
import { IdentityLinkNoticeWorker } from '../src/infrastructure/persistence/auth/identity-link-notice.worker';
import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { temporaryPostgres } from './support/temporary-postgres';
import type { PrismaService } from '../src/prisma/prisma.service';
import { PrismaUserRepository } from '../src/infrastructure/persistence/user/prisma-user.repository';
import { PrismaIdentityStore } from '../src/infrastructure/persistence/auth/prisma-identity-store';
import { PrismaIdentityResolver } from '../src/infrastructure/persistence/auth/prisma-identity-resolver';
import { ResolveAuthenticatedUserUseCase } from '../src/core/application/auth/use-cases/resolve-authenticated-user.use-case';
import { UpdateUserProfileUseCase } from '../src/core/application/use-cases/update-user-profile.usecase';
import { SyncAuth0UserUseCase } from '../src/core/application/use-cases/sync-auth0-user.use-case';
import {
  SetPrimaryIdentityUseCase,
  UnlinkIdentityUseCase,
} from '../src/core/application/use-cases/user-identities.use-case';
import { AuthRoleService } from '../src/core/application/auth/role.service';
import { applyCatalog } from '../prisma/authorization-catalog';
import { Auth0Service } from '../src/infrastructure/persistence/auth0/auth0.service';
import { AuthDomainService } from '../src/auth/auth.service';
import { AuthRepository } from '../src/infrastructure/persistence/auth/auth.repository.impl';

import { IdentityChallengeUseCase } from '../src/core/application/auth/use-cases/identity-challenge.use-case';
import { PrismaIdentityChallengeStore } from '../src/infrastructure/persistence/auth/prisma-identity-challenge-store';
import { Auth0IdentityProofVerifier } from '../src/infrastructure/persistence/auth0/auth0-identity-proof-verifier';
import { configureIssuer, issuer, withIssuer } from './support/reauth-issuer';

let challenges: IdentityChallengeUseCase;
const invalidations: string[] = [];
let onRevoke: (() => Promise<void>) | undefined;
const revoker = {
  assertConfigured: () => undefined,
  async revoke(tenant: string, subject: string) {
    assert.equal(tenant, issuer);
    invalidations.push(subject);
    await onRevoke?.();
  },
};
const laterMigrations: string[] = [];
const afterHistory = new Map<string, string>();
const identityHistory = '20261227050000_identity_history';
async function start(
  userId: string,
  targetIdentityId: string,
  operation: 'unlink' | 'set_primary',
  chosenId?: string,
) {
  const links = await store.listActive(userId);
  const current = links[0];
  const selected =
    operation === 'unlink'
      ? (links.find((link) =>
          chosenId ? link.id === chosenId : link.id !== targetIdentityId,
        ) ?? current)
      : current;
  const actor = {
    userId,
    issuer,
    initiatingSubject: current.providerUserId,
    sessionHash: 'fixture-session',
  };
  const { browserSecret, response } = await challenges.begin(
    actor,
    targetIdentityId,
    operation === 'unlink'
      ? { operation, proofIdentityId: selected.id }
      : { operation },
  );
  const state = new URL(response.authorizationUrl).searchParams.get('state')!;
  const verify = (
    overrides: Record<string, unknown> = {},
    badSignature = false,
  ) =>
    withIssuer(
      response.authorizationUrl,
      selected.providerUserId,
      () => challenges.callback(state, 'one-time-code', browserSecret),
      overrides,
      badSignature,
    );
  const confirm = () =>
    (operation === 'unlink' ? unlink : setPrimary).execute(
      actor,
      targetIdentityId,
      response.id,
    );
  return { actor, state, browserSecret, response, verify, confirm };
}
async function change(
  userId: string,
  target: string,
  operation: 'unlink' | 'set_primary',
) {
  const action = await start(userId, target, operation);
  await action.verify();
  await action.confirm();
}
const remove = (id: string, target: string) => change(id, target, 'unlink');
const promote = (id: string, target: string) =>
  change(id, target, 'set_primary');

let cluster: Awaited<ReturnType<typeof temporaryPostgres>>;
let prisma: PrismaService;
let store: PrismaIdentityStore;
let sync: SyncAuth0UserUseCase;
let unlink: UnlinkIdentityUseCase;
let setPrimary: SetPrimaryIdentityUseCase;
let resolver: ResolveAuthenticatedUserUseCase;
let client: Client;
let integrity: string;

before(async () => {
  cluster = await temporaryPostgres();
  client = new Client(cluster.config);
  await client.connect();
  const root = join(__dirname, '../prisma/migrations');
  for (const name of readdirSync(root)
    .filter((name) => /^\d/.test(name))
    .sort()) {
    const sql = readFileSync(join(root, name, 'migration.sql'), 'utf8');
    if (name === '20261227010000_auth_identity_integrity') {
      integrity = sql;
      continue;
    }
    if (name > identityHistory) afterHistory.set(name, sql);
    else if (integrity) laterMigrations.push(sql);
    else await client.query(sql);
  }
  assert.ok(integrity);
  prisma = new PrismaClient({
    adapter: new PrismaPg({ ...cluster.config, max: 6 }),
  }) as PrismaService;
  store = new PrismaIdentityStore(prisma, new PrismaUserRepository(prisma));
  configureIssuer();
  challenges = new IdentityChallengeUseCase(
    store,
    new PrismaIdentityChallengeStore(prisma),
    new Auth0IdentityProofVerifier(),
    revoker,
  );
  sync = new SyncAuth0UserUseCase(store);
  unlink = new UnlinkIdentityUseCase(store);
  setPrimary = new SetPrimaryIdentityUseCase(store);
  resolver = new ResolveAuthenticatedUserUseCase(
    new PrismaIdentityResolver(prisma),
  );
});

after(async () => {
  try {
    await prisma?.$disconnect();
    await client?.end();
  } finally {
    cluster?.close();
  }
});

function signup(name: string) {
  return {
    issuer,
    roles: ['user'],
    emailVerified: true,
    auth0Id: 'auth0|' + name,
    email: name + '@example.org',
    username: name,
  };
}

async function account(name: string, count = 2) {
  const user = await sync.execute(signup(name));
  await prisma.user.update({
    where: { id: user.id },
    data: { profileStatus: 'active', emailVerified: false },
  });
  for (let i = 1; i < count; i++) {
    await prisma.userIdentity.create({
      data: {
        issuer,
        userId: user.id,
        provider: 'apple',
        providerUserId: 'apple|' + name + i,
      },
    });
  }
  return { id: user.id, links: await store.listActive(user.id) };
}

test('preflight stops on conflicting primary records and preserves the existing data', async () => {
  // This fixture runs against the historical schema, before later Prisma fields exist.
  await client.query(`INSERT INTO "User" ("id","email","username","updatedAt","profileStatus") VALUES ('preflight','preflight@example.org','preflight',now(),'active');
    INSERT INTO "UserIdentity" ("id","userId","provider","providerUserId","isPrimary","updatedAt") VALUES
    ('p1','preflight','auth0','auth0|preflight',true,now()),('p2','preflight','apple','apple|preflight',true,now())`);
  await assert.rejects(client.query(integrity), /multiple active primary/);
  await client.query('ROLLBACK');
  assert.equal(
    (await client.query('SELECT "id" FROM "UserIdentity" WHERE "isPrimary"'))
      .rowCount,
    2,
  );
  await client.query(
    `UPDATE "UserIdentity" SET "isPrimary"=false WHERE "id"='p2'`,
  );
  await client.query(`UPDATE "User" SET "auth0Id"='auth0|preflight' WHERE id='preflight';
    INSERT INTO "User" (id,email,username,"updatedAt","profileStatus","auth0Id","emailVerified") VALUES
    ('archive','archive@example.org','archive',now(),'active','apple|archive',true),
    ('dormant','dormant@example.org','dormant',now(),'suspended','apple|dormant',false);
    INSERT INTO "UserIdentity" (id,"userId",provider,"providerUserId","updatedAt","deletedAt")
      VALUES ('p3','preflight','apple','apple|revokedhistory',now(),now());`);
  const historical = await inventory(client, issuer);
  assert.equal(historical.cutover, false);
  assert.equal(historical.counts.legacy_only, 2);
  assert.equal(historical.counts.unreviewed, 1);
  assert.ok(!JSON.stringify(historical).includes('apple|'));
  await client.query(integrity);
  for (const sql of laterMigrations.slice(0, -1)) await client.query(sql);
  const migration = laterMigrations.at(-1)!;
  await client.query(
    `UPDATE "User" SET "auth0Id"='apple|preflight' WHERE id='dormant'`,
  );
  await assert.rejects(client.query(migration), /Conflicting historical/);
  await client.query('ROLLBACK');
  await client.query(
    `UPDATE "User" SET "auth0Id"='apple|dormant' WHERE id='dormant'`,
  );
  await client.query(migration);
});

test('schema alignment rolls back unsupported data and preserves valid enums and SLA columns', async () => {
  const sql = afterHistory.get('20261227060000_align_prisma_schema');
  assert.ok(sql);
  await client.query(`INSERT INTO "PaymentMethod" (id,"userId",type)
    VALUES ('payment-schema-test','preflight','unknown_type')`);
  await assert.rejects(client.query(sql), /invalid input value for enum/);
  await client.query('ROLLBACK');
  const original =
    await client.query(`SELECT type, pg_typeof(type)::text AS storage
    FROM "PaymentMethod" WHERE id='payment-schema-test'`);
  assert.deepEqual(original.rows, [{ type: 'unknown_type', storage: 'text' }]);
  await client.query(
    `UPDATE "PaymentMethod" SET type='mada' WHERE id='payment-schema-test'`,
  );
  for (const migration of afterHistory.values()) await client.query(migration);
  await prisma.role.create({ data: { name: 'user' } });
  const payment = await prisma.paymentMethod.findUniqueOrThrow({
    where: { id: 'payment-schema-test' },
  });
  assert.equal(payment.type, 'mada');
  assert.equal(payment.isActive, false);
  const select = { slaDeadline: true, slaStatus: true };
  await Promise.all([
    prisma.callRequest.findFirst({ select }),
    prisma.legalOpinionRequest.findFirst({ select }),
    prisma.serviceRequest.findFirst({ select }),
    prisma.litigationCase.findFirst({ select }),
  ]);
});

async function caseFor(userId: string) {
  const report = await inventory(client, issuer);
  const entry = report.details.find((a) => a.userId === userId)!;
  return {
    userId,
    issuer,
    revision: entry.revision,
    ticket: 'CASE-03',
    reviewer: 'ops-a',
    approver: 'ops-b',
    sessionsRevoked: true,
    ownershipVerified: true,
  };
}
async function addGrant(userId: string) {
  const role = await prisma.role.upsert({
    where: { name: 'user' },
    create: { name: 'user' },
    update: {},
  });
  await prisma.userRole.create({ data: { userId, roleId: role.id } });
}

test('migration freezes every legacy reservation without activating or automatically approving any login', async () => {
  const report = await inventory(client, issuer);
  assert.equal(report.cutover, true);
  assert.equal(report.blocked, 2);
  assert.equal(await prisma.legacyIdentityReservation.count(), 3);
  assert.equal(
    await prisma.userIdentity.count({ where: { userId: 'archive' } }),
    0,
  );
  assert.equal(
    await prisma.userIdentity.count({ where: { reviewState: 'historical' } }),
    3,
  );
  await assert.rejects(
    client.query(`UPDATE "User" SET "auth0Id"=null WHERE id='archive'`),
    /frozen/,
  );
  await assert.rejects(
    client.query(
      `INSERT INTO "User" (id,email,username,"updatedAt","auth0Id") VALUES ('injected','test@example.org','injected',now(),'apple|injected')`,
    ),
    /frozen/,
  );
  assert.deepEqual(await store.listActive('preflight'), []);
  assert.deepEqual(
    await challenges.listRevoked({
      userId: 'preflight',
      issuer,
      initiatingSubject: 'auth0|preflight',
      sessionHash: 'fixture',
    }),
    [],
  );
  assert.equal(
    await new PrismaUserRepository(prisma).findByAuth0Id('auth0|preflight'),
    null,
  );
  assert.equal(
    await new AuthRepository(prisma).findByExternalId('auth0|preflight'),
    null,
  );
  await assert.rejects(
    resolver.execute({
      issuer,
      sub: 'auth0|preflight',
      roles: ['user'],
      permissions: [],
    }),
    ForbiddenException,
  );
  await assert.rejects(sync.execute(signup('preflight')), ForbiddenException);
  const external = new LocalRoles();
  await assert.rejects(
    new AuthRoleService(prisma, external).compare(
      await roleOperator(),
      'preflight',
    ),
    BadRequestException,
  );
  assert.deepEqual(external.calls, []);
});

test('legacy-only recovery rejects inactive users, missing grants, mismatches and unverified or stale decisions', async () => {
  const pending = {
    ...(await caseFor('archive')),
    action: 'recover' as const,
    verifiedSubject: 'apple|archive',
  };
  await assert.rejects(review(client, issuer, pending, true), /grant/);
  await assert.rejects(
    review(
      client,
      issuer,
      {
        ...pending,
        ...(await caseFor('dormant')),
        verifiedSubject: 'apple|dormant',
      },
      true,
    ),
    /active accounts/,
  );
  await addGrant('archive');
  await assert.rejects(review(client, issuer, pending, true), /stale/);
  const fresh = { ...pending, ...(await caseFor('archive')) };
  for (const invalid of [
    { verifiedSubject: 'apple|different' },
    { approver: 'ops-a' },
    { ownershipVerified: false },
    { sessionsRevoked: false },
    { issuer: 'https://other.invalid/' },
  ]) {
    await assert.rejects(
      review(client, issuer, { ...fresh, ...invalid }, true),
    );
  }
  assert.equal((await review(client, issuer, fresh)).applied, false);
  assert.equal(
    await prisma.userIdentity.count({ where: { userId: 'archive' } }),
    0,
  );
  await assert.rejects(
    sync.execute({ ...signup('otheremail'), auth0Id: 'apple|archive' }),
    ConflictException,
  );
});

test('a confirmed recovery uses the original account, never replays, and rejects previous sessions', async () => {
  const d = {
    ...(await caseFor('archive')),
    action: 'recover' as const,
    verifiedSubject: 'apple|archive',
  };
  await review(client, issuer, d, true);
  await assert.rejects(review(client, issuer, d, true), /stale/);
  await assert.rejects(
    review(client, issuer, { ...d, ...(await caseFor('archive')) }, true),
    /no identity history/,
  );
  const record = await prisma.userIdentity.findUniqueOrThrow({
    where: {
      issuer_providerUserId: { issuer, providerUserId: 'apple|archive' },
    },
  });
  assert.equal(record.userId, 'archive');
  assert.equal(record.isPrimary, true);
  assert.equal(record.reviewState, 'reviewed');
  assert.ok(record.restoredAt);
  assert.ok(Math.abs(record.restoredAt.getTime() - Date.now()) < 60000);
  assert.deepEqual(record.restoredAt, record.linkedAt);
  await assert.rejects(
    resolver.execute({
      issuer,
      sub: 'apple|archive',
      roles: ['user'],
      permissions: [],
      issuedAt: 1,
      loginAt: 1,
      sessionStartedAt: 1,
    }),
    ForbiddenException,
  );
  assert.equal(
    await prisma.identityLinkNotice.count({ where: { identityId: record.id } }),
    1,
  );
  // Deliver this recovery notice in its own test. PostgreSQL's default
  // timestamp can otherwise leave it queued for the later SMTP retry test.
  await prisma.identityLinkNotice.updateMany({
    where: { identityId: record.id },
    data: { nextAttemptAt: new Date(0) },
  });
  const delivered: string[] = [];
  await new IdentityLinkNoticeWorker(prisma, {
    send: (_notice, recipient) => {
      delivered.push(recipient);
      return Promise.resolve();
    },
  }).deliver();
  assert.deepEqual(delivered, ['archive@example.org']);
  assert.equal(
    await prisma.userRole.count({ where: { userId: 'archive' } }),
    1,
  );
  const event = await prisma.auditLog.findFirstOrThrow({
    where: { entityId: record.id, action: 'IDENTITY_REVIEW_RECOVER' },
  });
  assert.ok(!JSON.stringify(event.details).includes('apple|archive'));
});

test('review permits an independently verified primary, isolates a suspect secondary, and preserves removed logins', async () => {
  await addGrant('preflight');
  const d = {
    ...(await caseFor('preflight')),
    action: 'approve' as const,
    identityId: 'p1',
    verifiedSubject: 'auth0|preflight',
  };
  await assert.rejects(
    review(client, issuer, { ...d, action: 'hold' }, true),
    /survivor/,
  );
  await assert.rejects(
    review(
      client,
      issuer,
      { ...d, identityId: 'p3', verifiedSubject: 'apple|revokedhistory' },
      true,
    ),
    /active historical/,
  );
  await review(client, issuer, d, true);
  assert.deepEqual(
    (await store.listActive('preflight')).map((i) => i.id),
    ['p1'],
  );
  const hold = {
    ...(await caseFor('preflight')),
    action: 'hold' as const,
    identityId: 'p2',
  };
  await client.query(
    `ALTER TABLE "AuditLog" ADD CONSTRAINT fail_review CHECK (action <> 'IDENTITY_REVIEW_HOLD') NOT VALID`,
  );
  try {
    await assert.rejects(review(client, issuer, hold, true), /fail_review/);
  } finally {
    await client.query('ALTER TABLE "AuditLog" DROP CONSTRAINT fail_review');
  }
  assert.equal(
    (await prisma.userIdentity.findUniqueOrThrow({ where: { id: 'p2' } }))
      .deletedAt,
    null,
  );
  await review(client, issuer, hold, true);
  const actor = {
    userId: 'preflight',
    issuer,
    initiatingSubject: 'auth0|preflight',
    sessionHash: 'session',
  };
  await assert.rejects(
    challenges.begin(actor, 'p2', { operation: 'relink' }),
    NotFoundException,
  );
  await review(
    client,
    issuer,
    {
      ...(await caseFor('preflight')),
      action: 'allow-relink',
      identityId: 'p3',
      verifiedSubject: 'apple|revokedhistory',
    },
    true,
  );
  assert.deepEqual(
    (await challenges.listRevoked(actor)).map((i) => i.id),
    ['p3'],
  );
  await assert.rejects(
    sync.execute({ ...signup('oldhistory'), auth0Id: 'apple|revokedhistory' }),
    ForbiddenException,
  );
  assert.equal((await inventory(client, issuer)).blocked, 0);
});

test('disabled accounts cannot use direct sync or mutate their identities', async () => {
  const { id, links } = await account('disabled');
  for (const profileStatus of ['suspended', 'deactivated'] as const) {
    await prisma.user.update({ where: { id }, data: { profileStatus } });
    await assert.rejects(sync.execute(signup('disabled')), ForbiddenException);
    await assert.rejects(remove(id, links[1].id), ForbiddenException);
    await assert.rejects(promote(id, links[1].id), ForbiddenException);
  }
  assert.deepEqual(await store.listActive(id), links);
});

test('first login creates a pending account with one primary and a repeat sign-in is read-only', async () => {
  const input = signup('first');
  const result = await sync.executeWithRoleSync(input);
  assert.ok(
    result.user.isPending() && result.isNewIdentity && result.isNewUser,
  );
  const original = await store.listActive(result.user.id);
  assert.equal(original.length, 1);
  assert.ok(original[0].isPrimary);
  const repeat = await sync.executeWithRoleSync({
    ...input,
    email: 'different@example.org',
  });
  assert.equal(repeat.user.id, result.user.id);
  assert.equal(repeat.isNewIdentity, false);
  assert.deepEqual(await store.listActive(result.user.id), original);
});

test('subject collisions across issuers do not confer access or change ownership', async () => {
  const input = signup('tenanta');
  const first = await sync.execute(input);
  const other = 'https://other.invalid/';
  const claims = {
    issuer: other,
    sub: input.auth0Id,
    roles: ['user'],
    permissions: [],
  };
  assert.equal((await resolver.execute(claims)).status, 'unlinked');
  await assert.rejects(
    sync.execute({ ...input, issuer: other }),
    ForbiddenException,
  );
  const second = await prisma.user.create({
    data: {
      email: 'tenantb@example.org',
      username: 'tenantb',
      profileStatus: 'active',
      identities: {
        create: {
          issuer: other,
          provider: 'auth0',
          providerUserId: input.auth0Id,
          isPrimary: true,
        },
      },
      roles: { create: { role: { connect: { name: 'user' } } } },
    },
  });
  assert.equal((await store.findSubject(input.auth0Id))?.id, first.id);
  assert.deepEqual(await store.listActive(second.id), []);
  const report = await inventory(client, issuer);
  assert.ok(!report.details.some((row) => row.userId === second.id));
  assert.ok(
    !report.details
      .find((row) => row.userId === first.id)
      ?.flags.includes('conflict'),
  );
  await assert.rejects(
    prisma.userIdentity.create({
      data: {
        issuer: other,
        provider: 'apple',
        providerUserId: 'apple|cross',
        userId: first.id,
      },
    }),
    /conflicting issuer/,
  );
  await assert.rejects(
    prisma.userIdentity.update({
      where: {
        issuer_providerUserId: { issuer, providerUserId: input.auth0Id },
      },
      data: { issuer: other },
    }),
    /changed identity issuer/,
  );
});
test('fresh onboarding assigns only user and cannot restore a revoked role', async () => {
  const input = signup('leastprivileged');
  await assert.rejects(
    sync.execute({ ...input, roles: ['system_admin'] }),
    ForbiddenException,
  );
  await assert.rejects(
    sync.execute({ ...input, emailVerified: false }),
    ForbiddenException,
  );
  const user = await sync.execute({
    ...input,
    roles: ['user', 'system_admin'],
  });
  const where = { userId: user.id, deletedAt: null };
  assert.deepEqual(
    (await prisma.userRole.findMany({ where, include: { role: true } })).map(
      (x) => x.role.name,
    ),
    ['user'],
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { userId: user.id, action: 'IDENTITY_ONBOARDED' },
    }),
    1,
  );
  await prisma.userRole.updateMany({ where, data: { deletedAt: new Date() } });
  await sync.execute(input);
  assert.equal(await prisma.userRole.count({ where }), 0);
  await assert.rejects(
    resolver.execute({
      issuer,
      sub: input.auth0Id,
      roles: ['user'],
      permissions: [],
    }),
    ForbiddenException,
  );
});
test('matching email never links, including verified and case variants', async () => {
  const { id } = await account('collision', 1);
  for (const verified of [true, false]) {
    await assert.rejects(
      sync.execute({
        ...signup('unknown'),
        email: verified ? 'COLLISION@example.org' : 'collision@example.org',
        emailVerified: verified,
      }),
      verified ? ConflictException : ForbiddenException,
    );
  }
  assert.equal((await store.listActive(id)).length, 1);
  assert.equal(await store.findSubject('auth0|unknown'), null);
});

test('legacy-only accounts require recovery even if email and subject both match', async () => {
  const input = signup('legacy');
  const user = await prisma.user.create({
    data: {
      email: input.email,
      username: input.username,
      profileStatus: 'active',
    },
  });
  await prisma.legacyIdentityReservation.create({
    data: { issuer, userId: user.id, subject: input.auth0Id },
  });
  for (const email of [input.email, 'other@example.org']) {
    await assert.rejects(sync.execute({ ...input, email }), ConflictException);
  }
  assert.deepEqual(await store.listActive(user.id), []);
  const auth = new AuthDomainService(new AuthRepository(prisma));
  await assert.rejects(
    auth.loginWithAuth0(input.auth0Id, input.email, []),
    ForbiddenException,
  );
});

test('failed identity insert rolls back creation of the parent user', async () => {
  await client.query(
    `ALTER TABLE "UserIdentity" ADD CONSTRAINT inject_failure CHECK ("providerUserId" <> 'auth0|rollback')`,
  );
  try {
    await assert.rejects(sync.execute(signup('rollback')), /inject_failure/);
    assert.equal(
      await prisma.user.count({ where: { email: 'rollback@example.org' } }),
      0,
    );
  } finally {
    await client.query(
      'ALTER TABLE "UserIdentity" DROP CONSTRAINT inject_failure',
    );
  }
});

test('competing subjects cannot claim the same new account', async () => {
  const input = signup('competing');
  const results = await Promise.allSettled([
    sync.execute(input),
    sync.execute({ ...input, auth0Id: 'apple|competing' }),
  ]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.ok(
    results.some(
      (x) => x.status === 'rejected' && x.reason instanceof ConflictException,
    ),
  );
  assert.equal(
    await prisma.userIdentity.count({ where: { email: input.email } }),
    1,
  );
});

test('cannot unlink the last method, change a foreign primary or revoke a foreign login', async () => {
  const one = await account('single', 1),
    other = await account('another');
  await assert.rejects(remove(one.id, one.links[0].id), ConflictException);
  await assert.rejects(remove(other.id, one.links[0].id), NotFoundException);
  await assert.rejects(promote(other.id, one.links[0].id), NotFoundException);
  assert.deepEqual(await store.listActive(one.id), one.links);
  assert.deepEqual(await store.listActive(other.id), other.links);
});

test('revocation survives sync, legacy lookup and another authenticated request', async () => {
  const { id, links } = await account('removed');
  await remove(id, links[0].id);
  const revoked = await prisma.userIdentity.findUniqueOrThrow({
    where: { id: links[0].id },
  });
  assert.ok(revoked.deletedAt && !revoked.isPrimary);
  assert.equal(
    (await new PrismaUserRepository(prisma).findById(id))?.primarySubject,
    links[1].providerUserId,
  );
  const claims = {
    issuer: 'https://tenant.invalid/',
    roles: ['user'],
    permissions: [],
  };
  await assert.rejects(
    resolver.execute({ ...claims, sub: links[0].providerUserId }),
    ForbiddenException,
  );
  await assert.rejects(sync.execute(signup('removed')), ForbiddenException);
  await assert.rejects(promote(id, links[0].id), NotFoundException);
  assert.equal(
    await new PrismaUserRepository(prisma).findByAuth0Id(
      links[0].providerUserId,
    ),
    null,
  );
  assert.equal(
    (await resolver.execute({ ...claims, sub: links[1].providerUserId }))
      .status,
    'active',
  );
  assert.equal((await store.listActive(id))[0].isPrimary, true);
});

test('concurrent unlinks preserve one usable primary', async () => {
  const { id, links } = await account('concurrent');
  const results = await Promise.allSettled(
    links.map((link) => remove(id, link.id)),
  );
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
  assert.ok(
    results.some(
      (x) => x.status === 'rejected' && x.reason instanceof ConflictException,
    ),
  );
  const remaining = await store.listActive(id);
  assert.equal(remaining.length, 1);
  assert.ok(remaining[0].isPrimary);
});

test('concurrent primary switches and revocation leave one consistent primary', async () => {
  const { id, links } = await account('switching', 3);
  const results = await Promise.allSettled(
    links.slice(1).map((link) => promote(id, link.id)),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(
    results.some(
      (r) => r.status === 'rejected' && r.reason instanceof ConflictException,
    ),
  );
  const before = await store.listActive(id);
  assert.equal(before.filter((x) => x.isPrimary).length, 1);
  const action = await start(id, links[1].id, 'unlink');
  await action.verify();
  const confirmations = await Promise.allSettled([
    action.confirm(),
    action.confirm(),
  ]);
  assert.equal(confirmations.filter((x) => x.status === 'fulfilled').length, 1);
  const visible = await store.listActive(id);
  assert.equal(visible.filter((x) => x.isPrimary).length, 1);
  assert.ok(!visible.some((x) => x.id === links[1].id));
  assert.equal(
    (await new PrismaUserRepository(prisma).findById(id))?.primarySubject,
    visible[0].providerUserId,
  );
});

test('failure after revocation rolls back the entire primary change', async () => {
  const { id, links } = await account('interrupted');
  await client.query(
    `ALTER TABLE "UserIdentity" ADD CONSTRAINT fail_primary CHECK (NOT "isPrimary" OR "providerUserId" <> 'apple|interrupted1')`,
  );
  try {
    const verification = await start(id, links[0].id, 'unlink');
    await verification.verify();
    await assert.rejects(verification.confirm(), /fail_primary/);
    assert.equal(
      (await challenges.status(verification.actor, verification.response.id))
        .status,
      'verified',
    );
    assert.deepEqual(await store.listActive(id), links);
  } finally {
    await client.query(
      'ALTER TABLE "UserIdentity" DROP CONSTRAINT fail_primary',
    );
  }
});

test('database rejects duplicate subjects, revoked primaries and multiple primaries', async () => {
  const { id, links } = await account('constraints');
  await assert.rejects(
    prisma.userIdentity.create({
      data: {
        issuer,
        userId: id,
        provider: 'facebook',
        providerUserId: links[0].providerUserId,
      },
    }),
    { code: 'P2002' },
  );
  await assert.rejects(
    prisma.userIdentity.update({
      where: { id: links[1].id },
      data: { isPrimary: true },
    }),
    { code: 'P2002' },
  );
  await assert.rejects(
    prisma.userIdentity.update({
      where: { id: links[0].id },
      data: { deletedAt: new Date() },
    }),
    /UserIdentity_primary_is_active/,
  );
});

let catalogReady = false;
async function roleOperator() {
  const { id } = await account(
    'role-admin-' + Math.random().toString(36).slice(2),
    1,
  );
  if (!catalogReady) {
    await prisma.$transaction((tx) => applyCatalog(tx));
    catalogReady = true;
  }
  const role = await prisma.role.findUniqueOrThrow({
    where: { name: 'system_admin' },
  });
  await prisma.userRole.create({ data: { userId: id, roleId: role.id } });
  return {
    userId: id,
    status: 'active' as const,
    roles: ['system_admin'],
    permissions: ['roles:sync', 'roles:assign', 'roles:remove'],
  };
}

class LocalRoles extends Auth0Service {
  calls: string[] = [];
  async getRoleByName(name: string) {
    return { name, id: 'fixture' };
  }
  async getUserRoles(subject: string): Promise<{ name: string; id: string }[]> {
    this.calls.push('read ' + subject);
    return [];
  }
  async assignRole(subject: string) {
    this.calls.push('assign ' + subject);
  }
  async removeRole(subject: string) {
    this.calls.push('remove ' + subject);
  }
}

test('catalog reapplication preserves user assignments and stops on disabled grants', async () => {
  const operator = await roleOperator();
  const assigned = await prisma.userRole.findMany({
    where: { userId: operator.userId },
  });
  const check = await prisma.$transaction((tx) => applyCatalog(tx));
  assert.deepEqual(check.before, check.after);
  assert.deepEqual(
    await prisma.userRole.findMany({ where: { userId: operator.userId } }),
    assigned,
  );
  await assert.rejects(
    prisma.$transaction(async (tx) => {
      await tx.rolePermission.updateMany({
        where: { permission: { name: 'roles:sync' } },
        data: { deletedAt: new Date() },
      });
      await applyCatalog(tx);
    }),
    /archived/,
  );
  assert.equal(
    await prisma.rolePermission.count({
      where: { deletedAt: null, permission: { name: 'roles:sync' } },
    }),
    1,
  );
});
test('role comparison rejects ambiguous names without replacing local grants', async () => {
  const actor = await roleOperator();
  const { id } = await account('role-compare', 1);
  const service = new LocalRoles();
  const administration = new AuthRoleService(prisma, service);
  const before = await prisma.userRole.findMany({ where: { userId: id } });
  service.getUserRoles = async () => [
    { name: 'system_admin', id: 'one' },
    { name: 'system admin', id: 'two' },
  ];
  await assert.rejects(administration.compare(actor, id), BadRequestException);
  service.getUserRoles = async () => [{ name: 'unknown', id: 'one' }];
  await assert.rejects(administration.compare(actor, id), BadRequestException);
  assert.deepEqual(
    await prisma.userRole.findMany({ where: { userId: id } }),
    before,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { entityId: id, action: 'roles:sync-failed' },
    }),
    2,
  );
  await prisma.userRole.updateMany({
    where: { userId: actor.userId },
    data: { deletedAt: new Date() },
  });
  await assert.rejects(
    administration.change(actor, id, 'provider', 'assign'),
    ForbiddenException,
  );
});
test('role import, assignment and removal ignore stale legacy and revoked subjects', async () => {
  const { id, links } = await account('roles');
  await remove(id, links[0].id);
  await prisma.legacyIdentityReservation.create({
    data: { issuer, userId: id, subject: links[0].providerUserId },
  });
  const service = new LocalRoles();
  const roleName = 'subscriber';
  const operator = await roleOperator();
  process.env.AUTH0_ROLE_WRITES_ENABLED = 'true';
  await new AuthRoleService(prisma, service).change(
    operator,
    id,
    roleName,
    'assign',
  );
  await new AuthRoleService(prisma, service).change(
    operator,
    id,
    roleName,
    'remove',
  );
  await new AuthRoleService(prisma, service).compare(await roleOperator(), id);
  delete process.env.AUTH0_ROLE_WRITES_ENABLED;
  assert.deepEqual(
    service.calls,
    ['assign', 'remove', 'read'].map(
      (action) => action + ' ' + links[1].providerUserId,
    ),
  );
});

test('an in-flight role import is discarded if its primary is removed', async () => {
  const { id, links } = await account('delayed');
  const service = new LocalRoles();
  service.getUserRoles = async () => {
    await remove(id, links[0].id);
    return [];
  };
  await assert.rejects(
    new AuthRoleService(prisma, service).compare(await roleOperator(), id),
    BadRequestException,
  );
});

test('outbound role sync skips an identity removed while fetching the remote role', async () => {
  const { id, links } = await account('outbound');
  const service = new LocalRoles();
  service.getRoleByName = async (name: string) => {
    await remove(id, links[0].id);
    return { id: 'fixture', name };
  };
  const roleName = 'subscriber';
  const operator = await roleOperator();
  process.env.AUTH0_ROLE_WRITES_ENABLED = 'true';
  await new AuthRoleService(prisma, service).change(
    operator,
    id,
    roleName,
    'assign',
  );
  delete process.env.AUTH0_ROLE_WRITES_ENABLED;
  assert.deepEqual(service.calls, ['assign ' + links[1].providerUserId]);
});

test('one browser and one session can use a proof only for its specified action and target', async () => {
  const { id, links } = await account('bound', 3);
  const a = await start(id, links[1].id, 'set_primary');
  const requestId = a.response.id;
  const other = { ...a.actor, sessionHash: 'new-token' };
  await assert.rejects(challenges.status(other, requestId), NotFoundException);
  await assert.rejects(challenges.cancel(other, requestId), NotFoundException);
  await assert.rejects(a.confirm(), ForbiddenException);
  await assert.rejects(
    challenges.callback(a.state, 'one-time-code', 'q'.repeat(43)),
    ForbiddenException,
  );
  await assert.rejects(
    challenges.callback('r'.repeat(43), 'one-time-code', a.browserSecret),
    ForbiddenException,
  );
  assert.equal((await challenges.status(a.actor, requestId)).status, 'pending');
  const saved = await prisma.identityChallenge.findUniqueOrThrow({
    where: { id: requestId },
  });
  assert.ok(
    !JSON.stringify(saved).includes(a.browserSecret) &&
      !JSON.stringify(saved).includes(a.state),
  );
  await a.verify();
  assert.equal(
    (await challenges.status(a.actor, requestId)).status,
    'verified',
  );
  await assert.rejects(a.verify(), ForbiddenException);
  await assert.rejects(
    unlink.execute(a.actor, links[1].id, requestId),
    ForbiddenException,
  );
  await assert.rejects(
    setPrimary.execute(other, links[1].id, requestId),
    ForbiddenException,
  );
  await assert.rejects(
    setPrimary.execute(a.actor, links[2].id, requestId),
    ForbiddenException,
  );
  await assert.rejects(
    setPrimary.execute(
      { ...a.actor, initiatingSubject: links[2].providerUserId },
      links[1].id,
      requestId,
    ),
    ForbiddenException,
  );
  assert.deepEqual(await store.listActive(id), links);
  await a.confirm();
  assert.equal(
    (await challenges.status(a.actor, requestId)).status,
    'consumed',
  );
  assert.equal((await store.listActive(id))[0].id, links[1].id);
  await assert.rejects(a.confirm(), ForbiddenException);
});

test('unlink requires a surviving login and promotes the one just verified', async () => {
  const { id, links } = await account('survivor', 3);
  await assert.rejects(
    start(id, links[0].id, 'unlink', links[0].id),
    BadRequestException,
  );
  const a = await start(id, links[0].id, 'unlink', links[2].id);
  await a.verify();
  await a.confirm();
  assert.equal((await store.listActive(id))[0].id, links[2].id);
});

test('cancelled and expired requests cannot be verified, and stale proofs cannot be consumed', async () => {
  const { id, links } = await account('abandoned');
  const request = () => start(id, links[0].id, 'unlink');
  const cancelled = await request();
  await challenges.cancel(cancelled.actor, cancelled.response.id);
  await assert.rejects(cancelled.verify(), ForbiddenException);
  const expired = await request();
  await prisma.identityChallenge.update({
    where: { id: expired.response.id },
    data: { expiresAt: new Date(0) },
  });
  await assert.rejects(expired.verify(), ForbiddenException);
  const stale = await request();
  await stale.verify();
  await prisma.identityChallenge.update({
    where: { id: stale.response.id },
    data: { verifiedAt: new Date(Date.now() - 301000) },
  });
  assert.equal(
    (await challenges.status(stale.actor, stale.response.id)).status,
    'expired',
  );
  await assert.rejects(stale.confirm(), ForbiddenException);
  const verified = await request();
  await verified.verify();
  await challenges.cancel(verified.actor, verified.response.id);
  await assert.rejects(verified.confirm(), ForbiddenException);
  assert.deepEqual(await store.listActive(id), links);
});

test('rate limits apply to the owner across sessions, targets and cancellations', async () => {
  const { id, links } = await account('limited');
  for (let i = 0; i < 5; i++) {
    const a = await start(id, links[i % 2].id, 'set_primary');
    await challenges.cancel(a.actor, a.response.id);
  }
  await assert.rejects(start(id, links[0].id, 'unlink'), { status: 429 });
});

test('provider denial consumes state and three failed exchanges block further starts', async () => {
  const { id, links } = await account('denied');
  for (let i = 0; i < 3; i++) {
    const a = await start(id, links[0].id, 'unlink');
    await assert.rejects(
      challenges.callback(a.state, undefined, a.browserSecret),
      ForbiddenException,
    );
    assert.equal(
      (await challenges.status(a.actor, a.response.id)).status,
      'failed',
    );
    await assert.rejects(a.verify(), ForbiddenException);
  }
  await assert.rejects(start(id, links[0].id, 'unlink'), { status: 429 });
});

const invalidProofs: Record<string, Record<string, unknown>> = {
  subject: { sub: 'apple|wrong' },
  issuer: { iss: 'https://other.invalid/' },
  audience: { aud: 'other' },
  nonce: { nonce: 'wrong' },
  connection: { 'https://exoln.com/connection': 'unapproved' },
  missing_mfa: { 'https://exoln.com/mfa_at': undefined },
  stale_mfa: { 'https://exoln.com/mfa_at': 1 },
  old_authentication: { auth_time: Math.floor(Date.now() / 1000) - 60 },
  missing_time: { auth_time: undefined },
  future_time: { auth_time: Math.floor(Date.now() / 1000) + 900 },
  expired: { exp: 1 },
  signature: {},
};
for (const [name, overrides] of Object.entries(invalidProofs)) {
  test('OpenID verification rejects invalid proof for ' + name, async () => {
    const { id, links } = await account('invalid-' + name);
    const a = await start(id, links[0].id, 'unlink');
    await assert.rejects(
      a.verify(overrides, name === 'signature'),
      ForbiddenException,
    );
    await assert.rejects(a.confirm(), ForbiddenException);
    assert.equal(
      (await challenges.status(a.actor, a.response.id)).status,
      'failed',
    );
    assert.deepEqual(await store.listActive(id), links);
  });
}

test('missing or untrusted verification configuration fails before storing a challenge', async () => {
  const { id, links } = await account('unconfigured');
  try {
    delete process.env.AUTH0_REAUTH_CLIENT_SECRET;
    await assert.rejects(start(id, links[1].id, 'set_primary'), {
      status: 503,
    });
    configureIssuer();
    process.env.AUTH0_REAUTH_CALLBACK_URL =
      'http://api.invalid/auth/identity/callback';
    await assert.rejects(start(id, links[1].id, 'set_primary'), {
      status: 503,
    });
    configureIssuer();
    process.env.AUTH0_REAUTH_CONNECTIONS = '{}';
    await assert.rejects(start(id, links[1].id, 'set_primary'), {
      status: 503,
    });
    assert.equal(
      await prisma.identityChallenge.count({ where: { userId: id } }),
      0,
    );
  } finally {
    configureIssuer();
  }
});

test('a surviving login revoked during verification invalidates the proof', async () => {
  const { id, links } = await account('lost', 3);
  const a = await start(id, links[0].id, 'unlink', links[2].id);
  await a.verify();
  await prisma.userIdentity.update({
    where: { id: links[2].id },
    data: { deletedAt: new Date() },
  });
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal((await store.listActive(id))[0].id, links[0].id);
});

test('cancelling a callback in flight prevents it from completing verification', async () => {
  const { id, links } = await account('cancel-race');
  const a = await start(id, links[1].id, 'set_primary');
  const challengeStore = new PrismaIdentityChallengeStore(prisma);
  const row = await prisma.identityChallenge.findUniqueOrThrow({
    where: { id: a.response.id },
  });
  await challengeStore.claim(row.stateHash, row.browserHash);
  await challenges.cancel(a.actor, row.id);
  await assert.rejects(
    challengeStore.finish(row.id, new Date()),
    ForbiddenException,
  );
  await assert.rejects(a.confirm(), ForbiddenException);
});

async function linkingAccount(name: string, verifyEmail = false) {
  const user = await account(name, 1);
  const role = await prisma.role.upsert({
    where: { name: 'user' },
    create: { name: 'user' },
    update: {},
  });
  assert.ok(
    await prisma.userRole.findFirst({
      where: { userId: user.id, roleId: role.id, deletedAt: null },
    }),
  );
  if (verifyEmail)
    await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
  const actor = {
    userId: user.id,
    issuer,
    initiatingSubject: user.links[0].providerUserId,
    sessionHash: 'session-' + name,
  };
  return { ...user, actor, role };
}

async function linkRequest(
  owner: Awaited<ReturnType<typeof linkingAccount>>,
  provider: 'auth0' | 'apple' = 'apple',
  revokedId?: string,
) {
  const { actor } = owner;
  const first = revokedId
    ? await challenges.begin(actor, revokedId, { operation: 'relink' })
    : await challenges.begin(actor, null, {
        operation: 'link',
        provider,
      });
  const id = first.response.id;
  const callback = (
    leg: typeof first,
    subject: string,
    overrides: Record<string, unknown> = {},
  ) => {
    const state = new URL(leg.response.authorizationUrl).searchParams.get(
      'state',
    )!;
    return withIssuer(
      leg.response.authorizationUrl,
      subject,
      () => challenges.callback(state, 'one-time-code', leg.browserSecret),
      overrides,
    );
  };
  const verifyOwner = () => callback(first, actor.initiatingSubject);
  const providerStart = () => challenges.startCandidate(actor, id);
  const confirm = () =>
    revokedId
      ? challenges.confirmRelink(actor, id)
      : challenges.confirmLink(actor, id);
  const verifyBoth = async (
    subject: string,
    claims: Record<string, unknown> = {},
  ) => {
    await verifyOwner();
    const second = await providerStart();
    await callback(second, subject, claims);
  };
  return {
    id,
    first,
    callback,
    verifyOwner,
    verifyBoth,
    providerStart,
    confirm,
  };
}

test('two independent MFA proofs, masked preview and separate confirmation preserve the owner and grants', async () => {
  const owner = await linkingAccount('explicit', true);
  const a = await linkRequest(owner);
  const foreign = { ...owner.actor, sessionHash: 'other-token' };
  await assert.rejects(a.providerStart(), ForbiddenException);
  await assert.rejects(a.confirm(), ForbiddenException);
  await a.verifyOwner();
  assert.equal(
    (await challenges.status(owner.actor, a.id)).nextAction,
    'verify_provider',
  );
  await assert.rejects(a.confirm(), ForbiddenException);
  await assert.rejects(
    challenges.startCandidate(foreign, a.id),
    NotFoundException,
  );
  const second = await a.providerStart();
  assert.notEqual(second.browserSecret, a.first.browserSecret);
  assert.notEqual(
    second.response.authorizationUrl,
    a.first.response.authorizationUrl,
  );
  await assert.rejects(a.providerStart(), ForbiddenException);
  await assert.rejects(a.verifyOwner(), ForbiddenException);
  await a.callback(second, 'apple|newlogin', {
    email: 'private@example.org',
    email_verified: true,
    'https://exoln.com/roles': ['admin'],
    permissions: ['delete:all'],
  });
  const preview = await challenges.status(owner.actor, a.id);
  assert.equal(preview.nextAction, 'confirm');
  assert.equal(preview.candidateHint, 'p***@example.org');
  assert.ok(!JSON.stringify(preview).includes('newlogin'));
  assert.equal((await store.listActive(owner.id)).length, 1);
  await assert.rejects(
    challenges.confirmLink(foreign, a.id),
    ForbiddenException,
  );
  const result = await a.confirm();
  assert.equal(result.isPrimary, false);
  assert.equal(result.provider, 'apple');
  const links = await store.listActive(owner.id);
  assert.equal(links.length, 2);
  assert.equal(links[0].id, owner.links[0].id);
  assert.equal(
    (await new PrismaUserRepository(prisma).findById(owner.id))?.primarySubject,
    owner.actor.initiatingSubject,
  );
  assert.equal(await prisma.userRole.count({ where: { userId: owner.id } }), 1);
  assert.equal(
    await prisma.auditLog.count({
      where: {
        userId: owner.id,
        action: 'IDENTITY_LINKED',
        entityId: result.id,
      },
    }),
    1,
  );
  assert.equal(
    await prisma.notification.count({
      where: { userId: owner.id, type: 'IDENTITY_LINKED' },
    }),
    1,
  );
  await assert.rejects(a.confirm(), ForbiddenException);
  const calls: string[] = [];
  const worker = new IdentityLinkNoticeWorker(prisma, {
    send: (_notification, email) => {
      calls.push(email);
      return calls.length === 1
        ? Promise.reject(new Error('SMTP unavailable'))
        : Promise.resolve();
    },
  });
  await prisma.identityLinkNotice.updateMany({
    where: { identityId: result.id },
    data: { nextAttemptAt: new Date(0) },
  });
  await worker.deliver();
  assert.deepEqual(calls, ['explicit@example.org']);
  await prisma.identityLinkNotice.updateMany({
    where: { identityId: result.id },
    data: { nextAttemptAt: new Date(0) },
  });
  await Promise.all([worker.deliver(), worker.deliver()]);
  assert.deepEqual(calls, ['explicit@example.org', 'explicit@example.org']);
  assert.ok(
    (
      await prisma.identityLinkNotice.findFirstOrThrow({
        where: { identityId: result.id },
      })
    ).sentAt,
  );
});

test('same provider and matching email still need distinct subjects and both proofs', async () => {
  const owner = await linkingAccount('sameprovider');
  const same = await linkRequest(owner, 'auth0');
  await assert.rejects(
    same.verifyBoth(owner.actor.initiatingSubject),
    ForbiddenException,
  );
  const a = await linkRequest(owner, 'auth0');
  await a.verifyBoth('auth0|second', {
    email: 'sameprovider@example.org',
    email_verified: true,
  });
  const login = await a.confirm();
  assert.equal(login.isPrimary, false);
  assert.equal(
    await prisma.identityLinkNotice.count({ where: { identityId: login.id } }),
    0,
  );
});

test('candidate provider, signed connection and fresh MFA are mandatory on the second leg', async () => {
  const owner = await linkingAccount('mismatch');
  for (const [sub, claims] of [
    ['google-oauth2|wrong', {}],
    ['apple|wrong', { 'https://exoln.com/connection': 'database' }],
    ['apple|missing', { 'https://exoln.com/mfa_at': undefined }],
  ] as const) {
    const a = await linkRequest(owner);
    await assert.rejects(a.verifyBoth(sub, claims), ForbiddenException);
    await assert.rejects(a.confirm(), ForbiddenException);
  }
  assert.equal((await store.listActive(owner.id)).length, 1);
});

test('active, legacy and revoked identities cannot be claimed or restored by linking', async () => {
  const owner = await linkingAccount('conflicts');
  const existing = await account('claimed');
  const removed = await account('revoked');
  await remove(removed.id, removed.links[1].id);
  await prisma.legacyIdentityReservation.create({
    data: { issuer, userId: 'reserved', subject: 'apple|legacy' },
  });
  for (const subject of [
    existing.links[1].providerUserId,
    removed.links[1].providerUserId,
    'apple|legacy',
  ]) {
    const a = await linkRequest(owner);
    await a.verifyBoth(subject);
    await assert.rejects(a.confirm(), ConflictException);
    await challenges.cancel(owner.actor, a.id);
  }
  assert.equal((await store.listActive(owner.id)).length, 1);
  assert.equal((await store.listActive(removed.id)).length, 1);
});

test('two owners confirming the same subject produce one association and one audit event', async () => {
  const owners = await Promise.all([
    linkingAccount('racer1'),
    linkingAccount('racer2'),
  ]);
  const requests = await Promise.all(owners.map((owner) => linkRequest(owner)));
  for (const a of requests) await a.verifyBoth('apple|shared');
  const results = await Promise.allSettled(requests.map((a) => a.confirm()));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  assert.ok(
    results.some(
      (r) => r.status === 'rejected' && r.reason instanceof ConflictException,
    ),
  );
  assert.equal(
    await prisma.userIdentity.count({
      where: { providerUserId: 'apple|shared' },
    }),
    1,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: {
        userId: { in: owners.map((o) => o.id) },
        action: 'IDENTITY_LINKED',
      },
    }),
    1,
  );
});

test('expired first proof, missing local grant and failed notification write cannot leave a partial link', async () => {
  const owner = await linkingAccount('linkrollback');
  const expired = await linkRequest(owner);
  await expired.verifyBoth('apple|late');
  await prisma.identityChallenge.update({
    where: { id: expired.id },
    data: { verifiedAt: new Date(0) },
  });
  await assert.rejects(expired.confirm(), ForbiddenException);
  const a = await linkRequest(owner);
  await a.verifyBoth('apple|rollback');
  await client.query(
    `ALTER TABLE "Notification" ADD CONSTRAINT fail_notice CHECK ("type" <> 'IDENTITY_LINKED') NOT VALID`,
  );
  try {
    await assert.rejects(a.confirm(), /fail_notice/);
  } finally {
    await client.query(
      'ALTER TABLE "Notification" DROP CONSTRAINT fail_notice',
    );
  }
  assert.equal((await challenges.status(owner.actor, a.id)).status, 'verified');
  assert.deepEqual(
    await prisma.auditLog.findMany({
      where: { userId: owner.id },
      select: { action: true },
    }),
    [{ action: 'IDENTITY_ONBOARDED' }],
  );
  await prisma.userRole.updateMany({
    where: { userId: owner.id },
    data: { deletedAt: new Date() },
  });
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal((await store.listActive(owner.id)).length, 1);
});

test('new login uses only intersecting live grants, cannot import roles or use older sessions', async () => {
  const owner = await linkingAccount('limitedroles');
  const permission = await prisma.permission.findUniqueOrThrow({
    where: { name: 'documents:delete-own' },
  });
  const assignment = await prisma.rolePermission.findFirstOrThrow({
    where: {
      roleId: owner.role.id,
      permissionId: permission.id,
      deletedAt: null,
    },
  });
  const a = await linkRequest(owner);
  const sub = 'apple|limitedroles';
  await a.verifyBoth(sub);
  const linked = await a.confirm();
  const claims = {
    issuer,
    sub,
    roles: ['user', 'system_admin'],
    permissions: ['delete:all', permission.name],
  };
  await assert.rejects(resolver.execute(claims), ForbiddenException);
  await assert.rejects(
    resolver.execute({ ...claims, loginAt: 1 }),
    ForbiddenException,
  );
  const fresh = { ...claims, loginAt: Math.floor(Date.now() / 1000) + 1 };
  await assert.rejects(
    resolver.execute({ ...fresh, roles: ['system_admin'] }),
    ForbiddenException,
  );
  const user = await resolver.execute(fresh);
  assert.ok(user.status === 'active' && user.userId === owner.id);
  assert.deepEqual(user.roles, ['user']);
  assert.deepEqual(user.permissions, [permission.name]);
  await prisma.rolePermission.updateMany({
    where: { roleId: assignment.roleId, permissionId: assignment.permissionId },
    data: { deletedAt: new Date() },
  });
  assert.deepEqual((await resolver.execute(fresh)).permissions, []);
  await assert.rejects(
    start(owner.id, linked.id, 'set_primary'),
    ForbiddenException,
  );
  await assert.rejects(
    start(owner.id, owner.links[0].id, 'unlink', linked.id),
    ForbiddenException,
  );
  const actor = {
    ...owner.actor,
    initiatingSubject: sub,
    sessionHash: 'secondary-session',
  };
  const promotion = await challenges.begin(actor, linked.id, {
    operation: 'set_primary',
  });
  const state = new URL(promotion.response.authorizationUrl).searchParams.get(
    'state',
  )!;
  await withIssuer(promotion.response.authorizationUrl, sub, () =>
    challenges.callback(state, 'one-time-code', promotion.browserSecret),
  );
  await setPrimary.execute(actor, linked.id, promotion.response.id);
  const service = new LocalRoles();
  await assert.rejects(
    new AuthRoleService(prisma, service).compare(
      await roleOperator(),
      owner.id,
    ),
    BadRequestException,
  );
  assert.deepEqual(service.calls, []);
  await prisma.userRole.updateMany({
    where: { userId: owner.id },
    data: { deletedAt: new Date() },
  });
  await assert.rejects(resolver.execute(fresh), ForbiddenException);
});

test('a login removed by this same owner stays revoked even after two valid proofs', async () => {
  const owner = await linkingAccount('reconnect');
  await prisma.userIdentity.create({
    data: {
      issuer,
      userId: owner.id,
      provider: 'apple',
      providerUserId: 'apple|removed-here',
      deletedAt: new Date(),
    },
  });
  const a = await linkRequest(owner);
  await a.verifyBoth('apple|removed-here');
  await assert.rejects(a.confirm(), ConflictException);
  assert.equal((await store.listActive(owner.id)).length, 1);
});

test('changing owners or losing the initiating login during the flow prevents a commit', async () => {
  const owner = await linkingAccount('removed-source');
  const a = await linkRequest(owner);
  await a.verifyBoth('apple|blocked');
  await assert.rejects(
    challenges.confirmLink({ ...owner.actor, userId: 'preflight' }, a.id),
    ForbiddenException,
  );
  await prisma.userIdentity.create({
    data: {
      issuer,
      userId: owner.id,
      provider: 'apple',
      providerUserId: 'apple|replacement',
    },
  });
  await prisma.userIdentity.update({
    where: { id: owner.links[0].id },
    data: { deletedAt: new Date(), isPrimary: false },
  });
  await prisma.userIdentity.update({
    where: {
      issuer_providerUserId: { issuer, providerUserId: 'apple|replacement' },
    },
    data: { isPrimary: true },
  });
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal(
    await prisma.userIdentity.count({
      where: { providerUserId: 'apple|blocked' },
    }),
    0,
  );
});

async function removedLogin(name: string) {
  const owner = await linkingAccount(name, true);
  const target = await prisma.userIdentity.create({
    data: {
      issuer,
      userId: owner.id,
      provider: 'apple',
      providerUserId: 'apple|' + name + '1234',
      deletedAt: new Date(Date.now() - 60000),
      displayName: 'Private',
      email: 'private@example.org',
    },
  });
  const request = () => linkRequest(owner, 'auth0', target.id);
  const read = () =>
    prisma.userIdentity.findUniqueOrThrow({ where: { id: target.id } });
  return { owner, target, request, read };
}

test('only the owner can select a revoked record, with provider and subject fixed by the server', async () => {
  const { owner, target, request } = await removedLogin('revokedlist');
  const other = await linkingAccount('unrelated');
  assert.deepEqual(await challenges.listRevoked(other.actor), []);
  assert.deepEqual(await challenges.listRevoked(owner.actor), [
    {
      id: target.id,
      provider: 'apple',
      hint: '***1234',
      revokedAt: target.deletedAt,
    },
  ]);
  await assert.rejects(
    linkRequest(other, 'apple', target.id),
    NotFoundException,
  );
  await assert.rejects(
    linkRequest(owner, 'apple', owner.links[0].id),
    NotFoundException,
  );
  const a = await request();
  assert.equal(a.first.response.requestedProvider, 'apple');
  assert.ok(!JSON.stringify(a.first.response).includes(target.providerUserId));
  await assert.rejects(
    a.verifyBoth('apple|different1234', {
      email: 'private@example.org',
      email_verified: true,
    }),
    ForbiddenException,
  );
  assert.equal((await challenges.status(owner.actor, a.id)).status, 'failed');
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.ok(!invalidations.includes(target.providerUserId));
});

test('two proofs and original-session restoration consume once and preserve owner, primary, history and grants', async () => {
  const { owner, target, request, read } = await removedLogin('restoreonce');
  const a = await request();
  await assert.rejects(a.confirm(), ForbiddenException);
  await a.verifyOwner();
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal(
    (await challenges.status(owner.actor, a.id)).nextAction,
    'verify_provider',
  );
  await a.callback(await a.providerStart(), target.providerUserId);
  assert.equal(
    (await challenges.status(owner.actor, a.id)).nextAction,
    'confirm',
  );
  await assert.rejects(
    challenges.confirmLink(owner.actor, a.id),
    ForbiddenException,
  );
  await assert.rejects(
    challenges.confirmRelink({ ...owner.actor, sessionHash: 'another' }, a.id),
    ForbiddenException,
  );
  assert.ok(!invalidations.includes(target.providerUserId));
  onRevoke = async () => {
    assert.ok((await read()).deletedAt);
    assert.equal(
      (await challenges.status(owner.actor, a.id)).nextAction,
      undefined,
    );
    await assert.rejects(
      challenges.cancel(owner.actor, a.id),
      NotFoundException,
    );
  };
  try {
    const results = await Promise.allSettled([a.confirm(), a.confirm()]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  } finally {
    onRevoke = undefined;
  }
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal(
    invalidations.filter((s) => s === target.providerUserId).length,
    1,
  );
  const restored = await read();
  assert.equal(restored.userId, owner.id);
  assert.equal(restored.providerUserId, target.providerUserId);
  assert.equal(restored.deletedAt, null);
  assert.equal(restored.isPrimary, false);
  assert.deepEqual(restored.createdAt, target.createdAt);
  assert.ok(restored.restoredAt);
  assert.deepEqual(restored.linkedAt, restored.restoredAt);
  assert.equal(
    (await store.listActive(owner.id)).find((i) => i.isPrimary)?.id,
    owner.links[0].id,
  );
  assert.deepEqual(await challenges.listRevoked(owner.actor), []);
  assert.equal(
    await prisma.auditLog.count({
      where: { action: 'IDENTITY_RELINKED', entityId: target.id },
    }),
    1,
  );
  assert.equal(
    await prisma.notification.count({
      where: { userId: owner.id, type: 'IDENTITY_RELINKED' },
    }),
    1,
  );
  const old = Math.floor(restored.restoredAt.getTime() / 1000);
  const claims = {
    sub: target.providerUserId,
    issuer,
    roles: ['user', 'system_admin'],
    permissions: ['admin'],
  };
  await new Promise((resolve) => setTimeout(resolve, 6050));
  const now = Math.floor(Date.now() / 1000);
  const fresh = {
    ...claims,
    sessionStartedAt: now,
    loginAt: now,
    issuedAt: now,
  };
  for (const key of ['loginAt', 'issuedAt', 'sessionStartedAt']) {
    for (const value of [old - 300, old, old + 5, undefined, now + 60, NaN]) {
      await assert.rejects(
        resolver.execute({ ...fresh, [key]: value }),
        ForbiddenException,
      );
    }
  }
  const principal = await resolver.execute(fresh);
  assert.ok(principal.status === 'active' && principal.userId === owner.id);
  assert.deepEqual(principal.roles, ['user']);
  assert.deepEqual(principal.permissions, []);
  await remove(owner.id, target.id);
  await assert.rejects(resolver.execute(fresh), ForbiddenException);
  const next = await request();
  await next.verifyBoth(target.providerUserId);
  await next.confirm();
  await assert.rejects(resolver.execute(fresh), ForbiddenException);
  assert.equal(
    await prisma.identityLinkNotice.count({
      where: { identityId: target.id, restored: true },
    }),
    2,
  );
  assert.equal(
    await prisma.auditLog.count({
      where: { action: 'IDENTITY_UNLINKED', entityId: target.id },
    }),
    1,
  );
});

test('remote failure burns the reservation and leaves the identity revoked', async () => {
  const { owner, target, request, read } = await removedLogin('remoteerror');
  const a = await request();
  await a.verifyBoth(target.providerUserId);
  onRevoke = () => Promise.reject(new Error('sensitive upstream error'));
  try {
    await assert.rejects(a.confirm(), ServiceUnavailableException);
  } finally {
    onRevoke = undefined;
  }
  assert.equal((await challenges.status(owner.actor, a.id)).status, 'failed');
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal(
    invalidations.filter((s) => s === target.providerUserId).length,
    1,
  );
  assert.ok((await read()).deletedAt);
  assert.equal(
    await prisma.identityLinkNotice.count({ where: { identityId: target.id } }),
    0,
  );
});

for (const change of [
  'suspension',
  'permission',
  'target',
  'source',
  'expiry',
] as const) {
  test(
    'restoration rechecks ' + change + ' after external revocation',
    async () => {
      const { owner, target, request, read } = await removedLogin(
        'during' + change,
      );
      const a = await request();
      await a.verifyBoth(target.providerUserId);
      onRevoke = async () => {
        if (change === 'suspension')
          await prisma.user.update({
            where: { id: owner.id },
            data: { profileStatus: 'suspended' },
          });
        if (change === 'permission')
          await prisma.userRole.updateMany({
            where: { userId: owner.id },
            data: { deletedAt: new Date() },
          });
        if (change === 'target')
          await prisma.userIdentity.update({
            where: { id: target.id },
            data: { deletedAt: new Date() },
          });
        if (change === 'source')
          await prisma.userIdentity.update({
            where: { id: owner.links[0].id },
            data: { providerUserId: 'auth0|changedsource' },
          });
        if (change === 'expiry')
          await prisma.identityChallenge.update({
            where: { id: a.id },
            data: { verifiedAt: new Date(Date.now() - 301000) },
          });
      };
      try {
        await assert.rejects(
          a.confirm(),
          change === 'target' ? ConflictException : ForbiddenException,
        );
      } finally {
        onRevoke = undefined;
      }
      assert.ok((await read()).deletedAt);
      assert.equal(
        (await challenges.status(owner.actor, a.id)).status,
        'failed',
      );
      assert.equal(
        await prisma.auditLog.count({
          where: { entityId: target.id, action: 'IDENTITY_RELINKED' },
        }),
        0,
      );
    },
  );
}

test('a legacy reservation on another account prevents even the external logout', async () => {
  const { target, request, read } = await removedLogin('legacyrestoration');
  const other = await linkingAccount('legacyother');
  const a = await request();
  await a.verifyBoth(target.providerUserId);
  await prisma.legacyIdentityReservation.create({
    data: { issuer, userId: other.id, subject: target.providerUserId },
  });
  await assert.rejects(a.confirm(), ConflictException);
  assert.ok(!invalidations.includes(target.providerUserId));
  assert.ok((await read()).deletedAt);
});

test('stale provider verification prevents a remote request and delivery failure rolls back local restoration', async () => {
  const { owner, target, request, read } = await removedLogin('relinkrollback');
  const expired = await request();
  await expired.verifyBoth(target.providerUserId);
  await prisma.identityChallenge.update({
    where: { id: expired.id },
    data: { candidateVerifiedAt: new Date(0) },
  });
  await assert.rejects(expired.confirm(), ForbiddenException);
  assert.ok(!invalidations.includes(target.providerUserId));
  await challenges.cancel(owner.actor, expired.id);
  const a = await request();
  await a.verifyBoth(target.providerUserId);
  await client.query(
    `ALTER TABLE "IdentityLinkNotice" ADD CONSTRAINT fail_relink_notice CHECK ("restored" = false) NOT VALID`,
  );
  try {
    await assert.rejects(a.confirm(), /fail_relink_notice/);
  } finally {
    await client.query(
      'ALTER TABLE "IdentityLinkNotice" DROP CONSTRAINT fail_relink_notice',
    );
  }
  assert.ok((await read()).deletedAt);
  assert.equal((await challenges.status(owner.actor, a.id)).status, 'failed');
  assert.equal(
    await prisma.auditLog.count({
      where: { entityId: target.id, action: 'IDENTITY_RELINKED' },
    }),
    0,
  );
  assert.equal(
    await prisma.notification.count({
      where: { userId: owner.id, type: 'IDENTITY_RELINKED' },
    }),
    0,
  );
  await assert.rejects(a.confirm(), ForbiddenException);
  assert.equal(
    invalidations.filter((s) => s === target.providerUserId).length,
    1,
  );
});

test('legacy owner reservations and reviewed boundaries are enforced even on direct inserts and updates', async () => {
  const { id } = await account('nooverwrite', 1);
  await assert.rejects(
    prisma.userIdentity.create({
      data: {
        issuer,
        userId: id,
        provider: 'apple',
        providerUserId: 'apple|dormant',
      },
    }),
    /Conflicting historical/,
  );
  await assert.rejects(
    prisma.userIdentity.update({
      where: { id: 'p3' },
      data: { deletedAt: null },
    }),
    /reviewed_session/,
  );
  for (const auth0Id of [
    'unknown|value',
    'auth0|',
    'apple|bad subject',
    'not-a-subject',
  ]) {
    await assert.rejects(
      sync.execute({ ...signup('badprovider'), auth0Id }),
      ForbiddenException,
    );
  }
  const [login] = await store.listActive(id);
  assert.equal(
    (await client.query('SELECT "auth0Id" FROM "User" WHERE id=$1', [id]))
      .rows[0].auth0Id,
    null,
  );
  assert.equal(
    (await new PrismaUserRepository(prisma).findById(id))?.primarySubject,
    login.providerUserId,
  );
});

test('review refuses open challenges, requires a verified survivor and keeps the frozen mirror unchanged', async () => {
  const actor = {
    userId: 'preflight',
    issuer,
    initiatingSubject: 'auth0|preflight',
    sessionHash: 'session',
  };
  const opened = await challenges.begin(actor, 'p1', {
    operation: 'set_primary',
  });
  const decision = {
    ...(await caseFor('preflight')),
    action: 'allow-relink' as const,
    identityId: 'p2',
    verifiedSubject: 'apple|preflight',
  };
  await client.query("SET TIME ZONE 'Asia/Tokyo'");
  try {
    await assert.rejects(
      review(client, issuer, decision, true),
      /open identity/,
    );
  } finally {
    await client.query('RESET TIME ZONE');
  }
  await challenges.cancel(actor, opened.response.id);
  await review(client, issuer, decision, true);
  assert.ok(
    (await prisma.userIdentity.findUniqueOrThrow({ where: { id: 'p2' } }))
      .deletedAt,
  );
  const a = await challenges.begin(actor, 'p2', { operation: 'relink' });
  await challenges.cancel(actor, a.response.id);
  const third = await prisma.userIdentity.create({
    data: {
      issuer,
      userId: 'preflight',
      provider: 'apple',
      providerUserId: 'apple|trusted',
      reviewState: 'historical',
    },
  });
  const hold = {
    ...(await caseFor('preflight')),
    action: 'hold' as const,
    identityId: 'p1',
    replacementId: third.id,
  };
  await assert.rejects(review(client, issuer, hold, true), /survivor/);
  await review(
    client,
    issuer,
    {
      ...(await caseFor('preflight')),
      action: 'approve',
      identityId: third.id,
      verifiedSubject: 'apple|trusted',
    },
    true,
  );
  await review(
    client,
    issuer,
    { ...hold, ...(await caseFor('preflight')) },
    true,
  );
  assert.equal(
    (await new PrismaUserRepository(prisma).findById('preflight'))
      ?.primarySubject,
    'apple|trusted',
  );
  const row = await client.query(
    `SELECT "auth0Id" FROM "User" WHERE id='preflight'`,
  );
  assert.equal(row.rows[0].auth0Id, 'auth0|preflight');
  assert.equal(
    (await prisma.userIdentity.findUniqueOrThrow({ where: { id: 'p1' } }))
      .reviewState,
    'held',
  );
  await assert.rejects(
    challenges.begin({ ...actor, initiatingSubject: 'apple|trusted' }, 'p1', {
      operation: 'relink',
    }),
    NotFoundException,
  );
});

test('quarantining a previously removed association preserves the original revocation time', async () => {
  const { id } = await linkingAccount('keptremoved');
  const removed = new Date(Date.now() - 1200000);
  const old = await prisma.userIdentity.create({
    data: {
      issuer,
      userId: id,
      provider: 'apple',
      providerUserId: 'apple|old-removed',
      deletedAt: removed,
      reviewState: 'historical',
    },
  });
  const decision = {
    ...(await caseFor(id)),
    action: 'hold' as const,
    identityId: old.id,
  };
  await review(client, issuer, decision, true);
  const held = await prisma.userIdentity.findUniqueOrThrow({
    where: { id: old.id },
  });
  assert.equal(held.reviewState, 'held');
  assert.deepEqual(held.deletedAt, removed);
  assert.equal((await store.listActive(id)).length, 1);
});

test('AUTH-03 updates all nine supported fields without changing another user or their logins', async () => {
  const { id } = await account('profileowner');
  const other = await account('profileother');
  const profile = new UpdateUserProfileUseCase(
    new PrismaUserRepository(prisma),
  );
  const read = (userId: string) =>
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      include: { identities: { orderBy: { id: 'asc' } } },
    });
  const original = await read(id);
  const untouched = await read(other.id);
  const changes = {
    fullName: 'Profile Owner',
    gender: 'female',
    city: 'Riyadh',
    biography: 'An example biography',
    profession: 'Lawyer',
    photo: 'https://example.org/profile.jpg',
    ageGroup: '25-34',
    nationality: 'Saudi',
    employmentSector: 'private',
  };
  // Even an untyped internal caller cannot supply a different owner or protected columns.
  const extra = {
    ...changes,
    userId: other.id,
    email: 'other@example.org',
    walletBalance: 1000,
    emailVerified: true,
    profileStatus: 'suspended',
  };
  const result = await profile.execute(id, extra);
  assert.equal(result.id, id);
  const updated = await read(id);
  assert.deepEqual(updated, {
    ...original,
    ...changes,
    updatedAt: updated.updatedAt,
  });
  assert.deepEqual(await read(other.id), untouched);
});

test('AUTH-03 missing and soft-deleted targets stay untouched', async () => {
  const { id } = await account('deletedprofile');
  const profile = new UpdateUserProfileUseCase(
    new PrismaUserRepository(prisma),
  );
  const removed = await prisma.user.update({
    where: { id },
    data: { deletedAt: new Date() },
  });
  for (const target of [id, 'missing-profile']) {
    await assert.rejects(
      profile.execute(target, { fullName: 'Never applied' }),
      NotFoundException,
    );
  }
  assert.deepEqual(
    await prisma.user.findUniqueOrThrow({ where: { id } }),
    removed,
  );
});

test('AUTH-03 preserves a concurrent debit, status change, verification and unrelated profile edits', async () => {
  const { id } = await account('concurrentprofile');
  const profile = new UpdateUserProfileUseCase(
    new PrismaUserRepository(prisma),
  );
  await assert.rejects(
    prisma.user.update({ where: { id }, data: { walletBalance: 1000 } }),
    /Legacy balance is read-only/,
  );
  const wallet = await prisma.walletAccount.create({
    data: { currency: 'EGP', userId: id },
  });
  const entry = (type: 'wallet_topup' | 'service_payment', amount: number) =>
    prisma.transactionLog.create({
      data: {
        userId: id,
        type,
        amount,
        currency: 'EGP',
        status: 'paid',
        metadata: { funding: 'wallet' },
      },
    });
  const credit = await entry('wallet_topup', 1000);
  const debit = await entry('service_payment', 200);
  await prisma.walletEntry.create({
    data: { accountId: wallet.id, ledgerId: credit.id, deltaMinor: 100000n },
  });
  await client.query('BEGIN');
  try {
    await client.query(
      'INSERT INTO "WalletEntry" ("accountId","ledgerId","deltaMinor") VALUES ($1,$2,-20000)',
      [wallet.id, debit.id],
    );
    await client.query(
      `UPDATE "User" SET
      "pointsBalance" = 9, "loyaltyTier" = 'gold', "subscriptionTier" = 'paid',
      "emailVerified" = true, "mobileVerified" = true, "profileStatus" = 'suspended',
      "city" = 'Riyadh' WHERE id = $1`,
      [id],
    );
    const write = profile.execute(id, { fullName: 'Edited' });
    // Observe contention instead of relying on timing or a fixed order of promises.
    try {
      const deadline = Date.now() + 5000;
      while (true) {
        const { rows } = await client.query(`SELECT EXISTS (
          SELECT 1 FROM pg_stat_activity
          WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))
        ) AS blocked`);
        if (rows[0].blocked) break;
        assert.ok(
          Date.now() < deadline,
          'Profile write never waited on the account row',
        );
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    } finally {
      await client.query('COMMIT');
      await write;
    }
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
  const row = await prisma.user.findUniqueOrThrow({ where: { id } });
  assert.equal(row.fullName, 'Edited');
  assert.equal(row.city, 'Riyadh');
  assert.equal(row.walletBalance, 0);
  assert.equal(
    (await prisma.walletAccount.findUniqueOrThrow({ where: { id: wallet.id } }))
      .balanceMinor,
    80000n,
  );
  assert.equal(row.pointsBalance, 9);
  assert.equal(row.loyaltyTier, 'gold');
  assert.equal(row.subscriptionTier, 'paid');
  assert.equal(row.emailVerified, true);
  assert.equal(row.mobileVerified, true);
  assert.equal(row.profileStatus, 'suspended');
});

function membershipActor(
  userId: string,
  roles = ['user'],
  permissions: string[] = [],
) {
  return { userId, roles, permissions, status: 'active' as const };
}

test('AUTH-04 limits membership creation, reads, changes, usage and cancellation to the authorized scope', async () => {
  const store = new PrismaMembershipUnitOfWork(prisma);
  const policy = new MembershipAccessPolicy(store, simulatedEvidence);
  const owner = membershipActor((await account('membershipowner')).id);
  const stranger = membershipActor(
    (await account('membershipother')).id,
    ['user'],
    ['read:memberships', 'update:memberships'],
  );
  const admin = membershipActor((await account('membershipadmin')).id, [
    'system_admin',
  ]);
  const tier = await prisma.membershipTier.create({
    data: { name: 'Scope', price: 100 },
  });
  const next = await prisma.membershipTier.create({
    data: { name: 'Second', price: 200 },
  });
  const create = new CreateMembershipUseCase(store, simulatedEvidence);
  await assert.rejects(
    create.execute(stranger, { userId: owner.userId, tierId: tier.id }),
    ForbiddenException,
  );
  const membership = await create.execute(owner, { tierId: tier.id });
  const id = membership.id;
  const edit = new ToggleAutoRenewUseCase(policy);
  const cancel = new CancelMembershipUseCase(policy);
  const change = new ChangeMembershipTierUseCase(policy);
  const history = new GetMembershipChangeHistoryUseCase(policy);
  const usage = new GetServiceUsageSummaryUseCase(policy);
  const record = new RecordServiceUsageUseCase(policy);
  const data = () =>
    Promise.all([
      prisma.membership.findUniqueOrThrow({ where: { id } }),
      prisma.membershipChangeLog.count({ where: { membershipId: id } }),
      prisma.serviceUsage.count({ where: { membershipId: id } }),
      prisma.auditLog.count({ where: { entityId: id } }),
    ]);
  const before = await data();
  await assert.rejects(cancel.execute(stranger, id), NotFoundException);
  await assert.rejects(cancel.execute(owner, 'missing'), NotFoundException);
  await assert.rejects(cancel.execute(admin, id), ForbiddenException);
  await assert.rejects(
    edit.execute({ ...owner, userId: '' }, id, false),
    ForbiddenException,
  );
  await assert.rejects(
    change.execute(stranger, { membershipId: id, newTierId: next.id }),
    NotFoundException,
  );
  await assert.rejects(history.execute(stranger, id), NotFoundException);
  await assert.rejects(usage.execute(stranger, id), NotFoundException);
  await assert.rejects(
    record.execute(
      { ...admin, permissions: ['create:service-usage'] },
      { membershipId: id, serviceId: 'fixture', consultationId: 'unrelated' },
    ),
    NotFoundException,
  );
  assert.deepEqual(await data(), before);
  assert.equal((await edit.execute(owner, id, false)).autoRenew, false);
  await change.execute(owner, { membershipId: id, newTierId: next.id });
  assert.equal((await history.execute(owner, id)).length, 1);
  assert.deepEqual(await usage.execute(owner, id), []);
  assert.equal((await data())[0].tierId, next.id);
  const staff = { ...admin, permissions: ['update:memberships'] };
  assert.equal((await cancel.execute(staff, id)).isActive, false);
  assert.equal(
    await prisma.auditLog.count({
      where: { userId: admin.userId, entityId: id },
    }),
    1,
  );
});

test('AUTH-04 binds payment initiation to the owned invoice and gates quota consumption and payment completion', async () => {
  const store = new PrismaMembershipUnitOfWork(prisma);
  const policy = new MembershipAccessPolicy(store, simulatedEvidence);
  const owner = membershipActor((await account('quotaowner')).id);
  const other = membershipActor((await account('quotaother')).id);
  const operator = membershipActor(
    (await account('quotaoperator')).id,
    ['platform'],
    ['update:quotas'],
  );
  const tier = await prisma.membershipTier.create({
    data: { name: 'Quota', price: 83 },
  });
  const create = new CreateMembershipUseCase(store, simulatedEvidence);
  const { id } = await create.execute(owner, { tierId: tier.id });
  const second = await create.execute(other, { tierId: tier.id });
  const resource = QuotaResource.CONSULTATIONS;
  const check = new CheckQuotaUseCase(policy);
  const consume = new ConsumeQuotaUseCase(policy);
  await assert.rejects(check.execute(other, id, resource), NotFoundException);
  await assert.rejects(
    consume.execute(owner, id, resource, 1),
    ForbiddenException,
  );
  assert.equal((await check.execute(owner, id, resource)).used, 0);
  await consume.execute(operator, id, resource, 1);
  assert.equal((await check.execute(owner, id, resource)).used, 1);
  const invoice = await prisma.membershipInvoice.create({
    data: {
      membershipId: id,
      invoiceNumber: 'scope-only',
      currency: 'SAR',
      amount: 83,
      dueDate: new Date(),
    },
  });
  const start = new CreatePaymentUseCase(policy);
  const complete = new CompletePaymentUseCase(store, simulatedEvidence);
  const dto = {
    invoiceId: invoice.id,
    amount: 83,
    currency: 'SAR',
    provider: 'stripe' as const,
  };
  await assert.rejects(start.execute(other, id, dto), NotFoundException);
  await assert.rejects(start.execute(other, second.id, dto), NotFoundException);
  await assert.rejects(
    start.execute(owner, id, { ...dto, amount: 3 }),
    BadRequestException,
  );
  assert.equal(
    await prisma.membershipPayment.count({ where: { invoiceId: invoice.id } }),
    0,
  );
  const pending = await start.execute(owner, id, dto);
  assert.equal(pending.status, 'pending');
  await assert.rejects(
    complete.execute(owner, pending.id, 'test'),
    ForbiddenException,
  );
  await assert.rejects(
    complete.execute(operator, pending.id, 'test'),
    ForbiddenException,
  );
  assert.equal(
    (
      await prisma.membershipPayment.findUniqueOrThrow({
        where: { id: pending.id },
      })
    ).status,
    'pending',
  );
  const paid = await complete.execute(
    { ...operator, permissions: ['complete:membership-payments'] },
    pending.id,
    'fixture-only',
  );
  assert.equal(paid.status, 'completed');
});

test('AUTH-04 rejects stale ownership and rolls back a failed scoped write', async () => {
  const store = new PrismaMembershipUnitOfWork(prisma);
  const policy = new MembershipAccessPolicy(store, simulatedEvidence);
  const actor = membershipActor((await account('formerowner')).id);
  const next = membershipActor((await account('newowner')).id);
  const tier = await prisma.membershipTier.create({
    data: { name: 'Transferred', price: 99 },
  });
  const { id } = await new CreateMembershipUseCase(
    store,
    simulatedEvidence,
  ).execute(actor, {
    tierId: tier.id,
  });
  const probe = new Error('intentional rollback');
  await assert.rejects(
    policy.run(actor, id, 'cancel', async (tx) => {
      await tx.memberships.cancel(id);
      throw probe;
    }),
    (e) => e === probe,
  );
  assert.equal(
    (await prisma.membership.findUniqueOrThrow({ where: { id } })).isActive,
    true,
  );
  await prisma.membership.update({
    where: { id },
    data: { userId: next.userId },
  });
  const cancel = new CancelMembershipUseCase(policy);
  await assert.rejects(cancel.execute(actor, id), NotFoundException);
  assert.equal((await cancel.execute(next, id)).isActive, false);
});
test('AUTH-04 a concurrent owner change cannot authorize a stale cancellation', async () => {
  const policy = new MembershipAccessPolicy(
    new PrismaMembershipUnitOfWork(prisma),
  );
  const former = membershipActor((await account('transfersource')).id);
  const current = membershipActor((await account('transfertarget')).id);
  const tier = await prisma.membershipTier.create({
    data: { name: 'Owner race', price: 10 },
  });
  const { id } = await prisma.membership.create({
    data: { userId: former.userId, tierId: tier.id },
  });
  await client.query('BEGIN');
  let pending: Promise<unknown> | undefined;
  try {
    await client.query('UPDATE "Membership" SET "userId"=$1 WHERE id=$2', [
      current.userId,
      id,
    ]);
    pending = new CancelMembershipUseCase(policy)
      .execute(former, id)
      .catch((error: unknown) => error);
    const deadline = Date.now() + 5000;
    while (true) {
      const { rows } = await client.query(
        'SELECT EXISTS (SELECT 1 FROM pg_stat_activity WHERE pg_backend_pid()=ANY(pg_blocking_pids(pid))) AS blocked',
      );
      if (rows[0].blocked) break;
      assert.ok(
        Date.now() < deadline,
        'Cancellation should wait on the ownership lock',
      );
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    await pending;
    throw error;
  }
  const outcome = await pending;
  if (
    !(
      outcome instanceof ConflictException ||
      outcome instanceof NotFoundException
    )
  )
    throw outcome;
  const saved = await prisma.membership.findUniqueOrThrow({ where: { id } });
  assert.equal(saved.userId, current.userId);
  assert.equal(saved.isActive, true);
  assert.equal(await prisma.auditLog.count({ where: { entityId: id } }), 0);
});
