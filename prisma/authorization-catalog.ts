import 'dotenv/config';
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { inventory } from './reconcile-access';
import {
  roles,
  permissions,
  rolePermissions,
  catalogVersion,
} from '../src/authorization/catalog';
import { validateCatalog } from '../src/authorization/catalog/validate';

export async function catalogPlan(tx: Prisma.TransactionClient) {
  validateCatalog();
  const delta = await inventory(tx);
  const archived = {
    roles: await tx.role.count({ where: { deletedAt: { not: null } } }),
    permissions: await tx.permission.count({
      where: { deletedAt: { not: null } },
    }),
    mappings: await tx.rolePermission.count({
      where: { deletedAt: { not: null } },
    }),
  };
  return { catalogVersion, delta, archived };
}

// Caller supplies a single serializable transaction. Never restore, revoke, or assign a user role.
export async function applyCatalog(
  tx: Prisma.TransactionClient,
  fixture = false,
) {
  const plan = await catalogPlan(tx);
  if (
    Object.values(plan.archived).some(Boolean) ||
    Object.values(plan.delta).some((d) => d.extra.length)
  )
    throw new Error(
      'Review archived or unexpected authorization records before applying',
    );
  const { delta } = plan;
  let id = -50000;
  const fixtureId = () => (fixture ? { id: id-- } : {});
  if (delta.roles.missing.length)
    await tx.role.createMany({
      data: roles
        .filter((r) => delta.roles.missing.includes(r.name))
        .map((r) => ({ ...r, ...fixtureId() })),
    });
  if (delta.permissions.missing.length)
    await tx.permission.createMany({
      data: permissions
        .filter((p) => delta.permissions.missing.includes(p.name))
        .map((p) => ({ ...p, ...fixtureId() })),
    });
  if (delta.mappings.missing.length) {
    const roleIds = new Map(
      (await tx.role.findMany()).map((r) => [r.name, r.id]),
    );
    const permissionIds = new Map(
      (await tx.permission.findMany()).map((p) => [p.name, p.id]),
    );
    const data = roles.flatMap(({ name }) =>
      rolePermissions[name]
        .filter((p) => delta.mappings.missing.includes(name + '/' + p))
        .map((p) => ({
          roleId: roleIds.get(name)!,
          permissionId: permissionIds.get(p)!,
        })),
    );
    await tx.rolePermission.createMany({ data });
  }
  const after = await catalogPlan(tx);
  if (
    Object.values(after.delta).some((d) => d.missing.length || d.extra.length)
  )
    throw new Error('Catalog verification failed');
  return { before: plan, after };
}

async function main() {
  const args = process.argv.slice(2);
  const apply = args[0] === '--apply-local';
  if (args.length > 1 || (args.length && !apply && args[0] !== '--check'))
    throw new Error('Expected --check or --apply-local');
  const connectionString = process.env.DATABASE_URL!;
  const url = new URL(connectionString);
  if (
    url.protocol !== 'postgresql:' ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '5432' ||
    url.pathname !== '/exoln_lex_local' ||
    [...url.searchParams].some(([k, v]) => k !== 'schema' || v !== 'public')
  )
    throw new Error('Only the local project database is supported');
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    await db.$transaction(
      async (tx) => {
        if (apply) {
          if ((await tx.userRole.count()) || (await tx.user.count()))
            throw new Error(
              'Existing account assignments require a separate grant review',
            );
          const result = await applyCatalog(tx);
          console.log(JSON.stringify(result, null, 2));
          return;
        }
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        const plan = await catalogPlan(tx);
        console.log(JSON.stringify(plan, null, 2));
        if (
          args[0] === '--check' &&
          (Object.values(plan.archived).some(Boolean) ||
            Object.values(plan.delta).some(
              (d) => d.missing.length || d.extra.length,
            ))
        )
          process.exitCode = 1;
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  void main().catch(() => {
    console.error(
      'Authorization catalog check failed. Check the local target, assignments and dry run for drift.',
    );
    process.exitCode = 1;
  });
