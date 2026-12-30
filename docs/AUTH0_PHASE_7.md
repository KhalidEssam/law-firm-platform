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
- [ ] **7D.** [Application sessions](#7d--application-sessions) are implemented
  locally. Complete the isolated browser and gateway checks before activation.
- [ ] **7E.** The [private staging gateway](AUTH0_PHASE_7E.md) and Worker
  transport are implemented locally. Hosted verification remains open.
- [ ] **7F.** [Browser-to-database integration](AUTH0_PHASE_7F.md) runs
  locally with a synthetic issuer. Hosted verification remains open.
- [ ] **7G.** [Customer onboarding and provisioning](AUTH0_PHASE_7G.md)
  runs only with the local simulator. Keep open for isolated hosted verification.
- [ ] **7H.** [Hosted readiness and operational controls](AUTH0_PHASE_7H.md)
  are available locally. The hosted profile remains blocked pending isolated verification.
- [ ] **7I.** [Customer workspaces](AUTH0_PHASE_7I.md) remain open.
  The dashboard, profile, plan, allowances, legal history and 7I-C customer
  records are available in the local rehearsal. A separate 7I-D switch
  enables seven customer actions and their recovery flow. The optional
  [7I-E switch](AUTH0_PHASE_7I.md#7i-e--local-legal-service-submissions)
  adds eligibility and six legal service actions with quota enforcement
  inside the disposable simulator. Keep the hosted preview anonymous. Resolve
  the [Phase 6 hosted verification](AUTH0_PHASE_6.md)
  prerequisite before registering isolated callback and logout URLs or
  activating API sessions. Keep account provisioning, mobile verification,
  management writes, payments and private resources disabled on this preview.
  Review gateway, egress and database permissions again before any hosted rollout.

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

## 7D · Application sessions

**Open as of 2026-12-30.** NestJS changes are on `main` and the companion
web changes are on `web/phase-7ab`. Live login stays identity-only. The staging
Worker and gateway still serve the public preview. There is no new
Auth0 tenant, client, Action binding or database migration in this phase.

### Implementation checklist

1. [x] Resolve the web mode on the server. Isolated mode requires matching
   origins, a server key, preview off and the SDK disabled. Conflicting
   isolated settings cannot fall back to a legacy SDK session.
2. [x] Add [GET /sessions/current](../src/auth/sessions/sessions.controller.ts).
   The guard authenticates the opaque credential and the server. The read
   returns effective roles, permissions, active status and capabilities.
   It can update normal session activity. It never calls onboarding or
   creates an account. Provider identifiers, email and session secrets stay private.
3. [x] Use fixed server operations in `web/lib/auth/application-sessions.ts`.
   The Next.js server sends the two session credentials to the pinned API
   with a timeout, no redirects and no shared cache. Validate the response
   and pass only the allowed UI fields to the render tree.
4. [x] Share the request's session result between navigation and pages.
   The English and Arabic headers point to `/session` in the isolated pilot.
   Live identity-only and SDK API flows retain their own navigation.
5. [x] Offer device controls and the read-only `/session/tickets` pilot.
   Account editing, onboarding, portal, staff, support operations and
   administration remain unavailable to this credential.
6. [x] Require an active customer with the user role and delegated
   `read:support-tickets`. Recheck grants independently on the ticket
   request and run the existing ownership policy with the authenticated
   local ID. Return only number, status and creation time. Never accept
   a browser-selected owner. Exclude staff combinations and deleted tickets.
7. [x] Recheck a 401 in a route handler before clearing a stale cookie
   after a page read. Show distinct messages for access denial, unavailable
   items, conflicts, throttling and outages. Preserve credentials on
   temporary faults. A non-queuing browser lock serializes manual rotation
   across tabs. If locks are unavailable, prompt for fresh sign-in.
   Never retry a rotation. Replay still ends the credential family.
8. [x] Keep the host-only Secure, HttpOnly cookies and exact same-origin
   POST checks. Require a dedicated header for rotation. Suppress upstream
   errors, prevent prefetch on private links and retain no-store responses.
9. [x] Run the local regression suites and cross-check the web client
   with NestJS against disposable PostgreSQL. Hosted evidence is separate.

### Local checks

- `npm run test:sessions:postgres` exercises all nine isolated routes with
  loopback signed ID and API tokens. It covers missing scope or permission,
  immediate local grant removal, cross-owner isolation, revocation, expiry,
  blocked users, rotation races and replay. A separate loopback check used
  the Next.js transport against the same test application, before and after
  grant removal. The transport's test adapter redirected requests locally.
- `npm run test:ownership:postgres` checks the unchanged default surface
  of 406 handlers separately. Run `npm test -- --runInBand` for capability
  and unit regressions.
- In `web`, run `npm test`, `npm run typecheck`, `npm run lint`,
  `npm run build` and `npm run test:e2e -- application-sessions.spec.ts hosted-login.spec.ts`.
  The browser tests use local fixtures. No remote sign-in is involved.

### Verification record for 2026-12-30

- [x] All nine isolated handlers passed. The default PostgreSQL runs passed
  406/406 across 3,170 disposable and 3,121 rollback-only requests. Rollback
  verified all 74 tables. The web transport read the disposable test database
  through loopback NestJS before and after permission removal.
- [x] 609 Jest tests, 28 offline Action tests and 52 web tests passed.
  Both projects passed type checks and lint on the changed code.
  The production Next.js build passed.
- [x] All 115 Playwright tests passed without retries in headless Edge
  with three workers. The suite covers both isolated session scenarios,
  both identity-only login cases, stale-session routing and denial of
  the six legacy workspace paths. Run `npm run test:e2e -- --workers=3`
  with `BROWSER_CHANNEL=msedge` after building the web app.
- [x] The admin tiers fixture now supplies `priceMinor: '20000'` for EGP 200,
  matching the catalog contract. The English and Arabic layout checks passed.
- [x] The earlier quote timeout did not reproduce in the focused rerun.
  Split ratings, quote acceptance and meeting access into independent browser
  sessions. The quote test checks the displayed version, waits for the save
  response and verifies that acceptance survives a reload. Both acceptance
  and rejection of a stale version passed five consecutive runs each.
  No quote processing or billing behavior changed.

### Required before closure

- [ ] Complete the [isolated issuer, MFA and gateway checks](SESSION_01.md#remaining-staging-checks).
  Verify organizational control of the tenant and exact callback first.
  Keep the shared tenant and production login outside this test.
- [ ] Verify real browser redirects, header forwarding, cookie flags, idle
  and absolute expiry, a competing tab, remote logout, credential replay,
  recovery and the effect of revoking permissions mid-session.
- [ ] Check two isolated customers, a mixed-role user and an unlinked
  identity. Inspect server logs, browser payloads and caches for leakage.
  Verify private workspaces remain closed and rehearse
  [rollback](SESSION_01.md#rollback) before any wider rollout.
