# Auth0 Phase 7H · Hosted readiness and operational controls

**Open pending isolated hosted verification.** This phase runs in the
disposable local simulator. It makes no Auth0, DNS, AWS, Cloudflare or live
login changes. It does not send messages or assign external roles.

## Reproduce the integration

Use Node 22, Docker Desktop with Linux containers, PostgreSQL 16 and Edge.
Install locked dependencies in both checkouts. The companion branch is
`web/phase-7ab`. Keep port 18087 free and use a web checkout without runtime
environment files. Run the following from the backend root.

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
node --test deploy/staging/sessions/check-plan.test.mjs deploy/staging/sessions/operator.test.mjs
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs --onboarding .tmp/phase7-web/web
```

The older image tag is shared by the local rehearsals. Rebuild it from the
current source. The [runner](../deploy/staging/sessions/rehearse.mjs)
requires a local Docker socket, generates secrets in memory and uses a
random `tf7h-` project. Test identities, inbox, certificates, PostgreSQL dump
and restored database stay in the disposable environment. The runner checks
for leftover containers, networks and volumes on exit.

## Nine implementation steps

1. **Select one deployment mode.** The live SDK keeps its original defaults
   when the application session pilot is disabled. The preview Worker
   defaults to public catalog access. Only the local harness selects
   `TARGET_DEPLOYMENT_MODE=local-isolated` and `TARGET_SESSION_MODE=isolated`.
   Enrollment also requires the local onboarding and OTP switches, a
   separate key and WhatsApp disabled. Hosted activation is rejected in
   both runtimes. Never copy local mode settings into a hosted environment.
2. **Check isolated Auth0 readiness.** Run
   `node deploy/staging/sessions/check-plan.mjs` to confirm the checked-in
   template fails closed. The optional argument is a **non-secret** reviewed
   JSON plan. The validator checks the exact issuer, audience, callback,
   PKCE, algorithm, distinct client IDs, Action binding, certificate,
   secret references and operator attestations no older than 24 hours.
   A passing offline check never activates the system or proves a real login.
3. **Exercise gateway controls.** A local Worker adapter uses mTLS to reach
   the private Caddy gateway. The public preview stays separate. Check
   the seven onboarding and nine session routes, rejection of all default
   handlers and metrics, header filtering and restricted issuer egress.
   For rotation, replace the test client trust root, restart only the gateway
   and verify the replacement works and the old certificate fails.
4. **Migrate the isolated database.** The optional
   [psql entry point](../deploy/staging/sessions/migrations/apply.sql)
   requires PostgreSQL 16+, the dedicated `target_staging` database,
   application migrations, role catalog and session permission bootstrap.
   A migration administrator applies it under an advisory lock. It loads
   revisions 1 and 2 atomically and validates version and grants on repeat
   execution. It creates no customers or synthetic reviewers. The simulator
   applies it twice over existing fixture accounts. An unversioned 7G scratch
   schema or unexpected permissions must fail review. Rebuild disposable
   fixtures from scratch. Do not overwrite an existing hosted schema.
5. **Separate delivery from verification.** The
   [delivery interface](../src/auth/onboarding/otp-delivery.ts) supports
   health checks and injected SMS and WhatsApp sandbox transports. Only
   the temporary local inbox is registered. A declared retryable response
   gets one retry with the same idempotency key. Rejection, exception and
   unknown delivery outcomes never fall back to a second provider. A
   delivery failure invalidates only its matching challenge. A customer
   restarts authentication and waits for the resend cooldown.
6. **Require an authenticated reviewer and independent reconciliation.**
   The administrator must be explicitly enrolled in the reviewer registry,
   have a current local and signed admin role, an active primary identity,
   an unexpired session and MFA within five minutes. The queue and decision
   functions recheck access. They exclude self-review and matching email.
   Record one append-only decision with a reason per subject. Rejection
   deactivates the application. Approval ends restricted access and creates
   a grant request. The account stays pending until a separate reconciler
   confirms the exact issuer, subject and sole baseline `user` grant.
   Recheck ownership, pending status, profile and consent before activation.
   The customer must then authenticate again.
7. **Operate the pilot.** Shared PostgreSQL limits cover session and
   onboarding requests in the enrollment-enabled pilot, alongside process
   limits and OTP quotas. Cleanup removes expired login transactions,
   unusable session credentials, stale OTP proofs, old counters and
   abandoned unregistered flows. It retains active replay markers,
   registered accounts, consent, decisions and session events. The local
   policy clears abandoned unverified numbers after 24 hours and expires
   aggregate monitoring events after 30 days. Scheduled jobs remain disabled.
8. **Test the boundaries.** Exercise signed synthetic logins in separate
   browser contexts, missing or stale MFA, role removal, duplicate decisions,
   provider grant drift, failed delivery, session replay, mobile verification,
   device logout, outages and recovery. Restore a PostgreSQL dump into
   `restore_test` and verify decision count and runtime permission checks
   without overwriting the source.
9. **Rehearse emergency shutdown.** Stop private ingress and session writers
   first. Invalidate sessions, login attempts and onboarding credentials.
   Confirm the public catalog still responds, the old credentials cannot
   be used, and audit history survives. Remove the disposable environment.

## Operator boundaries

| Principal | Permitted operation |
| --- | --- |
| `session_runtime` | Customer session and enrollment operations, shared limits and delivery failure handling |
| `enrollment_owner` | Non-login owner of fixed-path database functions |
| `enrollment_reviewer` | List the authorized queue and record an MFA-backed decision |
| `enrollment_reconciler` | Read pending requests and report independently observed baseline grants |
| `enrollment_operator` | Inspect aggregate health, run cleanup and stop the pilot |

The [operator adapters](../deploy/staging/sessions/operator.mjs) accept
separate restricted PostgreSQL clients. Never give the customer runtime
a reviewer, reconciliation or operator connection. Reviewer proof and
SQL parameters must stay out of logs. The browser harness exercises the
same SQL functions under separate roles. No administrator endpoint has
been added to the customer gateway.

Use `verified` for approval or `identity_mismatch`, `incomplete` or `policy`
for rejection. On missing provider grants, leave the customer pending.
An authorized operator must resolve the source of the discrepancy before
repeating a read-back. A provider outage leaves the request outstanding.
The local rehearsal supplies synthetic grant responses. No provider writes
or automatic retries against Auth0 are enabled.

For a restricted operator, `SELECT * FROM enrollment.health` returns counts
and the stop flag. The [monitor](../deploy/staging/sessions/monitor.mjs)
accepts a bounded gateway log window, those counts and certificate expiry.
It emits counts and alert names only. Investigate missing data, repeated
denials, throttling, upstream errors, stale flows, grant mismatches, delivery
errors and pending grants. Certificate alerts use 30 and 7 day thresholds.
Use `SELECT enrollment.cleanup()` after reviewing retention policy.
The emergency procedure `SELECT enrollment.emergency_stop()` latches a
stop flag. Never use the test fixture scripts for incident response.

## Local evidence · 2026-12-30

- [x] Backend type checks, changed-file lint, 632 Jest tests, 28 offline
  Action tests and six plan, monitoring and operator adapter tests passed.
- [x] Next.js production build, type check, lint and 55 web tests passed.
  Edge passed 115 of 115 Playwright scenarios with three workers and no retries.
- [x] Native PostgreSQL passed the session suite and 406 of 406 default HTTP
  handlers in 3,170 requests. The Docker journey passed all nine session and
  seven onboarding operations. The private gateway denied all default routes
  and metrics.
- [x] The disposable database accepted the migration twice. The restored
  copy held both decisions and passed both runtime permission checks.
  The monitor summarized 718 local gateway requests, including deliberately
  induced denials, throttling and upstream errors.
- [x] An initial rotation attempt restarted the one-time seed container.
  Its empty-database check stopped the attempt. The revised run restarted
  only the gateway, accepted the replacement certificate, rejected the old
  certificate, passed cleanup and revocation checks, and verified public
  preview access after shutdown. No project containers, networks or
  volumes remained.
- [x] The unfilled hosted plan failed the offline check as intended.

## Hosted activation remains blocked

- [ ] Establish company control of an isolated EU tenant and dedicated clients.
  Verify signed claims, MFA, PKCE, callbacks, logout and recovery on actual
  test accounts. The shared tenant remains outside the pilot.
- [ ] Review the real database migration and grants, reviewer enrollment,
  service identities, retention, approved consent versions, backups and
  isolated restore. Verify permission removal during active review.
- [ ] Configure and verify an approved provider sandbox and read-only grant
  integration. Test failed delivery, abuse prevention and recovery without
  accepting test inbox credentials or synthetic claims.
- [ ] Verify Worker binding, DNS-only gateway, certificate lifecycle, issuer
  egress, headers, redaction, alert delivery, scheduled maintenance and
  capacity. No hosted scheduler or external alert destination is configured.
- [ ] Rehearse hosted rollback with a verified public Worker version, isolated
  secret rotation, retirement of the old client certificate and independent
  checks of anonymous preview and unchanged live login. Preserve evidence.
- [ ] Review a separate activation change. Keep 7C through 7H and SESSION-01
  open until each has its own evidence. Wider workspace access belongs to 7I.
