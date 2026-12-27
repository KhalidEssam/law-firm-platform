# AUTH-02 Phase 2D — Browser login settings and staging

**Implemented locally. Live tenant verification remains open.** The [browser page](../src/interface/http/login-methods/index.html) runs on the NestJS API origin at `/account/login-methods`. This repository contains no separate application frontend. Link to this page from account security in the host application. For mobile, use the system browser. Open the page directly without bearer tokens, account identifiers, navigation targets or other query parameters. It has its own sign-in session.

When upgrading an existing database, complete the [historical identity release checks](AUTH_02_IDENTITY_HISTORY.md) before switching traffic. Unresolved historical logins are denied by the new API.

## Configuration

1. Complete the [reauthentication](AUTH_02_REAUTHENTICATION.md), [explicit linking](AUTH_02_EXPLICIT_LINKING.md) and [restoration](AUTH_02_SECURE_RELINKING.md) staging prerequisites. Use only disposable users and a dedicated test tenant. Confirm an active local account, a working original login, enrolled factors and the local and token `user` role. Check API role and permission claims for the new client.
2. Create a separate **Single Page Application** on the same Auth0 issuer, using Authorization Code with PKCE and no client secret. Allow the exact HTTPS settings URL as callback and logout URL. Allow the API origin in the web origins and CORS settings. For example, use `https://staging.example.org/account/login-methods` and `https://staging.example.org`. Enable intended connections. Keep the confidential verification client's callback at `https://staging.example.org/auth/identity/callback`. These clients serve different purposes.
3. Set `AUTH0_SETTINGS_CLIENT_ID` on the API to the **public SPA identifier**. Unset means the page and its assets return 404. The [controller](../src/interface/http/login-methods.controller.ts) derives the expected page origin from `AUTH0_REAUTH_CALLBACK_URL`. The page refuses another origin. It lists supported providers from `AUTH0_REAUTH_CONNECTIONS` and hides restoration when the revocation adapter lacks configuration. A configured client does not prove the tenant has the necessary permissions.
4. Build with `npm ci`, `npx prisma generate` and `npm run build`. Check that `dist/src/main.js` and `dist/src/interface/http/login-methods/` ship together. Serve the pinned SDK from the installed production dependencies. Preserve the page's CSP, framing protections, popup policy, no-referrer and no-store headers. Exclude callback query strings, cookies, bearer credentials and authorization URLs from proxy logs and telemetry. Keep settings and identity routes out of shared caches.
5. Direct a test browser to the settings page. Enable pop-ups for that origin. Verify desktop and mobile flows before exposing the link in the main application.

## Authentication and changes

