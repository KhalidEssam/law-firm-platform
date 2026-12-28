# STORAGE-01 · AWS storage transition for Target Firm LLC

**Proposed · 2026-12-28 · Baseline [DOC-03 at bca8f6d](https://github.com/KhalidEssam/law-firm-platform/commit/bca8f6d8597d11aa72b18c1a06d60be6cc1e559e)**

Use private Amazon S3 for confidential originals. Keep Cloudinary for approved public media and temporary read compatibility with existing private files. NestJS remains responsible for access decisions. PostgreSQL owns document identity, version history, review state and the audit trail.

This is a proposed transition. S3 remains disabled. No AWS resources were created, files moved, grants changed or migrations applied by this plan. Permanent purge and automatic object expiration stay disabled. STORAGE-01 is an architecture initiative outside the [53 baseline findings](AUDIT_FINDINGS_AND_FIXES.md#review-order-after-doc-03).

## Why change the storage layer?

For a signed contract, we need to retrieve the exact bytes a reviewer approved, apply a hold to that specific copy and explain any storage access independent of application logs. [S3 version IDs](https://docs.aws.amazon.com/AmazonS3/latest/userguide/Versioning.html) and [Object Lock](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock.html) fit that workflow. Cloudinary remains useful for resizing and delivering approved marketing images. Keeping the current authenticated Cloudinary adapter during the rollout avoids a forced rewrite of existing documents.

A public profile image and a client's identity scan can both be JPEGs. Classify by business purpose and authorization. Treat every matter attachment, client identity document, financial record, support attachment and derived preview as confidential by default. Never publish a confidential file by changing its provider or extension.

## Decisions before provisioning

| Decision | Evidence to record | Responsible team |
|---|---|---|
| Location and transfer | Permitted jurisdictions, client commitments, allowed primary and recovery regions, proximity to the backend | Firm leadership and counsel |
| Retention and holds | Record classes, start dates, hold authority, release procedure and key retention | Counsel and records manager |
| Recovery | Maximum acceptable downtime and data loss, restore drill and separate account requirements | Engineering and operations |
| Capacity and cost | Object size distribution, growth, retained versions, concurrent downloads, scans and monthly transfer | Engineering and finance |
| Access | Runtime, scanner, migration and records-management roles, log readers, alerts and escalation owner | Security and operations |

No region, retention duration or automatic archive rule is selected. Estimate [S3 storage, request, transfer and retrieval charges](https://aws.amazon.com/s3/pricing/) alongside KMS requests, CloudTrail data events, malware scanning, duplicate copies during migration and existing [Cloudinary costs](https://cloudinary.com/pricing). Start with S3 Standard for active files. Evaluate archive tiers only after testing retrieval delays and minimum storage charges against the firm's response requirements.

## Seven phases and acceptance criteria

### 1. Separate provider identity from access decisions

- [ ] Replace the single provider dependency in [DocumentStorageService](../src/core/application/document/services/storage/document-storage.service.ts) with an explicit provider registry for upload, inspection and exact-version read. Resolve the write provider once per operation. Persist it before network I/O so retries and [recovery](../src/infrastructure/persistence/document/document-storage-operations.ts) use the original destination.
- [ ] Replace the Cloudinary-only checks in [private-file.ts](../src/core/application/document/private-file.ts) with distinct validators. Keep the authenticated raw key and numeric version rules for Cloudinary. For S3 require an approved bucket alias, server-generated key, nonempty opaque VersionId and full-file SHA-256. Reject null versions, unknown providers and untrusted bucket names. Never fall back to another copy on error.
- [ ] Separate logical document versions from physical storage locations. The [DOC-03 migration](../prisma/migrations/20261228100000_document_history/migration.sql) protects identity fields and immutable versions. Add an append-only location record per verified copy, linked to the original document ID and business version. Use a separate audited active-location pointer updated conditionally. Read existing DOC-03 identity only for unmigrated versions without a pointer. Preserve blocked status and legacy restrictions.

**Exit test** — A mixed-provider fixture resolves each operation to one exact location. Invalid location, digest or provider fails closed. Moving identical bytes creates no new review or document version.

### 2. Provision isolated private storage

- [ ] Define separate staging and production resources in infrastructure as code. Isolate quarantine, approved originals and logs. Enable S3 Block Public Access, bucket-owner-enforced ownership, versioning before the first upload, TLS-only access and SSE-KMS encryption. Protect keys and schedule restore tests before relying on encrypted archives.
- [ ] Use short-lived workload credentials and least privilege. Separate ingestion, scanning, promotion, exact-version delivery, migration and hold administration. Restrict service grants using applicable source account and source ARN conditions. Restrict any interface endpoint security groups to authorized workloads. The application cannot delete objects or versions, bypass retention, release holds or administer keys. Follow [AWS S3 security guidance](https://docs.aws.amazon.com/AmazonS3/latest/userguide/security-best-practices.html).
- [ ] Enable [CloudTrail S3 data events](https://docs.aws.amazon.com/AmazonS3/latest/userguide/enable-cloudtrail-logging-for-s3.html), server access logs and CloudWatch metrics. Encrypt log buckets, trails, log groups and alert topics. Alert on access denials, blocked downloads, unexpected writes, unprocessed scans, reconciliation backlog and policy or key changes. Omit names, grant query strings and client data from object keys and logs.

**Exit test** — Use staging identities to demonstrate authorized operations and denied anonymous, cross-environment, unencrypted and destructive operations. Verify the corresponding infrastructure audit records.

### 3. Implement an exact-version S3 adapter

- [ ] Replace the [disabled stub](../src/core/application/document/services/storage/s3.service.ts) with AWS SDK for JavaScript v3. Use unique keys, conditional creation, request timeouts and bounded retries. Persist the returned version and verify length and [SHA-256](https://docs.aws.amazon.com/AmazonS3/latest/userguide/checking-object-integrity-upload.html). Compare full-file digests in the same encoding. ETags and composite multipart checksums cannot substitute for the stored digest.
- [ ] Use version-specific inspection and download. Keep the existing NestJS contract for the one-use grant, parent authorization, preview rules, size limit, integrity check before delivery and final visibility check. [S3 presigned links can be reused](https://docs.aws.amazon.com/AmazonS3/latest/userguide/using-presigned-url.html). Keep provider links out of client responses.
- [ ] Record the provider, bucket alias, object key and exact version on recovery operations. On a lost acknowledgement, locate and verify the intended object without publishing it. Ambiguous outcomes require manual reconciliation.

**Exit test** — A newer object under the same key cannot change the bytes served for an older approved version. Missing versions, KMS denial, replay, provider timeout and same-length tampering fail safely.

### 4. Quarantine uploads and complete DOC-04 controls

- [ ] Validate declared type, actual content, permitted extensions and bounded size before accepting a file. Write only to quarantine. Return a pending state and deny download, preview, review and grant issuance until validation completes. Coordinate the pending response with web and mobile clients.
- [ ] Evaluate GuardDuty Malware Protection for S3 in the selected region and account. Authenticate scan events, bind each to the expected bucket, key and version and process duplicate or out-of-order events idempotently. Only an explicit clean result permits promotion. [Skipped, unsupported, failed or threat-positive scans](https://docs.aws.amazon.com/guardduty/latest/ug/monitoring-malware-protection-s3-scans-gdu.html) stay isolated. Missing results time out to investigation.
- [ ] Recheck the actor and parent before final association. Copy only the scanned source version to approved storage, independently verify destination bytes and commit the location and history atomically. Keep unlinked copies quarantined for investigation. Malware clearance never authorizes client publication.

**Exit test** — Wrong-version, replayed and missing scan events cannot make files readable. Loss of access while scanning prevents final association. No provider deletion occurs.

### 5. Establish retention and legal holds

- [ ] Test governance mode with synthetic records in a dedicated staging bucket. [Object Lock configuration has lasting consequences](https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-lock-managing.html). Record the approved retention class and exact protected version. Separate hold placement and release authority from application access.
- [ ] A hold protects a specific version. Preserve authorized access after soft restoration, retain all historical references and verify protected versions independently of the current key. Apply required protection to every approved copy before switching a held document. Keep original holds in force. Require a separate policy decision before enabling compliance retention or any destructive lifecycle action.

**Exit test** — A normal application role cannot remove protection or erase an original. A soft delete hides the document and invalidates grants. Restore preserves history and leaves previous grants invalid.

### 6. Rehearse historical migration and rollback

1. Run the [read-only inventory](../scripts/document-history-inventory.sql) on a representative copy. Reconcile PostgreSQL with the provider inventory by version. The empty local database proves nothing about production assets. Isolate missing, duplicate, unclassified, blocked and URL-only records. Never infer identity from a public URL.
2. Record source and destination identifiers, length, digest, operation ID, migration state and proof of retention in a restricted manifest. Use one idempotent job per logical version and target. Do not move unresolved content into the readable set.
3. Read the approved source privately, verify against the original digest, scan and copy. Read back the exact destination version and independently compare bytes. A newly computed digest alone cannot establish the provenance of a legacy file. Route missing historical evidence to records review.
4. With both copies verified, atomically switch the active location only if the expected source and document state still match. Append a migration event and invalidate outstanding grants. Preserve original upload times, review records, audience, parent links and Cloudinary copies.
5. Reconcile counts, bytes and exceptions by cohort. Repeat the migration to prove idempotency. For an independently confirmed empty target, record the evidence and skip historical copying. Rehearse the same procedure on synthetic data.

**Rollback** — Stop migration and promotion on any disclosure, unexpected authorization, digest mismatch, unexplained count difference or missing audit evidence. Pause affected writes. For migrated records, restore the pointer through a new audited transaction only after rechecking the retained source, checksum, privacy and holds. Invalidate grants again. Keep the dual-reader release available for S3-only uploads. If no verified source exists, block access and investigate. Never roll back to public delivery, remove holds or delete either copy.

### 7. Verify and release in stages

- [ ] Exercise all [19 document endpoints](DOC_03_VERIFICATION_REPORT.md) with both providers and mixed locations. Repeat the consultation, opinion, litigation and support suites, service access tests, ownership matrix, audit rollback and concurrent review scenarios.
- [ ] Test real Auth0 roles, S3 permissions, KMS denial, CloudTrail evidence, Cloudinary compatibility, worker restart, scanner failure, integrity failures, restore drills and rollback in staging. Load-test the existing 25 MiB per-download buffering limit under realistic concurrency.
- [ ] Deploy dual reads first, then canary new S3 writes, then migrate approved cohorts. Compare error rates, response latency, memory, scanning delay and cost to agreed thresholds. Disable new confidential Cloudinary writes only after sign-off.
- [ ] Retain release evidence per environment, commit and cohort. Review historical public links and revoke them through separately authorized provider remediation. Any later retirement of original copies requires a separate decision. **Permanent purge remains disabled.**

STORAGE-01 completion requires a verified cutover and rollback drill. [DOC-01](DOC_01_VERIFICATION_REPORT.md), [DOC-02](DOC_02_VERIFICATION_REPORT.md), [DOC-03](DOC_03_VERIFICATION_REPORT.md) and DOC-04 each retain their own closure criteria.
