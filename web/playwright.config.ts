import { defineConfig } from '@playwright/test';
import { fixtureArticle } from './tests/blog-fixture';
const BLOG_TEST_FIXTURE = JSON.stringify(fixtureArticle);
const api = 'http://127.0.0.1:3121';
const baseURL = 'http://127.0.0.1:3122';
export default defineConfig({
  testDir: './tests',
  testMatch: '**/*.spec.ts',
  workers: 1,
  use: {
    baseURL,
    channel: process.env.BROWSER_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 960 },
  },
  webServer: [
    { command: 'node tests/fixture.mjs', url: api + '/ready' },
    {
      command:
        'node --import ./tests/issuer.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3124',
      url: 'http://127.0.0.1:3124',
      env: { NEXT_TELEMETRY_DISABLED: '1', AUTH0_MODE: 'identity-only' },
    },
    {
      command:
        'node --import ./tests/issuer.mjs node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3123',
      url: 'http://127.0.0.1:3123',
      env: { NEXT_TELEMETRY_DISABLED: '1', BLOG_TEST_FIXTURE },
    },
    {
      command: 'next start -H 127.0.0.1 -p 3122',
      url: baseURL,
      env: {
        API_ORIGIN: api,
        BLOG_TEST_FIXTURE,
        NEXT_TELEMETRY_DISABLED: '1',
        AUTH0_CLIENT_ID: '',
      },
    },
  ],
});
