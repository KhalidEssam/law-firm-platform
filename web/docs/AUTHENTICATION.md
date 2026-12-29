# Authentication and onboarding

Milestone 2 supplies the web client for self-service identity. The deployed tenant, real mobile delivery, identity linking and production access still require separate verification. The default preview at [sign-in](http://127.0.0.1:3011/sign-in) has no test account, login shortcut or fallback credentials.

## Hosted sign-in without an API

The live Worker uses `AUTH0_MODE=identity-only` and a dedicated Regular Web Application on `rwaq.eu.auth0.com`. It requires `APP_BASE_URL`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` and `AUTH0_SECRET`. The only registered callback is `https://target-firm-web.khaledesam384.workers.dev/auth/callback` and logout returns to the same origin. The site requests only `openid`. The SDK checks the login transaction and nonce. The server verifies the ID token signature, issuer, client audience, subject and expiry and discards the tokens before saving the encrypted `target_identity` cookie. The signed-in landing page offers contact and sign-out. No account provisioning or API calls run for this identity.

The API-backed flow below requires a separately confirmed API origin, matching trusted issuer and application API audience. Remove `AUTH0_MODE` to enable that configuration. A fresh login is required because its session cookie is distinct. An incomplete API configuration disables login by default.

## Configuration

Use a dedicated Auth0 **Regular Web Application** with the [Auth0 Next.js SDK](https://github.com/auth0/nextjs-auth0) for this site. The API's login-method settings SPA and confidential identity challenge client have separate registrations. The [backend settings guide](../../docs/AUTH_02_CLIENT_AND_STAGING.md) covers those clients.

In a local frontend-only `.env.local`, use the names from [the example](../.env.example). Keep secrets out of client bundles, version control and logs. Restart the web process after changes.

| Server variable | Purpose |
|---|---|
| APP_BASE_URL | Exact web origin, locally `http://127.0.0.1:3011`. Register `http://127.0.0.1:3011/auth/callback` as the local callback and `http://127.0.0.1:3011` as the local logout destination. Use the corresponding HTTPS origin for staging. |
| API_ORIGIN | Nest origin without a path or query. Required for login. The public catalog defaults to loopback port 3000. HTTPS is required beyond loopback. |
| AUTH0_DOMAIN | Issuer host matching the API. A leading https scheme and trailing slash are accepted. |
| AUTH0_CLIENT_ID, AUTH0_CLIENT_SECRET | Credentials for the web application only. |
| AUTH0_AUDIENCE | The API identifier accepted by Nest. The web client requests openid, profile and email scopes. |
| AUTH0_SECRET | A distinct randomly generated 32-byte session key encoded as 64 hexadecimal characters. Share across instances of this web app only. |
| MOBILE_VERIFICATION_ENABLED | Defaults to false. Enable only for a verified integration after ID-02/03 checks. A real send can deliver a WhatsApp message to the entered mobile. |
| LOGIN_METHODS_ENABLED | Defaults to false. Enable after the hosted settings and separate sign-in have passed staging checks. Use a distinct API hostname so browser cookies scoped to the web host stay off the API host. Different ports alone do not isolate cookies. |

Confirm that the access token contains the API's expected RS256 issuer, audience, subject, expiry and `https://exoln.com/roles` array. The API also needs an email claim on the **access token** for a new unlinked identity. Include the backend's login and session timestamp claims for connected or restored identities as required by [its identity resolver](../../src/core/application/auth/use-cases/resolve-authenticated-user.use-case.ts). A claim on the ID token alone cannot supply this information to Nest.

## Routes and account boundaries

1. `/sign-in` explains first-login provisioning. `/auth/login` starts authorization code login with PKCE and a ten-minute transaction. The only continuation is `/onboarding`, optionally with one of the four public service slugs. Arbitrary destinations and authorization parameters are ignored. The selected service is informational and submits no case.
2. `/auth/callback` uses the SDK transaction and nonce checks. Before saving the session, the server verifies the signed API access token against the issuer keys, audience, expiry and matching subject. The SDK stores an encrypted HttpOnly, SameSite=Lax session with a fixed one-hour ceiling. Earlier token expiry requires a new login. The site has no refresh flow, browser access-token route or client-side token storage. Keep callback URLs, authorization URLs, cookies and request bodies out of upstream logs.
3. `/onboarding` and each account page read `GET /users/me` on the server with the session bearer. **This GET can create a local profile on first login.** Private data is never prefetched from the public header. The server strips the deprecated primary subject and sends only the necessary display fields to the browser.
4. The self profile is available to roles accepted by the API. Only the exact signed user role gets mutation controls. The server validates a session-specific form key, origin, role and input for each write. Nest has final authority over every action. The frontend never sends a caller-selected user ID. `/account/profile` PATCHes changed fields only, with limits from [the DTOs](../../application/dtos.ts) and [domain validation](../../src/core/application/use-cases/update-user-profile.usecase.ts). Photo URLs require HTTPS and are never fetched by the page.
5. `/account/mobile` uses only `POST /users/me/send-mobile-otp` and `POST /users/me/verify-mobile-otp`. Require an explicit international prefix. The encrypted session binds the pending number, API expiry and resend time. The page displays the last four digits. A six-digit code is accepted only after the API confirms success and mobile verification. A failed or uncertain write is never automatically repeated.
6. `/account/security` links directly to the API's `/account/login-methods` when enabled and eligible. No parameters, bearer, account ID or referrer accompany the link. Hosted settings handle linking, relinking, primary changes and removal.
7. `POST /sign-out` checks the form key and origin, clears the SDK session and redirects through Auth0 logout with a fixed destination. The site never accepts a browser-selected logout URL. Provider errors direct the visitor to recovery. A 401 on private data sends the user to `/session-expired`, 403 to `/access-denied` and first-login conflict to `/recovery`. Other outages show retry and call options.

The current `{ user }` response contains email and mobile verification flags but no account status or list of effective local permissions. The pages `/pending`, `/unlinked` and `/suspended` provide guidance through recovery. They do not diagnose a particular user. No email match, generic denial or verification badge grants workspace access.

## Verification and release

Run the scripts in [the frontend README](../README.md). Playwright uses an isolated Node preloader in `tests/issuer.mjs` to exercise the actual SDK, signed test tokens, PKCE, nonce and state with a disposable local issuer. A separate HTTP fixture supplies self records, mobile responses and catalog data. Neither module is imported by the preview. The production build is tested both with and without login configuration.

For staging, use approved disposable identities to verify new and existing accounts, missing claims, suspended accounts, role revocation, token expiry, separate hosted settings and logout on the exact HTTPS origins. Check server-side phone binding, expiry, attempt controls, one-time use and delivery before enabling mobile. Verify cookie isolation and response cache headers. Workspace access still requires a supported capability contract and the relevant checks from the [roadmap](ROADMAP.md).
