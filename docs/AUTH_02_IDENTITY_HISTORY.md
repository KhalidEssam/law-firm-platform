# AUTH-02 Phase 3 — Historical identity review and migration

**Release gate. Keep the new API out of service until account review and staging sign-in checks pass.** The migration marks historical logins for review. The new API refuses those logins. Switching traffic too early can lock out the whole firm, including administrators. The [local inventory and rehearsal](AUTH_02_MIGRATION_REHEARSAL.md) found no accounts in the configured database. No production inventory, account decisions or production migration have been performed.

## What the old data proves

Earlier sign-in code could match an existing user by email, create a login and fill an empty legacy field. Matching email, a primary flag, a past successful login and agreement with `User.auth0Id` can all come from that same event. None independently establishes ownership. Review every association, including the original primary, privileged users, service accounts and removed methods. Check the tenant separately for automatic linking and changes of issuer. This design assumes one trusted issuer whose subjects have never been reassigned.

The [migration](../prisma/migrations/20261227050000_identity_history/migration.sql) takes write locks, refuses conflicting ownership or invalid active primaries, and copies each non-null legacy value to `LegacyIdentityReservation`. These reservations survive deletion and primary changes. They prevent another account from claiming a subject. They do not grant access. The legacy column stays frozen as evidence, is excluded from Prisma Client and is no longer updated. No association, role, email, membership or organization is created by this migration.

| State | Meaning and access |
|---|---|
| `historical` | A pre-cutover method lacks an explicit link timestamp or matching link or restoration audit event for the same identity and user. Login, role synchronization, primary selection and self-service restoration are blocked. |
| `current` | Newly provisioned methods and existing explicit links with audit evidence. Normal status, revocation, session and permission rules apply. Investigate disputed links even when an event exists. |
| `reviewed` | A reviewed active method requires fresh signed session evidence and the existing local and token grant intersection. A reviewed removed method stays disconnected until Phase 2C succeeds. |
| `held` | Quarantined and inactive. The subject remains reserved. It cannot be restored through self-service until a separate review permits fresh relinking. |

