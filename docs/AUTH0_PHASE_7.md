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
- [ ] **7C–7I.** Resolve the [Phase 6 hosted verification](AUTH0_PHASE_6.md)
  prerequisite before registering isolated callback and logout URLs or
  activating API sessions. Keep account provisioning, mobile verification,
  management writes, payments and private resources disabled on this preview.
  Reassess gateway, egress and database permissions separately before onboarding.
