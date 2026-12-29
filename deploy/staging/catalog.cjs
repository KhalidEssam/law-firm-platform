const { PrismaClient } = require('@prisma/client');
const { PrismaPg } = require('@prisma/adapter-pg');
const {
  applyCatalog,
  catalogPlan,
} = require('./init/prisma/authorization-catalog');

async function run() {
  const url = new URL(process.env.DATABASE_URL);
  if (
    url.hostname !== 'db' ||
    url.pathname !== '/target_staging' ||
    url.username !== 'postgres' ||
    url.search ||
    url.port !== '5432'
  ) {
    throw new Error('Unexpected staging database');
  }
  const password = process.env.APP_PASSWORD;
  if (!/^[0-9a-f]{64}$/.test(password ?? '') || password === url.password) {
    throw new Error('Use separate random hex passwords');
  }
  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
  try {
    await prisma.$transaction(
      async (tx) => {
        const plan = await catalogPlan(tx);
        const drift = Object.values(plan.delta).some(
          (d) => d.missing.length || d.extra.length,
        );
        if (Object.values(plan.archived).some(Boolean))
          throw new Error('Archived grants');
        if (drift) {
          if ((await tx.user.count()) || (await tx.userRole.count()))
            throw new Error('Existing accounts');
          await applyCatalog(tx);
        }
        // Only a fixed role and a validated 64-digit hex password enter this DDL.
        const roles =
          await tx.$queryRaw`SELECT 1 FROM pg_roles WHERE rolname = 'preview'`;
        if (!roles.length) {
          await tx.$executeRawUnsafe(
            `CREATE ROLE preview LOGIN PASSWORD '${password}'`,
          );
        }
        await tx.$executeRaw`GRANT SELECT ON "MembershipTier", "TierService", "Service", "Specialization" TO preview`;
        console.log(
          'Staging catalog verified',
          await tx.role.count(),
          await tx.permission.count(),
          await tx.rolePermission.count(),
        );
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
  } finally {
    await prisma.$disconnect();
  }
}
run().catch(() => {
  console.error(
    'Staging catalog initialization failed. Review grants and database configuration.',
  );
  process.exitCode = 1;
});