The [identity policy](../src/core/application/auth/identity-policy.ts) supplies the active primary for deprecated `auth0Id` response fields. An absent eligible primary produces an absent or null value. Use local `user.id` for application references. [AUTH-03](AUDIT_FINDINGS_AND_FIXES.md#auth-03-rollout) retired public local registration. First-login synchronization receives the subject from the verified JWT. Unknown provider prefixes are rejected.

## Inventory before any production writes

Use a protected operator workstation with the repository dependencies installed. The [operator tool](../scripts/auth0/identity-history.ts) uses only the explicit process settings `IDENTITY_REVIEW_DATABASE_URL` and `IDENTITY_REVIEW_ISSUER`. Supply the reviewed database connection via a secret manager and the exact HTTPS issuer including the trailing slash. Check the database and issuer against the deployment independently. The CLI does not discover the tenant or load the application's local environment file.

Use a read-only database role for inventory and planning. Run against a restricted clone first. The report loads account and identity metadata in memory. Size the operation on the clone and review query cost before using it on a large deployment.

```sh
npm run review:auth:history -- report
npm run review:auth:history -- details
npm run review:auth:history -- check
```

- `report` is the default. It prints counts without emails or external subjects. Flags overlap. `details` includes local account IDs, identity IDs, provider types, primary and removal flags, review states and a revision fingerprint. Restrict access to that output.
- Before migration, review the original mirror and any existing identity records. Resolve duplicate subjects, crossed owners, invalid or unsupported subjects, and missing or duplicate primaries before proceeding. Never decide between owners based on the newer record or email equality.
- Prioritize accounts flagged `additional_roles`, especially administrators. Reconcile all privileged and service accounts with the trusted access register. Review missing grants, multiple logins, legacy-only users, legacy mismatches, removed methods and accounts with no active login. Local-only rows without a subject are informational. Investigate them separately if interactive access is expected.
- `check` exits with status 2 before migration or while blockers remain. It blocks conflicts and invalid primaries, and blocks active or pending accounts with unresolved history, a legacy-only reservation, no active method despite identity history, malformed active methods or reviewed active methods without a local user grant. Disabled accounts cannot be approved. Require review before reactivation. Pending profiles and missing grants need separate authorized resolution. The tool never activates a profile or adds permissions.
- A zero blocker count does not verify the external tenant, factor enrollment, support decisions, role claims, unlinked local-only users or availability of working logins. Confirm these independently.

## Evidence and individual decisions

Use an approved support case with independent evidence of account ownership and recent control of the exact external subject, including MFA. Confirm the issuer and provider, account status, suspicious activity, local grants, remote grants and prior removal history. For active approvals and legacy-only recovery, complete and record revocation of old sessions and refresh tokens before applying. Never collect passwords, session tokens or MFA codes in the case.

**Trust boundary.** This is a privileged offline database tool. It validates two distinct reviewer references, the snapshot and the supplied attestations. It cannot authenticate the two people, verify the case system, perform MFA or revoke Auth0 credentials. Enforce those controls in the external approval process. Restrict writes to authorized operators. Never expose this tool through an HTTP endpoint or a client.

After migration, take a new detailed snapshot. Prepare one decision outside the repository in a restricted file. Use the exact subject from independent verification. The example below intentionally cannot apply until the placeholders and evidence have been replaced.

```json
{
  "issuer": "https://tenant.example.org/",
  "userId": "local-user-id",
  "revision": "replace-with-current-revision",
  "action": "approve",
  "identityId": "local-identity-id",
  "reviewer": "reviewer-id",
  "approver": "approver-id",
  "ticket": "case-reference",
  "verifiedSubject": "auth0|independently-verified-subject",
  "ownershipVerified": false,
  "sessionsRevoked": false
}
```

| Decision | Permitted effect |
|---|---|
| `approve` | Only an active historical identity with the exact verified subject. Sets fresh login and session boundaries. Keeps the existing owner and primary choice. |
| `recover` | Omit `identityId`. Only an active legacy-only user with a matching reserved subject and **zero** identity records, including removed records. Creates one reviewed primary on the same local account. No email-based recovery. |
| `hold` | Quarantine a historical or reviewed identity. Preserve an existing removal timestamp. Omit the subject and ownership attestations. To hold a primary, supply `replacementId` for an independently trusted, eligible surviving method. If none exists, use the incident and account suspension process. |
| `allow-relink` | Only a removed historical or held method with independently verified ownership. Keeps it removed and permits the full [Phase 2C flow](AUTH_02_SECURE_RELINKING.md). No direct reactivation. |

Set evidence flags to true only after the corresponding checks. Use opaque reviewer and ticket IDs. The three decisions that require ownership verification also require an active local `user` grant. An open challenge prevents all decisions.

```sh
npm run review:auth:history -- plan /secure/case.json
npm run review:auth:history -- apply /secure/case.json
```

Planning uses a read-only transaction. Only the explicit apply command writes. It locks one user and checks the snapshot again under serializable isolation. The identity change, audit event, in-app security notice and any recovery email queue entry commit together. A changed snapshot requires a new review. After an uncertain result, inspect the audit log and refresh inventory before retrying. Keep the case in the approved evidence store. Do not commit it.

## Deployment and rollback

1. Rehearse on a restricted staging copy with disposable Auth0 identities. Back up the database and prove restoration. Verify [Phase 2D](AUTH_02_CLIENT_AND_STAGING.md) including fresh session claims, recovery, notifications and explicit linking. Prepare review evidence and a separate administrative recovery channel before the maintenance window.
2. Drain old APIs, workers and any external writers. Let identity challenges expire. Apply migrations in order through Phase 3 and regenerate Prisma Client. Older applications writing the mirror will fail. Do not serve mixed application versions.
3. Re-run inventory. Plan and apply approved cases one at a time, refreshing the revision after each change. Confirm primary and role projections. Verify held and revoked logins remain unusable. Keep blocked cases out of service until reviewed.
4. Require a clean `check`, reviewed exception list and successful sign-ins for administrators, ordinary users and service users. Wait at least six seconds after active approval or recovery before starting a new session. Confirm old tokens fail and effective permissions are limited to current grants. Record release evidence and monitor denials and support requests during the rollout.
5. On migration failure, leave traffic drained and investigate the transaction failure. After commit, stop new writes and preserve audit evidence. Use a compatible build that enforces review states or a tested forward correction. For full recovery, restore the verified snapshot in isolation and reconcile every subsequent hold, revocation, recovery and primary change before reopening. Auth0 revocations cannot be undone by restoring PostgreSQL. Never roll back directly to the old email-linking or mirror-writing application.
6. Remove the physical legacy column and deprecated response field only in a separately reviewed release after external consumers have migrated, retention requirements are settled and reservation coverage is verified. Retain the reservation and revoked-subject protections.
