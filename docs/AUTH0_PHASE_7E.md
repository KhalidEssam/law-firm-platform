# Auth0 Phase 7E · Private staging gateway

**Open pending hosted verification · 2026-12-30.** This is a local rehearsal.
No Worker, DNS record, server, real tenant or login setting was changed.
The hosted preview continues to serve anonymous data. Live login stays
identity-only. [Phase 7D](AUTH0_PHASE_7.md#7d--application-sessions) and
[SESSION-01](SESSION_01.md) still require isolated verification.

## Local implementation

1. **Separate deployments.** The [sessions profile](../deploy/staging/sessions/compose.local.yaml)
   adds a second NestJS process and a private Caddy gateway. The private
   process has no published port. Only the public preview binds to loopback.
   Isolated mode pins the issuer, audience and one confidential client.
   Jobs, service clients, role writes and Management credentials stay disabled.
2. **Mutual TLS.** The [gateway](../deploy/staging/sessions/Caddyfile)
   checks the server name and requires a client certificate issued by the
   dedicated test authority. The gateway and client see only their respective
   keys and trust bundles. NestJS also requires the server-only BFF key.
3. **Exact routes.** Match the original URI and method. Reject query strings,
   alternate spellings and other paths. Require JSON for the callback.
   The [public gateway](../deploy/staging/Caddyfile) has no session route.

   | Method | Allowed paths |
   | --- | --- |
   | GET | `/sessions`, `/sessions/current`, `/sessions/current/tickets` |
   | POST | `/sessions/start`, `/sessions/callback`, `/sessions/rotate` |
   | DELETE | `/sessions/current`, `/sessions/all`, `/sessions/{lowercase UUIDv4}` |

4. **Request and response handling.** Rebuild upstream headers, assign a new
   request ID, limit headers to 16 KB and bodies to 8 KB, and bound proxy
   timeouts. Drop browser cookies, CORS grants, upstream redirects and
   Set-Cookie responses. Apply private, no-store caching. The web app owns
   the secure HttpOnly cookies. Only start and callback precede authentication.
5. **Restricted issuer access.** Docker resolves the staging issuer name to
   an [internal TLS relay](../deploy/staging/sessions/Egress.Caddyfile).
   Only `GET /.well-known/jwks.json` and `POST /oauth/token` reach the
   [synthetic issuer](../deploy/staging/sessions/issuer.mjs). NestJS has no
   default internet route. The simulator signs test tokens locally.
6. **PostgreSQL permissions.** Apply [permissions.sql](../deploy/staging/sessions/permissions.sql)
   once after migrations in an empty, dedicated cluster. The migration
   owner creates the roles. Only the test seed enables a runtime login here.
   Keep the lock function owner without login or role memberships.
   `session_guard.lock_owner` locks account then identity under a fixed search
   path. NestJS reads current grants and a limited identity projection.
   It filters ticket ownership and returns only number, status and creation
   date. SQL limits accessible columns. Row ownership is enforced in NestJS.
   The runtime can mutate session state and append audit events, reading
   only the event ID. Startup compares effective public-schema table and
   column grants with the expected set via `session_guard.ready()`.
7. **Next.js transport.** The companion web branch uses the Worker
   `SESSION_MTLS.fetch` binding exclusively for
   `https://sessions-staging.rwaq.app`. Missing settings or a failed binding
   close access. The public API remains separate. The Worker replaces the
   caller's fingerprint with a keyed digest of the edge client address.
   Browser credentials and caller-supplied forwarding headers stay out
   of the session API. See `web/docs/PUBLIC_STAGING.md` on the web branch.
8. **Traffic and privacy.** [Per-process counters](../src/auth/sessions/session-traffic.ts)
   keep at most 4,096 buckets per minute. Each client gets 35 starts,
   45 callbacks and 90 calls per other operation. A session gets five
   rotations, 30 ticket reads and 75 reads per other read operation.
   Revocations and logouts share 15 per user. The general Nest throttle
   also applies. Caddy removes request and response headers from access
   logs. Application logs omit sensitive headers and session payloads.
9. **Failure and rollback tests.** The [runner](../deploy/staging/sessions/rehearse.mjs)
   uses a random Compose project, ephemeral credentials, test certificates
   and two synthetic customers. It tests the [gateway contract](../deploy/staging/sessions/probe.mjs),
   interrupts dependencies, stops private services and rechecks the
   anonymous preview. It removes its own containers and volumes on exit.

## Repeat locally

Use Node 22 and local Docker with Linux containers, Compose supporting
`!override`, PostgreSQL 16 and Caddy 2. Leave loopback port 18087 available.
Run from the backend root. Do not copy the rehearsal overlay, generated
certificates, fixture SQL or simulated issuer into a hosted deployment.

```sh
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs
npm run test:sessions:postgres
npm run test:ownership:postgres
npm test -- --runInBand
npm run test:auth:actions
```

Set `PG_BIN` to the PostgreSQL 16 binaries for the native tests when needed.
Run the web commands in the companion checkout following its staging guide.
The browser tests use a simulated Worker binding. The Docker probe uses real
mTLS independently of that fixture.

## Local verification

- [x] All nine gateway routes passed with the restricted login. Checked
  signed exchange, replay, rotation, rate limits, device and global logout,
  and ticket separation. Missing, expired and untrusted client certificates
  failed. Invalid paths, methods, headers and oversized callback failed.
- [x] The gateway denied 406 default handlers plus Prometheus. Separately,
  the default PostgreSQL contract suite passed 406/406 in 3,170 requests.
- [x] PostgreSQL refused 12 forbidden runtime operations and a preview
  read of session data. The readiness function rejected six grant changes,
  including a PUBLIC grant, excess session updates and missing audit rights.
- [x] Missing transaction INSERT, stopped issuer and stopped database
  yielded no credential. Verified a replay event, checked service logs for
  sensitive markers and restored public-only service.
- [x] Passed 611 backend Jest tests across 39 suites, 28 offline Action
  tests, the native signed-issuer session suite and 54 web tests. The
  Next.js production build and type checks passed. Verified cleanup of
  the disposable Docker containers and volumes.
- [x] Headless Edge passed 113/115 on the first full run and 114/115 on
  the second. Intermittent failures involved sign-in navigation and a stale
  profile form. The test helper now allows 15 seconds for the issuer redirect
  chain. All nine focused cases passed serially, including every earlier
  failure. The final full run on 2026-12-30 passed **115/115** with
  two workers and zero retries. In the web checkout, set
  `BROWSER_CHANNEL=msedge` and run
  `npm run test:e2e -- --workers=2 --retries=0` after building.

## Required before closure

- [ ] Verify control of an isolated tenant, real signed claims, callback,
  MFA, account recovery and test identities per [Phase 7C](AUTH0_PHASE_7.md#7c--isolated-token-verification).
  The shared tenant is outside this pilot.
- [ ] Review a dedicated hosted deployment with a DNS-only gateway, server
  certificate, dedicated client authority and one Worker certificate.
  Verify strict host checks, the real outbound binding and trusted edge IP.
  Schedule expiry alerts at 30 and 7 days. Test the replacement certificate,
  remove the previous trust path and verify rejection of the retired key.
- [ ] Configure verified HTTPS to the approved issuer, restrict destination
  and paths, and deny arbitrary outbound access. Verify the actual hosted
  database grants, startup refusal and backup restoration. Use a separate
  runtime credential delivered through secret storage.
- [ ] Verify two customers, role removal, revocation, replay, cookie flags,
  redirects, cache behavior and log privacy through the deployed Worker.
  Verify capacity and shared throttling before increasing replica count.
  Alert on denied certificates, 429s, 5xx, issuer errors, audit failures
  and readiness failures. Keep identifiers and credentials out of alerts.
- [ ] Rehearse rollback. Disable private ingress, restore the known public
  Worker, invalidate sessions and pending transactions, retire the client
  certificate and rotate the BFF key. Stop private services, retain audit
  records and test anonymous preview access and session denial again.
  Keep workspace expansion and live login changes out of this phase.
