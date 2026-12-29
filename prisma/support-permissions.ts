import type { Prisma } from '@prisma/client';
import {
  categoryGrants,
  permissions,
  roles,
} from '../src/authorization/catalog';
export const supportRole = roles.find((r) => r.name === 'support_agent')!;
export const supportPermissions = permissions.filter(
  (p) => p.category === 'support',
);
export const supportRolePermissions = categoryGrants('support');
// Fail on a revoked permission or mapping instead of silently reinstating it.
export async function addSupportPermissions(tx: Prisma.TransactionClient) {
  await tx.role.createMany({ data: [supportRole], skipDuplicates: true });
  await tx.permission.createMany({
    data: supportPermissions,
    skipDuplicates: true,
  });
  const permissions = await tx.permission.findMany({
    where: {
      name: { in: supportPermissions.map((p) => p.name) },
      deletedAt: null,
    },
  });
  const ids = new Map(permissions.map((p) => [p.name, p.id]));
  if (ids.size !== supportPermissions.length)
    throw new Error('Review disabled support permissions');
  for (const [name, names] of Object.entries(supportRolePermissions)) {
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
      throw new Error('Review disabled support grants for ' + name);
  }
}
