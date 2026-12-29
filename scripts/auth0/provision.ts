import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { check, connect } from './provision-api';
import {
  apply,
  digest,
  inventory,
  plan,
  reviewed,
  verify,
} from './provision-catalog';

async function main() {
  const [mode = 'plan', approval, ...extras] = process.argv.slice(2);
  check(
    ['plan', 'apply', 'verify'].includes(mode) && !extras.length,
    'Expected plan, apply or verify',
  );
  const dir = join(__dirname, '../../.tmp/auth0-phase4');
  mkdirSync(dir, { recursive: true });
  const prefix = join(dir, Date.now() + '-' + mode);
  reviewed();
  if (mode === 'apply') {
    check(/^[a-f0-9]{64}$/.test(approval), 'Specify the reviewed plan SHA-256');
    const saved: unknown = JSON.parse(
      readFileSync(join(dir, approval + '.json'), 'utf8'),
    );
    check(digest(saved) === approval, 'Invalid saved plan');
  } else check(approval === undefined, 'Unexpected CLI argument');
  // This process never loads the project runtime environment file.
  const env = { ...process.env };
  for (const key of ['AUTH0_DOMAIN', 'AUTH0_CLIENT_ID', 'AUTH0_CLIENT_SECRET'])
    delete env[key];
  const { config } = await import('dotenv');
  const loaded = config({
    path: join(dir, '.env.local'),
    quiet: true,
    processEnv: env,
  });
  check(!loaded.error, 'Temporary client configuration missing');
  env.AUTH0_PHASE4_EXPECTED_CLIENT = process.env.AUTH0_PHASE4_EXPECTED_CLIENT;
  const request = await connect(env, mode === 'apply');
  const journal = (entry: object) =>
    appendFileSync(
      prefix + '.jsonl',
      JSON.stringify({ at: new Date(), approval, ...entry }) + '\n',
      { mode: 0o600 },
    );
  const result =
    mode === 'apply'
      ? await apply(request, approval, journal)
      : plan(await inventory(request));
  const sha = digest(result);
  writeFileSync(
    mode === 'plan' ? join(dir, sha + '.json') : prefix + '.json',
    JSON.stringify(result, null, 2) + '\n',
    { mode: 0o600 },
  );
  console.log({
    mode,
    manifest: result.manifest,
    sha,
    inventory: {
      roles: result.before.roles.length,
      scopes: result.before.scopes.length,
      mappings: result.before.roles.flatMap((r) => r.permissions).length,
    },
    missing: result.counts,
    conflicts: result.conflicts,
  });
  check(!result.conflicts.length, 'Conflicts require review');
  if (mode !== 'plan') verify(result);
}
void main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : 'Provisioning failed');
  process.exitCode = 1;
});
