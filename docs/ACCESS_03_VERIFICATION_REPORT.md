# ACCESS-03 notification and template access

**Open pending staging verification · 2026-12-28**

[Audit checklist](AUDIT_FINDINGS_AND_FIXES.md#access-03-notification-and-template-access) · [HTTP controllers](../src/interface/http/notification.controller.ts) · [Policy](../src/core/application/notification/notification-access.policy.ts) · [Signed JWT checks](../test/support/notification-access.ts)

## Changes for clients

The 33 existing paths are retained. Personal routes use the authenticated local user. A different account gets 404, including a staff account. The two send operations and nine template operations also require a permitted role and a permission present in both the token and current local grants. A valid account without the required administrative authority gets 403.

| Routes under `/notifications` | Count | Authority |
|---|---:|---|
| GET collection and GET :id | 2 | Own records only. The optional collection userId must match the actor. |
| GET user/:userId and its unread, unread/count and stats paths | 4 | Own inbox |
| PATCH :id/read and :id/unread, POST user/:userId/read-all | 3 | Own inbox |
| DELETE :id and user/:userId | 2 | Own inbox |
| GET preferences/user/:userId and its channel/:channel, check and channels-for-event paths | 4 | Own preferences |
| POST, PUT and DELETE preferences/user/:userId | 3 | Own preferences |
| POST the channel enable-all and disable-all paths, initialize and reset | 4 | Own preferences |
| POST collection | 1 | notification:send |
| POST templated | 1 | notification:send-templated |
| GET templates, templates/:id and templates/code/:code | 3 | template:read |
| POST templates | 1 | template:create |
| PUT templates/:id | 1 | template:update |
| POST templates/:id/render | 1 | template:render |
| PATCH templates/:id/activate and templates/:id/deactivate | 2 | template:activate |
| DELETE templates/:id | 1 | template:delete |

- `admin` and `system_admin` have the two send grants and template read, create, update and render. Only `system_admin` has template activation and deletion. Neither role receives the worker grant.
- `system` has `notification:dispatch` for the internal worker entry point. The worker rechecks the persisted account, role and grant, and can send only a published template. This change does not start a worker or create an account.
- Existing feature commands use named business events through [NotificationIntegrationService](../src/core/application/notification/notification-integration.service.ts). They do not confer administrative privileges on the customer. The module exports only this integration and the worker. The generic internal send helpers and direct repository exports were removed.
- Supply UUIDs for user, record, template and resource IDs. Page sizes are 1–100 and offsets 0–100000. Send JSON booleans for preference settings. Reject unknown fields, invalid nested values and duplicate channel/event pairs. The batch limit is 100.
- A manual send accepts `userId`, `title`, `message` and optional Arabic text. Templated sends use `userId`, `templateCode` and a `variables` object. Either can include a complete request reference using `relatedEntityType` and `relatedEntityId`. Remove caller-supplied event types, addresses and channel overrides. Manual content is classified as a system announcement. It cannot claim to be an account recovery or billing event.
- The send response contains a correlation ID, `stored` and an email outcome. Only `stored: true` implies an inbox row. Email outcomes are `accepted`, `suppressed`, `unavailable` and `failed`. Transport acceptance does not prove final delivery. A suppressed send can return a receipt with no inbox row and no email.

## Recipient and preference checks

Dispatch resolves an active, undeleted user. Email requires a verified address from that account. A business event's email hint expresses intent only. The actual destination always comes from the database. The sender escapes HTML, and operational logs omit addresses and content.

For consultations, opinions, litigation, calls and services, the recipient must own the request or be its current eligible assigned professional. Deleted requests are excluded. Memberships, invoices, transactions and refunds are resolved against their stored owners. The [migration](../prisma/migrations/20261228060000_notification_access/migration.sql) retains the request enum and adds a constrained, separate field for non-request references. The HTTP response still exposes a single related entity type.

The [preference policy](../src/core/domain/notification/entities/notification-preference.entity.ts) checks an explicit event choice first, then a channel-wide choice, then the existing defaults of email and in-app enabled. Channel-wide changes update existing rows and save a reserved `*` entry for future events. Use the channel endpoints to change this entry. An explicit false stays false. A lowercase template code also respects the announcement opt-out. New template delivery is limited to its configured email or in-app channel. No override of normal preferences was added. The existing account-link security notice worker remains separate.

Bulk changes, initialization, resets and deletion use a transaction with the audit entry. Reset restores product defaults. Deleting all settings removes explicit opt-outs and restores fallback behavior. Clients should make that consequence clear.

## Template publication and rollback

1. Create an inactive version 1 draft with a unique lowercase code, email or in-app channel, name, both language bodies and up to 32 declared variables. Preview uses literal values, rejects unknown variables or missing required ones, and has no delivery side effects.
2. Send the current numeric `version` on edits and activation changes. Code and channel are immutable. Draft edits validate the merged content. Reload on 409. Active templates must be deactivated before editing or deletion. Supply the current version as a query parameter for deletion.
3. The migration preserves existing active flags and leaves historical publication timestamps empty. Historical templates are ineligible for dispatch until reviewed and activated through the new path. Deactivate active historical rows first. Review unsupported channels and malformed placeholders manually.
4. Roll out the migration before application code. Drain old writers during cutover. If reverting, disable privileged sends and template changes before switching application versions. Retain audit records, versions and publication state for reconciliation.

Template mutations and dispatch decisions record actor or internal source, identifiers and limited metadata. Audits exclude bodies, subjects, addresses and variable values. Email submission occurs after commit. A failed transport does not roll back an inbox entry. Durable per-channel delivery tracking, retry and deduplication remain under MSG-01.

## Local verification

| Check | Result |
|---|---|
| Project PostgreSQL | 2,171 signed-suite HTTP requests. All 33 notification handlers had successful and denied requests. Rollback verified across 74 tables and the membership tier sequence. |
| Disposable PostgreSQL | 2,181 requests against all 19 migrations. Forced audit failures rolled back template creation, dispatch and preference writes with no email. Concurrent template edits returned one success and one conflict. |
| Integration | Real persisted call, consultation, legal opinion, litigation and invoice notifications. Verified stored email resolution, suppressed channels, in-app-only templates, historical publication denial and transport failure handling. |
| Application checks | 373 unit tests across 22 suites, including 18 notification regressions. Four HTTP end-to-end tests, TypeScript including tests, scoped ESLint and the Nest build passed. |
| Schema | Prisma reported no drift after the local migration. The final database had zero users, notifications, templates and preference rows. |

The empty loopback project database retains the schema migration only. The desired [seed](../prisma/access-permissions.ts) contains 16 roles, 124 permissions and 350 mappings. The project catalog has 16 roles, 76 permissions and 283 mappings. The 67 missing mappings consist of 28 from ACCESS-01, 24 from ACCESS-02 and 15 from ACCESS-03. The suite reconciled twice inside rollback fixtures and verified no extras. No permanent grants were applied. Use `npm run access:reconcile` for a read-only comparison. The local apply tool is restricted to the loopback project database.

Run `npm run test:ownership:postgres` with PostgreSQL binaries available for the disposable suite. The `-- --local-rollback` option is restricted to the empty project database. The harness uses local signed JWTs and the real notification integration, repository and preference logic. Email and external storage are substituted. Forced audit failures and concurrent writes run only on the disposable cluster.

## Staging acceptance checklist

- [ ] Rehearse the migration on representative data and inventory historical templates, channels, missing variables, recipient verification and existing opt-outs. Review and republish eligible templates.
- [ ] Approve the role and permission differences. Compare real Auth0 claims with local grants. Repeat privilege revocation while reusing an existing token.
- [ ] Repeat all 33 routes with two ordinary users, staff, system administrators and the worker. Confirm cross-account denial, strict payloads, route matching, publishing conflicts and redacted audits.
- [ ] Exercise real feature events, including billing, reassignment and invalid references. Verify opted-out and unverified recipients receive no email. Use a controlled mail sink for successful, failed and unavailable transport scenarios.
- [ ] Confirm client handling of receipts, unavailable channels and disabled historical templates. Record hosted CI and staging evidence before closing ACCESS-03.
