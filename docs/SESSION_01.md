# SESSION-01 · Target Firm application sessions

**Open · 2026-12-30.** The local implementation is disabled by default. Live
login, the public preview, its gateway and the Auth0 tenant are unchanged.
An isolated EU issuer is still unavailable. See [Phase 7C](AUTH0_PHASE_7.md).

## Scope and trust boundaries

1. **Policy.** Auth0 authenticates a person. NestJS accepts a one-use code
   exchange for a pre-existing active account. Only the exact issuer and
   full subject can identify the account. A matching email, arbitrary bearer
   or stale provider session cannot create an application session. This
   pilot does not onboard new users or unlock workspaces.
2. **Persistence.** The [additive migration](../prisma/migrations/20261230130000_application_sessions/migration.sql)
   adds LoginTransaction, ApplicationSession, SessionCredential, SessionEpoch
   and SessionEvent. Legacy Session stays available for reporting. Never
   import legacy refresh tokens. Events contain a session ID, time and reason.
   Restrict database access to session metadata. A hard account deletion
   cascades to session events. Review retention separately before production.
3. **Credentials.** The [session service](../src/auth/sessions/application-sessions.ts)
   issues 32 random bytes per opaque credential. Only digests enter the database.
   Each browser session is a credential family with one active member.
   Account locks serialize concurrent changes. A new session above the limit
   ends the oldest active session. Customer limits are 30 minutes idle,
   12 hours absolute and five devices. Any effective staff role selects
   15 minutes, eight hours and three devices. The signed API grant expiry
   caps both absolute lifetimes.
4. **Authentication.** The [OIDC adapter](../src/auth/sessions/session-oidc.ts)
   binds state, browser secret, PKCE S256 and nonce to a five-minute transaction.
   The callback claims it atomically before any remote exchange. It validates
   signed RS256 ID and API tokens using pinned issuer keys, exact client,
   audience, subject, verified email, grant type, scope and fresh authentication
   time. The only requested API permission is `read:support-tickets`.
   The ID token is never accepted at an API endpoint. No offline grant or
   provider refresh token is required. No tokens or codes belong in logs.
5. **Authorization.** In isolated mode private human requests require the
   application credential and an authenticated Next.js server. Direct user
   JWTs are denied. Service token policy remains separate. Every request
   rechecks identity eligibility, account status, session versions, expiry
   and the intersection of the original effective grants with current
   local grants. Existing role, permission and ownership checks still run.
   Upstream grant changes can lag until the signed grant expires. Revoke
   affected local sessions immediately when responding to an incident.
6. **Renewal and replay.** Activity advances the idle deadline only. Explicit
   rotation consumes the prior digest and creates its successor atomically.
   Reusing a consumed credential terminates that family, including the
   successor. Never automatically retry rotation. Concurrent rotations can
   require signing in again. Remote device logout and logout-all require
   authentication in the last five minutes. Logout-all also advances the
   account version and rejects earlier outstanding sign-in transactions.
7. **Identity lifecycle.** Database triggers advance versions and end sessions
   on security-relevant account and identity changes, including unlink and
   restoration. A restored login still has to pass the original five-second
   cutoff. Linked, federated and staff logins require a fresh signed MFA
   timestamp. Existing identity challenges still require their own verified
   proofs and exact initiating credential. Confirmation rechecks the
   credential under the owner lock. The new relink scope is `target_firm`.
   It ends Target Firm sessions for the affected identity. Provider SSO and
   other Auth0 applications are unaffected. The default flow retains
   `all_apps` and its existing remote revoker. Never mix the two modes on
   a database accepting authentication traffic.
8. **Web.** The companion changes are on `web/phase-7ab` in
   `web/app/session` and `web/lib/auth/application-sessions.ts`.
   The bilingual device page lists session times and supports rotation,
   device removal and logout. Next.js owns separate secure, host-only,
   HTTP-only SameSite=Lax cookies. Mutations require a same-origin POST.
   The browser never receives provider tokens or the server key. The
   existing anonymous Worker blocks these paths. Other private routes stay
   unavailable during this pilot.
9. **Verification.** See local evidence and remaining staging checks below.

## API surface when enabled

