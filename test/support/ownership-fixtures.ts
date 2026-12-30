import { authIssuer } from '../../src/config/auth0';
import { applyCatalog } from '../../prisma/authorization-catalog';
import { additions } from '../../prisma/reconcile-access';
import { accessGrants } from '../../prisma/access-permissions';
import { randomUUID } from 'node:crypto';
import { Prisma, PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Client } from 'pg';
import { join } from 'node:path';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { temporaryPostgres } from './temporary-postgres';
import { permissions, roles, rolePermissions } from '../../prisma/seed';
import type { Harness } from './authenticated-test-app';

async function seed(db: PrismaClient) {
  await db.role.createMany({ data: roles });
  await db.permission.createMany({ data: permissions });
  const catalog = await db.permission.findMany();
  for (const role of await db.role.findMany()) {
    await db.rolePermission.createMany({
      data: (rolePermissions[role.name] ?? []).map((name) => ({
        roleId: role.id,
        permissionId: catalog.find((p) => p.name === name)!.id,
      })),
    });
  }
}
export async function fingerprint(
  db: Prisma.TransactionClient,
  beforeMigration = false,
  beforeDelivery = false,
  beforeHistory = false,
  beforeFinance = false,
  beforeEntitlements = false,
  beforeRefunds = false,
  beforeMethods = false,
  beforeExact = false,
  beforeSessions = false,
) {
  const tables = Prisma.dmmf.datamodel.models.map((m) => m.dbName ?? m.name);
  const queries = tables
    .filter(
      (t) =>
        !beforeSessions ||
        ![
          'LoginTransaction',
          'SessionEpoch',
          'SessionCredential',
          'ApplicationSession',
          'SessionEvent',
        ].includes(t),
    )
    .filter(
      (t) => !beforeExact || !['WalletAccount', 'WalletEntry'].includes(t),
    )
    .filter((t) => !beforeMethods || !/^PaymentMethod.+/.test(t))
    .filter((t) => !beforeRefunds || t !== 'RefundEvent')
    .filter(
      (t) =>
        !beforeEntitlements ||
        ![
          'MembershipPurchase',
          'MembershipEntitlement',
          'MembershipPeriod',
          'MembershipQuotaWindow',
          'MembershipEntitlementEvent',
          'MembershipEventDelivery',
        ].includes(t),
    )
    .filter(
      (t) =>
        !beforeFinance ||
        ![
          'PaymentIntent',
          'PaymentAttempt',
          'PaymentSettlement',
          'PaymentReconciliation',
          'PaymentProviderEvent',
          'PaymentOutbox',
        ].includes(t),
    )
    .filter(
      (t) =>
        !beforeHistory ||
        ![
          'DocumentEvent',
          'DocumentReview',
          'DocumentVersion',
          'DocumentStorageOperation',
        ].includes(t),
    )
    .filter((t) => !beforeDelivery || t !== 'DocumentDownloadGrant')
    .filter(
      (t) =>
        !beforeMigration ||
        !['ProviderCredential', 'ProviderCaseOutcome'].includes(t),
    )
    .map((name) => {
      assert.match(name, /^[a-zA-Z_0-9]+$/);
      return `SELECT '${name}' AS name, count(*)::int AS rows,md5(string_agg(md5(to_jsonb(t)::text),',' ORDER BY md5(to_jsonb(t)::text))) AS digest FROM "${name}" t`;
    });
  return db.$queryRawUnsafe<
    { name: string; rows: number; digest: string | null }[]
  >(queries.join(' UNION ALL ') + ' ORDER BY name');
}
export async function database(
  local: boolean,
  run: (db: PrismaClient) => Promise<void>,
  prepareDisposable?: (client: Client) => Promise<void>,
) {
  if (!local) {
    const cluster = await temporaryPostgres();
    try {
      const client = new Client(cluster.config);
      await client.connect();
      try {
        const root = join(__dirname, '../../prisma/migrations');
        for (const name of readdirSync(root)
          .filter((n) => /^\d/.test(n))
          .sort()) {
          const sql = readFileSync(join(root, name, 'migration.sql'), 'utf8');
          if (name.endsWith('_document_history'))
            await rehearseHistory(client, sql);
          if (name.endsWith('_fin04_methods'))
            await rehearseMethods(client, sql);
          if (name.endsWith('_fin05_exact')) {
            await client.query('BEGIN');
            try {
              await client.query(
                `INSERT INTO "MembershipTier"(name,price,currency,"updatedAt") VALUES ('exact-old',19.99,'SAR',now()),('ambiguous-old',1.005,'EGP',now())`,
              );
              await client.query(sql);
              const reconciliation = await client.query(
                readFileSync(join(root, '../fin05-reconcile.sql'), 'utf8'),
              );
              assert.equal(
                reconciliation.rows.find(
                  (r: { finding: string }) => r.finding === 'unconverted',
                ).affected,
                '1',
              );
              const result = await client.query(
                `SELECT currency,"priceMinor" FROM "MembershipTier" WHERE name IN ('exact-old','ambiguous-old') ORDER BY name`,
              );
              assert.deepEqual(result.rows, [
                { currency: 'EGP', priceMinor: null },
                { currency: 'SAR', priceMinor: '1999' },
              ]);
            } finally {
              await client.query('ROLLBACK');
            }
          }
          await client.query(sql);
        }
        await prepareDisposable?.(client);
      } finally {
        await client.end();
      }
      const db = new PrismaClient({ adapter: new PrismaPg(cluster.config) });
      try {
        await seed(db);
        await run(db);
      } finally {
        await db.$disconnect();
      }
    } finally {
      cluster.close();
    }
    return;
  }
  const url = new URL(process.env.DATABASE_URL!);
  assert.equal(url.protocol, 'postgresql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.port, '5432');
  assert.equal(url.pathname, '/exoln_lex_local');
  assert.ok([...url.searchParams.keys()].every((k) => k === 'schema'));
  assert.equal(url.searchParams.get('schema') ?? 'public', 'public');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
  try {
    assert.equal(
      await db.user.count(),
      0,
      'Requires the empty local project database',
    );
    const sequence = () =>
      db.$queryRawUnsafe(
        'SELECT last_value::text,is_called FROM "MembershipTier_id_seq"',
      );
    const original = await sequence();
    const pending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"ProviderCredential"') IS NOT NULL AS ready`
    )[0].ready;
    const deliveryPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"DocumentDownloadGrant"') IS NOT NULL AS ready`
    )[0].ready;
    const historyPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"DocumentVersion"') IS NOT NULL AS ready`
    )[0].ready;
    const financePending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"PaymentIntent"') IS NOT NULL AS ready`
    )[0].ready;
    const entitlementsPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"MembershipPurchase"') IS NOT NULL AS ready`
    )[0].ready;
    const refundPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"RefundEvent"') IS NOT NULL AS ready`
    )[0].ready;
    const methodsPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"PaymentMethodEvent"') IS NOT NULL AS ready`
    )[0].ready;
    const exactPending = !(
      await db.$queryRawUnsafe<{ ready: boolean }[]>(
        'SELECT to_regclass(\'"WalletAccount"\') IS NOT NULL AS ready',
      )
    )[0].ready;
    const sessionsPending = !(
      await db.$queryRaw<
        { ready: boolean }[]
      >`SELECT to_regclass('"ApplicationSession"') IS NOT NULL AS ready`
    )[0].ready;
    const before = await fingerprint(
      db,
      pending,
      deliveryPending,
      historyPending,
      financePending,
      entitlementsPending,
      refundPending,
      methodsPending,
      exactPending,
      sessionsPending,
    );
    const rollback = new Error('roll back ownership fixtures');
    await assert.rejects(
      db.$transaction(
        async (tx) => {
          // RESTART is transactional and prevents nextval() from consuming local tier IDs.
          await tx.$executeRawUnsafe("SET LOCAL lock_timeout = '3s'");
          await tx.$executeRawUnsafe(
            'ALTER SEQUENCE "MembershipTier_id_seq" RESTART WITH 1500000000',
          );
          // Only serial HTTP scenarios run here. Concurrent tests use separate real transactions in the disposable cluster.
          if (pending) {
            const migration = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261228070000_provider_access/migration.sql',
              ),
              'utf8',
            );
            for (const sql of migration
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(sql);
          }
          const lifecycle = await tx.$queryRaw<
            { ready: boolean }[]
          >`SELECT EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='ServiceRequest' AND column_name='documentManagerId') AS ready`;
          if (!lifecycle[0].ready) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261228080000_document_lifecycle/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          if (deliveryPending) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261228090000_document_delivery/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(';')
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          if (historyPending) {
            const migration = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261228100000_document_history/migration.sql',
              ),
              'utf8',
            );
            for (const statement of migration
              .split(/;(?=(?:[^$]*\$doc\$[^$]*\$doc\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          if (financePending) await rehearsePayments(tx);
          if (entitlementsPending) {
            const migration = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261229100000_fin02_entitlements/migration.sql',
              ),
              'utf8',
            );
            for (const sql of migration
              .split(/;(?=(?:[^$]*\$fin\$[^$]*\$fin\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(sql);
          }
          if (refundPending) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261230090000_fin03_refunds/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(/;(?=(?:[^$]*\$fin\$[^$]*\$fin\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          if (methodsPending) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261230100000_fin04_methods/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(/;(?=(?:[^$]*\$fin\$[^$]*\$fin\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          if (exactPending) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261230110000_fin05_exact/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(/;(?=(?:[^$]*\$fin\$[^$]*\$fin\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter(Boolean))
              await tx.$executeRawUnsafe(statement);
          }
          const issuerColumn = await tx.$queryRaw<
            { ready: boolean }[]
          >`SELECT EXISTS(SELECT FROM information_schema.columns WHERE table_schema='public' AND table_name='UserIdentity' AND column_name='issuer') AS ready`;
          if (!issuerColumn[0].ready) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261230120000_identity_issuer/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(/;(?=(?:[^$]*\$\$[^$]*\$\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter((s) => s && s !== 'BEGIN' && s !== 'COMMIT')) {
              await tx.$executeRawUnsafe(statement);
            }
          }
          if (sessionsPending) {
            const sql = readFileSync(
              join(
                __dirname,
                '../../prisma/migrations/20261230130000_application_sessions/migration.sql',
              ),
              'utf8',
            );
            for (const statement of sql
              .split(/;(?=(?:[^$]*\$\$[^$]*\$\$)*[^$]*$)/)
              .map((s) => s.trim())
              .filter((s) => s && s !== 'BEGIN' && s !== 'COMMIT')) {
              await tx.$executeRawUnsafe(statement);
            }
          }
          await applyCatalog(tx, true);
          const scoped = new Proxy(tx, {
            get(target, key) {
              if (key === '$transaction')
                return async (
                  work:
                    | ((db: Prisma.TransactionClient) => Promise<unknown>)
                    | Prisma.PrismaPromise<unknown>[],
                ) => {
                  await tx.$executeRawUnsafe('SAVEPOINT ownership_command');
                  try {
                    // Both Prisma transaction forms run on the same rollback-only client.
                    const value = Array.isArray(work)
                      ? await Promise.all(work)
                      : await work(tx);
                    await tx.$executeRawUnsafe(
                      'RELEASE SAVEPOINT ownership_command',
                    );
                    return value;
                  } catch (error) {
                    await tx.$executeRawUnsafe(
                      'ROLLBACK TO SAVEPOINT ownership_command',
                    );
                    throw error;
                  }
                };
              if (key === 'onModuleInit' || key === 'onModuleDestroy')
                return undefined;
              return Reflect.get(target, key);
            },
          });
          await run(scoped as PrismaClient);
          throw rollback;
        },
        { timeout: 180000, isolationLevel: 'Serializable' },
      ),
      (err) => {
        if (err !== rollback) throw err;
        return true;
      },
    );
    assert.deepEqual(
      await fingerprint(
        db,
        pending,
        deliveryPending,
        historyPending,
        financePending,
        entitlementsPending,
        refundPending,
        methodsPending,
        exactPending,
        sessionsPending,
      ),
      before,
    );
    assert.deepEqual(await sequence(), original);
    console.log('Local rollback verified across', before.length, 'tables');
  } finally {
    await db.$disconnect();
  }
}
export const missingMembershipGrants = [
  'complete:membership-payments',
  'create:tier-services',
  'update:tier-services',
  'delete:tier-services',
  'create:service-usage',
  'update:service-usage',
  'read:statistics',
];
export async function actors(db: PrismaClient, { sign }: Harness) {
  const catalog = await db.role.findMany({
    where: { deletedAt: null },
    include: {
      permissions: {
        where: { deletedAt: null, permission: { deletedAt: null } },
        include: { permission: true },
      },
    },
  });
  const expected = Object.entries(rolePermissions).flatMap(([role, names]) =>
    names.map((name) => role + '/' + name),
  );
  const actual = catalog.flatMap((role) =>
    role.permissions.map((p) => role.name + '/' + p.permission.name),
  );
  const missing = expected.filter((k) => !actual.includes(k));
  const extra = actual.filter((k) => !expected.includes(k));
  const known = additions;
  console.log(
    'Catalog differences before fixtures',
    missing.length,
    extra.length,
  );
  assert.deepEqual(extra, []);
  assert.deepEqual(
    missing.filter(
      (k) => !process.argv.includes('--local-rollback') || !known.includes(k),
    ),
    [],
  );
  const ids: Record<string, string> = {},
    tokens: Record<string, string> = {},
    subjects: Record<string, string> = {};
  const roleId = (name: string) => catalog.find((r) => r.name === name)!.id;
  const profiles: Record<string, string[]> = {
    owner: ['subscriber', 'client'],
    other: ['subscriber', 'client'],
    staff: ['system_admin'],
    financeReader: ['finance_admin'],
    complianceReader: ['compliance_officer'],
    documentReviewer: ['verifier'],
    processor: ['system_admin'],
    platform: ['platform'],
    admin: ['admin'],
    documentAdmin: ['admin'],
    operator: ['system'],
    partner: ['partner'],
    provider: ['provider'],
    second: ['provider'],
    orgManager: ['provider_admin', 'provider'],
    orgLawyer: ['lawyer'],
    orgApplicant: ['provider'],
    orgReviewer: ['platform_admin'],
    agent: ['support_agent'],
    nextAgent: ['support_agent'],
    unassignedAgent: ['support_agent'],
    unassigned: ['provider'],
    dual: ['provider', 'subscriber'],
    // All guard roles are present so a 403 isolates missing token permissions.
    noGrants: catalog.map((r) => r.name).filter((name) => name !== 'user'),
    legacyNoRole: [],
    legacy: ['admin'],
    suspended: [],
    pending: [],
    revoked: [],
    legacyStaff: ['system_admin'],
    legacyContract: ['system_admin'],
  };
  for (const [name, extra] of Object.entries(profiles)) {
    const names = name === 'operator' ? extra : ['user', ...extra],
      id = randomUUID(),
      sub = name === 'operator' ? 'worker@clients' : 'auth0|' + id;
    ids[name] = id;
    subjects[name] = sub;
    await db.user.create({
      data: {
        id,
        email: id + '@example.test',
        username: id,
        profileStatus:
          name === 'suspended'
            ? 'suspended'
            : name === 'pending'
              ? 'pending'
              : 'active',
        roles: { create: names.map((n) => ({ roleId: roleId(n) })) },
        identities: {
          create: {
            provider: 'auth0',
            issuer: authIssuer(),
            providerUserId: sub,
            isPrimary: name !== 'revoked',
            linkedAt:
              name === 'operator' || name.startsWith('legacy')
                ? null
                : new Date(Date.now() - 60000),
            deletedAt: name === 'revoked' ? new Date() : null,
          },
        },
      },
    });
    const claims = catalog
      .filter((r) => names.includes(r.name))
      .flatMap((r) => r.permissions.map((p) => p.permission.name));
    for (const role of names) claims.push(...(accessGrants[role] ?? []));
    if (name === 'staff' || name === 'legacyStaff')
      claims.push(...missingMembershipGrants);
    tokens[name] = sign(sub, names, [...new Set(claims)]);
  }
  tokens.general = sign(
    subjects.staff,
    ['user', 'system_admin'],
    [
      'read:reports',
      'read:dashboard',
      'read:analytics',
      'create:reports',
      'delete:reports',
      'update:refunds',
      'update:invoices',
      'update:transactions',
    ],
  );
  tokens.unlinked = sign('auth0|unlinked', ['user'], []);
  tokens.noGrants = sign(
    subjects.noGrants,
    catalog.map((r) => r.name),
    [],
  );
  tokens.expired = sign(subjects.owner, ['user'], [], {
    iat: Math.floor(Date.now() / 1000) - 7200,
  });
  tokens.invalidSignature = tokens.owner.replace(
    /\.([a-zA-Z0-9_-])([a-zA-Z0-9_-]+)$/,
    (_, first: string, rest: string) =>
      '.' + (first === 'A' ? 'B' : 'A') + rest,
  );
  await db.userRole.updateMany({
    where: { userId: ids.legacyNoRole },
    data: { deletedAt: new Date() },
  });
  for (const name of ['provider', 'second', 'dual', 'unassigned']) {
    const userId = ids[name];
    const profile = await db.providerProfile.create({
      data: {
        userId,
        organizationName: name,
        licenseNumber: userId,
        verificationStatus: 'approved',
        isActive: true,
      },
    });
    await db.providerUser.create({
      data: {
        userId,
        providerId: profile.id,
        role: 'lawyer',
        canAcceptRequests: true,
        isActive: true,
      },
    });
  }
  return { ids, tokens, subjects, roleId, catalog };
}
export type Actors = Awaited<ReturnType<typeof actors>>;

async function rehearseHistory(client: Client, migration: string) {
  await client.query('BEGIN');
  try {
    await client.query(`INSERT INTO "User"(id,email,username,"updatedAt") VALUES ('legacy','fixture@invalid.test','fixture',now());
INSERT INTO "Document"(id,"uploadedBy","fileName","fileUrl","fileType","fileSize","isVerified","reviewStatus") VALUES
('1','legacy','file','https://invalid.test','application/pdf',7,true,'pending'),
('2','legacy','file','https://invalid.test','application/pdf',7,false,'rejected'),
('3','legacy','file','https://invalid.test','application/pdf',7,false,'pending'),
('4','legacy','file','https://invalid.test','application/pdf',7,true,'rejected')`);
    await client.query(migration);
    const rows = await client.query(
      `SELECT d."reviewStatus",v.checksum FROM "Document" d JOIN "DocumentVersion" v ON d.id=v."documentId" ORDER BY d.id`,
    );
    assert.deepEqual(
      rows.rows.map((r: { reviewStatus: string }) => r.reviewStatus),
      ['verified', 'rejected', 'unknown', 'unknown'],
    );
    assert.ok(
      rows.rows.every((r: { checksum: string | null }) => r.checksum === null),
    );
    assert.equal(
      (await client.query('SELECT * FROM "DocumentReview"')).rowCount,
      0,
    );
    assert.equal(
      (
        await client.query(
          'SELECT * FROM "DocumentEvent" WHERE "actorId" IS NULL',
        )
      ).rowCount,
      4,
    );
    console.log('DOC-03 historical rehearsal passed');
  } finally {
    await client.query('ROLLBACK');
  }
}

async function rehearsePayments(tx: Prisma.TransactionClient) {
  // PostgreSQL disallows using ADD VALUE before commit. Rebuild only in this
  // rollback transaction. Disposable clusters apply the original SQL verbatim.
  const columns = await tx.$queryRaw<
    { table_name: string; column_name: string; column_default: string | null }[]
  >`SELECT table_name,column_name,column_default FROM information_schema.columns WHERE table_schema='public' AND udt_name='Currency'`;
  await tx.$executeRawUnsafe(
    'ALTER TYPE "Currency" RENAME TO "BeforePaymentsCurrency"',
  );
  await tx.$executeRawUnsafe(
    `CREATE TYPE "Currency" AS ENUM ('SAR','USD','EUR','EGP')`,
  );
  for (const { table_name, column_name, column_default } of columns) {
    assert.match(table_name, /^\w+$/);
    assert.match(column_name, /^\w+$/);
    assert.ok(!column_default || column_default === `'SAR'::"Currency"`);
    const column = 'ALTER COLUMN "' + column_name + '" ';
    await tx.$executeRawUnsafe(
      'ALTER TABLE "' +
        table_name +
        '" ' +
        column +
        'DROP DEFAULT, ' +
        column +
        'TYPE "Currency" USING "' +
        column_name +
        '"::text::"Currency"' +
        (column_default
          ? ', ' + column + ' SET DEFAULT ' + column_default
          : ''),
    );
  }
  const sql = readFileSync(
    join(
      __dirname,
      '../../prisma/migrations/20261228110000_fin01_payments/migration.sql',
    ),
    'utf8',
  );
  for (const statement of sql
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean)) {
    if (!statement.includes('ALTER TYPE "Currency" ADD VALUE'))
      await tx.$executeRawUnsafe(statement);
  }
}

async function rehearseMethods(client: Client, sql: string) {
  await client.query('BEGIN');
  try {
    await client.query(`INSERT INTO "User" (id,email,username,"updatedAt") VALUES ('legacy-card','legacy-card@example.invalid','fixture',now());
 INSERT INTO "PaymentMethod"(id,"userId",type,"isActive","isDefault",details)
 SELECT n::text,'legacy-card','credit_card',true,true,'{"isVerified":true}'::jsonb FROM generate_series(1,2) n`);
    await client.query(sql);
    const result = await client.query(
      `SELECT count(*)::int AS n FROM "PaymentMethod" WHERE state='legacy' AND NOT "isDefault"`,
    );
    assert.equal(result.rows[0].n, 2);
    assert.equal(
      (await client.query('SELECT * FROM "PaymentMethodEvent"')).rowCount,
      2,
    );
  } finally {
    await client.query('ROLLBACK');
  }
}
