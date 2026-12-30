import test from 'node:test';
import assert from 'node:assert/strict';
import { blockers, example } from './check-plan.mjs';

const now = Date.parse('2026-12-30T00:00:00Z');
const plan = {
  ...example,
  tenantOwnershipVerified: true,
  signedMfaVerified: true,
  sessionClientId: 'w'.repeat(32),
  nativeVerifierId: 'n'.repeat(32),
  actionClientId: 'w'.repeat(32),
  certificateId: 'a'.repeat(32),
  certificateExpiry: '2027-03-01T00:00:00Z',
  bffSecretRef: 'staging/bff',
  clientSecretRef: 'staging/oidc',
  dbSecretRef: 'staging/db-login',
};
test('the template stays blocked and no required field can be dropped', () => {
  assert.ok(blockers(example, now).includes('tenantOwnershipVerified'));
  assert.deepEqual(blockers(plan, now), []);
  for (const k of Object.keys(plan)) {
    const copy = { ...plan };
    delete copy[k];
    assert.ok(blockers(copy, now).length > 0, k);
  }
});
test('reject shared clients, broader grants, callbacks, jobs and unexpected fields', () => {
  for (const patch of [
    { tenant: 'https://rwaq.eu.auth0.com' },
    { callback: plan.callback + '?next=/' },
    {
      sessionClientId: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
      actionClientId: 'wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk',
    },
    {
      sessionClientId: plan.nativeVerifierId,
      actionClientId: plan.nativeVerifierId,
    },
    { actionClientId: plan.nativeVerifierId },
    { signedMfaVerified: false },
    { scopes: [...plan.scopes, 'offline_access'] },
    { issuerEgress: [...plan.issuerEgress, 'GET /api/v2/users'] },
    { databaseRole: 'postgres' },
    { scheduledJobs: true },
    { roleWrites: true },
    { automaticProvisioning: true },
    { hostedActivation: true },
    { clientSecret: 'unexpected' },
  ])
    assert.ok(blockers({ ...plan, ...patch }, now).length > 0);
});
test('reject missing transport isolation, expiring certificates and reused secret references', () => {
  for (const patch of [
    { dnsOnly: false },
    { binding: 'fetch' },
    { worker: 'target-firm-web' },
    { privateOrigin: 'https://api-staging.rwaq.app' },
    { certificateExpiry: '2027-01-29T00:00:00Z' },
    { certificateId: '' },
    { certificateId: '-'.repeat(32) },
    { certificateExpiry: '2027-02-30T00:00:00Z' },
    { clientSecretRef: plan.dbSecretRef },
    { bffSecretRef: 'live/bff' },
  ])
    assert.ok(blockers({ ...plan, ...patch }, now).length > 0);
});