The [client](../src/interface/http/login-methods/client.js) uses the [Auth0 SPA SDK](https://auth0.com/docs/libraries/auth0-single-page-app-sdk) for interactive sign-in with a popup. The access token remains in memory with no refresh token or silent renewal. This keeps the original bearer credential stable through verification. Reloading requires signing in again. The page does not onboard users or automatically connect identities.

The protected identity list reports `isCurrent` and `requiresSignIn` without exposing provider subjects. The latter flag means the login needs to initiate its own promotion or act as the signed-in survivor. The server repeats eligibility checks. The user selects a change and opens each verification in another tab. That tab returns to a fixed, credential-free page. The original page polls every four seconds or on demand. A browser redirect cannot approve a change. Confirmation requires a separate click in the original session.

| Operation | Required verification | Expected result |
|---|---|---|
| Connect | Current login, then new provider with fresh MFA for each | Review the masked login. A secondary login is added and grants remain limited. |
| Restore | Current login, then the exact previously removed subject | The user must separately acknowledge session and refresh-token revocation across all apps in the tenant for that subject. Wait at least six seconds before starting a fresh session. |
| Remove | Another eligible login that will remain connected | Removing the primary promotes the verified survivor. Removing the current login clears the page session and requires another login. |
| Make primary | Current login, respecting the sign-in requirement on newly connected methods | The previous primary remains connected. |

## Recovery decisions

| Situation | Response |
|---|---|
| Popup blocked, closed or timed out | Allow pop-ups and retry sign-in. For an interrupted MFA tab use **Check status**, then cancel if still pending. |
| Expired, denied or failed proof | Review the refreshed list and start a new challenge. Each proof lasts at most five minutes. |
| Lost tab, expired bearer or changed login | Sign in using a working login. Review the account before restarting. An inaccessible open challenge can block another for up to ten minutes. |
| Uncertain confirmation or network loss | Read status and the list. A consumed challenge means success. The client never replays the write automatically. An in-progress restoration cannot be cancelled. |
| Conflict or rate limit | Check for an existing association or pending challenge. Wait out the 15-minute rate window. Avoid repeated attempts. |
| Revocation service unavailable or missing evidence | Keep using the original login. Partial remote sign-out is possible. Retry only after service recovery and a status check. |
| Restored login still denied | Sign out and start a new session in a separate private browser after the time boundary. Check signed timestamps and active grants in staging. |
| All logins or MFA factors lost, or unauthorized change suspected | Contact the firm's support team through a known channel. Follow the organization's verified recovery and incident process. Never ask for codes, tokens or passwords. Email equality, a support request or direct database edits cannot substitute for ownership proof. |

## Repeatable checks

- `npm run test:auth:browser` runs the actual page and SDK in installed Chrome through Playwright with intercepted test origins. Set `AUTH_TEST_BROWSER=msedge` for an installed Edge browser. The suite covers both proofs, callback cookies, explicit confirmation, lost responses, session expiry, cancellation, rate limiting, and sign-in restrictions.
- `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts src/infrastructure/persistence/auth0/auth0-session-revoker.spec.ts` covers the NestJS routes, guards, public configuration and Management API adapter.
- `npm run test:auth:postgres` exercises the application and transactions in isolated PostgreSQL. `node --test test/reauth-actions.test.cjs test/auth-staging.test.cjs` covers the Actions and staging checker.

### Anonymous staging preflight

Supply the following values from the approved staging deployment configuration in the process environment. The [checker](../scripts/auth0/verify-staging.cjs) does not load a local environment file, send credentials or follow redirects.

| Variable | Example value |
|---|---|
| `AUTH_STAGING_ORIGIN` | `https://staging.example.org` |
| `AUTH_STAGING_ISSUER` | `https://tenant.example.org` without a trailing slash |
| `AUTH_STAGING_CLIENT_ID` | Public settings SPA identifier |
| `AUTH_STAGING_AUDIENCE` | API identifier |
| `AUTH_STAGING_PROVIDERS` | `auth0,google_oauth2,apple` |

Run `npm run verify:auth:staging`. The command checks page headers, assets, expected configuration, discovery metadata and anonymous rejection on the protected reads. It expects restoration enabled for a full Phase 2D review. A pass covers public HTTP behavior only.

### Authenticated staging checklist

Record environment, release, date, tester and sanitized results. Keep this section unchecked until each test runs against staging.

- [ ] Run the anonymous preflight. Confirm no response carries secrets and callback credentials stay out of application, proxy and analytics logs.
- [ ] Use a password account and a federated account. Check actual consent, MFA prompts, pop-up handling, secure cookie continuity, callback return and explicit confirmation in desktop and mobile browsers.
- [ ] Test all four operations. Confirm the original primary, profile, organization boundaries and permission limits. Verify the new login works before retiring another login.
- [ ] Decline MFA, use a wrong subject, cancel, time out, switch bearer tokens and repeat confirmation. Check that interrupted flows cannot authorize another operation. Simulate a dropped response and check for exactly one change.
- [ ] Remove and restore a disposable identity twice. Check older access tokens, refreshed sessions and tokens from before the second removal remain denied. Verify an unrelated account stays signed in. Confirm fresh sign-in, alerts, audit history and email delivery.
- [ ] Exercise loss of the active method, denied refresh, missing factors, role removal and support escalation. Confirm no self-service bypass for complete lockout.
- [ ] Review the staging evidence before enabling the production page. To withdraw the page, unset `AUTH0_SETTINGS_CLIENT_ID` and remove the host link. This leaves the protected API available. Preserve the restoration checks and Auth0 Actions for existing identities.
