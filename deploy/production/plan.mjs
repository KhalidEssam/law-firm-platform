// Render the inputs for a future change set. No calls to AWS or credential files.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { template } from './stack.mjs';
import { estimate } from './cost.mjs';

const digest = (value) => createHash('sha256').update(value).digest('hex');
export function plan(input) {
  const { phase, parameters, previousDigest } = input;
  assert.ok(
    ['foundation', 'health', 'rollback'].includes(phase),
    'Unknown phase',
  );
  const shape = phase === 'foundation' ? 'foundation' : 'health';
  const selected = Object.hasOwn(input, 'profile') ? input.profile : 'original';
  const stack = template(shape, selected);
  assert.deepEqual(
    Object.keys(input)
      .filter((k) => k !== 'profile')
      .sort(),
    shape === 'health'
      ? ['parameters', 'phase', 'previousDigest']
      : ['parameters', 'phase'],
  );
  assert.deepEqual(
    Object.keys(parameters).sort(),
    Object.keys(stack.Parameters).sort(),
    'Unexpected or missing parameters',
  );
  for (const [name, { AllowedPattern }] of Object.entries(stack.Parameters)) {
    const value = parameters[name];
    assert.ok(
      typeof value === 'string' &&
        new RegExp('^(?:' + AllowedPattern + ')$').test(value),
      'Invalid ' + name,
    );
    if (value.startsWith('arn:'))
      assert.ok(
        value.split(':')[4] === parameters.ProductionAccount,
        'Cross-account dependency',
      );
  }
  assert.ok(
    !/stag|preview|test|local|simulat|dev/.test(parameters.DatabaseSuffix),
    'Invalid production suffix',
  );
  if (parameters.ServicePrefixList)
    assert.notEqual(
      parameters.ServicePrefixList,
      parameters.S3PrefixList,
      'Distinct service prefix list required',
    );
  const artifact = { ...parameters };
  if (shape === 'health') {
    assert.ok(
      previousDigest === null ||
        (typeof previousDigest === 'string' &&
          /^sha256:[0-9a-f]{64}$/.test(previousDigest) &&
          previousDigest !== parameters.ImageDigest),
      'Invalid rollback digest',
    );
    if (phase === 'rollback') {
      assert.ok(previousDigest, 'Missing previous healthy image');
      artifact.ImageDigest = previousDigest;
    }
  }
  const migrationDir = new URL('../../prisma/migrations/', import.meta.url);
  const files = [
    'profiles.mjs',
    'stack.mjs',
    'production.guard',
    'cost.mjs',
    'roles.sql',
    'boundary.sql',
    'recover.sql',
    'ready.sql',
    'health.cjs',
    'Dockerfile',
    'Dockerfile.dockerignore',
    '../../package-lock.json',
    '../../prisma/authorization-catalog.ts',
    ...readdirSync(migrationDir)
      .filter((s) => /^\d/.test(s))
      .sort()
      .map((s) => '../../prisma/migrations/' + s + '/migration.sql'),
  ];
  return {
    phase,
    region: 'eu-central-1',
    deploymentApproved: false,
    loginEnabled: false,
    profile: selected,
    pilotOnly: stack.Metadata.PilotOnly,
    requiresEgressReview: !!parameters.ServicePrefixList,
    monthlyUSD: estimate(shape, 730, selected).monthlyUSD,
    templateSHA256: digest(JSON.stringify(stack, null, 2) + '\n'),
    fileChecksums: Object.fromEntries(
      files.map((file) => [
        file,
        digest(readFileSync(new URL(file, import.meta.url))),
      ]),
    ),
    changeSetParameters: Object.entries(artifact).map(
      ([ParameterKey, ParameterValue]) => ({ ParameterKey, ParameterValue }),
    ),
  };
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    if (process.argv.length !== 3) throw new Error();
    console.log(
      JSON.stringify(
        plan(JSON.parse(readFileSync(process.argv[2], 'utf8'))),
        null,
        2,
      ),
    );
  } catch {
    console.error(
      'Invalid offline plan. Check exact schema, production account, region and artifact references.',
    );
    process.exitCode = 1;
  }
}
