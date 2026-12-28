# DOC-02 · Document downloads and access

**Open pending staging and historical file review.** DOC-01 and DOC-03 remain open. Permanent purge is disabled.

## What changed

The previous API could return a stored provider URL on successful metadata requests or when signing failed. A copied public URL could outlive the user's assignment, file visibility or deletion. Generic reads and writes did not consistently enforce service-request ownership. An unrelated user could request another uploader's statistics. The previous pending queue relied on a role and an unverified flag.

The [controller](../src/interface/http/document.controller.ts) now returns a small metadata projection. [Read and delivery operations](../src/core/application/document/use-cases/get-document.use-case.ts) authorize the authenticated actor against the current parent and file audience. The [repository](../src/infrastructure/persistence/document/prisma.repository.ts) scopes standalone and service queries, review updates and temporary grants. IDs alone confer no access. No document endpoint returns a provider URL, object key or review notes.

## Client contract

All routes require an active authenticated account. Keep the bearer token in the Authorization header. Resolve relative download links against the backend origin and use an authenticated fetch. The previous public-link workflow must change. Never put the bearer token in a link.

| Route under /documents | Expected behavior |
|---|---|
| GET /storage/status | Admin only. Shows configured providers. S3 stays disabled. |
| POST /upload | Multipart file. Optional requestType and requestId must appear together. Only standalone uploads can opt into the verification queue with reviewRequested=true. |
| POST /upload/:requestType/:requestId | Authorize before storage and again when saving. Upload standalone first for consultations and attach the ID through the consultation endpoint. |
| GET / | Standalone uploads for the actor only. Limit 1–100, default 50. Offset 0–100000. Filters and counts share the same scope. |
| GET /pending-verification | Admin or verifier with documents:verify. Only standalone uploads submitted for review and still pending. |
| GET /request/:requestType/:requestId | Parent-authorized file metadata. |
| GET /:id | Metadata. Include one matching parent selector for attached files. |
| GET /:id/signed-url | Returns signedUrl and expiresAt. Integer expiresIn from 30 to 600 seconds, default 300. The opaque grant is single-use and bound to the user, document and parent. |
| GET /:id/download | Streams private bytes after a fresh check. Supports direct authenticated downloads or redemption of the temporary grant. Only text/plain permits preview=true. |
| GET /:id/statistics | Here id means the authenticated user's ID. Only active standalone uploads count. |
| PUT /:id/verify | Scoped verification. Service verification requires an independent assigned manager and both management and verification grants. Opinion, litigation and ticket changes use their parent management policies. |
| PUT /:id/reject | Requires a reason. Standalone review or authorized service scope only. Rejection leaves the pending queue. |
| PUT /verify/bulk | Up to 100 distinct UUIDs. Only explicitly submitted standalone files. Reports failed input IDs and verified count. |
| DELETE /:id | Soft removal only. Invalidates outstanding document grants in the same transaction. |
| DELETE /request/:requestType/:requestId | Only an authorized independent manager can soft-remove a service batch. |
| PUT /:id/restore | Recheck access. Restoring a document does not revive old grants. |

The metadata fields are `id`, `fileName`, `fileType`, `fileSize`, `isVerified`, `uploadedAt`, `canDownload` and `canPreview`. Flags describe storage eligibility. Each content request still needs current authorization and a working provider. Generic list filters cannot select attachments. A review permission by itself does not authorize a download.

| Request type | Selector | Visibility |
|---|---|---|
| consultation | consultationId | Consultation read policy, including current assignment. |
| legal_opinion | legalOpinionId | Evidence, approved internal access and delivery rules tied to opinion state. |
| litigation_case | litigationCaseId | Case policy and evidence, delivery, filing or internal audience. |
| support_ticket | supportTicketId | Ticket policy and evidence, released or internal audience. |
| service_request | serviceRequestId | Subscriber sees evidence. A current eligible assigned provider needs service:read-documents and additionally service:upload-documents to upload. An independently assigned admin needs service:manage-documents. Professional uploads are internal. |

