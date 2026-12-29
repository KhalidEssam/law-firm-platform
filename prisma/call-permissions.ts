import type { Prisma } from '@prisma/client';
import { categoryGrants, permissions } from '../src/authorization/catalog';

export const callPermissions = permissions.filter(
  (p) => p.category === 'calls',
);
export const callRolePermissions = categoryGrants('calls');
// Existing installations can add only these mappings without running the full seed.
// Fail on a revoked permission or mapping instead of silently reinstating it.
export async function addCallPermissions(tx: Prisma.TransactionClient) {
  await tx.permission.createMany({
    data: callPermissions,
    skipDuplicates: true,
  });
  const permissions = await tx.permission.findMany({
    where: {
      name: { in: callPermissions.map((p) => p.name) },
      deletedAt: null,
    },
  });
  const ids = new Map(permissions.map((p) => [p.name, p.id]));
  if (ids.size !== callPermissions.length)
    throw new Error('Review disabled call permissions');
  for (const [name, names] of Object.entries(callRolePermissions)) {
    const role = await tx.role.findFirstOrThrow({
      where: { name, deletedAt: null },
    });
    const data = names.map((permission) => ({
      roleId: role.id,
      permissionId: ids.get(permission)!,
    }));
    await tx.rolePermission.createMany({ data, skipDuplicates: true });
    const count = await tx.rolePermission.count({
      where: {
        roleId: role.id,
        permissionId: { in: data.map((d) => d.permissionId) },
        deletedAt: null,
      },
    });
    if (count !== names.length)
      throw new Error('Review disabled call grants for ' + name);
  }
}
