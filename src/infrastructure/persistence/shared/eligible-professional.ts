import type { Prisma } from '@prisma/client';
export async function eligibleProfessional(
  db: Prisma.TransactionClient,
  id: string,
  accepting: boolean,
  roles: string[] = ['lawyer', 'provider'],
) {
  if (!id?.trim()) return false;
  const lawyer = roles.includes('lawyer'),
    provider = roles.includes('provider');
  const grants = await db.$queryRaw<{ name: string }[]>`
 SELECT r.name FROM "User" u JOIN "UserRole" ur ON ur."userId"=u.id JOIN "Role" r ON r.id=ur."roleId"
 WHERE u.id=${id} AND u."profileStatus"='active' AND u."deletedAt" IS NULL AND ur."deletedAt" IS NULL AND r."deletedAt" IS NULL
 AND ((${lawyer} AND r.name='lawyer') OR (${provider} AND r.name='provider')) FOR SHARE OF u,ur,r`;
  if (!grants.length) return false;
  // Independent lawyers have no provider team. A disabled team must never be treated as independent.
  const teams = await db.$queryRaw<{ active: boolean }[]>`
 SELECT (pu."deletedAt" IS NULL AND pu."isActive" AND (NOT ${accepting} OR pu."canAcceptRequests")
 AND p."isActive" AND p."deletedAt" IS NULL AND p."verificationStatus"='approved') AS active
 FROM "ProviderUser" pu JOIN "ProviderProfile" p ON p.id=pu."providerId"
 WHERE pu."userId"=${id} FOR SHARE OF pu,p`;
  if (teams.length) return teams.some((t) => t.active);
  return (
    grants.some((r) => r.name === 'lawyer') &&
    !(await db.providerProfile.findUnique({
      where: { userId: id },
      select: { id: true },
    }))
  );
}
