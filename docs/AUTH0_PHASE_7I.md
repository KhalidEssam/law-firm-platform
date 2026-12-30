# Auth0 Phase 7I · Authenticated customer workspaces

**Open.** Milestone 7I-A is implemented and verified locally. The hosted
preview remains anonymous and live login remains identity-only. No Auth0
roles, scopes, clients, callbacks, Actions or deployment settings changed.

## 7I-A · Access matrix

A customer can read their own account overview without purchasing a plan.
A valid application session must resolve to an active human account with
the baseline `user` role in both signed and current local grants. Additional
customer roles are limited to `client` and `subscriber`. Neither is assigned
by this change. A business role or an unused quota alone confers no access.

| Principal or change | Dashboard and profile | Ticket summaries |
| --- | --- | --- |
| Active customer with `user` | Own records only | Own records with delegated and local `read:support-tickets` |
| Same customer with `client`, `subscriber` or both | Same | Same |
| `client` or `subscriber` without `user` | Deny | Deny |
| Staff, service identity or mixed customer and staff roles | Deny | Deny |
| Pending, suspended, deleted or revoked account or identity | Deny | Deny |
| Anonymous, onboarding-only, expired, rotated-out or revoked credential | Deny | Deny |
| Customer loses the support permission | Retain self-service | Deny |
| Customer loses the baseline role or gains a staff grant | Deny on next request | Deny on next request |

The matrix applies to the local workspace pilot. A valid session is required
for each request. The read-only pages add no separate MFA prompt. Existing
session rules for linked, social and privileged logins still apply. The
customer reads require no membership, payment, quota or broad `read:users`
permission. Profile edits and all new business operations remain disabled.

## Request flow

1. The Next.js server retrieves the application session from its host-only
   cookie. It checks the current capabilities before rendering either page.
   The optional `capabilities.customer` object contains `dashboard`, `profile`
   and `editProfile`. The last is always false. The existing portal, account,
   work and admin flags remain false.
2. The private gateway accepts only the two exact GET paths below in the
   workspace pilot. It rejects query strings, alternate paths and writes.
   Next.js ignores browser-supplied account selectors and sends no user ID.
   The public gateway and Worker expose neither private API path.
3. NestJS verifies the gateway caller, application credential and current
   grants. It independently enforces the [customer policy](../src/auth/sessions/customer-policy.ts).
   The [workspace service](../src/auth/sessions/customer-workspace.ts)
   rejects bodies and selectors and uses the authenticated principal.
4. The [database function](../deploy/staging/sessions/migrations/customer-read.sql)
   checks the session ID, account, credential digest, expiry, active identity,
   current roles and emergency stop in one query. A non-login reader has
   limited column grants. The session runtime receives execution rights
   without direct access to the new profile columns. The capability check
   returns no personal values.
5. The server validates strict response fields. Pages use private no-store
   responses, no private link prefetch and English or Arabic text. Access
   denial, expiry and upstream failures do not display stale personal data.

| Next.js page | Private NestJS GET | Returned fields |
| --- | --- | --- |
| `/session/dashboard` | `/customer/dashboard` | Full name, email and mobile verification flags, active session count |
| `/session/profile` | `/customer/profile` | Full name, city, profession and the two verification flags |

No email address, phone number, database ID, identity subject, raw role list,
case information, financial amount or storage metadata is included in either
customer response. Session controls stay at `/session`. Ticket summaries stay
at `/session/tickets`. The staff support queue is separate.

## Repeat locally

Follow the [Phase 7H prerequisites](AUTH0_PHASE_7H.md#reproduce-the-integration).
Use a dedicated web checkout without environment files. From the backend root
run the following commands with Node 22, Edge, PostgreSQL 16 and Docker Desktop.

```powershell
Push-Location .tmp/phase7-web/web
$env:BROWSER_CHANNEL = 'msedge'
npm.cmd run build
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test:e2e -- --workers=3 --retries=0
Pop-Location
node node_modules/typescript/bin/tsc --noEmit --project tsconfig.eslint.json
npm.cmd test -- --runInBand
npm.cmd run test:auth:actions
npm.cmd run test:sessions:postgres
npm.cmd run test:ownership:postgres
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs --workspace .tmp/phase7-web/web
node deploy/staging/sessions/rehearse.mjs
```

The workspace runner creates a disposable `tf7ia-` project. Only this mode
selects `TARGET_CUSTOMER_MODE=read-only` and installs the customer projection
after the local 7H enrollment schema. The runner applies it twice and checks
for permission drift. Never apply the test fixture SQL to an existing database.
Run the commands sequentially because they share loopback port 18087.
Omit `--workspace` to verify that the original private pilot returns 404
for both customer paths. The session and onboarding controls retain their
own deployment switches. There is no automatic hosted activation.

## Local evidence · 2026-12-30

- [x] Backend and web type checks, changed backend lint, web lint and both
  builds passed. Regression runs passed 644 Jest, 28 Action and 57 web tests.
  The full Playwright suite passed 115 tests with zero retries.
- [x] The native PostgreSQL session suite passed. All 406 default handlers
  passed in 3,170 requests. Optional routes are counted separately.
- [x] The dedicated browser journey passed both customer reads, nine session
  operations and seven onboarding operations using a synthetic signed issuer.
  It covered a newly approved account, an MFA reviewer, two independent
  customers, a mixed-role denial and a 390-pixel Arabic viewport.
- [x] Database tests rejected mismatched account, credential and session
  combinations, consumed credentials and unintended privileges. A role
  change during a session blocked the next customer read. Removing ticket
  access preserved the dashboard and removed the ticket link.
- [x] The gateway rejected private API access from the public preview,
  selectors, wrong verbs and invalid credentials. The rehearsal also passed
  database restoration, certificate rotation, emergency revocation, log
  privacy, anonymous rollback and disposable resource cleanup.

## Remaining milestones

- [ ] **7I-B** Review service-specific roles, membership and quotas before
  enabling consultations, opinions, litigation and calls. Preserve access
  to existing records separately from eligibility to create new requests.
- [ ] **7I-C** Review owner-only document, billing, notification and support
  projections. Keep production settlement, charging and permanent purge off.
- [ ] **7I-D** Review mutations, reauthentication, duplicate prevention,
  recovery and full cross-module regression before activation.
- [ ] Verify real signed identities, private Worker binding, gateway,
  database isolation, account recovery and rollback on isolated hosted
  staging. Keep [7H](AUTH0_PHASE_7H.md) and Phase 7I open pending that evidence.
