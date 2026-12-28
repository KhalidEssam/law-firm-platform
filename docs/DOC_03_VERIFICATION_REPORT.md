# DOC-03 · Document history, review and file integrity

**Open pending staging and historical reconciliation.** DOC-01 and DOC-02 remain open. Permanent purge stays disabled.

## Why this patch matters

The previous reject handler validated a reason and dropped it before persistence. Standalone and service writes updated both verification fields, while three attachment repositories could set only the boolean. Storage accepted the file before PostgreSQL knew an upload was in progress. Retrieving the expected number of bytes did not establish that they matched the upload.

The [shared writer](../src/infrastructure/persistence/document/document-history.ts) records each decision against an immutable file version, checks the previous status and revision on update and commits it with the audit entry. The [migration](../prisma/migrations/20261228100000_document_history/migration.sql) enforces agreement between the status and boolean. PostgreSQL triggers create an initial version and events, protect version identity and reject changes, removal and truncation of historical versions, reviews and events. Use a non-owner runtime role without DDL or trigger administration privileges. Database owner access requires independent operational controls.

## API changes

The [document controller](../src/interface/http/document.controller.ts) now has 19 routes. Authentication and parent visibility still apply. For an attachment, pass exactly one matching consultationId, legalOpinionId, litigationCaseId, supportTicketId or serviceRequestId. All three new reads return a page with data, total, offset, limit, status and revision. Limit defaults to 50 and accepts 1–100. Offset accepts 0–99999.

| New GET route | Returned information |
|---|---|
| `/documents/:id/history` | Newest lifecycle events first, with event type, version and timestamp |
| `/documents/:id/versions` | Current visible version, MIME type, size, upload time and whether a checksum exists |
| `/documents/:id/reviews` | Decision history, previous state, version, revision and review time |

- An uploader can see standalone history. An authorized verifier can see review-submitted standalone records. For attachments the parent policy checks current visibility before and after reading. Deleted documents are unavailable until authorized restoration.
- Rejection reasons appear for the uploader and authorized reviewers. Internal notes appear only to the reviewer who wrote them while they retain review access. The API omits actor IDs, raw checksums, private object keys, provider links and correlation identifiers. Responses use no-store.
- This phase captures version 1. It does not expose a replacement-file endpoint or allow an older private version to become visible through a later audience change. Existing release rules remain in their parent modules. The database tracks explicit changes to delivered or released audiences without guessing an actor for a database-only change.

### Review commands

- A standalone upload needs `reviewRequested=true` to enter the review queue. Service attachments require the independent assigned manager and applicable permissions. Opinion, litigation and ticket approvals retain parent management and verification checks. Consultation uploads remain an attachment workflow.
- `PUT /documents/:id/verify` approves a pending eligible file. The optional `notes` field is private. A reviewer cannot approve or reject their own upload. A blocked file or a file missing its checksum cannot be approved.
- `PUT /documents/:id/reject` requires a client-facing `reason` and accepts separate private `notes`. Both are limited to 2,000 characters. Provide a reason that is safe for the uploader to read.
- Standalone and service reviewers use `{"action":"expire"}` on the verify route to expire an approved decision, then `{"action":"reopen"}` to return an expired or rejected review to pending. Reopening records a resubmission for review of the same bytes. Previously accepted implicit reversals now return 409. Bulk verification uses the same approval rules for each standalone ID.
- Concurrent decisions check the saved revision. Decisions and audit entries persist together. A review failure leaves the previous state intact.

## Upload recovery and integrity

1. Supply an optional UUID `Idempotency-Key` on either multipart upload route. A repeat key for that user returns 409 before another upload. Without a supplied key each request receives a new one.
2. After authorization, [the upload use case](../src/core/application/document/use-cases/upload-document.use-case.ts) computes SHA-256 and records the intended actor, parent, document ID, object key, digest and length before contacting storage. New documents no longer require a placeholder URL. Existing URLs stay out of responses.
3. Cloudinary must return the requested authenticated raw key, version and length. The operation records the provider asset ID when available. The final parent check, operation commit, file creation and initial history share a database transaction.
4. The [recovery worker](../src/infrastructure/persistence/document/document-storage-operations.ts) checks up to 20 due operations each minute with conditional claims and a five-minute lease. It retries metadata inspection with exponential backoff, up to four probes. A matching existing immutable record and provider identity can repair a stale operation. An unlinked object or unresolved failure moves to `reconciliation_required` for manual investigation. No automatic re-upload, reattachment or deletion occurs.
5. [Downloads and previews](../src/core/application/document/use-cases/get-document.use-case.ts) buffer at most 25 MiB per active file under the existing deadline. Size and digest checks finish before any bytes are returned. A mismatch blocks delivery, invalidates grants and records an event with a security audit entry. Access is rechecked before sending. Allow capacity for concurrent buffers and load-test in staging.

