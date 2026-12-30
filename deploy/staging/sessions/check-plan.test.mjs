import test from 'node:test';
import assert from 'node:assert/strict';
import { blockers, example } from './check-plan.mjs';
import { alerts } from './monitor.mjs';

const now = Date.parse('2026-12-30T00:00:00Z');
test('alert summaries expose counts without request, provider or account data',()=>{
 const lines=[...Array(10).fill(401),429,503].map(status=>JSON.stringify({status,logger:'http.log.access.log0',request:{cookie:'SENSITIVE'}}));
 const health={delivery_errors:1,throttled:1,expired:1,stopped:true,awaiting_grants:1,mismatches:1,account:'SENSITIVE'};
 const result=alerts(lines,health,'2027-01-06T00:00:00Z',now);
 assert.deepEqual(result.counts,{denied:10,limited:1,serverErrors:1,requests:12});
 assert.ok(!JSON.stringify(result).includes('SENSITIVE'));
 for(const name of ['delivery_failure','rate_limit','authentication_failures','role_mismatch','pending_grants','cleanup_due',
 'upstream_failure','certificate_critical','emergency_stop'])assert.ok(result.alerts.includes(name));
 assert.deepEqual(alerts([],null,'2027-01-29T00:00:00Z',now).alerts,
 ['missing_gateway_data','certificate_expiring','missing_database_data']);
});
const plan = {
  ...example,
  verifiedAt: new Date(now).toISOString(),
  issuerClaimsVerified: true,
  reviewerIsolationVerified: true,
  restoreVerified: true,
  rollbackVerified: true,
  gatewayBindingVerified: true,
  monitoringVerified: true,
  certificateRotationVerified: true,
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
    { otpProvider: 'local' },
    { simulation: true },
    { reviewerMfaSeconds: 3600 },
    { schemaRevision: 1 },
    { gatewayBindingVerified: false },
    { verifiedAt: new Date(now - 86400001).toISOString() },
    { verifiedAt: new Date(now + 1).toISOString() },
    { deploymentMode: 'local-isolated' },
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
