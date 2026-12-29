import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loginConfig } from '../lib/auth/config';

const config = JSON.parse(readFileSync('wrangler.staging.jsonc', 'utf8'));
test('public preview uses only the staging domain and Worker', () => {
  assert.equal(config.name, 'target-firm-web-staging');
  assert.equal(config.main, 'worker.staging.mjs');
  assert.equal(config.workers_dev, false);
  assert.equal(config.preview_urls, false);
  assert.deepEqual(config.routes, [
    {
      pattern: 'target-firm-staging.rwaq.app',
      custom_domain: true,
      zone_name: 'rwaq.app',
    },
  ]);
  assert.deepEqual(config.services, [
    { binding: 'WORKER_SELF_REFERENCE', service: config.name },
  ]);
  assert.equal(
    config.vars.APP_BASE_URL,
    'https://target-firm-staging.rwaq.app',
  );
  assert.equal(config.vars.API_ORIGIN, 'https://api-staging.rwaq.app');
  assert.equal(config.vars.DISABLE_LOCAL_API_FALLBACK, 'true');
});
test('preview refuses authentication even if credentials are accidentally supplied', () => {
  assert.equal(config.vars.AUTH0_MODE, 'disabled');
  assert.equal(config.vars.MOBILE_VERIFICATION_ENABLED, 'false');
  assert.equal(config.vars.LOGIN_METHODS_ENABLED, 'false');
  assert.equal(
    loginConfig({
      ...config.vars,
      AUTH0_DOMAIN: 'example.invalid',
      AUTH0_CLIENT_ID: 'fixture',
      AUTH0_CLIENT_SECRET: 'fixture',
      AUTH0_SECRET: '1'.repeat(64),
      AUTH0_AUDIENCE: 'urn:target-firm:api',
    }),
    null,
  );
});
