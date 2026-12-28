import type { Prisma } from '@prisma/client';

const descriptions = {
  'call:create': 'Create an owned call request',
  'call:read': 'Read authorized calls and summaries',
  'call:update': 'Reschedule or cancel owned calls',
  'call:assign': 'Assign and reassign calls',
  'call:schedule': 'Schedule calls and maintain meeting links',
  'call:conduct': 'Start, end and mark attendance on assigned calls',
  'call:manage': 'Cancel calls as operational staff',
  'call:recording:read':
    'View verified recording availability for a participant',
  'call:recording:write':
    'Associate verified recording evidence during completion',
};
export const callPermissions = Object.entries(descriptions).map(
  ([name, description]) => ({ name, description, category: 'calls' }),
);
const professional = [
  'call:read',
  'call:schedule',
  'call:conduct',
  'call:recording:read',
  'call:recording:write',
];
const staff = ['call:read', 'call:assign', 'call:schedule', 'call:manage'];
export const callRolePermissions: Record<string, string[]> = {
  subscriber: [
    'call:create',
    'call:read',
    'call:update',
    'call:recording:read',
  ],
  provider: professional,
  lawyer: professional,
  platform: staff,
  admin: staff,
  system_admin: staff,
};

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
