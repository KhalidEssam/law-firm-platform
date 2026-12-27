# AUTH-02 Phase 2A — Reauthentication for login method changes

Phase 2A protects the two existing identity mutations. [Phase 2B](AUTH_02_EXPLICIT_LINKING.md) builds explicit linking on this flow. Users must have an active local account and the existing `user` role. An ordinary bearer token alone no longer authorizes either mutation.

## Deployment prerequisites

1. Apply the [challenge migration](../prisma/migrations/20261227020000_identity_reauthentication/migration.sql) after both earlier identity migrations. Regenerate the Prisma client. Deploy the API and client changes together once the staging checks pass. Older clients receive 403 on unverified mutations.
2. Create a dedicated confidential Auth0 Regular Web Application on the same issuer as the API. Use authorization code flow, RS256, client secret via POST, and the exact HTTPS callback `https://<api-host>/auth/identity/callback`. Enable only approved connections. Keep this client separate from Management API credentials. Do not request offline access or expose its secret to a frontend.
3. Set the four `AUTH0_REAUTH_*` settings in [.env.example](../.env.example) through deployment configuration. Map each supported Prisma provider name to its exact Auth0 connection name in `AUTH0_REAUTH_CONNECTIONS`. The callback must share the API host that set the browser cookie. Keep query parameters out of proxy, tracing and access logs.
4. Configure supported MFA factors and enroll users before rollout. Install the two post-login Actions below in order, configuring the secret `REAUTH_CLIENT_ID` on each with the dedicated application ID. Confirm other Actions do not automatically link accounts or overwrite these claims. These scripts have only been tested locally.

| Order | Action | Behavior |
|---|---|---|
| 1 | [Request MFA](../scripts/auth0/reauth-challenge.js) | Requests a WebAuthn or authenticator OTP challenge for the dedicated application. |
| 2 | [Attest verification](../scripts/auth0/reauth-claims.js) | Emits the actual connection name and MFA event time as Unix seconds in the signed ID token. |

The second Action reads the factor completed in the first. Confirm availability of the required Universal Login features and factor types in the tenant using [Auth0's MFA selection guidance](https://auth0.com/docs/secure/multi-factor-authentication/customize-mfa/customize-mfa-selection-universal-login). The server requires fresh MFA for **every** change, including federated logins. [Auth0 documents why an upstream sign-in may reuse a session](https://auth0.com/docs/authenticate/login/max-age-reauthentication). Missing configuration or missing proof blocks the operation.

## Browser and API contract

The [Phase 2D settings page](AUTH_02_CLIENT_AND_STAGING.md) keeps the original session open. Browser callbacks requesting HTML return to a fixed status page. JSON callbacks keep the API contract below.

1. Use `GET /users/me/identities` to choose IDs. Start one operation with the original bearer token, using browser credentials mode `include` so the API can set a Secure, HttpOnly, SameSite=Lax cookie. Use the same browser and cookie store for the redirect. Native clients need a shared browser flow before they can use this feature.
2. Open the returned `authorizationUrl` in a top-level browser context. Retain the response `id` in the initiating application. The Auth0 redirect to `GET /auth/identity/callback` only verifies the challenge. It does not switch the application session or mutate an identity.
3. Read `GET /users/me/identity-challenges/:id` using the **same bearer token**. Once the status is `verified`, show the user the exact action and ask for confirmation. Send the corresponding completion request below with `X-Identity-Challenge: <id>`. Use `DELETE /users/me/identity-challenges/:id` to cancel a pending, in-progress or verified challenge.
4. If the user removed the current login, require a fresh sign-in with a remaining login. The current subject is denied on its next protected request.

| Change | Start | Completion |
|---|---|---|
| Remove a login | `POST /users/me/identities/:id/unlink-challenge` with `{"proofIdentityId":"<surviving identity ID>"}` | `DELETE /users/me/identities/:id` |
| Change primary | `POST /users/me/identities/:id/primary-challenge` with no body | `PATCH /users/me/identities/:id/set-primary` |

For removal, verify a different connected login. It becomes primary if the old primary is removed. For a primary switch, verify the original session's login. The transaction rechecks the user, source login, proof and target before committing.

## Limits and failure handling

- One open challenge per user. A challenge lasts 10 minutes. Proof expires five minutes after the earlier of authentication and MFA, and never extends the challenge. Freshness is checked server-side. A bearer refresh requires starting over. If the old session cannot cancel the challenge, wait for expiration.
- One exchange per state and browser. A rejected exchange ends the challenge. After three failed challenges or five starts in a rolling 15-minute window, the API returns 429. A second open request returns 409.
- The API stores hashes of the session token, browser secret and state. PKCE and nonce values are derived per attempt. The daily cleanup removes challenge rows more than 24 hours past expiry. Challenge rows are temporary protocol data. Permanent security event delivery remains outside this phase.
- Consuming proof and changing login methods share a database transaction. After an uncertain response, check challenge status and the current login list before retrying. A failed database mutation leaves unexpired proof usable for the same request.

## Release checks

Run `npm run test:auth:postgres` with PostgreSQL binaries available, `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts src/common/filters/http-exception.filter.spec.ts` and `node test/reauth-actions.test.cjs`. Local tests simulate Auth0 and use signed tokens and a disposable PostgreSQL cluster.

In staging, test both operations with a password login and a federated login. Confirm the provider actually prompts for MFA, that the callback receives its cookie, and that the API rejects a different browser, changed token, duplicate confirmation and stale MFA. Check cancellation, denied MFA, sign-in after removing the current login, and absence of callback credentials in logs. Explicitly linked logins must initiate their own promotion or serve as the initiating login when used as the surviving method.
