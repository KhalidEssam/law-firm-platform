# Target Firm LLC · Auth0 Phase 7

**Public integration verified on 2026-12-29. Authenticated integration remains open.**

## 7A · Public API

- [x] [Memberships](https://target-firm-staging.rwaq.app/memberships) loads two
  synthetic EGP plans. Prices are displayed from integer minor units. The
  sample plans are EGP 499.75 and EGP 1,250.00 per month. They are test data.
- [x] [Plan details](https://target-firm-staging.rwaq.app/memberships/7001)
  load included services. Selecting the consultation shows two monthly
  and 24 annual units. The business plan shows five and 60.
- [x] [Services](https://target-firm-staging.rwaq.app/services) lists active legal
  specializations in English and Arabic. Static service guidance stays available
  when the API fails. Next.js fetches public DTOs on the server.
- [x] [Caddy](../deploy/staging/Caddyfile) now also permits the three
  parameterized public tier reads. Authentication headers and cookies are
  stripped, mutations denied, and the API still has read-only catalog grants.
  The [sample import](../deploy/staging/preview.sql) created no accounts.
  AWS confirmed only TCP 80 and 443 open after the update.

## 7B · Isolated frontend

- [x] Cloudflare Worker `target-firm-web-staging`, version
  `20349422-0ac5-440a-8fc0-77d12ee69232`, serves only the staging custom
  domain. Its server API origin is `https://api-staging.rwaq.app`.
  The Worker has its own session secret and no Auth0 client credentials.
  Sign-in is disabled. Authentication, callback and private routes return
  404 without setting a session cookie. Pages carry a bilingual preview
  notice, no-index and no-store headers.
- [x] The separate frontend work is based on `web/target-firm` at
  `9c3481f` on the local branch `web/phase-7ab`. See
  `web/docs/PUBLIC_STAGING.md` there. The live Worker `target-firm-web`
  remained on version `b93915db-a9c8-4b56-9f25-2a50fd3a0a50`. No Auth0
  tenant settings, clients, grants, Actions or callbacks changed.

## Verification and remaining work

- [x] OpenNext build, ESLint, TypeScript, 47 web tests and four focused local
  Playwright scenarios passed. These cover empty data, malformed responses,
  access denial, throttling, retry, disabled login, navigation and RTL.
- [x] [API smoke test](../deploy/staging/smoke.mjs) with `--demo` passed
  28 checks each against local Docker and hosted staging. See the
  [deployment runbook](../deploy/staging/README.md) for commands and rollback.
- [x] The first hosted build showed fallback states and one transient sign-in
  error. The revised build resolves the catalog client per request and
  rejects redirects explicitly. After one navigation timeout, the hosted
  test now waits for the service link to render. Three consecutive runs of
  `node tests/check-staging.mjs` passed at 1440 px in English and 390 px
  in Arabic. They compared real catalog content, checked quota navigation,
  page width and private routes, and watched for browser calls to the API,
  live website or shared Auth0 issuer. These were functional checks, not a load test.
- [ ] **7D–7I.** Resolve the [Phase 6 hosted verification](AUTH0_PHASE_6.md)
  prerequisite before registering isolated callback and logout URLs or
  activating API sessions. Keep account provisioning, mobile verification,
  management writes, payments and private resources disabled on this preview.
  Reassess gateway, egress and database permissions separately before onboarding.

## 7C · Isolated token verification

The separate [SESSION-01 pilot](SESSION_01.md) uses a confidential code
exchange and local revocation. Its local results leave the hosted checks
below open. Keep the Native verifier and web client separate.

**Open on 2026-12-30.** No Auth0-issued token was obtained. No tenant,
application, binding, grant, user or subscription was changed. The public
preview stays anonymous. Phase 5, Phase 6, AUTH-02 and AUTH-04 remain open.

| Step | Evidence and outstanding work |
| --- | --- |
| 1. Capacity | The refreshed team list and tenant switcher showed only `rwaq` (EU-2, Development). Its dashboard showed 22 trial days left. Both creation paths led to the team limit and an upgrade prompt. The owner confirmed no other isolated tenant is available. No purchase. |
| 2. Isolation | Pending a company-controlled EU tenant. The proposed hostname is a code restriction, not proof of ownership or availability. |
| 3. Native application | The [offline plan](../test/support/staging-plan.ts) specifies one public PKCE application, the loopback callback, API and minimal role. No client registered. |
| 4. Actions | Both staging copies generated and tested in memory with a synthetic client. Tenant, API and client must match. Remote testing and binding pending. |
| 5. Signed tokens | The [interactive verifier](../test/auth0-staging.ts) stopped at preflight before opening a callback or contacting Auth0. Hosted JWKS, ID token, API access and rotation remain unverified. |
| 6. Authorization | [Locally signed RS256 checks](../test/support/tenant-contract.ts) exercise NestJS and disposable PostgreSQL 16. See results below. |
| 7. Login methods | Database and Google subject fixtures passed locally. Real database, Google, fresh login, returning SSO and logout still require an operator. |
| 8. Isolation and cleanup | All 28 hosted API smoke checks and English desktop and Arabic mobile browser checks passed. Private preview routes returned 404 without cookies. The live redirect remained 307 to the original issuer, client and callback with code, S256, only `openid` and no API audience. Stopped before sign-in. No hosted credentials to retire. |
| 9. Audit | [Checklist](AUDIT_FINDINGS_AND_FIXES.md) records local evidence and the hosted gate separately. |

### Local evidence

- `npm run test:auth:actions` passed 27 tests, including six Phase 7C
  regressions. They cover issuer/client restrictions, ambiguous callbacks,
  Action isolation, missing or mismatched refresh evidence, rotation and cleanup.
- `npm run test:ownership:postgres` passed all 406 HTTP handlers across
  3,170 requests. The focused suite also passed after tightening the
  post-revocation subject check. TypeScript passed with `tsconfig.eslint.json`.
- `npm run test:ownership:postgres -- --tenant-only` uses an ephemeral signing
  key and loopback JWKS. Wrong issuer, audience, client, expired credentials
  and an ID-token audience return 401. Repeated onboarding produces one user
  and identity. Pending access and missing scope or permission return 403.
  Test-only activation permits owner access and another user's tickets return
  404. Removing the local role blocks existing and newly renewed access.
- These checks use disposable data. No real bearer is sent to Lightsail or
  the preview Worker. A Native client result cannot certify a future Next.js
  confidential client. Verify that client's authorized party separately.

### Resume when isolated capacity is available

1. Confirm company control of the exact tenant in Auth0. Follow the
   [Phase 6 requirements](AUTH0_PHASE_6.md#isolated-auth0-verification).
   Confirm the session creation time, session identifier, refresh creation
   time and refresh session association are available beyond any trial.
   Auth0 labels required fields in its [Post Login event reference](https://auth0.com/docs/actions/reference/post-login/post-login-event-object)
   as Enterprise features. Missing evidence keeps verification open.
   Never replace authentication time with token issue time.
2. Set `AUTH0_STAGING_DOMAIN` to `https://target-firm-staging.eu.auth0.com`
   and `AUTH0_STAGING_CLIENT_ID` to the new public Native ID in a separate
   shell. Use `PG_BIN` if PostgreSQL tools are outside PATH. Review
   `npm run auth:staging:plan` against the dashboard. This command prints
   JSON and two Action drafts only. Enable rotating refresh tokens and grant
   only `read:support-tickets` on `urn:target-firm:api`. Test and bind the
   identity Action first and the session Action second in staging alone.
3. Use verified disposable accounts with just the user role. Run
   `npm run verify:auth:tokens -- --fresh` for each provider and open
   `http://127.0.0.1:47861/start` during the five-minute window.
   Repeat with `--sso` in the same browser. After logout, require silent
   sign-in to fail before repeating interactive sign-in. Record consent or
   interaction errors separately from logout evidence.
4. Require signed ID-token subject agreement, both API tokens accepted via
   NestJS JWKS, unchanged login and session times, ownership denials and
   denial after a second rotation following local role removal. The runner
   requests [refresh-token revocation](https://auth0.com/docs/secure/tokens/refresh-tokens/revoke-refresh-tokens)
   in cleanup. Check the grant manually after failures or interruption.
   End the staging browser session and retire test grants. Restore previous
   staging bindings if verification fails. Record only versions, test case
   names and outcomes. Never log codes, tokens, cookies or account details.