## Migration and rollback

- Run the [aggregate-only inventory](../scripts/document-history-inventory.sql) with a read-only connection on a representative copy. Review ambiguous parents, legacy URLs, conflicting states, missing classifications, duplicate storage references and missing hashes.
- Apply DOC-01, DOC-02 and DOC-03 in order during a coordinated write pause. Generate the new Prisma Client and deploy compatible application and worker versions together. Prior writers can violate the new status constraint. Test backup restoration before rollout.
- Existing rows receive an initial version and a LEGACY_IMPORTED event. The migration preserves the former status and flag, honors known decisions, and marks ambiguous values unknown. It creates no fictional historical reviewer, decision date or digest. Legacy and pre-checksum files remain unavailable until separately verified and migrated. Preserve historical evidence and use an independently reviewed migration for any later version or identity change.
- On failure, pause writes and workers. Restore the rehearsed backup or use a reviewed forward repair. Preserve new audit records and reconcile external upload intents before resuming. Do not drop the history tables or purge objects.

## Local evidence · 2026-12-28

| Check | Result |
|---|---|
| Read-only inventory | Zero documents in the project database. No populated customer snapshot was available. |
| Project PostgreSQL | 19/19 document routes, 278 document requests, 2,638 requests in the complete ownership run. Pending migrations, temporary grants and test data rolled back. Original 74 table fingerprints and membership tier sequence matched. |
| Disposable PostgreSQL 16 | 19/19 routes, 289 document requests, 2,662 requests overall. Rehearsed verified, rejected, unknown and contradictory legacy rows. Preserved missing hashes, created no synthetic review decisions and rolled back the rehearsal before applying the migration chain to the test database. |
| Parent regression suites | All 15 consultation, 19 opinion, 16 litigation and 23 ticket routes passed. Attachment tests include category and decision persistence. |
| Application checks | 428 Jest tests across 26 suites, TypeScript, Nest build, Prisma validation and scoped ESLint errors check passed. Prisma still warns about the deprecated driverAdapters preview flag. |

The [signed HTTP suite](../test/support/document-access.ts) checks each route for anonymous denial and authorized success. Additional cases include scoped history and pagination, redaction, missing parents, self-review, duplicate upload keys, expiry and reopening, stale review writes, service reassignment, same-length content substitution, immutable records, audit failure rollback, failed persistence after upload, operation recovery and retry exhaustion. [Review unit tests](../src/infrastructure/persistence/document/document-history.spec.ts) also check disallowed transitions and the separation of notes from audit events. Storage, notifications and token issuance are controlled substitutes. The project role catalog still had 102 missing mappings and no unexpected mappings before the temporary test reconciliation.

Run `npm run test:ownership:postgres -- --local-rollback --document-only` on the empty local project database. Omit `--document-only` for the full run. On an isolated PostgreSQL installation set `PG_BIN` and run `npm run test:ownership:postgres` without the rollback flag.

## Before closure

- [ ] Rehearse migration and backup recovery on representative historical data. Confirm document grants, release attribution, role privileges and reviewer visibility with real Auth0 accounts.
- [ ] Verify Cloudinary asset identity, private delivery and inventory inspection against a controlled staging tenant. Confirm proxy redaction, worker restart behavior, monitoring for unresolved operations and concurrency limits for buffered downloads.
- [ ] Resolve legacy associations, public URLs and missing content digests through approved historical review. Confirm retention requirements and operational roles for storage reconciliation. Keep permanent purge disabled.
- [ ] Collect hosted CI and staging evidence for DOC-01, DOC-02 and DOC-03 before checking them off.
