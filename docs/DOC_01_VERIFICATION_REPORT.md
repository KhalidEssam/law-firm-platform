# DOC-01 · Document removal and restoration

**Open pending staging** · DOC-02 and DOC-03 remain open · **Permanent purge disabled**

## Behavior change

The original audit found that an unknown parent could produce an empty selector. AUTH-04 already rejected unknown parent types. The remaining generic path accepted service attachments without checking the manager, allowed hard removal, swallowed individual failures and could report a restoration without clearing the deletion timestamp.

The [HTTP controller](../src/interface/http/document.controller.ts) passes the authenticated actor to the [lifecycle use case](../src/core/application/document/use-cases/delete-document.use-case.ts). The [policy](../src/core/application/document/document-access.policy.ts) validates the scope and operation. The generic repository no longer exposes direct deletion or parent-wide updates. Verification cannot change parent fields or clear a concurrent removal.

### Client contract

| Operation | Contract |
|---|---|
| `DELETE /documents/:id` | Return 204 on soft removal. Use no parent parameter for a standalone upload. For an attachment, send exactly one matching parent parameter. |
| `PUT /documents/:id/restore` | Use the same scope as removal. A successful write sets SQL `deletedAt` to null and returns `{ "restored": true }`. |
| `DELETE /documents/request/service_request/:requestId` | Authorized manager only. Returns the number of previously active documents removed as `{ "deleted": n }`. Repeating an empty authorized batch returns zero. All other parent families reject this operation. |

Send UUIDs and empty bodies. Do not send `hardDelete`, including `hardDelete=false`, purge flags, duplicate selectors or extra query fields. Invalid input returns 400. Missing authentication or permissions return 401 or 403. Missing, inaccessible or incorrectly scoped rows and repeated single transitions return 404. A conflicting transaction or ambiguous service batch can return 409. Re-read state before retrying.

### Authorization

| Scope | Required authority |
|---|---|
| Standalone file | Same uploader with current `user` grant `documents:delete-own` or `documents:restore-own`. An admin with the corresponding general grant is still restricted to their own standalone uploads. |
| `consultationId` | Admin with the matching document permission and `consultation:manage-documents`, through the consultation policy. |
| `legalOpinionId` | Admin with the matching document permission, opinion management authority and a classified attachment. |
| `litigationCaseId` | Admin with the matching document permission, case management authority and a classified attachment. |
| `supportTicketId` | Admin with the matching document permission and current ticket management authority. Preserve audience checks, version, ticket history and audit. |
| `serviceRequestId` | Admin with the matching document permission and `service:manage-documents`, assigned as that request's independent document manager. The subscriber and assigned professional cannot serve in that capacity. |

Matching admin permissions are `documents:delete` for individual removal, `documents:restore` for restoration and `documents:delete-bulk` for a service batch. The management check is additional. Only pending, assigned, scheduled, in-progress, quote-sent, quote-accepted or rescheduled service requests qualify. Other states, deleted requests and unassigned management fail closed.

An approved operator must provision `ServiceRequest.documentManagerId` separately. No user-facing assignment endpoint or automatic backfill is included. This field is independent of professional routing. Existing requests start without a manager. Review [seed grants](../prisma/access-permissions.ts) and real signed scopes together before enabling clients. The tests substitute `documents:verify` only in fixtures. No verification or purge permission was added to the standard seed.

## Consistency and rollout

- [The migration](../prisma/migrations/20261228080000_document_lifecycle/migration.sql) changes the five document-to-parent foreign keys from cascading removal to restrictive deletion. Even soft-deleted files block physical parent deletion. The parent count check permits standalone files and exactly one attachment parent. It applies to new writes. Historical data needs review before validation.
- Apply migrations before rolling out the application. Inventory legacy records with more than one non-null parent using the query below. Resolve each association using authoritative records. Do not automatically clear parent IDs. Validate the constraint after reconciliation.
- The [transaction adapter](../src/infrastructure/persistence/document/prisma-document-lifecycle.ts) rechecks the live account and grants, locks the service parent, validates the document set, applies one conditional update and checks the affected count. Each affected document gets an audit entry in that transaction. No storage deletion is requested.
- Generic events use `document.soft_deleted`, `document.bulk_deleted` and `document.restored`. Dedicated policies retain their existing module action names and record lifecycle transitions with document and parent identifiers. A batch shares a correlation UUID. Audit fields exclude content, URLs, descriptions and review notes.
- No purge endpoint, purge grant, storage cleanup job or automatic retention decision is enabled. DOC-02 still covers service document visibility, uploader statistics and private delivery. DOC-03 still covers storage identifiers, persistent reviewer metadata, versioned history and recovery of storage failures. An existing distributed URL may remain usable after a soft deletion.

```sql
SELECT id
FROM "Document"
WHERE num_nonnulls("consultationId", "legalOpinionId", "serviceRequestId",
                   "litigationCaseId", "supportTicketId") > 1;
```

## Local checks

The [signed request suite](../test/support/document-access.ts) discovers every controller method and requires both an anonymous denial and a successful matched route. It covers two service requests, two administrators, owners, an assigned professional, missing grants, invalid inputs, parent mismatch, all five attachment types, repeated requests, a revoked grant and fresh database reads. File storage and external delivery are substituted. See the [unit regressions](../src/core/application/document/document-access.policy.spec.ts).

Run `npm run test:ownership:postgres -- --local-rollback --document-only` for the empty project database. Omit `--document-only` for the full suite. On an isolated cluster run `npm run test:ownership:postgres` with PostgreSQL binaries available via `PG_BIN`. Only the disposable suite attempts physical parent deletion, conflicting associations, simultaneous changes and a forced audit constraint failure.

| Check | Observed result |
|---|---|
| Empty project database | 15/15 document routes, 106 requests in the DOC-01 scenario and 2,466 in the full run. Restored all 74 original table fingerprints and the tier sequence. Both pending migrations and temporary grants rolled back. |
| Disposable PostgreSQL 16 | 15/15 routes, 111 requests in the DOC-01 scenario and 2,484 overall. Full migration chain and fresh seed. All five foreign keys restrictive. Physical deletion of a linked service request and an attempted second parent were rejected. Forced audit insertion failure rolled back the batch. Concurrent duplicate deletes and competing delete/restore completed consistently. |
| Parent regression suites | All 15 consultation, 19 opinion, 16 litigation and 23 support endpoints passed their independent PostgreSQL suites. |
| Application | 395 Jest tests passed. TypeScript, Nest build and scoped ESLint checks passed. |

## Staging checklist

- [ ] Rehearse migrations on a representative copy, check existing multi-parent rows and validate `Document_single_parent` only after reconciliation. Confirm no parent job relies on cascading physical deletion.
- [ ] Review assignment of independent document managers and the seven new grant mappings. The local catalog had 100 missing mappings across all patches, with zero extras. Do not grant the entire difference automatically. Test real signed scopes, role revocation and reassignment on existing sessions.
- [ ] Repeat the 15 routes with independent actors and real storage configured. Verify no provider deletion, disclosure in audit payloads or partial updates. Confirm stale links and storage access under DOC-02.
- [ ] Confirm restore and visibility after migrations, test storage metadata reconciliation under DOC-03, and attach staging and hosted CI evidence. Leave permanent purge disabled.