## Storage and rollout

- Apply the [additive migration](../prisma/migrations/20261228090000_document_delivery/migration.sql) after DOC-01. Generate Prisma Client. Rehearse on a representative snapshot first. Existing files default to legacy. No scope or storage identity is inferred from old URLs. Unclassified service files remain hidden.
- New Cloudinary uploads use authenticated raw delivery with independent random keys and overwrite disabled. The required legacy URL column receives an inert private.invalid placeholder. The server alone signs a provider path from validated storage metadata. It rejects redirects, mismatched lengths and unavailable providers. Downloads use a 30-second deadline, a 25 MiB ceiling, a generated filename, no-store, nosniff and a sandbox policy.
- Access events cover metadata views, grant issuance, download authorization, denials, failures and completed streams. A completed stream records server completion. Authorization and grant consumption commit together before storage opens. A failed delivery needs a new grant. Expired rows are removed during later issuance. Keep grant query strings out of reverse proxy and analytics logs.
- The [Cloudinary access control guide](https://cloudinary.com/documentation/control_access_to_media) describes authenticated delivery. Previously shared public links require provider-side remediation. Application changes cannot recall copies or revoke already public URLs.

## Verification on 2026-12-28

The [signed HTTP suite](../test/support/document-access.ts) discovers document routes from Nest metadata, requires anonymous rejection and checks for a successful request on every route. The test issuer, storage bytes and external notifications are controlled substitutes. PostgreSQL, the HTTP stack, authorization policies and grant transactions are real. [Adapter tests](../src/core/application/document/private-file.spec.ts) use the installed Cloudinary signing SDK with fixture credentials and mocked network responses.

| Run | Evidence |
|---|---|
| Empty project PostgreSQL | 16/16 document routes in 200 requests. Full ownership run passed 2,560 requests. The original 74 table fingerprints and membership tier sequence matched after rollback. Pending migrations, test grants and fixture data were temporary. |
| Disposable PostgreSQL 16 | 16/16 document routes in 208 requests. Full run passed 2,581 requests. Applied the migration chain and seed. Concurrent grant redemption returned one success and one denial. Existing foreign key, rollback and deletion races passed. |
| Parent suites | Passed the independent consultation (15), opinion (19), litigation (16) and support (23) endpoint suites. |
| Application | 417 tests passed across 25 Jest suites. TypeScript and Nest build passed. ESLint reported no errors on changed TypeScript files. Warnings remain. |

Regression cases cover mismatched identities and scopes, reassignment, provider deactivation, read-only upload denial, unclassified and internal audiences, queue opt-in, scoped search, invalid expiry, expired and reused grants, deletion and restoration, provider failure and redacted audit events. The project database had 102 missing role mappings across the audit patches and zero extras before fixture reconciliation. The test-only documents:verify grant does not enable that permission in production.

Use `npm run test:ownership:postgres -- --local-rollback --document-only` on the empty project database, or omit `--document-only` for the full run. For the isolated cluster, set `PG_BIN` to the PostgreSQL binaries directory and run `npm run test:ownership:postgres` without the rollback flag.

## Remaining checks

- [ ] Rehearse on representative historical data. Inventory old public URLs and caches. Copy or restrict objects, independently verify identity, size, classification and private delivery, then retire old access and confirm revocation before marking records private. Keep unresolved rows unavailable.
- [ ] Review the two provider grants against real role assignments and issued Auth0 scopes. Verify manager independence, verifier eligibility, opt-in behavior, client upgrades, reassignment and revoked access with real sessions. Review the catalog differences individually.
- [ ] Confirm unauthenticated provider delivery fails, authenticated raw uploads and downloads work, old links expire, and proxy logs and caches exclude sensitive data. Exercise interrupted streams, timeouts, failed audits and realistic file sizes in staging. Collect hosted CI results.
- [ ] Finish DOC-01 staging and historical integrity work. Under DOC-03, retain complete review notes, timestamps and release history, reconcile checksums and handle orphaned uploads when persistence fails. Keep permanent purge disabled.
