import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { addSupportPermissions } from './support-permissions';

async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    url.hostname !== '127.0.0.1' ||
    url.port !== '5432' ||
    url.pathname !== '/exoln_lex_local' ||
    [...url.searchParams.keys()].some((k) => k !== 'schema') ||
    (url.searchParams.get('schema') ?? 'public') !== 'public'
  )
    throw new Error('Requires the local project database');
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href }),
  });
  try {
    await db.$transaction(addSupportPermissions);
    console.log('Verified local support permissions and role mappings.');
  } finally {
    await db.$disconnect();
  }
}
void main().catch((error: unknown) => {
  console.error(
    error instanceof Error ? error.message : 'Support grant setup failed',
  );
  process.exitCode = 1;
});
