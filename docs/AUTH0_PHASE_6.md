# Target firm LLC | Auth0 Phase 6

**Open as of 2026-12-29. Local verification passed. Hosted staging is blocked.** The Auth0 team lists only `rwaq` and reported its tenant limit reached. No tenant, API, grant, Action binding, test account or subscription was changed. There is no hosted token result. Keep [Phase 5](AUTH0_PHASE_5.md), AUTH-02 and AUTH-04 open.

## Implementation and review gates

- [x] **6A · Tenant configuration.** [Startup validation](../src/config/auth0.ts) requires one canonical HTTPS issuer and a delegated client allowlist. JWKS comes from the issuer. The application API has a separate audience from the Management API. Loopback HTTP is restricted to the test environment.
- [x] **6B · Identity ownership.** The [migration](../prisma/migrations/20261230120000_identity_issuer/migration.sql) keys subjects and reservations by issuer and subject. The resolver, projections, link and restoration proofs, notifications, role delivery and [manual review](../scripts/auth0/identity-history.ts) use that boundary. Unknown historical issuers reserve the subject across tenants. Email never proves ownership.
- [x] **6C · Access tokens.** [Passport](../src/auth/jwt.strategy.ts) verifies RS256 with cached and rate-limited signing keys. Require exact issuer, application audience, allowed `azp`, supported subject, valid scope string, integer issuance and expiry, a maximum 24-hour lifetime and valid optional `nbf`. The only additional audience allowed is the same issuer's userinfo endpoint. Denials before resolution return 401.
- [x] **6D · Service isolation.** Explicit service IDs default to an empty list. A service needs a client-credentials token, matching `<client_id>@clients`, a pre-existing active local service identity with the system role, an explicitly permitted route and the required scopes. No service can onboard through the user flow. Humans lose the system role and machine-only grants. Tests exercise the system pathways for SLA, payment methods and provider specialization. No external worker client was provisioned.
- [x] **6E · Local authorization.** [Identity resolution](../src/core/application/auth/use-cases/resolve-authenticated-user.use-case.ts) loads effective grants once per resolved principal, including primary logins on role-only routes. For humans, only signed roles shared with active local assignments survive. Permissions require signed RBAC grants, delegated scope and active local mappings permitted by that role's catalog. The public allowlist, pending routes and resource ownership rules still apply.
- [x] **6F · First login.** Only `GET /users/me` may onboard a new subject with an explicit user role and a verified namespaced email. [One serializable transaction](../src/infrastructure/persistence/auth/prisma-identity-store.ts) writes the pending profile, primary identity, baseline user assignment and audit event. Other token roles are never imported. Serialization failures get up to two retries. Revoked local roles stay revoked.
- [x] **6G · Management client.** [Management calls](../src/infrastructure/persistence/auth0/auth0.service.ts) use a separate audience, a shared in-flight token renewal, five-second timeouts, no redirects, sanitized errors and at most one retry for GET responses 502–504. Role writes require explicit opt-in. Ordinary bearer validation has no Management API dependency. Transport tests use mocks.
- [ ] **6H · Hosted verification.** The [interactive verifier](../test/auth0-staging.ts) and [shared HTTP checks](../test/support/tenant-contract.ts) are ready. The verifier rejected the shared tenant before starting login. A successful isolated Auth0 authorization code exchange and refresh remain required.
- [x] **6I · Regression record and recovery.** Results and rollout conditions are below. No production switch or persistent project database migration was performed.

## Local evidence

| Check | Result |
| --- | --- |
| Jest | 597 passed across 36 suites |
| Offline Action tests | 21 passed |
| Auth and identity PostgreSQL | 74 passed including conflicting owners, issuer collisions, independent sign-ups, onboarding, history and restored sessions |
| Local project PostgreSQL with `--local-rollback` | 406/406 handlers, 3,094 requests, rollback verified across 74 tables |
| Disposable PostgreSQL from migrations | 406/406 handlers, 3,143 requests including concurrency cases |
| E2E health and authentication | 4 passed with process-only test settings. Jest warned about delayed shutdown and exited successfully. |
| TypeScript, schema validation, Nest build and lint | Passed. Lint reported 2,787 warnings and zero errors. Prisma warned about the deprecated driverAdapters preview flag. |
| Public login redirect | HTTP 307 to the existing client on `rwaq.eu.auth0.com`, authorization code, S256, `openid` only, original callback and no API audience. Stopped before sign-in. |

