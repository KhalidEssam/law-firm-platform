# Target firm LLC | Auth0 Phase 5

**Development drafts built and tested on 2026-12-29. Live activation and signed-token verification remain open.** The application currently uses identity-only login. Keep the tenant switch, delegated API grant, user assignments and MFA rollout separate.

## Deployment record

| Action | Repository source | Auth0 state |
| --- | --- | --- |
| [Target Firm - API Identity Claims](https://manage.auth0.com/dashboard/eu/rwaq/actions/library/details/852dac1a-b10d-41ab-bbf5-abf571061ee6) | [api-identity-claims.js](../scripts/auth0/api-identity-claims.js) | Node 22, Post Login, BUILT, last deploy N/A |
| [Target Firm - Authentication Context](https://manage.auth0.com/dashboard/eu/rwaq/actions/library/details/2217eb34-c506-4eb2-9cb4-724087c99871) | [linked-login-time.js](../scripts/auth0/linked-login-time.js) | Node 22, Post Login, BUILT, last deploy N/A |

- [x] **5A** Checked the [Action library](https://manage.auth0.com/dashboard/eu/rwaq/actions/library) and [Post Login flow](https://manage.auth0.com/dashboard/eu/rwaq/actions/triggers/post-login). The initial inventory showed zero Actions and no deployed versions or bindings. The final flow still runs directly from Start to Complete. The web client has no delegated grant for the API. No Management API access was added.
- [x] **5B** Defined the access-token contract below. The legacy namespace remains for interoperability. Confirm control of that namespace before production.
- [x] **5C** Generated the 18-role allowlist from the [human catalog](auth0-phase4.review.json). Use `npm run auth:action-roles` after reviewing catalog changes. The generator updates the local file only.
- [x] **5D** Restricted timestamp generation to qualifying primary authentication and validated session evidence. Refreshes require matching session IDs and valid creation times.
- [x] **5E** Updated [JWT parsing](../src/auth/jwt.strategy.ts), [types](../src/auth/types/authenticated-user.types.ts) and [first-login onboarding](../src/interface/http/users.controller.ts). No runtime tenant or credential changes.
- [x] **5F** Added [offline Action tests](../test/api-actions.test.cjs) to CI alongside [reauthentication tests](../test/reauth-actions.test.cjs). Extended [NestJS request tests](../src/auth/authenticated-user.spec.ts) for paired email verification, legacy compatibility, malformed claims and machine grant exclusion.
- [x] **5G** Saved both unbound drafts and tested synthetic events in the Auth0 dashboard. No external dependencies, secrets, profile writes, automatic grants, redirects or Management API calls.
- [x] **5H** Verified locally against PostgreSQL, checked the anonymous public redirect and reviewed the final draft status.
- [x] **5I** Recorded the baseline, recovery instructions and staging checks. No Auth0 user received a role during this phase.
- [ ] **Release gate** Verify a real signed access token in an isolated staging flow before attaching Actions to shared login. Verify actual session and refresh evidence on the intended subscription.

## Access-token contract

The intended issuer is `https://rwaq.eu.auth0.com/` and the API audience is `urn:target-firm:api`. Both drafts require the exact Target firm LLC web client ID `wnhANeyKCqSEBZQKOtcBmW7wP8v24SOk`, a user ID, and either `oidc-basic-profile` or `oauth2-refresh-token`. These are public identifiers. A request for identity only, another audience, another client or another protocol receives no Action commands. Review and retest both files together if client IDs change.

| Claim | Contract and failure behavior |
| --- | --- |
| `iss`, `aud`, `sub`, `iat`, `exp`, `azp`, `scope` | Auth0 owns these fields. Preserve RS256, issuer and audience checks. Phase 6 must verify client binding, expiration and scope enforcement with real tokens. |
| `permissions` | Native Auth0 RBAC array. Never set from an Action. The strategy filters unknown permissions and excludes the five machine-only permissions for the development issuer. |
| `https://exoln.com/roles` | Deduplicated strings from assigned Auth0 roles. Drop unknown roles, aliases and `system` in the Action. Missing or malformed authorization yields an empty array. No default role. Existing backend alias compatibility remains. |
| `https://exoln.com/email` | Nonblank profile email. NestJS can still use the legacy top-level email. Conflicting addresses, malformed values and conflicting verification flags fail before account lookup. |
| `https://exoln.com/email_verified` | Boolean paired with the namespaced email. Only literal true verifies it on new account creation. Legacy email alone remains unverified. No email lookup can establish ownership, link accounts or transfer roles. |
| `https://exoln.com/login_at` | Whole Unix seconds from the latest qualifying primary method. MFA alone supplies no login evidence. |
| `https://exoln.com/session_started_at` | Whole Unix seconds from a session with a nonempty ID. On a matching refresh take the earlier session or refresh creation time. An unbound refresh supplies neither timestamp. |

Both Actions use [Auth0 Post Login events](https://auth0.com/docs/customize/actions/explore-triggers/signup-and-login-triggers/login-trigger/post-login-event-object). Session creation time and refresh-token session information are documented as Enterprise fields. The dashboard showed a trial. A synthetic event cannot prove plan eligibility or field availability. Missing evidence keeps [restored logins](AUTH_02_SECURE_RELINKING.md) blocked. Never substitute token issuance, refresh time, MFA or the current clock. NestJS rejects malformed timestamps and evidence after issuance. Restoration still requires all three timestamps after the existing cutoff.

## Verification evidence

| Local check | Outcome |
| --- | --- |
| `npm run test:auth:actions` | 21 passed, including async signature checks |
| `npm test -- --runInBand` | 562 passed across 35 suites |
| `npm run test:auth:postgres` | 72 passed on a disposable PostgreSQL 16 cluster with `PG_BIN` set to the PostgreSQL binary directory |
| `npm run auth:catalog -- --check` | No catalog drift or archived entries |
| `npm run test:ownership:postgres -- --local-rollback` | 406/406 HTTP handlers succeeded across 3,082 requests. Verified rollback across 74 tables. These tests use local signed tokens. |
| TypeScript, Nest build and `npm run lint:check` | Passed with zero lint errors and 2,787 repository warnings |

The first hosted test needed a complete synthetic tenant and connection fixture. Auth0 then rejected a synchronous handler that passed local tests. Both sources now use async handlers. Regression tests check their signatures and await completion. The six final hosted tests returned no errors.

| Hosted test | Result |
| --- | --- |
| Identity with repeated `user`, `system`, unknown and `verifier` | Only `user` and `verifier`, synthetic email and true verification on the access token |
| Identity without API audience | Zero commands |
| Context with password then MFA | Login 1735689601 and session 1735689600. Later MFA did not replace primary evidence |
| Context with matching refresh and earlier refresh creation | Login 1735689601 and session 1735689595 |
| Context with mismatched refresh session | Zero commands |
| Context without API audience | Zero commands |

After saving the drafts, the public login returned HTTP 307 to the original client's authorization endpoint with `openid` only, authorization code, S256 PKCE, no API audience and callback `https://target-firm.rwaq.app/auth/callback`. The check stopped at the redirect. No authenticated live login or callback was exercised.

## Staging and recovery

1. Prepare isolated staging with an approved delegated client, matching draft client IDs, a disposable user explicitly assigned `user` and separate runtime credentials. Confirm the Auth0 plan supplies the required fields. Do not reuse the removed Phase 4 client. Keep role delivery disabled.
2. Record existing versions and trigger order. Save and test each source as a draft. For staging only, deploy the reviewed versions and bind identity first, context second. [Draft, deploy and flow binding are separate steps](https://auth0.com/docs/customize/actions/write-your-first-action).
3. Verify signed RS256 tokens with JWKS for database and Google sign-in, SSO, refresh and reauthentication. Test first-login pending state, local revocation on role-only and permission routes, ownership checks, identity conflicts, old sessions after restoration and missing timestamps. Check permissions and requested scopes independently. Reject other clients, the wrong issuer or audience, ID tokens and Management API tokens. Never record raw tokens or real profile data.
4. Recheck identity-only sign-in, callback and logout. Before rollout, review the exact clients, versions and shared flow bindings. If activation fails, restore the saved binding order and prior versions. For the recorded empty baseline, remove only these two bindings. Recheck login and API denials, then require fresh sign-in. Existing tokens may persist until expiry.
5. The current drafts have no bindings to roll back. Fix drafts in place and repeat the checks. Do not attach the separate MFA or reauthentication Actions during this phase.
