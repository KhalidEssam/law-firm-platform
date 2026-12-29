# Public staging on Cloudflare

[Target Firm staging](https://target-firm-staging.rwaq.app) uses the
`target-firm-web-staging` Worker. Its only API origin is
`https://api-staging.rwaq.app`. Browser requests stay on the staging site.
Next.js reads the public catalog on the server with a five-second timeout,
no shared response cache, and no cookies or bearer headers. A redirect or
invalid response is an error. Keep this preview separate from the
`target-firm-web` Worker and the existing identity-only login.

## Rehearsal and deployment

Run in `web/` on Node 22 with no live environment files. Use the staging
configuration explicitly on every Cloudflare command.

```sh
npm ci
npm test
npm run lint
npm run typecheck
npm run build:staging
npx wrangler deploy --config wrangler.staging.jsonc --name target-firm-web-staging --dry-run
npx wrangler deploy --config wrangler.staging.jsonc --name target-firm-web-staging
node tests/check-staging.mjs
```

Verify both the custom domain and self-reference in the dry run and deployment
output. Stop on a conflicting DNS record. Only the staging Worker should change.
The check uses installed Edge by default. Set `BROWSER_CHANNEL=chrome` for Chrome.
It checks the English desktop and Arabic mobile UI against the live sample API,
including the allowance link, and asserts that protected routes issue no cookies.
The public catalog assumes the explicit backend staging SQL fixture. The existing
local Playwright fixtures cover empty, error and retry states separately.

## Authentication boundary

The preview rejects login, callback and private routes. The sign-in page
explains unavailability. Only a distinct random session secret is stored for
future use. No issuer or client credentials are configured. There are no new
Auth0 callback or logout registrations. A separate tenant, staging web client,
exact callback and logout URLs, reviewed claim mappings and signed-token
verification are pending Phase 7C. Do not reuse live cookies or client secrets.

To roll back, choose the prior verified version of **target-firm-web-staging**
only. If no known good version exists, disable the staging domain. Do not
deploy the default configuration to fix staging.