The handler runs use locally issued RSA signatures and a loopback JWKS endpoint. They verify rotated keys, incorrect signatures, stale grants, refreshed claims, ownership denials and immediate local revocation. They cannot establish which claims Auth0 will actually emit. The new checks can also run alone with `npm run test:ownership:postgres -- --tenant-only` and PostgreSQL binaries on PATH or in `PG_BIN`.

## Before starting this build

The existing local environment still points to a Management API audience and has no delegated client allowlist. **This build rejects that configuration at startup.** Leave the current login and running application untouched. Use a separate database, separate process environment and a reviewed client when starting this build.

| Setting | Required value |
| --- | --- |
| `AUTH0_DOMAIN` | Exact isolated HTTPS tenant origin |
| `AUTH0_AUDIENCE` | `urn:target-firm:api` |
| `AUTH0_ALLOWED_CLIENT_IDS` | Comma-separated delegated client IDs. Include the settings client only when separately approved. |
| `AUTH0_SERVICE_CLIENT_IDS` | Empty unless dedicated local worker identities and grants have been reviewed |
| `AUTH0_ROLE_WRITES_ENABLED` | `false` |
| `AUTH0_MANAGEMENT_AUDIENCE` | Leave empty for bearer-only verification. For Management access use the exact issuer followed by `api/v2/` and supply separate M2M credentials through the secret store. |

On a populated database the migration quarantines all previous associations without provenance, including previously current and reviewed records. **Those accounts cannot sign in until individually reviewed.** Inventory first, take and rehearse a restorable snapshot, stop old writers, migrate an isolated copy and regenerate Prisma. Re-run inventory and review each exact issuer, subject and owner with independent evidence, two reviewers and revoked sessions as required by the existing review workflow. Reconcile local assignments separately. Do not infer issuer from the deployment, auto-approve a matching address or run the old binary against the new schema.

## Isolated Auth0 verification

1. Obtain an approved separate EU staging tenant with capacity. [Phase 7C](AUTH0_PHASE_7.md#7c--isolated-token-verification) pins the proposed origin to `https://target-firm-staging.eu.auth0.com`. Ownership must be verified before use. Review the pin and tests if the assigned name differs. Do not bind Actions to the development flow or use a shared client. Do not reuse the tenant-pinned Phase 4 provisioning manifest.
2. Configure RS256, native Auth0 token profile with RBAC permissions, per-app access and offline access on the custom API. Use a public native PKCE test client with authorization code and refresh enabled and only `http://127.0.0.1:47861/callback` as its callback. Grant only delegated `read:support-tickets`. Explicitly assign a disposable verified test account the user role with this permission.
3. Require rotating refresh tokens. Review staging copies of both [Phase 5 Actions](AUTH0_PHASE_5.md) pinned to the staging tenant and client ID. Test them, then bind identity before authentication context in staging alone. Confirm the plan supplies session and refresh evidence. Stop if these fields are missing.
4. Set `AUTH0_STAGING_DOMAIN` and `AUTH0_STAGING_CLIENT_ID` in a separate shell and run `npm run verify:auth:tokens`. The operator opens the loopback start page and signs in. The five-minute flow checks state, nonce, PKCE and the signed ID token. NestJS verifies the access and refreshed tokens via the tenant JWKS on disposable PostgreSQL. The test checks ID token rejection, pending onboarding, access after fixture activation, foreign ticket denial, session evidence and local revocation. No token values belong in logs or the checklist.
5. Repeat with database and Google sign-in and a returning session. Record sanitized outcomes, expected negative cases, issuer and version references. Review real session evidence and token shape before any shared deployment. Revoke disposable sessions and retire test access after testing.

For rollback, stop the isolated verifier, revert only staging bindings to their recorded versions and revoke test access. Restore the matching database snapshot, application revision and configuration together if needed. Never collapse issuer keys back to a subject-only index on mixed data. No live login rollback is needed for this phase.

[Auth0 access-token validation](https://auth0.com/docs/secure/tokens/access-tokens/validate-access-tokens) and [API RBAC](https://auth0.com/docs/manage-users/access-control/configure-core-rbac/enable-role-based-access-control-for-apis) describe the separate audience, scope and permission checks. The staging runner follows the [authorization code flow with PKCE](https://auth0.com/docs/get-started/authentication-and-authorization-flow/authorization-code-flow-with-pkce/call-your-api-using-the-authorization-code-flow-with-pkce).
