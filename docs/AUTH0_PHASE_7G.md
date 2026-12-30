# Auth0 Phase 7G · Customer onboarding and provisioning

**Open pending isolated hosted verification.** This is a local exercise with
synthetic identities, disposable PostgreSQL and a test inbox. Live login stays
identity-only. Public staging remains anonymous. The earlier
[Phase 7F journey](AUTH0_PHASE_7F.md) and default NestJS routes remain available
independently.

The [Phase 7H rehearsal](AUTH0_PHASE_7H.md) now runs these same customer
journeys with a fresh MFA reviewer and a separate role reconciliation step.
The former direct review function has been retired. Use the 7H operator
instructions and deployment flags for current checkouts.

## Repeat the exercise

Use Node 22, Edge, Docker Desktop with Linux containers and a separate web
checkout on `web/phase-7ab` without runtime environment files. Install locked
dependencies in both checkouts. Leave loopback port 18087 free. Run from the
backend root with PostgreSQL 16 available for the native suites.

```powershell
Push-Location .tmp/phase7-web/web
npm.cmd run build
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
$env:BROWSER_CHANNEL = 'msedge'
npm.cmd run test:e2e -- --workers=3 --retries=0
Pop-Location
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs --onboarding .tmp/phase7-web/web
node --test deploy/staging/sessions/check-plan.test.mjs
npm.cmd test -- --runInBand
npm.cmd run test:auth:actions
npm.cmd run test:sessions:postgres
npm.cmd run test:ownership:postgres
```

The [runner](../deploy/staging/sessions/rehearse.mjs) creates a random
`tf7h-` project. Only the rehearsal supplies the isolated session settings,
`TARGET_ONBOARDING_MODE=local`, bootstrap switch and random OTP key.
[Enrollment SQL](../deploy/staging/sessions/enrollment.sql) runs after the
synthetic seed. It is deliberately outside the normal Prisma migrations.
Never apply this bootstrap to an existing database. The runner removes the
project, networks and volumes and checks for leftovers. Repeating with
`--browser` instead runs the original session journey with enrollment disabled.

## Nine local steps

1. **Isolate onboarding.** Nest registers the customer module only on opt-in.
   The session configuration requires the isolated issuer and client,
   disabled jobs and WhatsApp, and a separate OTP secret. The private
   gateway checks exact paths, verbs and mTLS. Nest checks the BFF secret
   and trusted client fingerprint. Public staging receives no new routes.
2. **Separate credentials.** A same-origin form starts a one-use login marked
   for enrollment. The server checks state, PKCE, nonce, signatures, issuer,
   audience, subject, verified email, freshness and customer-only claims.
   The browser receives separate Secure, HttpOnly, SameSite=Lax host cookies
   for an opaque onboarding token and browser secret. PostgreSQL stores their
   combined digest, issuer, subject, client and fixed expiry of at most ten
   minutes. Successful writes rotate the token. Cancel, replacement login,
   security changes and review invalidate prior access. Ordinary sessions
   accept a different credential format.
3. **Ask before creating an account.** A successful callback can create a
   restricted progress record. Only a confirmed registration creates a
   pending user, primary identity, baseline local `user` role and audit entry
   in a single transaction. Row locks, unique constraints and serializable
   retries protect simultaneous submissions. A second tab can resume saved
   progress through fresh authentication.
4. **Check ownership on each step.** Resume only an exact pending primary
   subject under the same issuer and verified email. Active accounts use
   ordinary login. Reject conflicts and held, deleted, linked, suspended,
   revoked or legacy-reserved associations. Never merge by email. Google
   identities require fresh MFA. Use the recovery page for manual help.
5. **Record profile and consent.** Collect the customer's name, optional
   city and profession, preferred English or Arabic, and both explicit
   test policy acceptances. Persist the versions and server time. The client
   cannot choose roles, account IDs, verification flags or approval state.
6. **Verify the mobile.** Normalize international numbers and check Egyptian
   +20 mobile prefixes. One six-digit challenge is bound to the rotated
   credential and current phone. PostgreSQL stores a keyed proof. The local
   delivery adapter writes only to a temporary in-memory inbox. Codes expire
   after five minutes or the credential deadline, whichever comes first.
   Five wrong guesses exhaust a challenge. A resend waits 60 seconds and
   replaces the previous proof. Ten-minute send and verification limits
   apply by account, number and client. Only successful verification creates
   a primary verified phone. A failed delivery requires fresh sign-in and
   retry after cooldown.
7. **Require manual review.** Only a complete, submitted profile enters
   `enrollment.review_queue`. Only the dedicated reviewer can use the
   review function among the application roles. It locks ownership, checks
   the pending state and verified data again, records the decision and
   invalidates the onboarding credential. Rejection deactivates the account.
   In 7H approval creates a pending reconciliation request. Activation
   follows independent confirmation of the exact baseline provider grant.
   Approval does not issue a session. A new login must present the matching
   provider role. The synthetic issuer simulates the reviewed grant. This
   exercise makes no Management API writes.
8. **Render the server-selected step.** English and Arabic pages start at
   `/session/register`. The Next.js server checks the host, origin, form
   fields, private binding and response schema. It uses private no-store
   requests and fixed destinations. The URL cannot advance the workflow.
   `/complete` acknowledges receipt while review remains pending.
9. **Verify and roll back.** The browser journey exercises both outcomes,
   competing registrations, credential replay, missing browser binding,
   rejected claims, consent, incorrect codes, cooldown, resume and a fresh
   post-approval login. The [SQL suite](../deploy/staging/sessions/enrollment-test.sql)
   covers additional expiry, permission drift, reservation, phone change,
   lockout and revocation cases. The runner repeats the session pilot,
   tests service outages and checks that the public preview survives
   shutdown of the private services.

## Private API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/onboarding/current` | Read the step and optional last four digits |
| POST | `/onboarding/register` | Confirm creation of the pending account |
| PATCH | `/onboarding/profile` | Save validated profile and consent |
| POST | `/onboarding/mobile/send` | Issue a test challenge |
| POST | `/onboarding/mobile/verify` | Consume the challenge |
| POST | `/onboarding/submit` | Request review |
| DELETE | `/onboarding/current` | End restricted access and retain progress |

## Before closing Phase 7G

- [ ] Obtain an isolated tenant and verify real signed tokens, fresh social
  MFA, callbacks, grant reconciliation and denial after revocation.
- [ ] Review production migration, unique phone policy, data retention,
  abandoned registrations and cleanup of expired flows and rate buckets.
  Replace local consent text with approved, versioned documents.
- [ ] Test an approved delivery provider in a sandbox, including failures,
  resend, abuse limits, recovery and privacy. Never deploy the local inbox.
- [ ] Verify named reviewer access with MFA, separation of duties, decision
  auditing, rejection recovery and the provider role assignment procedure.
- [ ] Verify deployed Worker binding, mTLS, egress, permissions, redaction,
  monitoring, independent customer accounts and rollback before enabling
  any hosted registration traffic.
