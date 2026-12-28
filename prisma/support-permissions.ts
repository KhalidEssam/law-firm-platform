import type { Prisma } from '@prisma/client';
export const supportRole = {
  name: 'support_agent',
  description: 'Processes assigned support tickets',
};
const descriptions = {
  'create:support-tickets': 'Submit an owned support ticket',
  'read:support-tickets': 'Read support tickets within the granted role scope',
  'update:support-tickets': 'Edit owned or process assigned tickets',
  'assign:support-tickets':
    'Assign or reassign tickets to eligible support agents',
  'manage:support-tickets': 'Prioritize, close and reopen support tickets',
  'report:support-tickets': 'View global support queues and statistics',
  'delete:support-tickets': 'Soft delete closed support tickets',
};
export const supportPermissions = Object.entries(descriptions).map(
  ([name, description]) => ({ name, description, category: 'support' }),
);
const supervisor = [
  'read:support-tickets',
  'assign:support-tickets',
  'manage:support-tickets',
  'report:support-tickets',
];
export const supportRolePermissions: Record<string, string[]> = {
  user: [
    'create:support-tickets',
    'read:support-tickets',
    'update:support-tickets',
  ],
  support_agent: ['read:support-tickets', 'update:support-tickets'],
  admin: supervisor,
  platform: supervisor,
  system_admin: [...supervisor, 'delete:support-tickets'],
};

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
