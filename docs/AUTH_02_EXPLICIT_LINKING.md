# AUTH-02 Phase 2B — Explicit login linking

The NestJS API associates two independently verified Auth0 subjects with one existing local user. The existing subject stays primary. This route excludes Auth0 profile merges, user transfers and revoked identities. Restoring a removed login requires the separate [Phase 2C flow](AUTH_02_SECURE_RELINKING.md). The user can connect different emails or two distinct subjects from the same provider.

## Client flow

The [Phase 2D settings page](AUTH_02_CLIENT_AND_STAGING.md) implements this flow with a separate public Auth0 application.

Use the [Phase 2A browser and session requirements](AUTH_02_REAUTHENTICATION.md). Keep the same API bearer token for all authenticated calls. Each Auth0 exchange uses a new state, nonce, PKCE verifier and Secure HttpOnly cookie. The original application session must remain intact during the redirects. Never call first-login synchronization with the second identity.

1. Send `POST /users/me/identities/link` with `{"provider":"apple"}`. Use an enabled `AuthProvider` name, for example `google_oauth2`. The server chooses the owner and current login from the authenticated session. It returns a challenge ID and authorization URL.
2. Open the URL and complete fresh MFA for the initiating subject. The callback verifies ownership without changing the account. Poll `GET /users/me/identity-challenges/:id` for `nextAction` equal to `verify_provider`.
3. Send `POST /users/me/identity-challenges/:id/verify-provider` without a body. Open the new authorization URL and authenticate the additional login with fresh MFA. Auth0 must attest to the selected connection. The server obtains the subject from the signed ID token. A verified email contributes only to the masked preview.
4. Once the status endpoint returns `nextAction` equal to `confirm`, display `requestedProvider` and `candidateHint` as plain text. Explain that the selected login can access the user's existing legal records. Require a deliberate confirmation.
5. Send `POST /users/me/identity-challenges/:id/confirm` with `{"intent":"link"}`. Success returns the identity ID, provider and `isPrimary: false`. Refresh the connected login list. To abandon the operation, use `DELETE /users/me/identity-challenges/:id`.
6. Sign in through the new login before relying on it as primary or as the surviving method when disconnecting another login. The backend requires that those changes start from the new login's own authenticated session.

Both proofs must be under five minutes old when confirmed. The ten-minute overall deadline also applies. Changing the bearer token requires restarting. A 403 means verification or authorization failed. An existing association, a revoked subject, or a legacy reservation returns a generic 409 at confirmation. Cancel a conflicting challenge before starting another. Do not infer ownership from matching email addresses.

## Authorization policy

- Initiation and completion require an active account with an active local `user` assignment and an API token with the `user` role. Review missing assignments before rollout. A new account does not receive this grant automatically from the linking flow.
- An explicitly linked subject must present a signed `https://exoln.com/login_at` in its normal API access token, strictly later than `UserIdentity.linkedAt`. A pre-link session cannot gain access just by refreshing its token. A login in the same timestamp second may require another sign-in.
- On each protected request through that subject, [the resolver](../src/core/application/auth/use-cases/resolve-authenticated-user.use-case.ts) intersects active local roles with token roles, using the existing underscore-to-space mapping. It then intersects token permissions with active permissions of those matched roles. Deleted assignments, roles, role-permission links and permissions have no effect. The `user` role must survive reconciliation.
- No authorization grant, membership or organization changes at confirmation. Missing Auth0 grants can restrict access. Provision them only through the approved role-management process. The link operation makes no Management API writes. An explicitly linked primary cannot supply roles through administrative import. Previously existing login methods retain their prior policy pending ID-01.

## Commit and notifications

The [link transaction](../src/infrastructure/persistence/auth/prisma-explicit-link.ts) locks the owner, claims both proofs once, rechecks the initiating link and local grant, checks all subject reservations, and creates one secondary identity. It records `IDENTITY_LINKED` and an in-app notification. Failure rolls back the link and proof consumption together. A unique subject constraint arbitrates concurrent owners.

If the established account has a verified email, the transaction also queues a security email. The [worker](../src/infrastructure/persistence/auth/identity-link-notice.worker.ts) checks the original address and verification status again before sending. It never delivers to a candidate address supplied during verification. Delivery is at least once with a lease and up to eight attempts. Monitor outstanding `IdentityLinkNotice` rows with eight attempts and no completion or cancellation. Users without a verified address receive the in-app alert only.

## Staging and deployment

1. Complete the [Phase 2A prerequisites](AUTH_02_REAUTHENTICATION.md) and apply the [Phase 2B migration](../prisma/migrations/20261227030000_explicit_identity_link/migration.sql). Regenerate the Prisma client. Existing associations keep a null `linkedAt`. Verify the actual database has the role, permission, notification and audit tables.
2. Configure [the access-token Action](../scripts/auth0/linked-login-time.js) on ordinary API logins with the Action secret `API_AUDIENCE` equal to the API identifier. Review the [Auth0 post-login API](https://auth0.com/docs/actions/reference/post-login/post-login-api-object) for token claim configuration. Check authentication method names and timestamps in the tenant for every allowed provider. Missing evidence blocks the new login. Never use the current clock or token issue time as a fallback.
3. Confirm both MFA checks, cookie continuity, a masked preview, and intentional confirmation with staging accounts. Verify that an old access token, a refresh of a pre-link session, an unrelated account and extra external roles cannot access the account. Verify the original login remains usable. Confirm SMTP and in-app notification delivery using test recipients.
4. Run `npm run test:auth:postgres`, `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts` and `node test/reauth-actions.test.cjs`. Local verification simulates Auth0 and email delivery. No production data, tenant changes or frontend integration are part of these tests.
