import 'dotenv/config';
import { readFileSync } from 'node:fs';
import { PrismaClient, type Prisma } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  permissions,
  rolePermissions,
  roles,
} from '../src/authorization/catalog';
import { accessGrants } from './access-permissions';

const expected = Object.entries(rolePermissions).flatMap(([role, names]) =>
  names.map((name) => role + '/' + name),
);
const membership = [
  'update:memberships',
  'create:membership-payments',
  'complete:membership-payments',
  'create:service-usage',
  'update:service-usage',
  'create:tier-services',
  'update:tier-services',
  'delete:tier-services',
  'read:statistics',
];
export const additions = [
  ...membership.map((name) => 'system_admin/' + name),
  ...Object.entries(accessGrants).flatMap(([role, names]) =>
    names.map((name) => role + '/' + name),
  ),
];

export function compareCatalog(actual: string[], desired: string[] = expected) {
  const seen = new Set(actual),
    want = new Set(desired);
  return {
    missing: [...want].filter((k) => !seen.has(k)).sort(),
    extra: [...seen].filter((k) => !want.has(k)).sort(),
  };
}
export async function inventory(db: Prisma.TransactionClient) {
  const active = await db.role.findMany({
    where: { deletedAt: null },
    include: {
      permissions: {
        where: { deletedAt: null, permission: { deletedAt: null } },
        include: { permission: true },
      },
    },
  });
  const names = await db.permission.findMany({
    where: { deletedAt: null },
    select: { name: true },
  });
  return {
    roles: compareCatalog(
      active.map((r) => r.name),
      roles.map((r) => r.name),
    ),
    permissions: compareCatalog(
      names.map((p) => p.name),
      permissions.map((p) => p.name),
    ),
    mappings: compareCatalog(
      active.flatMap((r) =>
        r.permissions.map((p) => r.name + '/' + p.permission.name),
      ),
    ),
  };
}

// Never restore disabled grants, add roles, assign accounts or remove privileges.
export async function reconcile(
  db: Prisma.TransactionClient,
  approved: string[],
  fixture = false,
) {
  const before = await inventory(db);
  for (const key of approved)
    if (!additions.includes(key) || !expected.includes(key))
      throw new Error('Unapproved mapping ' + key);
  let id = -200;
  for (const key of new Set(approved)) {
    if (!before.mappings.missing.includes(key)) continue;
    const [roleName, name] = key.split('/');
    const role = await db.role.findUniqueOrThrow({
      where: { name: roleName, deletedAt: null },
    });
    const spec = permissions.find((p) => p.name === name)!;
    const permission =
      (await db.permission.findUnique({ where: { name } })) ??
      (await db.permission.create({
        data: { ...spec, ...(fixture ? { id: id-- } : {}) },
      }));
    if (permission.deletedAt) throw new Error('Disabled permission ' + name);
    const data = { roleId: role.id, permissionId: permission.id };
    if (
      await db.rolePermission.findUnique({
        where: { permissionId_roleId: data },
      })
    )
      throw new Error('Disabled mapping ' + key);
    await db.rolePermission.create({ data });
  }
  const after = await inventory(db);
  if (approved.some((k) => after.mappings.missing.includes(k)))
    throw new Error('Catalog verification failed');
  return { before, after };
}
export function parseMappings(data: unknown) {
  if (
    !Array.isArray(data) ||
    !data.every(
      (k) =>
        typeof k === 'string' &&
        /^[a-z0-9_]+\/[a-z0-9_-]+(?::[a-z0-9_-]+)+$/.test(k),
    )
  )
    throw new Error('Expected JSON array of role/permission names');
  return data as string[];
}
function readList(path: string) {
  return parseMappings(JSON.parse(readFileSync(path, 'utf8')));
}
async function main() {
  const args = process.argv.slice(2);
  const option = (name: string) =>
    args.find((a) => a.startsWith(name + '='))?.slice(name.length + 1);
  if (args.some((a) => !/^--(apply|auth0)=.+$/.test(a) && a !== '--check'))
    throw new Error(
      'Use --apply=reviewed.json or --auth0=export.json or --check',
    );
  const file = option('--apply'),
    external = option('--auth0');
  const approved = file ? readList(file) : [];
  const auth0 = external ? compareCatalog(readList(external)) : undefined;
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error('DATABASE_URL required');
  const url = new URL(raw);
  if (
    file &&
    (url.protocol !== 'postgresql:' ||
      url.hostname !== '127.0.0.1' ||
      url.port !== '5432' ||
      url.pathname !== '/exoln_lex_local' ||
      [...url.searchParams].some(([k, v]) => k !== 'schema' || v !== 'public'))
  )
    throw new Error('Apply is restricted to the local project database');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: raw }),
  });
  try {
    const { before, after } = await db.$transaction(
      async (tx) => {
        if (file) return reconcile(tx, approved);
        await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
        const before = await inventory(tx);
        return { before, after: before };
      },
      { isolationLevel: 'Serializable', timeout: 30000 },
    );
    console.log(
      JSON.stringify(
        {
          mode: file ? 'apply' : 'dry-run',
          before,
          after: file ? after : undefined,
          auth0: auth0 ?? 'No export provided',
        },
        null,
        2,
      ),
    );
    if (
      args.includes('--check') &&
      [...Object.values(after), ...(auth0 ? [auth0] : [])].some(
        (d) => d.missing.length || d.extra.length,
      )
    )
      process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
if (require.main === module)
  void main().catch((err) => {
    console.error(err instanceof Error ? err.message : 'Catalog check failed');
    process.exitCode = 1;
  });
