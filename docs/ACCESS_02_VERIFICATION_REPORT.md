# ACCESS-02 routing administration

**Open pending staging verification · 2026-12-28**

The original [audit](AUDIT_FINDINGS_AND_FIXES.md#access-02-routing-administration) identified routing operations that trusted a signed-in user without checking the operation. Four feature commands already enforced ownership. Generic services still had a direct write path, and rule activation, simulation, reference data and statistics lacked consistent protection.

## HTTP contract

Every route under `/admin/routing` requires a current active local principal, a matching token and live local grants. The [controller](../src/interface/http/routing.controller.ts) and [application policy](../src/core/application/routing/routing-access.policy.ts) apply the following restrictions. The role names in this table are local catalog names. The guard normalizes `system_admin` to `system admin`.

| Route | Required permission | Further restrictions |
|---|---|---|
| GET rules | routing:read | Page size 1–100 and offset 0–100000 |
| GET rules/:id | routing:read | UUID |
| POST rules | routing:create | Creates an inactive version 1 |
| PUT rules/:id | routing:update | Inactive only, current version in body |
| DELETE rules/:id | routing:delete | System administrator, inactive only, current version in query |
| PATCH rules/:id/activate | routing:activate | System administrator, current version in body, configuration and eligible targets rechecked |
| PATCH rules/:id/deactivate | routing:activate | System administrator, current version in body |
| POST rules/test | routing:test | Synthetic conditions only, no target lists or writes |
| POST auto-assign | routing:assign | Feature assignment authority and persisted context |
| POST reassign | routing:reassign | Feature assignment authority, new provider user ID and reason |
| GET providers/workload | routing:workload | All five feature read grants |
| GET stats | routing:statistics | Grouped rule counts across the full table |
| GET reference/request-types | routing:read | Request type values and labels |
| GET reference/strategies | routing:read | Strategy values, labels and descriptions |

- The [grant catalog](../prisma/access-permissions.ts) assigns the common actions plus `service:read` and `service:assign` to `admin` and `system_admin`. Only `system_admin` gets activation, deactivation and deletion. No provider, subscriber, partner or platform role alone grants administrative routing access.
- Consultation, legal opinion, litigation, call and service dispatch require `consultation:assign`, `opinion:assign`, `case:assign`, `call:assign` and `service:assign` respectively. Existing feature roles still apply. A system administrator alone cannot dispatch consultations, opinions or litigation. Combined workload requires the corresponding five `:read` permissions.
- The internal service worker requires an active `system` account with `routing:automate` and `service:assign` in its principal and database. Its integration method accepts a persisted service request ID and selects through active rules. HTTP callers cannot opt into this mode. The patch does not provision a worker account or start a job.

## Client and data changes

- Send only `requestId` and `requestType` for automatic selection. Reassignment also requires `newProviderId` and a nonblank `reason` of at most 500 characters. Assignment results omit provider names, rule names and the submitted reason. A successful HTTP response can still have `success: false` for a manual rule, no matching rule or no eligible provider. Do not treat that as an assignment.
- Send a numeric `version` with edits and activation changes. Use `?version=4` for a version 4 deletion. Reload after a conflict. Remove `isActive` from create and edit payloads. Use an empty object to clear conditions or targets on a draft. Unknown nested fields, custom expressions, arbitrary metadata, unsupported strategies and malformed IDs are rejected.
- Review historical rules before enabling traffic. Unsupported configurations can block evaluation. Existing active rows retain their status. A condition that needs a value absent from the persisted request cannot match using caller-supplied data. In particular, simulation can supply tier, region, amount and specialization values that current dispatch adapters may lack.
- Provider targets use user IDs. Automatic selection uses available members of active, approved provider teams. An explicit ID still has to satisfy capacity and other target restrictions. Candidate ordering is stable. Each user has one turn even when they have several qualifying memberships. Manual reassignment continues to use each feature's own professional eligibility policy.
- Service assignment requires pending and unassigned. Reassignment requires an existing different provider and assigned or in-progress status. Progress is preserved. The reason goes into status history. The service audit contains actor, request, provider and status changes. Rule audit entries contain actor, action, identifier, version, request type and activation state.
- The [migration](../prisma/migrations/20261228050000_routing_access/migration.sql) sets the database default to inactive and adds version and last provider columns. New cursor state begins empty. Configuration edits reset the cursor. Serializable transactions lock the selected rule, run the feature command and persist the cursor together. Notifications wait until commit. They remain best effort.
- Apply the migration before the updated application. Drain old routing writers during cutover. An old instance could bypass version checks or use an independent in-memory cursor. If rollback is needed, disable routing traffic and workers first. Retain columns and audit history while reconciling assignments.

## Local evidence

| Verification | Result |
|---|---|
| Local PostgreSQL on loopback | 1,794 HTTP requests passed, including authorized success and denials for 14 of 14 routing handlers. Verified rollback across 74 tables and the membership tier sequence. |
| Disposable PostgreSQL with fresh migrations | 1,796 requests passed. Concurrent assignments selected distinct providers. Two assignments of one request produced one success and one conflict. Concurrent draft edits produced one success and one conflict. |
| Failure injection on the disposable cluster | Forced failures of rule and service audit writes and a consultation cursor write preserved table contents and external effect counts. |
| Existing feature suites | 15 consultation, 19 opinion, 16 litigation and 18 call endpoints passed individually on disposable PostgreSQL. The signed suite also exercised automatic routing into each feature. |
| Application checks | 355 unit tests across 21 suites and four HTTP end-to-end tests passed. TypeScript including test sources, scoped ESLint and the Nest build passed. |
| Schema | All 18 migrations applied locally. Prisma reported no difference between the local database and the schema. |

The project database started empty of users and rules. Only the schema migration was retained. The catalog contains 16 roles, 76 permissions and 283 mappings locally. The desired seed contains 16 roles, 115 permissions and 335 mappings. The 52 missing mappings include 28 from ACCESS-01 and 24 from ACCESS-02. The harness rehearsed the additive reconciliation twice and verified rollback. New routing grants are therefore **not enabled permanently** in the project database.

Use `npm run access:reconcile` for inventory. The [reconciler](../prisma/reconcile-access.ts) accepts a reviewed JSON array of role/permission mappings and limits apply mode to the project loopback database. Do not use it to change staging. Confirm approved grants and Auth0 claims through the deployment process.

The [signed JWT suite](../test/ownership.postgres.ts) runs [routing assertions](../test/support/routing-access.ts) as part of `npm run test:ownership:postgres` on a disposable cluster. Add `-- --local-rollback` only for the empty local project database. The suite checks actual matched HTTP templates, response codes and the absence of unintended database or notification changes. Test signing keys and mocked external delivery do not verify hosted identity or notification services.

## Staging acceptance checklist

- [ ] Review existing rules, IDs, target memberships, unsupported conditions, active statuses, priority ties and available persisted request fields. Rehearse the migration and coordinated cutover on representative data.
- [ ] Approve the grant differences. Verify real Auth0 claims against active local role assignments for administrators, system administrators, workers and denied users. Repeat after revoking a local role or grant while the token is still valid.
- [ ] Exercise all 14 routes with the deployed admin client. Verify stale versions, changed payloads, simulation redaction, five-way workload checks and no writes on denial.
- [ ] Verify all five request types with current provider data. Check assignment history, audit redaction and notification delivery. Confirm the service worker cannot select an arbitrary provider or use a manual endpoint.
- [ ] Exercise concurrent workers on separate application replicas, restart them and confirm the cursor persists. Check conflicts, capacity limits and failure recovery. Capture hosted CI and staging evidence before closing ACCESS-02.
