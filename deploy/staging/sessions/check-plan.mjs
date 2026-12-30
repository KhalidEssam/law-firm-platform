// Offline only. Accept reviewed, non-secret metadata, never credentials.
// A passing plan does not prove ownership, connectivity or authorization to deploy.
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
const template = new URL('./hosted-plan.example.json', import.meta.url);
export const example = JSON.parse(readFileSync(template, 'utf8'));
const evidence = [
  'tenantOwnershipVerified',
  'signedMfaVerified',
  'issuerClaimsVerified',
  'reviewerIsolationVerified',
  'restoreVerified',
  'rollbackVerified',
  'gatewayBindingVerified',
  'monitoringVerified',
  'certificateRotationVerified',
];

export function blockers(plan, now = Date.now()) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) return ['plan'];
  const issues = new Set();
  const requireField = (field, ok) => {
    if (!ok) issues.add(field);
  };
  requireField(
    'unexpected fields',
    Object.keys(plan).every((k) => Object.hasOwn(example, k)),
  );
  const variable = new Set([
    ...evidence,
    'verifiedAt',
    'sessionClientId',
    'nativeVerifierId',
    'actionClientId',
    'certificateId',
    'certificateExpiry',
    'clientSecretRef',
    'bffSecretRef',
    'dbSecretRef',
  ]);
  for (const [k, v] of Object.entries(example))
    if (!variable.has(k)) requireField(k, isDeepStrictEqual(plan[k], v));
  for (const k of evidence) requireField(k, plan[k] === true);
  const verified =
    typeof plan.verifiedAt === 'string' ? Date.parse(plan.verifiedAt) : NaN;
  requireField(
    'verifiedAt',
    Number.isFinite(verified) &&
      verified <= now &&
      now - verified <= 86400000 &&
      new Date(verified).toISOString() === plan.verifiedAt,
  );
  const known = [
    'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
    'Z2eMkRcVxVeIfajZJnukNM6f4igwicB2',
  ];
  for (const k of ['sessionClientId', 'nativeVerifierId'])
    requireField(
      k,
      typeof plan[k] === 'string' &&
        /^[\w-]{32}$/.test(plan[k]) &&
        !known.includes(plan[k]),
    );
  requireField(
    'client separation',
    plan.sessionClientId !== plan.nativeVerifierId,
  );
  requireField(
    'actionClientId',
    !!plan.actionClientId && plan.actionClientId === plan.sessionClientId,
  );
  requireField(
    'certificateId',
    typeof plan.certificateId === 'string' &&
      /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i.test(
        plan.certificateId,
      ),
  );
  requireField(
    'certificateExpiry',
    typeof plan.certificateExpiry === 'string' &&
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(plan.certificateExpiry) &&
      Date.parse(plan.certificateExpiry) > now + 30 * 86400000 &&
      new Date(plan.certificateExpiry).toISOString() ===
        plan.certificateExpiry.replace('Z', '.000Z'),
  );
  const refs = ['clientSecretRef', 'bffSecretRef', 'dbSecretRef'];
  for (const k of refs)
    requireField(
      k,
      typeof plan[k] === 'string' &&
        /^staging\/[a-z][a-z0-9-]{2,63}$/.test(plan[k]),
    );
  requireField(
    'secret separation',
    new Set(refs.map((k) => plan[k])).size === 3,
  );
  return [...issues];
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const failed = blockers(
      JSON.parse(readFileSync(process.argv[2] ?? template, 'utf8')),
    );
    if (failed.length) {
      console.error('Hosted verification blocked. Review ' + failed.join(', '));
      process.exitCode = 1;
    } else
      console.log('Offline plan only. Hosted verification still required.');
  } catch {
    console.error('Unreadable staging plan. Supply non-secret JSON only.');
    process.exitCode = 1;
  }
}
