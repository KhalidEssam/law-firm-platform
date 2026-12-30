# Auth0 Phase 7F · Browser-to-database integration

**Open pending isolated hosted verification.** Live login stays identity-only.
The hosted preview stays anonymous. This rehearsal never contacts an Auth0
tenant, configures DNS, uploads certificates or deploys a Worker.

## Reproduce locally

Use Node 22, Docker Desktop with Linux containers, PostgreSQL 16, headless
Edge and the companion `web/phase-7ab` checkout. Build the API image as
described in [Phase 7E](AUTH0_PHASE_7E.md#repeat-locally). Leave loopback port
18087 available. Use a dedicated web checkout without runtime environment
files. The example assumes the web worktree is at `.tmp/phase7-web`.

```powershell
Push-Location .tmp/phase7-web/web
$env:BROWSER_CHANNEL = 'msedge'
npm ci
npm run build
npm test
npm run typecheck
npm run lint
npm run test:e2e -- --workers=3 --retries=0
Pop-Location
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs --browser .tmp/phase7-web/web
node --test deploy/staging/sessions/check-plan.test.mjs
npm run test:sessions:postgres
npm run test:ownership:postgres
```

The browser journey runs as a separate Playwright program because it needs
Docker and both checkouts. The normal web suite still uses isolated fixtures.
The [runner](../deploy/staging/sessions/rehearse.mjs) creates a random
`tf7f-` project and removes its containers and volumes in cleanup. It ignores
the project's database credentials. The native PostgreSQL suites use their
own disposable clusters.

## Nine local steps

1. **Connect the stack.** The [driver](../deploy/staging/sessions/browser-runner.mjs)
   forks the web branch's `tests/session-journey.mjs`. A dedicated Edge
   process maps the web and issuer names to a local HTTPS listener with a
   temporary public-key pin. Other browser destinations are blocked. The
   actual staging Worker policy wraps a production Next.js server on loopback.
   A [Docker transport](../deploy/staging/sessions/browser-transport.mjs)
   implements the binding's fetch interface over private pipes. It presents
   the Worker test certificate to Caddy, which calls NestJS using the
   restricted PostgreSQL runtime. Session responses come from the API.
2. **Sign in through the browser.** Exercise the form, issuer redirect,
   one-use authorization code, S256 PKCE, state, nonce, RS256 signatures,
   subject and session cookie. The [issuer](../deploy/staging/sessions/issuer.mjs)
   selects synthetic identities through an internal test harness. No human
   password or MFA challenge is collected. The browser checks secure,
   HttpOnly, host-only, SameSite=Lax cookies and private responses.
3. **Check eligibility.** Use [six synthetic accounts](../deploy/staging/sessions/browser.sql).
   Deny unknown subjects, a matching email under another subject, pending
   and suspended customers, a revoked identity and a linked identity without
   signed MFA evidence. Exercise cancellation, expired signed access tokens
   and nonce mismatch. Confirm a
   linked identity with fresh simulated evidence can proceed. Recount
   accounts and associations after the run.
4. **Recheck access.** Transfer a ticket between two test customers, reverse
   the transfer, remove and restore a permission, remove a role, suspend
   a customer and revoke a linked identity. Only the fixture process performs
   these writes. Check the customer view after each change.
5. **Exercise the session lifecycle.** Cover the browser lock across tabs,
   one rotation, replay invalidating the replacement, idle expiry, the
   absolute deadline, remote revocation, current logout and global logout.
   The fixture advances deadlines in PostgreSQL and preserves the constraint
   that idle expiry cannot exceed absolute expiry.
6. **Keep the pilot narrow.** Verify English and Arabic ticket summaries,
   RTL layout, device controls and denial of account, onboarding, portal,
   admin, work, support and legacy login routes before and after sign-in.
   Inspect session responses and logs for credential and private-data markers.
7. **Check hosted prerequisites offline.** The [plan validator](../deploy/staging/sessions/check-plan.mjs)
   accepts non-secret metadata. Copy the [example](../deploy/staging/sessions/hosted-plan.example.json)
   outside the repository, retaining the pinned endpoints and restrictions.
   Supply only secret reference names, never values. Run
   `node deploy/staging/sessions/check-plan.mjs <reviewed-plan.json>`.
   Without an argument it deliberately blocks on the incomplete example.
   It checks client separation, the Action's client, RS256 configuration,
   scopes, callback, DNS-only gateway, mTLS binding, distinct secret references,
   certificate expiry beyond 30 days, restricted egress and disabled writes.
   It cannot verify an operator's assertions or activate anything.
8. **Fail safely and restore service.** Temporarily withhold the client
   certificate, stop the private gateway and stop PostgreSQL. Check that
   private reads reveal no tickets and recover after each service returns.
   Interrupt the issuer relay between authorization and exchange. Require a
   fresh successful sign-in after recovery. Restart only the affected
   services so bootstrap and certificate generation never rerun on used data.
9. **Check rollback.** Confirm all nine session operations were exercised,
   session revocation was persisted, no new identity links were created and
   no test session remains active. Run the existing gateway and database
   denial suite, stop the private services and repeat the public smoke test.

## Browser issue fixed

The previous browser fixture read session pages with a preloaded cookie.
A real form submission in Edge produced a null Origin with the blanket
`no-referrer` document policy and the server refused it. The isolated
Worker now uses `same-origin` for successful HTML documents from which a
user can navigate to session controls. It removes the incoming Referer
before forwarding to Next.js. The callback and redirects retain their
no-referrer policy. Missing, null and foreign origins remain forbidden for
session mutations. Public-preview and live configurations are unchanged.

## Local verification on 2026-12-30

- [x] The separate headless Edge journey exercised all nine successful
  operations through Next.js, mTLS, Caddy, NestJS and PostgreSQL. Both
  languages, two ticket owners, eligibility checks, simulated MFA, role
  and permission changes, replay, revocation, expiry and outages passed.
  All six original users and six associations remained. There were no
  active sessions at the end of the browser run.
- [x] The direct gateway suite also passed all nine operations. It denied
  406 default routes plus metrics. Verified the public preview during
  private gateway failure and after rollback, 13 denied SQL operations,
  six grant changes, replay audit records and log privacy.
- [x] The native signed-session test and the separate PostgreSQL contract
  suite passed, including 406/406 default routes across 3,170 requests.
  Passed 611 Jest tests, 28 offline Action tests, 54 web unit tests, the
  production Next.js build, type checks and lint. All three offline plan
  tests passed. The incomplete example correctly blocked hosted activation.
- [x] Two initial Edge runs each passed 114/115. The stale quote check
  timed out. Waiting for the server action revealed that no submission
  reached the server and the required checkbox was unchecked. The web test
  now checks keyboard confirmation before submitting, waits for the actual
  response and verifies after reload that the newer quote is still pending.
  Quote processing is unchanged. The final complete Edge run passed
  **115/115** in four minutes with three workers and zero retries.
- [x] Fixed a teardown race by waiting for the temporary client to exit
  before Compose removes the mounted certificate volume. The runner checks
  all three resource types by project label. An independent Docker check
  confirmed no Phase 7F containers, volumes or networks remained.

## Before closure

- [ ] Verify company control of the isolated tenant, the dedicated web client,
  the exact callback and the signed Action claims including MFA. Keep the
  Phase 7C native verifier separate. Do not substitute the shared tenant.
- [ ] Verify actual Cloudflare binding, DNS, certificate rotation and expiry
  alerts, proxy header provenance, private ingress and HTTPS issuer egress.
- [ ] Repeat the browser scenarios with real staging sign-ins and reviewed
  disposable accounts. Check recovery, session boundaries, capacity, logs,
  caches and restricted PostgreSQL grants. Confirm the user cannot acquire
  account, mobile, purchase, payment, staff or administrative access.
- [ ] Rehearse [hosted rollback](AUTH0_PHASE_7E.md#required-before-closure)
  and verify both the restored public preview and unchanged live login.
  Keep SESSION-01, 7C, 7D and 7E open pending their own hosted evidence.