All nine handlers, including the two [Phase 7D reads](AUTH0_PHASE_7.md#7d--application-sessions),
require the server-only `x-session-bff` key and a 64-character lowercase hex
`x-session-client` value generated by the staging Worker for rate limiting.
The [Phase 7E gateway](AUTH0_PHASE_7E.md) requires a trusted client certificate.
Use the dedicated `session_runtime` login after installing the isolated
database permissions and lock function. NestJS checks `session_guard.ready()`
at startup in isolated mode. Only the
first two operate before an application credential exists. Pass the opaque
credential as a bearer from Next.js only. Do not forward browser headers.

| Method | Path | Result |
| --- | --- | --- |
| POST | `/sessions/start` | Fixed authorization redirect and browser binding |
| POST | `/sessions/callback` | Exchange code, state and browser binding once |
| GET | `/sessions/current` | Active status, effective grants and the workspace capabilities for this request |
| GET | `/sessions/current/tickets` | Up to ten of the current customer's ticket numbers, statuses and creation times |
| GET | `/sessions` | Owner's live sessions with current marker |
| POST | `/sessions/rotate` | Replacement credential with original deadline |
| DELETE | `/sessions/current` | Sign out here |
| DELETE | `/sessions/:id` | End one owned session by UUID |
| DELETE | `/sessions/all` | End this account's Target Firm sessions |

## Local evidence

The [Phase 7F browser rehearsal](AUTH0_PHASE_7F.md) connects the web app,
private Caddy gateway and restricted database login. It uses synthetic
identity evidence. Keep the hosted checks below open.

- [x] `npm run test:sessions:postgres` exercised all nine handlers against
  disposable PostgreSQL 16, an in-process NestJS application and a separate
  loopback RSA issuer with PKCE, JWKS and signed ID and access tokens. It
  covered invalid credentials, mismatched subjects, wrong client or audience,
  stale authentication, callback and rotation races, replay, expiration,
  access boundaries, logout, version changes and restoration. Identity
  mutations in that test are database fixtures. The dedicated challenge
  suite covers the two-proof workflow separately.
- [x] `npm run test:auth:postgres` passed 74 tests. `npm run test:auth:actions`
  passed 28 offline tests. NestJS Jest passed 601 tests. TypeScript passed.
- [x] `npm run test:auth:browser` passed 11 fixture-based browser tests,
  including separate consent and payloads for the two relink scopes.
  The legacy login-methods shell uses its existing bearer client. Keep
  that shell off the isolated gateway until the web identity settings
  flow can use the authenticated server and complete both proofs.
- [x] `npm run test:ownership:postgres` with the default mode passed 406/406
  handlers across 3,170 requests. The `--local-rollback` rehearsal passed
  406/406 across 3,121 requests, preserving all 74 original table fingerprints
  and the checked sequence. No persistent local migration was applied.
- [x] Next.js passed 49 tests, lint, type checking and production build.
  Web route tests use mocked API responses. No real Auth0 login was performed.

## Remaining staging checks

- [ ] Verify organizational ownership of `target-firm-staging.eu.auth0.com`.
  Register a dedicated confidential web client with the exact callback
  `https://target-firm-staging.rwaq.app/session/callback`, RS256 and code
  flow with PKCE. Configure the API audience `urn:target-firm:api`, RBAC
  permissions and per-client access. Do not reuse the Phase 7C Native client.
- [ ] Review and test the [unbound application Action](../scripts/auth0/application-session.js)
  with its `SESSION_CLIENT_ID` secret. It reads only actual MFA methods.
  Verify the available MFA challenge policy on the intended plan. Bind only
  in isolation after the required challenge. Missing evidence must deny
  access. Never relax checks to accommodate a trial. The dedicated
  reauthentication flow remains separate. Test real database and Google
  identities, silent SSO, recovery, unlink and restoration across devices.
- [ ] Snapshot and rehearse the isolated database. Apply migrations and
  generate Prisma Client. Provision disposable reviewed active users.
  Set `TARGET_SESSION_MODE=isolated` in the process environment before
  Nest imports modules. Set `AUTH0_DOMAIN` to the exact HTTPS staging origin,
  `AUTH0_AUDIENCE` to the API identifier and `AUTH0_ALLOWED_CLIENT_IDS`
  to the sole `SESSION_CLIENT_ID`. Store `SESSION_CLIENT_SECRET` in NestJS
  only. Set a distinct random 32-byte base64url `SESSION_BFF_KEY` on both
  servers. Keep role writes disabled. Keep Management credentials out.
- [ ] Review private gateway reachability and IAM, JWKS egress and database
  grants separately. Prevent public header spoofing. Redact codes, tokens,
  cookies, state and BFF headers in gateway and application telemetry.
  Only the future isolated web deployment may set `TARGET_SESSION_MODE=isolated`
  with `PUBLIC_CATALOG_PREVIEW=false` and `AUTH0_MODE=disabled`. Keep the
  pinned staging origins. Verify cookie and origin behavior in real browsers,
  duplicate requests, device controls, isolation and database lock latency.
- [ ] Before rollout, test incident revocation and cleanup of expired session
  data under the approved retention policy. Verify MFA and account recovery
  independently before lifting any staging gate.

## Rollback

Disable ingress first. End all isolated sessions, invalidate pending login
transactions and rotate the BFF key. Restore the anonymous preview and
previous API configuration as a pair with session secrets removed. Revert
only isolated Action bindings. Preserve the additive tables for review or
restore a verified isolated snapshot. Do not route isolated users to a
legacy bearer-only API during rollback.
