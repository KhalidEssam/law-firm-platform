# Audit findings and proposed fixes

**Baseline** `main` at `d0645f8` · **Review status** Open · **Release recommendation** Hold production rollout

**6 of 53 findings closed locally. AUTH-02 remains open through Phase 3.** The detailed audit and HTTP inventory describe the original baseline. Check an item only after recording the change and the result of its verification in the [review log](#review-log). A temporary restriction can reduce risk while the permanent fix remains open.

[Detailed findings and source references](NESTJS_FEATURE_AUDIT.md) · [All 381 application handlers](NESTJS_HTTP_INVENTORY.md) · [Verification baseline](NESTJS_FEATURE_AUDIT.md#verification-record)

## Target firm LLC development tenant

- [x] **Auth0 Phases 1 and 2** — Registered the development API and its separate NestJS Management API client. Runtime integration remains pending.
- [x] **Auth0 Phase 3** — [Reconciled the authorization catalog and verified 406 HTTP handlers](AUTH0_PHASE_3.md). The local project database has 19 roles, 150 permissions and 401 mappings with no assigned accounts. Role imports now report differences without replacing assignments. This work is separate from the historical identity review under AUTH-02.
- [x] **Auth0 Phase 4** — [Provisioned and verified the development catalog](AUTH0_PHASE_4.md) with 18 roles, 145 permissions and 392 mappings. The final dry run found no changes. Revoked the temporary grant, deleted the provisioning client and removed local credentials. Login remains identity-only.
- [ ] **Auth0 Phase 5** — [Both Post Login drafts built and tested](AUTH0_PHASE_5.md). The shared flow remains unbound and web sign-in remains identity-only. Verify real signed API tokens and session fields in staging before rollout.
- [ ] **Auth0 Phase 6** — [NestJS tenant integration and verification](AUTH0_PHASE_6.md). Issuer isolation, client and scope checks, local grants, verified onboarding and Management API hardening passed locally. Both PostgreSQL runs covered 406/406 handlers. Hosted verification is blocked by Auth0 tenant capacity. Keep live login unchanged. Review migration quarantine and replace legacy API settings before deploying.

- [x] **Auth0 Phase 7A** — [Public catalog integration](AUTH0_PHASE_7.md). Verified bilingual sample tiers, exact EGP display, individual services, quotas and legal specializations against the Frankfurt API.
- [x] **Auth0 Phase 7B** — [Isolated web staging](AUTH0_PHASE_7.md). Deployed a dedicated Worker and hostname. Staging authentication is disabled. Live sign-in remains identity-only.
- [ ] **Auth0 Phase 7C** — [Isolated token verification](AUTH0_PHASE_7.md#7c--isolated-token-verification). Local staging drafts, verifier and PostgreSQL regressions passed. The team is at its tenant limit. No alternative tenant is available. Hosted Actions, session evidence, real sign-in and token rotation remain unverified. Keep Phase 5, Phase 6, AUTH-02 and AUTH-04 open.
- [ ] **SESSION-01** — [NestJS application sessions](SESSION_01.md). All nine phases implemented locally behind disabled flags. The isolated path uses fresh signed OIDC evidence and PostgreSQL revocation. Hosted sign-in, MFA, recovery, cross-device logout and gateway verification remain open. Live login remains identity-only.
- [ ] **Auth0 Phase 7D** — [Application sessions](AUTH0_PHASE_7.md#7d--application-sessions). All nine steps implemented locally. Session controls and a read-only own-ticket pilot use current NestJS grants. Keep open for isolated hosted login, browser, gateway, recovery and revocation verification. Live login stays identity-only.
- [ ] **Auth0 Phase 7E** — [Private staging gateway](AUTH0_PHASE_7E.md). All nine steps implemented locally. Keep open for hosted Worker mTLS, restricted issuer access, database grants, isolated sign-in and rollback verification. Live login and the hosted public preview remain unchanged.
- [ ] **Auth0 Phase 7F** — [End-to-end browser integration](AUTH0_PHASE_7F.md). All nine steps implemented locally. The browser, mTLS gateway, NestJS and PostgreSQL rehearsal passed. Keep open for isolated Auth0, deployed binding, MFA, monitoring, recovery and rollback verification. Live login is unchanged.
- [ ] **Auth0 Phase 7G–7I** — Keep hosted activation, onboarding and wider authenticated workspaces pending isolated verification.

## Review order after the NEST-02 local implementation

**DOC-03 baseline · 2026-12-28 · [bca8f6d](https://github.com/KhalidEssam/law-firm-platform/commit/bca8f6d8597d11aa72b18c1a06d60be6cc1e559e)**

| Baseline priority | Closed locally | Open | Next work |
|---|---:|---:|---|
| P0 | 6 | 19 | 9 identity, access and document findings still need rollout evidence. 5 financial and 5 runtime or release findings remain open. |
| P1 | 0 | 24 | Resolve before enabling affected features. Coordinate DOC-04 with the storage transition. |
| P2 | 0 | 4 | Persistence, module boundaries, types and query limits. |
| Total | 6 | 47 | Production rollout remains on hold. |

1. **Keep FIN-01 open.** The [Paymob and EGP test implementation](FIN_01_VERIFICATION_REPORT.md) covers all nine local phases. The [financial evidence policy](../src/core/application/auth/financial-evidence.policy.ts) still blocks privileged completion and direct settlement. [FIN-02](FIN_02_VERIFICATION_REPORT.md) now verifies entitlement grants against a Paymob test settlement or an explicitly approved free tier. [FIN-03](FIN_03_VERIFICATION_REPORT.md) now reserves a shared refundable balance and reconciles test refunds. [FIN-04](FIN_04_VERIFICATION_REPORT.md) now checks saved cards using consent, signed token callbacks and independently queried test evidence. [FIN-05](FIN_05_VERIFICATION_REPORT.md) adds exact amounts alongside legacy values and reports by currency. Production payments, settlement, refunds and automatic charging remain disabled. Paymob staging, populated history and production readiness remain separate gates.
2. **Keep the financial release on hold.** Rehearse the additive migration on a populated snapshot. Reconcile settlements, refunds, discount history, wallets and ledger balances per currency. Review rounding, monetary limits, client compatibility and rollback before retiring any legacy fields.
3. **Run the remaining P0 release checks.** Verify [NEST-02 request contracts](NEST_02_VERIFICATION_REPORT.md) with staging clients and review TEST-03 production HTTP coverage. Verify DEPLOY-01 through DEPLOY-03 against the current build, migrations and probes. Keep AUTH-02, AUTH-04, ACCESS-01 through ACCESS-04 and DOC-01 through DOC-03 open while collecting staging, historical and provider evidence.
4. **Keep storage work separately tracked.** [STORAGE-01 · AWS transition](AWS_STORAGE_TRANSITION.md) is a proposed architecture change outside the original 53 findings. Coordinate quarantine, content validation and malware scanning with [DOC-04](#legal-and-provider-workflows) before enabling confidential production uploads. Cloudinary remains the configured implementation. S3 and permanent purge are disabled. The transition does not close any audit finding.
5. **Continue P1 and P2 by affected feature.** Review the remaining identity, membership, legal, support, provider, reporting and operations items before enabling those features. Carry regression tests and verification evidence into each patch.

## First review

If this revision is live, confirm the deployed commit and migration history. Preserve logs and backups. Review recent account links, permission changes, document deletions, payment records, refunds and membership grants against independent records. The audit established risks in the code. It did not establish a production incident.

| Review first | Temporary containment | Permanent work |
|---|---|---|
| Client documents | Suspend bulk removal and permanent purge. Restrict reads and URL issuance to authorized matters. | DOC-01 to DOC-03 |
| Accounts and private records | Suspend automatic email linking. Restrict profile writes and unscoped record access. | AUTH-01 to AUTH-04 |
| Money and benefits | Pause unverified settlement, paid-plan activation, direct refund posting and public financial writes. | ACCESS-01, FIN-01 to FIN-05 |
| Administration | Restrict routing, template changes and cross-user notification operations. | ACCESS-02, ACCESS-03 |
| Test data | Keep the billing integration suite away from shared databases. | TEST-01 |

**Order of work** — Resolve access controls before re-enabling blocked handlers. Isolate test data before exercising financial writes. Add regression tests alongside each change. Keep the existing domain objects, repository ports and transaction-scoped repositories where they enforce the intended behavior.

## P0 · Immediate access and data protection

### Identity and authorization

[Evidence for identity and account linking](NESTJS_FEATURE_AUDIT.md#1-establish-a-single-authenticated-actor-and-account-linking-policy) · [Guard and ownership findings](NESTJS_FEATURE_AUDIT.md#2-restrict-public-writes-and-scope-private-resources)

- [x] **AUTH-01 · Resolve one authenticated actor.** The [JWT strategy](../src/auth/jwt.strategy.ts) validates the configured issuer and audience. The [resolver](../src/core/application/auth/use-cases/resolve-authenticated-user.use-case.ts) looks up the full subject once per protected request. Controllers use the local `userId` and retain all token roles and permissions. Organization membership remains a separate authorization decision. The [guard](../src/auth/jwt-auth.guard.ts) requires an active account outside explicit onboarding routes. [Regression tests](../src/auth/authenticated-user.spec.ts) and [rollout notes](#auth-01-rollout) cover the exceptions.
- [ ] **AUTH-02 · Protect linking and unlinking.** [Phase 1](#auth-02-phase-1), [Phase 2A](#auth-02-phase-2a), [Phase 2B](#auth-02-phase-2b), [Phase 2C](#auth-02-phase-2c), the [Phase 2D](#auth-02-phase-2d) browser client and [Phase 3](#auth-02-phase-3) review tooling are implemented and verified locally. Linking and restoration require two fresh proofs and original-session confirmation. Host application navigation, live staging, account review, production migration and final removal of the deprecated column and response field remain open.
- [x] **AUTH-03 · Protect profile writes.** Removed public local registration and the unused password input. Both profile routes explicitly map allowed fields, keep the target ID separate and persist only the requested changes. See [client migration and regression checks](#auth-03-rollout).
- [ ] **AUTH-04 · Enforce resource ownership.** [Phase 4A](#auth-04-phase-4a) protects membership operations and [Phase 4B](#auth-04-phase-4b) protects billing locally. [Phase 4C](#auth-04-phase-4c) covers consultations. [Phase 4D](#auth-04-phase-4d) covers legal opinions. [Phase 4E](#auth-04-phase-4e) covers litigation cases. [Phase 4F](#auth-04-phase-4f) covers calls. [Phase 4G](#auth-04-phase-4g) covers support tickets. [Phase 4H](#auth-04-phase-4h) verified all 185 routes locally. **Keep AUTH-04 open pending staging verification.**
- [ ] **ACCESS-01 · Restrict financial and membership routes.** [All seven phases](#access-01-financial-and-membership-routes) passed local checks. **Keep ACCESS-01 open pending staging verification and permission review.**
- [ ] **ACCESS-02 · Protect routing administration.** [All nine phases](#access-02-routing-administration) passed local verification across 14 endpoints. **Keep ACCESS-02 open pending staging verification.**
- [ ] **ACCESS-03 · Protect notifications.** [All nine phases](#access-03-notification-and-template-access) passed local verification across 33 endpoints. **Keep ACCESS-03 open pending staging verification.**
- [ ] **ACCESS-04 · Enforce provider boundaries.** [All nine phases](#access-04-provider-organization-boundaries) passed local verification across 46 routes. **Keep ACCESS-04 open pending staging verification.**

### Document safety

[Document evidence](NESTJS_FEATURE_AUDIT.md#3-stop-document-operations-from-losing-their-scope-or-verification-record)

- [ ] **DOC-01 · Prevent unbounded deletion.** [All nine phases](#doc-01-document-lifecycle) implemented locally. Keep open for staging, historical association review and grant alignment. Permanent purge is disabled.
- [ ] **DOC-02 · Protect downloads.** [All nine phases](#doc-02-document-downloads) implemented locally. Keep open for staging, actual provider privacy checks, token and grant alignment, and revocation of historical public links.
- [ ] **DOC-03 · Preserve document history.** [All nine phases](#doc-03-document-history) implemented locally. Keep open for historical reconciliation, staging verification of provider recovery, role alignment and operational review. Permanent purge remains disabled.

## P0 · Financial integrity

[Financial evidence](NESTJS_FEATURE_AUDIT.md#4-separate-settlement-entitlements-and-accounting)

- [ ] **FIN-01 · Verify settlement.** [Nine local phases implemented and tested](FIN_01_VERIFICATION_REPORT.md). Paymob is the primary provider for EGP checkout. A test-only transport exercises signed callbacks, independent inquiry, atomic posting, deduplication and reconciliation. Production settlement remains disabled. **Verify** real Paymob sandbox contracts, payer binding, reversal history, operational recovery, deployment permissions and a populated historical inventory before closure.
- [ ] **FIN-02 · Gate entitlements.** [Nine local phases implemented and verified](FIN_02_VERIFICATION_REPORT.md). Pending purchases freeze EGP terms. A verified settlement can grant coverage once. Free enrollment requires an explicit zero-price policy. Activation, renewal, quota windows, history and outbox writes commit together. Production settlement, automatic charging, trials and manual grants remain disabled. **Verify** real Paymob sandbox results, client migration, legacy evidence, review operations and approved coverage policies in staging.
- [ ] **FIN-03 · Reconcile refunds.** [Nine local phases implemented and verified](FIN_03_VERIFICATION_REPORT.md). Both payment identifiers resolve to one settlement. Independent staff reserve exact EGP amounts and queue Paymob test instructions. Provider inquiry, replay protection, partial and full ledger posting, case evidence and membership adjustments are covered locally. Production refunds, settlement and charging stay disabled. **Verify** the Paymob sandbox, populated historical associations, operational recovery, service policies and client migration before closure.
- [ ] **FIN-04 · Verify payment methods.** [Nine local phases implemented](FIN_04_VERIFICATION_REPORT.md) with the Paymob test adapter and EGP. Historical flags remain untrusted. Checkout consent, signed token correlation, independent test inquiry, expiring evidence, deduplicated usage and recovery events, and atomic default selection are covered locally. **Remaining** Confirm the provider contract, customer binding, revocation and recovery in staging. Reconcile populated history, approve operational policies and verify client integration before release. Keep production payments disabled.
- [ ] **FIN-05 · Use exact money amounts.** [Local implementation and release gates](FIN_05_VERIFICATION_REPORT.md). Added exact minor units alongside legacy floats, strict monetary input, half-up calculations, EGP defaults, wallet entry guards and currency-specific summaries. **Remaining** Approve rounding, complete populated migration and financial reconciliation, verify provider and client compatibility in staging and review removal of legacy fields separately.

## P0 · Runtime and release checks

[NestJS evidence](NESTJS_FEATURE_AUDIT.md#5-fix-nest-injection-and-validation-before-relying-on-endpoint-tests) · [Deployment evidence](NESTJS_FEATURE_AUDIT.md#6-make-deployment-reproducible-and-protect-test-data)

- [x] **NEST-01 · Repair consultation injection.** [Phase 4C](#auth-04-phase-4c) fixed the eight affected use cases and exercised all 15 handlers through Nest and PostgreSQL.
- [ ] **NEST-02 · Validate request contracts.** [Nine phases and verification evidence](NEST_02_VERIFICATION_REPORT.md) implemented locally. Strict DTOs, explicit query conversion, nested validation, bounded batches and audited analytics cleanup are in place. All 406 application handlers returned successful responses on local PostgreSQL. **Open pending staging verification.** Confirm client compatibility, grant reconciliation, retention limits, error handling and external integrations before closure.
- [x] **NEST-03 · Fix route order.** Phase 4A and [ACCESS-03](#access-03-notification-and-template-access) register the literal membership tier and template collections before the generic ID routes. Signed HTTP tests verified the intended handlers and authorization for both collections and individual IDs.
- [x] **TEST-01 · Isolate integration tests.** The [billing suite](../test/billing.integration.spec.ts) uses only [temporary PostgreSQL](../test/support/temporary-postgres.ts) with dedicated fixtures. Removed shared table cleanup and added an explicit [CI step](../.github/workflows/ci.yml). Verified locally with an unusable application connection and a forced audit failure.
- [x] **TEST-02 · Restore test and type checks.** Replaced stale refund and dispute mocks and obsolete transaction assertions. The Nest integration tests use the real billing module and unit-of-work token. All unit suites and the full source type check pass locally.
- [ ] **TEST-03 · Exercise production HTTP behavior.** Phase 4H shared the validation pipe and exception filter, substituted external integrations in the ownership suite and verified an anonymous root request returns 401. **Verify** authentication, validation and expected errors in CI before merging. Fail when an expected suite is missing.
- [ ] **DEPLOY-01 · Align the production command.** Build output is `dist/src/main.js` while npm and Docker target `dist/main`. Align both entry points with the emitted artifact. **Verify** a clean build and container boot from the same revision.
- [ ] **DEPLOY-02 · Close migration gaps.** [Migration 13](../prisma/migrations/20261227060000_align_prisma_schema/migration.sql) resolves the [original clean-install drift](AUTH_02_MIGRATION_REHEARSAL.md#clean-installation-and-remaining-drift). The original fresh install matched Prisma at that checkpoint. Later pending migrations were exercised under rollback. Confirm the deployed schema against the target revision. **Before a populated upgrade**, check payment migration history, unsupported enum values, lock duration and historical SLA backfill requirements. Rehearse on a representative copy and verify pre-existing records and application queries.
- [ ] **DEPLOY-03 · Correct readiness.** Return HTTP 503 when the database is unavailable and keep process liveness independent. **Verify** healthy, unavailable and recovered database states against the Kubernetes probe.

## P1 · Resolve before enabling the affected features

[Feature evidence](NESTJS_FEATURE_AUDIT.md#p1-feature-review) · [NestJS and persistence evidence](NESTJS_FEATURE_AUDIT.md#nestjs-patterns-and-code-quality)

### Identity and membership

- [ ] **ID-01 · Reconcile roles.** Select one authorization authority, normalize role names and track failed Auth0 synchronization. **Verify** role removal with an already-issued token and an unavailable identity provider.
- [ ] **ID-02 · Bind mobile challenges.** Scope challenges to user, phone and purpose. Protect stored codes, limit attempts and consume each code atomically. **Verify** concurrent verification, expiry and a phone bound to a different account.
- [ ] **ID-03 · Isolate WhatsApp delivery.** Separate startup and reconnect handling from API readiness, provide controlled session storage and exclude session files from image builds. **Verify** startup with a read-only root and a disconnected sender.
- [ ] **MEM-01 · Preserve paused time.** Phase 4H reproduced an inactive membership after resume without extension. Pause currently cancels the membership. Persist paused state, remaining time and renewal settings. **Verify** same-day and one-day pauses with both extension choices.
- [ ] **MEM-02 · Make tier changes atomic.** Phase 4A commits the change log and tier update together under an ownership lock. Preserve effective dates, proration and actor details in the change history. **Verify** upgrades, downgrades, deferred changes and a failed write.
- [ ] **MEM-03 · Persist coupon value.** FIN-05 records the percentage discount in minor units, snapshots the tier and price and links one reserved discount to a purchase. **Remaining** Reconcile historical redemptions, verify last-use contention, and approve expiry, cancellation, release and fixed discount policies.
- [ ] **MEM-04 · Define quota windows.** [FIN-02](FIN_02_VERIFICATION_REPORT.md) adds monthly service windows with annual caps for new grants and distinguishes excluded, zero, finite and unlimited benefits. **Verify** rollover, legacy balances, service catalog mapping and business approval of UTC boundaries.
- [ ] **MEM-05 · Connect usage to actual workflows.** [Phase 4F](#auth-04-phase-4f) binds call usage to the completed call owner. Resolve catalog codes to service IDs and use one command per covered request type. Commit a unique usage event and quota debit together. **Verify** retries, simultaneous last-unit requests and failure after request creation across consultations, calls, opinions and cases.

### Legal and provider workflows

- [ ] **CASE-01 · Preserve consultation state.** Phase 4C corrected the responded-to-cancelled mapping. Preserve awaiting-info state and use one SLA policy source. **Verify** assignment through response, completion, rating and dispute with reloads.
- [ ] **CASE-02 · Preserve legal opinion state.** [Phase 4D](#auth-04-phase-4d) stores exact workflow state and draft versions for new opinions. Reconcile legacy records and persist reviewers, estimates and final costs independently. **Verify** every status round trip and a full revision and approval cycle in both repository modes.
- [ ] **CASE-03 · Correct litigation balances.** [Phase 4E](#auth-04-phase-4e) verifies full settlements and refunds, records the actor and holds ambiguous balances. Reconcile historical records, integrate trusted evidence and model partial payments separately from partial refunds. **Verify** partial settlement, reversals and remaining balances against independent records.
- [ ] **CALL-01 · Prevent overlapping appointments.** [Phase 4F](#auth-04-phase-4f) checks conflicts in a serializable transaction. Add a database constraint that protects provider time slots across writers. **Verify** two simultaneous requests for the same slot and adjacent nonoverlapping appointments.
- [ ] **CALL-02 · Meter calls and bind completion notifications.** [Phase 4F](#auth-04-phase-4f) binds the sender after commit and uses server timing. Forward actual duration to quota accounting, agree on rounding and guarantee delivery across retries. **Verify** a 17-minute call consumes the expected minutes once and emits one completion event on retry.
- [ ] **SUP-01 · Preserve ticket history.** [Phase 4G](#auth-04-phase-4g) records versioned actions, preserves prior complaints and tests competing assignments and duplicate resolution. Reconcile historical records and review retention. **Verify** reassignment during resolution preserves valid history.
- [ ] **PROV-01 · Unify assignment rules.** ACCESS-04 separates declared expertise from verified credentials and scopes credential filters to the requested practice area. Keep PROV-01 open for consistent manual and automatic eligibility, capacity, history and notification rules. **Verify** suspended providers, conflicting assignments and unsupported specializations.
- [ ] **DOC-04 · Validate uploads and storage capabilities.** DOC-02 added multipart size limits and disabled S3. DOC-03 checks delivered bytes against the accepted upload. Verify actual file content independently of client MIME claims, enforce quarantine and test the active adapter. Coordinate with [STORAGE-01](AWS_STORAGE_TRANSITION.md#4-quarantine-uploads-and-complete-doc-04-controls). **Verify** oversized, mislabeled, unsupported and unscanned files, scan failures, authorized upload and read, expiry and soft deletion.

### Operations and reporting

- [ ] **SLA-01 · Count each breach once.** Separate current totals from new transitions and coordinate workers across replicas. **Verify** one new breach yields one count and one alert across two workers, with no duplicate on the next run.
- [ ] **MSG-01 · Track delivery outcomes.** ACCESS-03 respects opt-outs and reports storage and email outcomes without claiming unsupported delivery. Persist delivery jobs, retries and channel results. Review any mandatory overrides and unsupported channels. **Verify** opt-out, missing recipient, provider failure and retry without duplicate delivery.
- [ ] **AUDIT-01 · Connect audit logging.** Register the audit module and write actor, action, resource, outcome, time and correlation ID for sensitive actions. **Verify** representative events reach storage without confidential content.
- [ ] **RPT-01 · Reconcile financial reporting.** FIN-05 adds per-currency movement summaries, retains gross debits after refunds and separates verified membership receipts and refunds by posting date. **Remaining** Reconcile legacy entries, payout and service reporting, refund allocations and period boundaries before financial close.
- [ ] **RPT-02 · Remove placeholder metrics.** Compute or label unavailable compliance, performance and operational fields. State the population covered by SLA metrics. **Verify** zero, missing and known nonzero fixtures.
- [ ] **OPS-01 · Share Prisma and configuration.** Remove duplicate PrismaService registrations, validate required production settings and eliminate the localhost production fallback. **Verify** a single provider instance, shutdown cleanup and rejected invalid configuration.
- [ ] **OPS-02 · Make error reporting accurate.** Translate expected domain failures, capture final HTTP status, redact sensitive URLs and correlate errors with request IDs. **Verify** 400, 403, 404, 409 and 500 results against logs and metrics.
- [ ] **DATA-01 · Correct payment method filters.** FIN-04 moved verification, failures, expiry and last use to typed records. Local tests cover verified and unverified results and last-use filtering. **Remaining** Reconcile historical JSON and missing timestamps, test combined predicates, pagination, counts, statistics, stale defaults and deleted-record visibility against populated data. Keep deleted access explicit.

## P2 · Maintainability

- [ ] **CODE-01 · Consolidate persistence.** Share mappers and repository implementations between ordinary and transaction clients. **Verify** the same contract suite in both modes.
- [ ] **CODE-02 · Simplify Nest modules.** Split oversized controllers by workflow, consolidate current-user decorators, remove redundant guards and inject application ports. **Verify** existing public URLs and reviewed policy metadata remain stable.
- [ ] **CODE-03 · Improve typing and CI.** Separate lint checking from auto-fix, normalize line endings, resolve the remaining lint errors and progressively replace unsafe types. **Verify** a clean checkout stays unchanged after checks and warning counts decline.
- [ ] **CODE-04 · Bound query costs.** Batch tier and provider queries, limit pagination and avoid unused opinion relations. **Verify** query counts on small and large fixtures.

## Access regression matrix

Apply these checks to private reads, lists, counts, state transitions, downloads and deletion. For denied operations, verify that returned data, storage, balances and notifications are unchanged.

| Actor | Expected result |
|---|---|
| Anonymous | Only explicitly approved public operations succeed. |
| Active owner | Only permitted actions on their records succeed. |
| Unrelated client | No records, totals, links or changes for another client. |
| Assigned provider | Only permitted actions within the current assignment succeed. |
| Unassigned or unrelated provider | No access through missing IDs, organization filters or stale assignments. |
| Support agent | Active role grants and current assignment are required. Reassignment ends access to the ticket and its files. |
| Staff | Explicit permission and resource scope are required. Sensitive actions are recorded. |
| Disabled or unlinked identity | Private access is denied even with a previously issued token. |

## Decisions for review

- Which plans allow activation before payment, and who can grant exceptions?
- Which services consume quota at creation, completion or cancellation? How are minutes rounded?
- Which public provider fields and certifications can be displayed?
- Which authority governs roles and how quickly must revocation take effect?
- Which documents may be purged, by whom and under which retention rules?

## AUTH-01 rollout

- Apply the [identity migration](../prisma/migrations/20261227000000_auth_identity_lookup/migration.sql) before deploying the guard. Check legacy text values in `User.profileStatus` and `User.gender` first. The migration maps `inactive` to `deactivated`, permits null gender and aborts on missing status or unsupported values. Allow for a table lock during conversion. It creates no account links.
- Confirm `AUTH0_DOMAIN` and `AUTH0_AUDIENCE` for the single trusted issuer. Check that administrators and any service clients using protected business routes have active local accounts and valid `UserIdentity` links. A legacy `User.auth0Id` alone does not grant access.
- Only `GET /users/me` can start the existing sync for an unlinked subject. It requires a token email and an allowed profile role. Linked profile reads skip sync and no longer update `lastLoginAt`. Pending users can only read or update their profile and request or verify a mobile OTP, subject to existing role checks. Revoked, ambiguous, deleted and disabled records are denied.
- Ensure an active system administrator can activate pending accounts through `PATCH /users/:id/status`. Mobile verification alone only sets `mobileVerified`.
- See [AUTH-02 Phase 1](#auth-02-phase-1) for the updated first-login and unlinking rules. AUTH-04 and ACCESS-04 still cover resource and organization authorization.

## AUTH-02 Phase 1

**Implemented locally · Parent finding open · No live migration or account changes**

- [First sign-in](../src/core/application/use-cases/sync-auth0-user.use-case.ts) rejects revoked identities. A matching email, including a verified email, or a legacy-only subject cannot authorize an association. An unknown subject with a collision receives HTTP 409 and must use an existing linked login or contact support. A new account and its first primary identity are created in one nested write.
- [Identity changes](../src/infrastructure/persistence/auth/prisma-identity-store.ts) lock the account before reading current links. Ownership checks, last-login protection, revocation and primary selection share a transaction. Phase 3 retires the old primary mirror. Phase 2A promotes the verified surviving method when removing the primary. At initiation, a foreign or revoked target returns 404 and removing the last login returns 409.
- [Role synchronization](../src/core/application/use-cases/user-role-management.use-case.ts) uses current links. Imports recheck the primary after the remote call. Outbound operations recheck membership before dispatch. [Direct role assignment](../src/core/application/auth/role.service.ts) also checks the subject. Local revocation cannot cancel an Auth0 request already sent. Review prior external role grants separately.

### Deployment checks

1. Inventory legacy-only accounts, especially administrators, and confirm an approved recovery path before deploying. Review historical links independently. Phase 1 neither backfills them nor proves that prior links were authorized. Check the Auth0 tenant separately for any automatic linking rules.
2. Apply the AUTH-01 migration first, then the [identity integrity migration](../prisma/migrations/20261227010000_auth_identity_integrity/migration.sql). Plan for write locks on `User` and `UserIdentity`. The migration aborts on duplicate or blank subjects, revoked primaries, conflicting legacy ownership, or groups of active links without exactly one primary. Investigate conflicts before retrying. The database reserves each full subject for the single trusted issuer and allows at most one active primary per user.
3. Follow the [Phase 2A rollout instructions](AUTH_02_REAUTHENTICATION.md) before deploying the current API. Verify linked sign-in, collision handling and the surviving login after removal.

**Repeat verification** with `npm run test:auth:postgres` and `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts`. The [PostgreSQL tests](../test/auth-identity.postgres.ts) use a disposable loopback cluster with its own credentials. Put `initdb` and `pg_ctl` on PATH or set `PG_BIN` to the PostgreSQL binary directory. The [HTTP tests](../src/auth/authenticated-user.spec.ts) use signed test tokens. External Auth0 calls are simulated.

## AUTH-02 Phase 2A

**Reauthentication implemented locally · Parent finding open · No live deployment**

- The [challenge flow](../src/core/application/auth/use-cases/identity-challenge.use-case.ts) binds each request to the original bearer credential, browser, local user, external subject, operation and target. A challenge lasts ten minutes. Proof lasts up to five minutes. Only one challenge may be open per user. Three failed exchanges or five starts within fifteen minutes block further starts for that window.
- The [Auth0 verifier](../src/infrastructure/persistence/auth0/auth0-identity-proof-verifier.ts) uses authorization code flow with PKCE, one-time state, nonce and signed identity claims. Both mutations require fresh MFA. Unlinking requires proof from another connected login. Changing primary requires proof from the initiating login.
- The callback only verifies the request. The original authenticated client must confirm through the existing DELETE or PATCH route with `X-Identity-Challenge`. The database consumes proof in the same transaction as the identity change. Unverified older clients receive 403.
- **Before release**, apply the [migration](../prisma/migrations/20261227020000_identity_reauthentication/migration.sql), configure the dedicated Auth0 application and both Actions, and verify in staging using the [client contract and rollout checks](AUTH_02_REAUTHENTICATION.md). Local tests simulated the external endpoints.

## AUTH-02 Phase 2B

**Explicit linking implemented locally · Parent finding open · Staging required**

- The [linking flow](AUTH_02_EXPLICIT_LINKING.md) verifies the current login and the requested provider independently with fresh MFA. The original session reviews a masked hint and explicitly confirms. Previously claimed, revoked and legacy-reserved subjects cannot be linked.
- The database transaction preserves the original primary and local grants. It consumes both proofs, records a security audit event and creates an in-app alert. Verified account email notices are queued for retry. No Auth0 roles are copied during linking.
- New logins require authentication after linking and receive only the intersection of active local and token grants. Confirm that the local and external `user` roles exist before rollout. Test sign-in through the new method before promoting it or relying on it for removal.
- Apply the [migration](../prisma/migrations/20261227030000_explicit_identity_link/migration.sql), configure the [login-time Action](../scripts/auth0/linked-login-time.js), and follow the [staging checklist](AUTH_02_EXPLICIT_LINKING.md#staging-and-deployment).

## AUTH-02 Phase 2C

**Secure relinking implemented locally · Parent finding open · Tenant and client testing required**

- The [restoration flow](AUTH_02_SECURE_RELINKING.md) requires fresh MFA for another active login and the exact removed subject. Only the original session can authorize the all-app sign-out. Ordinary linking and first login still reject revoked subjects.
- Confirmation reserves both proofs once. It requests Auth0 session and refresh-token deletion, then rechecks ownership, the original removal, active account, primary and grant before restoring the same record as secondary. The local transaction includes the audit, alert and any verified email queue entry.
- Every protected request through a restored login requires signed session, authentication and token issue times after the latest restoration plus five seconds. Refreshing an old session cannot satisfy that requirement. Restored logins retain the Phase 2B permission limits.
- [Deployment and staging](AUTH_02_SECURE_RELINKING.md#deployment-and-staging-checklist) require a coordinated schema and worker rollout, supported Auth0 session evidence, the updated Action and dedicated Management API credentials. Production remains disabled without configuration. See Phase 2D for the client and staging checks.

## AUTH-02 Phase 2D

**Browser client implemented locally · Live staging and host navigation pending**

- The [settings page](../src/interface/http/login-methods/index.html) provides interactive sign-in, both verification legs, status checks, confirmation, cancellation and recovery instructions. It supports connection, restoration, removal and primary changes. It keeps the initiating bearer token in memory and checks status after ambiguous writes.
- The [configuration and recovery guide](AUTH_02_CLIENT_AND_STAGING.md) covers the separate public SPA client, role and permission checks, loss of login methods and verified support escalation. No separate application frontend is present in this repository. The page stays disabled until configured.
- [Anonymous checks](AUTH_02_CLIENT_AND_STAGING.md#anonymous-staging-preflight) and the [authenticated checklist](AUTH_02_CLIENT_AND_STAGING.md#authenticated-staging-checklist) still require a real staging target. Local tests used simulated tenant responses. AUTH-02 stays open for live verification, host integration and account migration.

## AUTH-02 Phase 3

**Historical review and migration implemented locally · Keep traffic off the new API until review passes**

- The [migration](../prisma/migrations/20261227050000_identity_history/migration.sql) freezes the old column and preserves subject reservations independently of the primary. It grants no access. Historical methods require individual review whenever either the timestamp or the corresponding explicit link or restoration event is missing. The new API denies historical and held logins, including for role synchronization. Switching before review risks a firm-wide lockout.
- AUTH-03 retired public local registration. Existing response fields derive from the eligible primary. No mirror writes or authentication fallback remain. Onboarding, provider verification and review use the same [provider mapping](../src/core/application/auth/identity-provider.ts).
- The [operator tool](../scripts/auth0/identity-history.ts) provides read-only inventory, a release check, case planning and explicit single-account application. It rejects stale decisions, live challenges and conflicting subjects. Approval and recovery require external ownership and session-revocation attestations. A held method stays disconnected even after it is released for Phase 2C.
- Follow the [migration and rollback guide](AUTH_02_IDENTITY_HISTORY.md). Inventory privileged accounts first, verify operator approvals and Auth0 evidence independently, and rehearse on staging. The [local rehearsal](AUTH_02_MIGRATION_REHEARSAL.md) found zero accounts in the configured database. A separate synthetic run blocked four of six test accounts. No production inventory or migration has run. Keep the frozen column and deprecated API response until their consumers and retention obligations have been reviewed.

## AUTH-03 rollout

**Breaking change for registration clients.** The API no longer accepts `POST /users` or handles registration passwords. Remove that request from clients. Sign up or sign in through Auth0, then call `GET /users/me` with the API access token. The existing first-login flow creates the pending account and primary identity together. A matching email still cannot authorize linking. Email and username availability checks remain public. No schema change or existing account repair is included.

**Profile edits.** Use `PATCH /users/me` for the signed-in user, including permitted pending profile completion. `PATCH /users/:id` requires both the system admin role and `update:users`. The [controller](../src/interface/http/users.controller.ts) takes the target from the authenticated principal or the authorized route, separately from the [validated body](../application/dtos.ts).

Send only changed fields from `fullName`, `gender`, `city`, `biography`, `profession`, `photo`, `ageGroup`, `nationality` and `employmentSector`. Omit unchanged fields. Empty patches, explicit nulls, unknown keys and protected fields return 400. Missing or soft-deleted accounts return 404 for an authorized edit.

The [use case](../src/core/application/use-cases/update-user-profile.usecase.ts) validates profile values. The [repository](../src/infrastructure/persistence/user/prisma-user.repository.ts) performs a single scoped update without saving an earlier user snapshot. In the concurrency test PostgreSQL blocked a name change behind an uncommitted debit. After both writes committed, the balance was 800 from an initial 1,000 and the new name, city, verification flags, status, points and tiers all survived.

**Repeat verification** with `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts` and `npm run test:auth:postgres`. The [HTTP suite](../src/auth/authenticated-user.spec.ts) exercises the guards, validation and use case. The [PostgreSQL suite](../test/auth-identity.postgres.ts) uses a disposable cluster and checks concurrent updates, unchanged neighboring accounts and identities, and missing or deleted targets. For deployment, restart the API on the new build and check that OpenAPI lists no POST operation at `/users`. AUTH-02 rollout gates still apply.

## AUTH-04 Phase 4A

**Membership implemented and verified locally. AUTH-04 stays open.** See [Phase 4B](#auth-04-phase-4b) for billing. See [Phase 4C](#auth-04-phase-4c) for consultations. See [Phase 4D](#auth-04-phase-4d) for legal opinions. Litigation, calls, tickets and the cross-module review are pending. The original [HTTP inventory](NESTJS_HTTP_INVENTORY.md) describes the baseline.

### Membership access

The [authorization actor](../src/core/application/auth/authorization-actor.ts) carries the authenticated local ID, account state, roles and permissions. The [controller](../src/interface/http/membership.controller.ts) passes it separately from request data. The [membership policy](../src/core/application/membership/policies/membership-access.policy.ts) checks the operation before access. A route role alone cannot grant access to another account.

| Operation | Scope |
|---|---|
| Public catalog | Only four GET routes under `/memberships/tiers` remain public. They list active tiers, retrieve a tier, list its active services and show the catalog quota for a service. The literal listing precedes the membership ID route. |
| Create and read own membership | Sign in with an active local account. Omit `userId` on creation. A matching ID remains compatible. A different target is rejected. Use `GET /memberships/me` for self-service. |
| Status, quota, history, usage, lifecycle, coupons and tier changes | The membership must belong to the requesting user unless the operation permits a staff override. Cross-account reads require a permitted staff role and `read:memberships`. Cross-account lifecycle, coupon and tier edits require system admin and `update:memberships`. |
| Administrative routes | User lookup, membership lookup by ID, list and expiry require staff and `read:memberships`. Statistics require staff and `read:statistics`. Tier and tier-service writes require system admin and the corresponding create, update or delete permission. |
| Consume quota and record usage | Platform or system admin plus `update:quotas` or `create:service-usage` respectively. Request references must belong to the membership owner. Marking usage billed requires `update:service-usage`. |
| Membership payments | The owner or a system admin with `create:membership-payments` may initiate a payment for an outstanding invoice on the specified membership. Amount and currency must match. Completion requires platform or system admin and `complete:membership-payments`. This endpoint cannot accept anonymous provider callbacks. |

The [transaction](../src/infrastructure/persistence/membership/prisma-membership.uow.ts) locks the matching membership before accessing child records or writing. Scoped operations record the actor and operation on writes and cross-account reads. Anonymous calls to protected routes return 401, missing privileges return 403, and missing or inaccessible memberships return 404. A concurrent ownership change can produce 409. Reload the record before retrying.

**Rollout.** Deploy the new API build. Review the [permission seed](../prisma/seed.ts) and provision only approved permissions in the local grants and Auth0 token claims. A fresh seed grants the new permissions to system admin. Existing accounts were not reseeded or granted permissions during verification. Review any payment integration that used the public completion route before rollout. Keep FIN-01 and FIN-02 open for independent settlement verification and entitlement rules. Phase 4A left billing unchanged.

**Repeat verification.** Run `npm test -- --runInBand --runTestsByPath src/auth/authenticated-user.spec.ts` and `npm run test:auth:postgres`. The [HTTP tests](../src/auth/authenticated-user.spec.ts) check the public allowlist, staff gates, request fields and owner scope. The [disposable PostgreSQL tests](../test/auth-identity.postgres.ts) check denied writes, invoice relationships, quota consumption, rollback and an ownership transfer racing cancellation. The separate local HTTP check used test-signed tokens and rolled back its fixtures.

## AUTH-04 Phase 4B

**Billing implemented and verified locally. AUTH-04 stays open.** See [Phase 4C](#auth-04-phase-4c) for consultations. See [Phase 4D](#auth-04-phase-4d) for legal opinions. Litigation, calls, tickets and the final cross-module access review remain pending. The [original inventory](NESTJS_HTTP_INVENTORY.md) records the pre-patch routes.

| Step | Result |
|---|---|
| 4B.1 · Access policy | All 53 [billing routes](../src/interface/http/billing.controller.ts) require a signed-in actor. The [application policy](../src/core/application/billing/policies/billing-access.policy.ts) checks active status and operation-specific authority even on direct calls. Staff must have both an eligible role and the matching permission. A partner's read grant alone confers no cross-account access. |
| 4B.2 · Invoices | Creation requires platform or system admin with `create:invoices` and an existing membership. ID, number, membership, unpaid and total queries apply the membership owner scope. Usage invoice generation also requires `update:service-usage` and bills the matching usage in the invoice transaction. |
| 4B.3 · Transactions | Self-service uses the authenticated customer. Wallet top-ups require an active owned payment method. Service payments require an owned, non-deleted service request. Staff subscription entries require a matching membership and payer. Confirmation rechecks the reference. History, summary and spending queries authorize the account before querying it. Global lists and totals require staff grants. |
| 4B.4 · Refunds | The [source checks](../src/core/application/billing/policies/billing-ownership.policy.ts) verify the payer against a non-refund transaction or a membership payment through its invoice and membership. Request, review and processing check the persisted payment status and owner. The reviewer comes from the authenticated actor. Unverifiable records are held for review. |
| 4B.5 · Disputes | A dispute must refer to one non-deleted consultation, opinion, service request or litigation case belonging to the subscriber. Ownership is checked before duplicate detection. Customer reads also verify the original matter. Evidence requires the owner or eligible staff with `update:disputes`. Finalized disputes reject evidence. Resolution records the authenticated decision-maker. |
| 4B.6 · Verification | The [unit tests](../src/core/application/billing/use-cases/billing-access.spec.ts) cover route metadata, actor scope and denied aggregates. The [HTTP and PostgreSQL suite](../test/billing.integration.spec.ts) exercises the Nest billing module, Prisma repositories, races, staff attribution, denied writes and rollback on audit failure. |

The [billing unit of work](../src/infrastructure/persistence/billing/prisma-billing.uow.ts) uses serializable transactions and locks referenced records during ownership-sensitive writes. Each successful mutation records the actor, action and entity ID in the same transaction. Missing authentication returns 401, insufficient privileges 403, and missing or out-of-scope records 404. Invalid input returns 400 and conflicting state changes return 409.

### Client and rollout checks

- Omit `userId` on self-service writes. Matching legacy values are accepted. Remove `reviewedBy` and `resolvedBy` from decision payloads. Include the corresponding `paymentMethodId`, `serviceRequestId` or `membershipId` on transaction creation.
- Send exactly one refund source, either `transactionLogId` or `paymentId` (a local membership payment ID). The ledgers lack a unique shared purchase key. Holding dual references for manual reconciliation prevents treating a shared payer as proof of the same purchase. No historical records were rewritten.
- The local seed grants `create:invoices` to `admin` and `system_admin`. Only `system_admin` currently satisfies both checks. Confirm approved local assignments and token claims before rollout. No grants or schema were changed.
- Keep FIN-01 through FIN-05 open. Local payment status cannot prove provider settlement. Remaining refundable balance, partial refunds, replay across requests, exact amounts and independent payment-method verification still require separate work.

Run `npm test -- --runInBand`, `npx tsc --noEmit`, `npm run build` and `npm run test:billing:postgres`. Set `PG_BIN` to the PostgreSQL binary directory when it is outside PATH. The integration suite creates a temporary loopback cluster, applies migrations, supplies fixture principals and exercises the role and permission guards. It overrides the application connection with an unreachable address. The separate local rollback run used fixture actors against `exoln_lex_local`. Neither run contacts Auth0 or a payment provider.

## AUTH-04 Phase 4C

**Consultations verified locally. NEST-01 is closed. AUTH-04 remains open.** See [Phase 4D](#auth-04-phase-4d) for legal opinions. Litigation, calls, tickets and the cross-module access review are still pending. The [HTTP inventory](NESTJS_HTTP_INVENTORY.md) describes the original handlers.

| Step | Change and verification |
|---|---|
| 4C.1 · Nest injection | Eight use cases lacked usable constructor metadata. The [consultation module](../src/infrastructure/modules/consultation.module.ts) wires injectable classes through a shared policy and an explicit unit-of-work token. The real Nest module executed create, get, list, statistics, SLA update, document attachment, messaging and rating. |
| 4C.2 · Actor and input | All 15 [handlers](../src/interface/http/consultation.controller.ts) pass the authenticated actor. The [application policy](../src/core/application/consultation/policies/consultation-access.policy.ts) requires active status, an eligible role and the operation permission. Creation uses the subscriber’s local ID. Path IDs identify the parent. The body cannot set the subscriber, author or uploader. |
| 4C.3 · Reads and totals | The [Prisma queries](../src/infrastructure/persistence/consultation/prisma.repository.ts) exclude deleted consultations. Owner and assigned-provider filters apply to rows and pagination counts. Dual-role users have separate personal and assigned lists. Access to a single record requires a qualifying relationship or administrator grant. Analytics and admin may read aggregate statistics with the matching permission. |
| 4C.4 · Assignment and routing | Only an admin with `consultation:assign` may assign or reassign. Validate the target’s active account, local provider role, active team membership, approved active profile and availability for new work. Reject self-assignment to the subscriber. [Routing](../src/core/application/routing/use-cases/auto-assign.use-cases.ts) uses the same command and derives context from the stored consultation. Reassignment preserves progress and removes the former provider’s access. |
| 4C.5 · Transitions | The current eligible provider or authorized admin may start and complete assigned work. Cancellation and disputes require the owner or authorized admin. Disputes require a completed record and a completion timestamp within 48 hours. Each transition records the actor and status history. Assignment and completion notifications run after commit. |
| 4C.6 · Child records | Replaced in-memory success responses with persisted messages, attachment links and ratings. Only text messages are accepted. Attaching requires an existing, undeleted, unlinked document uploaded by the actor. Generic document operations exclude consultation attachments. Only the owner can rate a completed consultation once. |
| 4C.7 · Transactions and alternate paths | The [unit of work](../src/infrastructure/persistence/consultation/prisma-consultation.uow.ts) uses serializable transactions. Write operations lock the consultation, recheck provider eligibility where needed and commit audit entries with the change. Membership and SLA wrappers use the same access checks. The admin or system SLA endpoint updates eligible records individually and audits actual status changes. The scheduler checks the row version before writing. |
| 4C.8 · Regression coverage | [Policy tests](../src/core/application/consultation/policies/consultation-access.policy.spec.ts) exercise direct calls, dual roles, missing permissions and trusted routing context. The [PostgreSQL suite](../test/consultation.postgres.ts) checks all 15 endpoints, routing and generic document restrictions through Nest. A disposable cluster also exercises concurrent assignment and rating, plus rollback and notification suppression on audit failure. |

### Client and rollout checks

- Create and rate as a subscriber. Omit identity fields and body copies of the parent ID. Use the provider’s local user ID for assignment. Manager-only access to assignment and statistics stays disabled because the consultation has no organization key for scoping it.
- Upload a standalone file through `POST /documents/upload` and pass its `documentId` (the returned `id`) to `POST /consultation-requests/:id/documents`. Supplying a URL or directly associating a generic upload with a consultation is rejected. Generic list, detail and signed URL requests restrict standalone uploads to the uploader. Private storage and URL expiry still need verification under DOC-02.
- Missing authentication yields 401. Insufficient authority yields 403. Missing, deleted and out-of-scope records yield 404. Invalid DTOs yield 400. Invalid transitions, duplicate ratings and concurrent write conflicts yield 409.
- Keep ACCESS-02, ACCESS-04, DOC-01 through DOC-03, CASE-01 and SLA-01 open. Remaining work includes routing administration, organization-wide boundaries, other document parents, the legacy `awaiting_info` mapping, SLA policy consistency and coordination across scheduled workers.
- Run `npm test -- --runInBand`, `npx tsc --noEmit`, `npm run build` and `npm run test:consultation:postgres`. Set `PG_BIN` to the PostgreSQL binary directory if needed. The default suite migrates a disposable loopback cluster. [CI](../.github/workflows/ci.yml) now includes it.
- For a fresh `exoln_lex_local` on `127.0.0.1:5432`, run `npm run test:consultation:postgres -- --local-rollback`. This mode refuses existing consultations, uses one outer rollback transaction and compares 11 table counts. The suites inject test principals, exercise Nest role and permission guards and validation, and substitute external storage and notifications. They do not verify Auth0 issuance, external delivery or file hosting. No live migration or grant change was made.

## AUTH-04 Phase 4D

**Legal opinion ownership implemented locally. AUTH-04 and CASE-02 remain open.** Litigation, calls, tickets and cross-module authorization still need review. The [HTTP inventory](NESTJS_HTTP_INVENTORY.md) describes the original 19 routes.

| Step | Change and verification |
|---|---|
| 4D.1 · Actor | All 19 [handlers](../src/interface/http/legal-opinion-request.controller.ts) supply the current local actor. The [policy](../src/core/application/legal-opinion/legal-opinion-access.policy.ts) checks active status, eligible role and operation permission in the application layer. The module exports use cases and no longer exposes unrestricted repository writes. |
| 4D.2 · Scope | [Prisma queries](../src/infrastructure/persistence/legal-opinion/prisma.repository.ts) constrain detail reads, lists and counts to undeleted records and the relevant client or current assignee. User filters cannot expand that scope. Global lists and statistics require admin and `opinion:read`. A manager role alone provides no organization boundary. |
| 4D.3 · Client operations | Creation uses the authenticated client. Only that client may edit a draft or submit it. The owner or administrator with update authority may cancel an eligible unpaid request. Membership creation and quota checks use the same actor. Completion tracking obtains the client from the completed opinion. |
| 4D.4 · Assignment | Manual assignment, [automatic routing and reassignment](../src/core/application/routing/use-cases/auto-assign.use-cases.ts) require admin and `opinion:assign`. The target must be a different user with an active account and live lawyer or provider grant. Team members need active membership and an active approved organization. New work also requires availability. Independent lawyers without provider affiliations are eligible. Reassignment preserves progress and ends the previous professional’s access. |
| 4D.5 · Lifecycle | The [domain](../src/core/domain/legal-opinion/entities/legal-opinion-request.entity.ts) enforces draft, submission, assignment, research, drafting, internal review, revision and terminal states. After revision is requested, `start-drafting` starts revision. Resubmission increments the persisted draft version. Opinion numbers now use a randomized numeric suffix with database uniqueness enforcement. Treat them as opaque identifiers. |
| 4D.6 · Administrative decisions | Estimates, payment confirmation, revision requests, rejection and completion require admin and `opinion:manage`. Settlement is checked again at completion. Soft deletion requires admin or system admin plus `opinion:delete`. Repeated or invalid transitions return 409. Out-of-scope and deleted objects return 404. |
| 4D.7 · Documents and consistency | [Opinion file access](../src/core/application/legal-opinion/opinion-documents.ts) checks the parent and audience. Generic document reads, URL issuance and mutations exclude opinion files. [Serializable transactions](../src/infrastructure/persistence/legal-opinion/prisma-legal-opinion.uow.ts) lock sensitive writes and persist actor history and audit records with the change. Notifications follow commit. |
| 4D.8 · Regression checks | [Policy tests](../src/core/application/legal-opinion/legal-opinion-access.policy.spec.ts) cover direct calls, multiple roles, routing authority and denied operations. The [Nest and PostgreSQL suite](../test/opinion.postgres.ts) exercises all 19 routes, attachment isolation, revoked access, legacy holds, revision, settlement mismatch and reversal, concurrent assignment and rollback on audit failure. [CI](../.github/workflows/ci.yml) includes the disposable suite. |

### Deployment and client checks

- Apply the [additive migration](../prisma/migrations/20261228010000_opinion_ownership/migration.sql) before deploying the new code. It was applied only to the local project database and temporary test clusters. It adds a nullable exact workflow state, nullable document audience and an opinion settlement table. No historical state or file audience was inferred. Records without a workflow state display `reconciliation_required` and reject changes. Reconcile them using authoritative records before allowing transitions.
- Payment references alone cannot confirm payment. The service checks an unreversed, verified `OpinionSettlement` for the same opinion, subscriber, unique reference, amount and currency. Only trusted reconciliation should populate that table. There is no HTTP writer or upstream settlement integration in this patch. Without evidence, confirmation and completion return 409. Live settlement verification remains outstanding.
- Use `POST /documents/upload/legal_opinion/:requestId` and `GET /documents/request/legal_opinion/:requestId`. Client uploads become evidence. Professional uploads stay internal. Only explicitly classified delivered files become visible to the client after completion. Unclassified files stay hidden. Verification and soft deletion require the parent `legalOpinionId` query parameter, admin management authority and the corresponding document permission. Hard deletion is blocked. Keep DOC-02 and DOC-03 open for private storage, expiring URLs, publication, review metadata and cleanup.
- Local grant review found `opinion:delete` on `system_admin` only. The seed has no `documents:verify` or `documents:delete` grants. No grants changed. Confirm approved local grants and token claims before rollout. Managers remain restricted pending organization scope under ACCESS-04. Routing administration remains under ACCESS-02.
- CASE-02 still requires historical reconciliation, reviewer persistence, independent estimate and final cost storage, and exhaustive state round trips. New paid opinions currently require an exact estimate match. Keep MEM-05 open for atomic usage accounting.
- Run `npm run test:opinion:postgres` with `PG_BIN` set if needed. The default creates a disposable cluster. For a fresh local database use `npm run test:opinion:postgres -- --local-rollback`. It requires `127.0.0.1:5432/exoln_lex_local` with zero opinions, rolls back fixtures and compares 11 table counts. Tests use injected actors and settlement evidence with real Nest role and permission guards, validation and Prisma. External storage and notification delivery are substituted. Hosted CI and live Auth0 were not tested.

## AUTH-04 Phase 4E

All 16 litigation endpoints have local regression coverage. AUTH-04 remains open for calls, tickets and cross-module verification. CASE-03 remains open for partial balances, historical reconciliation and the trusted payment integration.

| Step | Change and verification |
|---|---|
| 4E.1 · Authority | All [handlers](../src/interface/http/litigation-case.controller.ts) supply the current actor. The [application policy](../src/core/application/litigation-case/litigation-access.policy.ts) checks active status, role and permission for each operation. The module exports authorized use cases and keeps the transaction provider private. |
| 4E.2 · Inputs | [Validated DTOs](../src/core/application/litigation-case/litigation.dtos.ts) separate path IDs, identity and editable fields. Reject forged actor or workflow fields, unexpected nested properties, invalid money, unsupported sorting and oversized pages. |
| 4E.3 · Reads | The [repository](../src/infrastructure/persistence/litigation-case/prisma.repository.ts) scopes lookups, lists and totals to the owner, current eligible professional or authorized staff. Deleted cases are excluded. Lists omit sensitive details. Case responses omit payment references and hearing records. Staff statistics separate currencies and exclude reversed or refunded settlements. |
| 4E.4 · Assignment | Direct assignment and [routing](../src/core/application/routing/use-cases/auto-assign.use-cases.ts) share the policy. Auto-routing derives the subscriber and category from the case. [Eligibility](../src/infrastructure/persistence/shared/eligible-professional.ts) checks active local grants and applicable team, provider approval and availability. Self-assignment by the subscriber is blocked. Reassignment removes former access immediately. |
| 4E.5 · Quotes | The [workflow](../src/core/domain/litigation-case/entities/litigation-case.entity.ts) records issuer, version and timing. Edits and reassignment invalidate a sent quote. Replacement quotes advance the version. Only the owner can accept the current unexpired version from the eligible assignee. Acceptance freezes terms and assignment. |
| 4E.6 · Financial transitions | Payment, activation and closure check a verified, unreversed settlement for this case, subscriber, professional, accepted version, original reference, amount and currency. Full refund needs a distinct, verified refund reference and matching amount. Partial and ambiguous records stay on hold. Duplicate transitions fail. |
| 4E.7 · Related records | [Document access](../src/core/application/litigation-case/litigation-documents.ts) checks the parent before storage and again before linking. Evidence and explicitly delivered files are visible to the owner. Internal material and filings require professional or staff access. Unclassified files stay hidden. Generic URL, read and mutation paths exclude litigation attachments. No new hearing API was added. |
| 4E.8 · Consistency | [Serializable transactions](../src/infrastructure/persistence/litigation-case/prisma-litigation.uow.ts) lock case changes and write actor history and audit events atomically. Document changes record audit events. Notification recipients come from committed data. Membership wrappers derive owner and amount from the actor or case. SLA updates check the loaded version and deletion status. |
| 4E.9 · Regression checks | [Policy tests](../src/core/application/litigation-case/litigation-access.policy.spec.ts) exercise direct calls, mixed roles, routing, usage tracking and notification failures. The [Nest and PostgreSQL suite](../test/litigation.postgres.ts) covers all 16 endpoints, documents, stale assignments, quote expiry, settlement mismatch and reversal, duplicate requests and rollback. [CI](../.github/workflows/ci.yml) includes the disposable run. |

### Client and rollout checks

- Apply the [additive migration](../prisma/migrations/20261228020000_litigation_ownership/migration.sql) before deployment. It ran only on local PostgreSQL and disposable test clusters. It infers no historical issuer, acceptance, file classification or settlement. Review existing records before enabling affected transitions. Ambiguous legacy partial refunds display `reconciliation_required`.
- Use the authenticated subscriber for creation, edits and acceptance. Send the latest `quoteVersion` to `POST /litigation-cases/:id/accept-quote`. Reload on 409. The assigned provider or lawyer issues quotes. Staff need `case:assign` for routing and `case:manage` for financial and lifecycle actions. Cancellation accepts owner `case:update` or staff `case:manage`. Deletion is soft and requires admin or system admin with `case:delete`.
- Only trusted reconciliation should write `LitigationSettlement`. No HTTP endpoint writes evidence. Without an upstream feed, payment and refund confirmations stay blocked. A full refund before activation allows cancellation. A full refund during active work cancels the case. A closed case stays closed. Confirm these rules and restrict database write access before rollout. Partial payments, partial refunds and historical balance reconstruction still need CASE-03.
- Use `POST /documents/upload/litigation_case/:id` and `GET /documents/request/litigation_case/:id`. For verification or soft deletion supply `litigationCaseId` and both admin management and document permissions. The local seed grants `case:delete` only to `system_admin` and grants neither `documents:verify` nor `documents:delete`. No role grants changed. Confirm token claims and approved permissions before release. Private storage, expiring links, publication and cleanup remain under DOC-02 and DOC-03.
- Run `npm run test:litigation:postgres` with `PG_BIN` set as needed. The default uses a disposable cluster and includes concurrency and forced audit failure. On a fresh local database, `npm run test:litigation:postgres -- --local-rollback` requires zero cases on `127.0.0.1:5432/exoln_lex_local` and compares 11 table counts after rollback. Both runs use real Nest guards, validation, Prisma and PostgreSQL with injected principals and evidence, synthetic document permissions and substitutes for storage and notifications. Hosted CI and live integrations remain unverified.

## AUTH-04 Phase 4F

All 18 call request handlers have local PostgreSQL regression coverage. AUTH-04 remains open for tickets and cross-module checks. CALL-01, CALL-02 and MEM-05 remain open.

| Step | Change and verification |
|---|---|
| 4F.1 · Actor and authority | All [call routes](../src/interface/http/call-request.controller.ts) pass the local actor. The [policy](../src/core/application/call-request/call-request-access.policy.ts) checks active status, role, operation permission and relationship to the call. The [operations module](../src/infrastructure/modules/call-operations.module.ts) exports authorized commands and keeps the transaction provider private. |
| 4F.2 · Inputs | [Input DTOs](../src/core/application/call-request/dto/call-request.dto.ts) remove subscriber identity from creation. The server derives the owner. Validate UUIDs, dates, time ranges, pagination, durations, sort options, platforms and links. Reject client-supplied workflow fields and actual duration. |
| 4F.3 · Reads | [Scoped queries](../src/infrastructure/persistence/call-request/prisma-call-request.repository.ts) enforce access to individual calls, subscriber history, minute totals, professional lists and upcoming calls. Deleted rows stay out of results, counts and conflicts. Global, scheduled and overdue lists require staff authority. |
| 4F.4 · Confidentiality | [Response projections](../src/core/application/call-request/dto/call-response.ts) limit lists to scheduling metadata. Availability returns only `isAvailable`. Only authorized participants receive the purpose or a current link. Recording locations never appear in responses. A participant with recording read authority can see whether verified evidence is available. |
| 4F.5 · Assignment | Direct assignment and [routing](../src/core/application/routing/use-cases/auto-assign.use-cases.ts) use the same policy. Auto-assignment derives subscriber and category from the persisted request. [Professional eligibility](../src/infrastructure/persistence/shared/eligible-professional.ts) is checked against local roles and applicable team and provider records. A different eligible assignee must receive a fresh appointment and link. Active and terminal calls reject reassignment. |
| 4F.6 · Lifecycle | [Domain rules](../src/core/domain/call-request/entities/call-request.entity.ts) and the policy restrict scheduling, cancellation, meeting links and attendance. Only the current eligible professional can start, end or mark no-show. No-shows and reschedules retain their exact statuses. Upcoming and overdue lists include booked and rescheduled calls. |
| 4F.7 · Atomic changes | The [serializable unit of work](../src/infrastructure/persistence/call-request/prisma-call-request.uow.ts) uses one repository. Sensitive updates lock the call and check the loaded version and deletion marker. Call writes, history and actor-attributed audit events commit together. SLA writes check the version and deletion marker. |
| 4F.8 · Integrations | [Notification dispatch](../src/core/application/call-request/call-notifications.ts) uses committed recipients and excludes confidential purpose, meeting links and recording URLs. [Membership wrappers](../src/core/application/call-request/use-cases/membership/membership-aware-call-request.use-cases.ts) derive identity and elapsed minutes from the actor or stored call. Routing requires assignment authority. |
| 4F.9 · Regression coverage | [Direct policy tests](../src/core/application/call-request/call-request-access.policy.spec.ts) cover mixed roles, quota identity, routing inputs, meeting windows and notification failure. The [HTTP suite](../test/call.postgres.ts) covers all 18 routes and routing, revoked access, scope changes, recordings, no-show recovery, rollback and concurrent commands. The disposable suite is in [CI](../.github/workflows/ci.yml). |

### Call permission rollout

| Local role | Call permissions |
|---|---|
| `subscriber` | `call:create`, `call:read`, `call:update`, `call:recording:read` |
| `provider`, `lawyer` | `call:read`, `call:schedule`, `call:conduct`, `call:recording:read`, `call:recording:write` |
| `platform`, `admin`, `system_admin` | `call:read`, `call:assign`, `call:schedule`, `call:manage` |

- Apply the [additive migration](../prisma/migrations/20261228030000_call_ownership/migration.sql) before deploying. Review historical subscriber and provider associations. Old links lack a verified assignment and stay hidden until replaced. No historical recording evidence was inferred.
- New databases use the [seed catalog](../prisma/call-permissions.ts). For the existing loopback project database, `npm run seed:call:local` adds only the call grants. Nine permissions and 26 mappings were added locally. The 239 previous mappings were retained. The full seed rebuilds role mappings and should be reserved for database initialization.
- Before rollout, review and provision matching API permissions and role grants in staging Auth0. Verify the configured audience, namespaced roles and access-token permissions after a fresh login. The [resolver](../src/core/application/auth/use-cases/resolve-authenticated-user.use-case.ts) intersects token claims with local grants and normalizes `system_admin` to `system admin`. Baseline user and partner roles confer no call authority. Test missing permissions and revoked local roles before enabling the feature. No live tenant changes were made.

### Client and operational checks

- Omit `subscriberId` from creation. Use the existing subscriber and provider paths for self-service. Staff with `call:read` may query across accounts. Use detail for participant information. Page size is capped at 100 and date ranges at 366 days. Missing credentials return 401, insufficient authority 403, inaccessible records 404 and state conflicts 409.
- Subscribers may reschedule or cancel their own eligible calls. Professionals and operations staff use `call:schedule` for appointment and link changes. Staff cancellation requires `call:manage`. The initial join and start window opens 15 minutes before the appointment and closes at its scheduled end. HTTPS meeting links are limited to Google Meet, Zoom and Microsoft Teams hosts. Confirm these defaults before rollout. Rescheduling, reassignment, cancellation, no-show and completion clear application links. Previously distributed links still need external provider revocation.
- Recording association on completion requires `call:recording:write` and matching, unrevoked `CallRecordingEvidence` tied to the call, subscriber, provider, recording and session timing. A trusted recording integration must write this evidence. There is no HTTP evidence writer or recording download service. Complete without a recording when evidence is absent. Confirm private delivery and retention rules before enabling downloads.
- CALL-01 still needs a database constraint and a simultaneous booking test across different calls. CALL-02 still needs agreed rounding, actual minute debits and durable, idempotent notification delivery. MEM-05 still needs atomic usage and quota accounting. The HTTP completion command records elapsed time. The separate usage wrapper still calls a service that increments by one unit.
- Run `npm run test:call:postgres` for an isolated cluster with `PG_BIN` configured as needed. Use `npm run test:call:postgres -- --local-rollback` only with zero calls on `127.0.0.1:5432/exoln_lex_local`. The suite reads the seeded grants, injects test principals, substitutes notification delivery and inserts test recording evidence. It exercises Nest role and permission guards, validation and PostgreSQL. Live Auth0, meeting providers, recording ingestion and hosted CI remain unverified.

## AUTH-04 Phase 4G

All 23 support ticket routes have local PostgreSQL coverage. AUTH-04, SUP-01, DOC-02 and DOC-03 remain open.

| Step | Change and verification |
|---|---|
| 4G.1 · Actor and authority | Every [handler](../src/interface/http/support-ticket.controller.ts) passes the local actor. The [access policy](../src/core/application/support-ticket/support-ticket-access.policy.ts) intersects claims with active, role-specific database grants for each operation. The [module](../src/infrastructure/modules/support-ticket.module.ts) keeps the repository and transaction provider private. |
| 4G.2 · Inputs | [DTOs](../src/core/application/support-ticket/dto/support-ticket.dto.ts) accept only subject, description and category at creation. The server supplies ownership, ticket number, status and priority. Complaints start high. Other categories start normal. IDs, ticket numbers, enums, pagination, booleans and dates are validated. |
| 4G.3 · Reads | [Database queries](../src/infrastructure/persistence/support-ticket/prisma-support-ticket.repository.ts) scope ID and number lookups to the customer, eligible current agent or supervisor. Customer history requires self or supervisor access. Lists omit descriptions. Customer views omit the assigned agent ID. Deleted tickets disappear from reads, totals, reports and document operations. |
| 4G.4 · Assignment | Supervisors assign or reassign active tickets to an active local support agent with current read and update grants. The customer cannot be the agent. Former agents lose assignment access, including attachments. Agents see their own queue and workload. Supervisors can review other agents. |
| 4G.5 · Lifecycle | Customers edit only their open tickets. Current agents start progress and resolve. Supervisors set priority and close resolved tickets. Customers or supervisors can reopen resolved or closed tickets, clearing the stored resolution time. Only system administrators can soft-delete closed tickets. Staff cannot process their own submissions. |
| 4G.6 · Attachments | [Uploads](../src/core/application/document/use-cases/upload-document.use-case.ts) check the parent before storage and again before saving. Customer uploads become evidence and staff uploads stay internal. Only evidence and explicitly released responses reach customers. Unclassified and mixed-parent rows stay hidden. [Generic operations](../src/infrastructure/persistence/document/prisma.repository.ts) exclude ticket files, including detail, signed URLs, statistics, bulk operations and restore. |
| 4G.7 · History | A [serializable transaction](../src/infrastructure/persistence/support-ticket/prisma-support-ticket.uow.ts) locks the scoped ticket and checks its version. Each mutation commits with actor-attributed history and a redacted `support_ticket.*` audit event. Previous complaint text on edits stays in private history. A failed audit insert rolls back the change and its history. |
| 4G.8 · Reporting | Global lists, queues, category views and statistics require supervisor read and report grants. The same creation window applies to counts, overdue cutoffs and average resolution time. An explicit `isUnassigned=false` selects assigned tickets. |
| 4G.9 · Regression | [Direct policy tests](../src/core/application/support-ticket/support-ticket-access.policy.spec.ts) run without HTTP guards. The [PostgreSQL suite](../test/ticket.postgres.ts) exercises Nest guards, validation, both upload routes, all 23 ticket routes, revoked grants, conflicting assignments, duplicate resolution and rollback. The disposable suite runs in [CI](../.github/workflows/ci.yml). |

### Support permission rollout

| Local role | Permissions with the `:support-tickets` suffix |
|---|---|
| `user` | `create`, `read`, `update` for own requests, independent of subscription |
| `support_agent` | `read`, `update` for current assignments |
| `platform`, `admin` | `read`, `assign`, `manage`, `report` |
| `system_admin` | Supervisor grants plus `delete` |

- Review existing assignments and document audiences before applying the [migration](../prisma/migrations/20261228040000_support_ticket_ownership/migration.sql). Orphaned or self-assigned tickets block migration. No historical actions, file classifications or agent roles are inferred. Review valid user references separately for current eligibility. This local database had zero users, tickets and linked documents.
- Fresh installations use the [catalog](../prisma/support-permissions.ts). The additive `npm run seed:support:local` added one role, seven permissions and 18 mappings on the local project database, retaining the previous 265 mappings. No accounts were promoted. Confirm matching Auth0 claims in staging, including `support agent` and `system admin`, and check role revocation with an existing session. No live tenant changes were made.
- Omit `subscriberId` and `priority` from create requests. Page through collections with `limit` and `offset` (default 20, maximum 100 per page). Two-sided date ranges span at most 366 days. A date-only upper bound includes the full UTC day. Missing authority returns 403, inaccessible tickets return 404 and conflicting transitions return 409.
- List attachments through `GET /documents/request/support_ticket/:id`. Verification and soft deletion require `?supportTicketId=:id`, admin ticket management and the separate `documents:verify` or `documents:delete` grant. These document grants exist only in the test fixtures here. Verification does not release internal files. There is no release endpoint. Hard deletion, bulk changes, rejection and restoration are unsupported for ticket files.
- Run `npm run test:support:postgres` with `PG_BIN` configured for a disposable cluster. Use `npm run test:support:postgres -- --local-rollback` only on the fresh loopback project database with zero tickets. Test principals replace JWT validation and test storage replaces external uploads. Concurrency and forced audit failure run only in isolation.

### Remaining checks

- **AUTH-04** passed the local [cross-module checks](#auth-04-phase-4h). Staging verification with real claims remains pending.
- **SUP-01** needs historical assignment and history reconciliation, retention and access review for original complaint text, and further concurrent lifecycle checks including reassignment during resolution.
- **DOC-02** now limits attachment responses to metadata. Verify private storage and revocation of distributed URLs in staging.
- **DOC-03** needs durable storage identifiers, review and release history, classification of legacy files and retryable storage cleanup when an upload succeeds but the database link fails.

## AUTH-04 Phase 4H

**Local implementation and verification complete. AUTH-04 stays open pending staging.** The [ownership matrix](AUTH_04_OWNERSHIP_MATRIX.md) covers all seven reviewed controllers. The [verification report](AUTH_04_VERIFICATION_REPORT.md) records the test boundaries, catalog differences and [staging checklist](AUTH_04_VERIFICATION_REPORT.md#required-before-closing-auth-04).

| Step | Local result |
|---|---|
| 4H.1 · Route contract | Compared all 185 method and path combinations, roles, permissions and four public exceptions with the registered handlers and published matrix. |
| 4H.2 · Authenticated requests | Ran the application with locally signed JWTs, loopback JWKS, real guards, shared validation and exception handling, Prisma and PostgreSQL. |
| 4H.3 · Actors and grants | Restricted resource access to current local grants for legacy and linked identities. Checked 181 private routes and 141 explicit permission guards. |
| 4H.4 · Workflows | Exercised every route successfully. Replayed 163 accepted requests with another actor. Tested self-service and parent references separately. |
| 4H.5 · Connected records | Checked files, queues, totals, reports, routing and inbox isolation. Restricted workload access, scoped payment method lookups before loading details and bound notification history and mutations to the viewer. Rejected invalid tier statistics dates. |
| 4H.6 · Changing authority | Removed grants and roles with existing tokens across all seven modules. Verified reassignment and a competing resolution and reassignment on independent connections. |
| 4H.7 · Side effects | Compared persisted rows and captured integration activity on denials. Forced an audit failure in a disposable database and verified rollback. |
| 4H.8 · Environment differences | Recorded nine missing local grants. Confirmed denial before temporarily adding seven for route coverage. Documented staging evidence still required. |
| 4H.9 · Regression checks | Added `npm run test:ownership:postgres` to CI and verified the suite locally. The hosted run remains pending. |

The project database passed 1,228 requests with rollback verified across 74 tables and the tier sequence. The fresh disposable cluster passed 1,224 requests with the seed catalog. The test harness substitutes external services. No persistent grants were added. Earlier phase notes describe the status at the time of each review.

## ACCESS-01 financial and membership routes

**All seven phases implemented locally. ACCESS-01 and AUTH-04 stay open pending staging verification.** See the [verification report](ACCESS_01_VERIFICATION_REPORT.md) for deployment impact, current permission differences and the [staging checklist](ACCESS_01_VERIFICATION_REPORT.md#staging-acceptance-checklist).

| Phase | Local result |
|---|---|
| 1. Public inventory | Matched 37 registered public handlers against the [application allowlist](../src/auth/public-routes.ts). Unlisted or conflicting public declarations fail the guard and CI checks. |
| 2. Public projections | Restricted tier, quota and service responses to explicit fields. Confirmed that inactive tiers, relationships and services stay hidden. |
| 3. Payment method access | Tested all 18 routes. Scoped customer actions to the owner, removed automatic verification, protected recovery and usage recording, and denied unverified wallet funding. Trusted verification returns 503 while the gateway is unavailable. |
| 4. Financial permissions | Separated settlement, refund posting, review and execution permissions. Independently blocked unsupported settlement and paid entitlement transitions before writes. |
| 5. Reports and dashboards | Verified 18 routes. Scoped report reads, totals, recent entries and deletion by type, recorded the report generator and checked organization membership for provider metrics. |
| 6. Permission reconciliation | Compared 16 roles, 102 permissions and 311 seed mappings with the local project catalog. Rehearsed 28 missing mappings twice with rollback. No permanent grants were added. |
| 7. Regression and CI | Extended the [signed JWT suite](../test/ownership.postgres.ts) to exercise 221 distinct routes across the original and extended contracts. The hosted CI run and real Auth0 verification remain pending. |

The default financial controls deny settlement and paid benefit changes pending independent evidence. Tests simulate evidence for downstream ownership scenarios after checking the real denial behavior. The original Phase 4H report describes the earlier revision. Use the ACCESS-01 report for current results.

## ACCESS-02 routing administration

**All nine phases implemented locally. ACCESS-02 remains open pending staging verification.** See the [14-route contract, deployment notes and evidence](ACCESS_02_VERIFICATION_REPORT.md) and [staging checklist](ACCESS_02_VERIFICATION_REPORT.md#staging-acceptance-checklist).

| Phase | Local result |
|---|---|
| 1. Protect the controller | Required active local grants and explicit roles and permissions on all 14 [routing endpoints](../src/interface/http/routing.controller.ts). Removed direct generic assignment writes. |
| 2. Define operation grants | Applied an [application policy](../src/core/application/routing/routing-access.policy.ts) and added 13 permissions with 24 mappings. Rehearsed additive reconciliation twice without permanent grant changes. |
| 3. Validate requests | Added nested runtime validation, enum and UUID checks, bounded pagination, a required reassignment reason and rejection of forged context and state fields. |
| 4. Enforce rule lifecycle | Create inactive drafts, require the current version for changes and restrict edits and deletion to inactive rules. System administrators control activation, deactivation and deletion. Activation checks configuration and eligible targets. |
| 5. Separate assignment paths | Intersect routing authority with each feature's assignment policy. Use a dedicated [service command](../src/core/application/routing/use-cases/service-assignment.use-case.ts) and a separate internal service worker path that rechecks local grants. |
| 6. Verify selection inputs | Use stored request context and eligible provider users. Exclude the subscriber and apply capacity and qualification checks even to explicitly listed users. |
| 7. Limit reads | Require all five read grants for combined workloads. Limit rule simulation output, protect reference endpoints and aggregate statistics across all rules. |
| 8. Coordinate writes | Added transactional actor audits, version checks, deterministic ordering and a persistent per-rule cursor. Feature commands share the assignment transaction and defer notification delivery until commit. |
| 9. Verify and maintain | Added [signed HTTP regressions](../test/support/routing-access.ts) to the PostgreSQL CI suite. Verified authorized and denied requests on all 14 routes and assignment for all five types. Tested races and forced failures on a disposable cluster. Hosted CI and staging remain outstanding. |

## ACCESS-03 notification and template access

**All nine phases implemented locally. Keep ACCESS-03 open pending staging verification.** See the [route contract and deployment notes](ACCESS_03_VERIFICATION_REPORT.md) and [staging checklist](ACCESS_03_VERIFICATION_REPORT.md#staging-acceptance-checklist).

| Phase | Local result |
|---|---|
| 1. Authorization boundary | Separated [personal, dispatch and template controllers](../src/interface/http/notification.controller.ts) while preserving all 33 paths. Checked both HTTP guards and application policies. |
| 2. Grants | Added nine permissions and 15 role mappings. Privileged actions require active local grants and matching token claims. No staff inbox bypass. Rehearsed reconciliation twice without permanent grants. |
| 3. Personal data | Scoped 11 inbox and 11 preference handlers to the actor. Tested foreign reads, counts, lists, settings, updates and deletions with separate accounts. |
| 4. Input and route handling | Added [runtime DTOs](../src/core/application/notification/notification.dto.ts) for notification requests. Tested the template collection and ordinary IDs through the matched HTTP handlers. NEST-03 closed locally. See the [NEST-02 follow-up](NEST_02_VERIFICATION_REPORT.md) for cross-module validation. |
| 5. Dispatch | Separated manual and approved template sends, internal worker authority and named feature events. Resolved active recipients, verified email addresses and validated request participants or non-request ownership. Escaped email HTML. |
| 6. Publication | Inactive creation, versioned draft edits, restricted activation and deletion, validated placeholders and literal preview. Historical templates require review and republication. |
| 7. Preferences | Applied explicit event and channel opt-outs to direct and templated delivery. Bulk updates and resets are atomic. No new mandatory override. |
| 8. Audit | Recorded redacted dispatch, template and preference mutations inside their transactions. Deferred transport until commit. Forced audit failures and concurrent template edits were tested on disposable PostgreSQL. |
| 9. Regression and CI | Added [signed HTTP checks](../test/support/notification-access.ts) for all 33 routes. The harness now persists real business notifications and substitutes the mail transport. Hosted CI and live staging remain pending. |

## ACCESS-04 provider organization boundaries

**Open pending staging verification.** See the [verification report and deployment checklist](ACCESS_04_VERIFICATION_REPORT.md) for client changes, temporary grants, the migration and outstanding evidence.

| Phase | Local implementation and evidence |
|---|---|
| 1. Organization policy | [Owner and membership policy](../src/core/application/provider/provider-organization.policy.ts) resolves authority at the stored parent. Two organizations, a multi-firm account and revoked memberships were exercised. |
| 2. Permissions | Normalized role names and applied local grant checks. A dual-role actor cannot use an unrelated provider grant after losing manager authority. |
| 3. Public directory | Removed both public team reads. [Explicit projections](../src/infrastructure/persistence/provider/provider-directory.ts) apply visibility to list, detail, counts, pagination and rankings. 18 public routes remain in this scope. |
| 4. Profile lifecycle | Actor-derived ownership, pending onboarding, independent approval or rejection, validated edits and soft removal. |
| 5. Team | Restricted management to the owner or an authorized account manager. Checked member eligibility, manager delegation, owner protection, request acceptance and revocation. |
| 6. Services and hours | Scoped writes to the stored firm, linked real catalog service IDs, validated pricing and enforced available time intervals. |
| 7. Expertise and outcomes | Split catalog administration, declared expertise, independent credentials and system-only consumption of trusted case evidence. Verified expiry, revocation, legacy claim isolation and duplicate processing. PROV-01 remains open. |
| 8. Dashboard and audit | Checked active membership and metric attribution. Scoped mutations and redacted audit entries share a transaction. Forced rollback passed on disposable PostgreSQL. |
| 9. Regression | [Signed HTTP checks](../test/support/provider-access.ts) passed all 46 routes, including anonymous and missing-grant denials on all 28 protected endpoints. Staging, hosted CI, production grant alignment and the standalone schema comparison remain outstanding. |

## DOC-01 document lifecycle

**Open pending staging.** Keep DOC-02 and DOC-03 open. Permanent purge remains disabled. See the [client contract, verification evidence and rollout checklist](DOC_01_VERIFICATION_REPORT.md).

| Phase | Local changes |
|---|---|
| 1. Containment | Removed the generic hard-delete and raw batch deletion methods. Reject purge parameters, unexpected bodies, invalid UUIDs and ambiguous selectors. |
| 2. Authorization | [DocumentAccessPolicy](../src/core/application/document/document-access.policy.ts) checks operation, scope and active actor with current permissions. |
| 3. Parent checks | Standalone uploads require the uploader. Consultation, opinion, litigation and ticket operations use dedicated policies. Service requests require an explicitly assigned independent administrator. |
| 4. Bulk removal | [Serializable transaction](../src/infrastructure/persistence/document/prisma-document-lifecycle.ts) locks the managed parent, selects only active documents, verifies the affected count and commits the entire batch or rolls it back. |
| 5. Permissions | Separate personal, administrative and bulk grants. No purge grant. Review the seven new role mappings against actual Auth0 scopes. |
| 6. Restoration | Treat null as active, write SQL null on restore and recheck parent scope. Verification writes cannot restore or reparent a file. |
| 7. Referential integrity | [Migration](../prisma/migrations/20261228080000_document_lifecycle/migration.sql) restricts all five parent deletes and prevents new multi-parent links. Check historical rows before validating the constraint. |
| 8. Audit | Record actor, document, parent, transition and correlation UUID with the mutation. No storage calls or private file payloads. |
| 9. Regression | [Signed requests](../test/support/document-access.ts) exercise all 15 routes and five parent types. Dedicated consultation, opinion, litigation and support suites passed. |

## DOC-02 document downloads

**Open pending staging and historical storage review.** DOC-01 and DOC-03 remain open. Permanent purge is disabled. See the [client contract and verification report](DOC_02_VERIFICATION_REPORT.md).

| Phase | Local changes |
|---|---|
| 1. Containment | Removed direct URL fallback and public provider links. Unknown, ambiguous or malformed selectors fail closed. |
| 2. Authorization | [Read operations](../src/core/application/document/use-cases/get-document.use-case.ts) require an active actor, current visibility and a matching scope for metadata, temporary access, preview and download. |
| 3. Parent policies | Reuse consultation, opinion, litigation and ticket checks. Enforce subscriber, eligible assigned provider or independent manager scope and explicit audience for service documents. |
| 4. Projection | [Shared metadata](../src/core/application/document/private-file.ts) limits document responses to display fields and capability flags. Removed the file URL from consultation attachment responses. |
| 5. Persistence | [Migration](../prisma/migrations/20261228090000_document_delivery/migration.sql) adds private storage identity, delivery state, service classification, review scope and temporary grants. Existing rows default to legacy. |
| 6. Private delivery | Authenticated Cloudinary raw uploads, bounded server streaming, plain text preview and one-use links valid for 30–600 seconds. Disable S3. Invalidate grants on document deletion and restore. |
| 7. Secondary access | Self-only statistics, scoped totals and search, opt-in verification, bounded bulk input and permission checks. Authorize service uploads before storage and recheck before persistence. |
| 8. Audit | Record metadata reads and grant issuance, download authorization, completion, denial and failure. Exclude private file details, provider keys and grant query strings. |
| 9. Regression | [Signed HTTP suite](../test/support/document-access.ts) covers all 16 routes and all five parent types. [Unit tests](../src/core/application/document/private-file.spec.ts) exercise signing, provider failures, byte limits and metadata. |

## DOC-03 document history

**Open pending staging and historical reconciliation.** DOC-01 and DOC-02 remain open. Permanent purge stays disabled. See the [verification report and client contract](DOC_03_VERIFICATION_REPORT.md).

| Phase | Implementation and evidence |
|---|---|
| 1. Inventory | [Read-only counts](../scripts/document-history-inventory.sql) found zero local documents. Four synthetic historical cases exercised the migration on disposable PostgreSQL. |
| 2. Schema | [Migration](../prisma/migrations/20261228100000_document_history/migration.sql) preserves old review values, creates version, review, event and storage operation tables and checks agreement between review state and verification. Missing evidence remains unknown. |
| 3. Persistence | [Shared transactional writer](../src/infrastructure/persistence/document/document-history.ts) stores category, digest and private identity on upload. Consultation attachment retains the existing version. New uploads omit placeholder URLs. |
| 4. Reviews | Record a reviewer, timestamp, previous and new status, revision, correlation ID, reason and private notes. Prevent self-review and concurrent overwrites. Require explicit expiry and reopening for standalone and service reversals. |
| 5. Integrity | Compute SHA-256 on upload. Check size and digest and reauthorize before returning bytes. Block mismatches and revoke grants. |
| 6. History | Database triggers protect append-only version, event and review records. Lifecycle writes record upload, attachment, review, release, soft removal, restoration, integrity failure and reconciliation. |
| 7. Recovery | [Worker](../src/infrastructure/persistence/document/document-storage-operations.ts) claims stale upload intents, probes provider metadata with bounded retries and quarantines unresolved objects. No destructive cleanup. |
| 8. Read APIs | Added paginated history, versions and reviews under the current document scope. Redact storage identity and restrict notes to the authoring reviewer with current permission. |
| 9. Regression | [Signed HTTP tests](../test/support/document-access.ts) passed all 19 document routes on both PostgreSQL setups. Competing decisions, tampering, immutable records, rollback and interrupted uploads were exercised. |

## Review log

Add a row when an item is assigned, contained, changed, verified or explicitly deferred. Keep the item open while verification is pending.

| Item ID | Owner | Decision or change | PR or commit | Verification result | Review date |
|---|---|---|---|---|---|
| AUTH-01 | Codex | Unified the authenticated actor, restricted onboarding and added the missing identity schema. | Local working tree | 25 HTTP regression tests and production TypeScript check passed. Isolated PGlite and Prisma checks passed for migration replay, legacy status conversion, first login, activation, suspension, multiple links and revocation. No live migration applied. | 2026-12-27 |
| AUTH-02 · Phase 1 | Codex | Disabled automatic linking and legacy migration, made identity writes atomic and excluded revoked links from role synchronization. AUTH-02 stays open. | Local working tree | 16 PostgreSQL 16 tests and 27 HTTP tests passed. Prisma validation, client generation and production TypeScript passed. Full Jest run had 172 passes and the same 21 billing failures. All 12 project type errors remain in the billing tests tracked by TEST-02. | 2026-12-27 |
| AUTH-02 · Phase 2A | Codex | Required single-use reauthentication for unlinking and primary changes. Kept AUTH-02 open for separate Phase 2B review. | Local working tree | 36 isolated PostgreSQL tests, 30 authentication HTTP tests and 3 Auth0 Action tests passed. Prisma validation, client generation and production TypeScript passed. Jest had 176 passes and 21 existing billing failures. TEST-02 still accounts for 12 TypeScript diagnostics. | 2026-12-27 |
| AUTH-02 · Phase 2B | Codex | Added dual verification, explicit confirmation, authorization checks, audit and security notices. AUTH-02 remains open. | Local working tree | 45 isolated PostgreSQL tests, 33 authentication HTTP tests and 4 Action tests passed. Prisma validation, client generation and production TypeScript passed. Jest had 179 passes and the same 21 billing failures. The 12 billing type errors remain tracked by TEST-02. | 2026-12-27 |
| AUTH-02 · Phase 2C | Codex | Added explicit restoration of an owned revoked identity, remote session and refresh-token invalidation, signed session checks, audit and repeatable notices. AUTH-02 remains open. | Local working tree | 55 isolated PostgreSQL tests, 35 HTTP tests, 6 Auth0 adapter tests and 5 Action tests passed. Prisma validation, client generation and production TypeScript passed. Full Jest had 187 passes and 21 existing billing failures. The same 12 billing type errors remain under TEST-02. No live tenant or database changes. | 2026-12-27 |
| AUTH-02 · Phase 2D | Codex | Added opt-in same-origin browser settings, recovery guidance and anonymous staging checks. Aligned startup paths with Nest build output. AUTH-02 remains open. | Local working tree | 10 Chrome scenarios, 38 HTTP tests, 6 adapter tests, 55 PostgreSQL tests, 5 Action tests and 3 preflight tests passed. Production TypeScript and isolated Nest build passed. Full Jest had 190 passes and 21 existing billing failures. The same 12 billing type errors remain under TEST-02. Live staging unavailable. | 2026-12-27 |
| AUTH-02 · Phase 3 | Codex | Retired runtime mirror access, reserved old subjects and added gated historical review, quarantine and recovery. AUTH-02 remains open pending real review and rollout. | Local working tree | 62 isolated PostgreSQL tests, 40 HTTP tests, 6 adapter tests, 10 Chrome scenarios, 5 Action tests and 3 staging checker tests passed. Prisma validation and generation, production TypeScript and isolated Nest build passed. Full Jest had 192 passes and 21 existing billing failures. All 12 remaining project type errors are in billing tests. | 2026-12-27 |
| AUTH-02 · Phase 3 rehearsal / DEPLOY-02 | Codex | [Read-only inventory and disposable upgrade and clean-install rehearsals](AUTH_02_MIGRATION_REHEARSAL.md). Existing local source left unchanged. Owner will initialize the new database. | Local working tree | Zero source accounts. On the copy only, reconciled the already-present payment migration and applied all six identity migrations. Synthetic gate blocked 4 of 6 as expected. Both fresh installs applied 12 migrations. Schema comparison still reports drift including eight missing SLA columns. | 2026-12-27 |
| DEPLOY-02 · Fresh local database | Codex | Created a separate local database and non-superuser login. Added [migration 13](../prisma/migrations/20261227060000_align_prisma_schema/migration.sql) for missing SLA columns, enum casts and indexes. The prior database is unchanged. | Local working tree | All 13 migrations applied. Prisma reported no schema differences. The project seed loaded 15 roles, 60 permissions, 239 mappings and 5 services. NestJS readiness passed and all 70 models were queried. All 63 disposable PostgreSQL tests passed, including invalid enum rollback. Populated upgrades still require review. | 2026-12-27 |
| AUTH-03 | Codex | Retired public registration, separated target IDs from edits and limited Prisma writes to supplied profile fields. | Local working tree | Nest build, 66 targeted Jest tests and 66 isolated PostgreSQL tests passed. Twelve HTTP checks on the compiled modules with locally signed test tokens against `exoln_lex_local` passed. Rollback left zero users and identities. Full Jest had 212 passes and 21 known billing failures. The same billing specs still have 12 type errors (TEST-02). | 2026-12-27 |
| AUTH-04 · Phase 4A | Codex | [Scoped membership operations and restricted public access](#auth-04-phase-4a). AUTH-04 stays open. No billing changes. | `9d0ac70` | Nest build and production type check passed. 71 targeted Jest tests, 70 isolated PostgreSQL tests and 36 HTTP checks on `exoln_lex_local` passed. Rollback preserved all 11 checked table counts. Full Jest had 217 passes and 21 existing billing failures. The same billing specs have 12 type errors (TEST-02). | 2026-12-27 |
| AUTH-04 · Phase 4B | Codex | [Scoped billing and verified financial and dispute references](#auth-04-phase-4b). AUTH-04 remains open. | `a59bb04` | 13 disposable PostgreSQL tests passed. 33 local HTTP checks and 9 audit entries verified on `exoln_lex_local`. Rollback preserved all 11 checked table counts. | 2026-12-28 |
| TEST-01 / TEST-02 | Codex | Isolated the billing suite and repaired the failing tests. | Local working tree | All 261 Jest tests across 14 suites passed. TypeScript, Nest build and focused ESLint error checks passed. All 21 former failures and 12 type diagnostics cleared. Hosted CI has not run. | 2026-12-28 |
| AUTH-04 · Phase 4C | Codex | [Scoped consultations and routed assignments](#auth-04-phase-4c). AUTH-04 remains open. | `7db8cff` | All 15 endpoints passed. 74 HTTP checks on `exoln_lex_local` with rollback verified across 11 tables. The main scenario produced six history rows and ten audit records. All 79 disposable PostgreSQL checks passed, including races and rollback. | 2026-12-28 |
| NEST-01 | Codex | Closed after real module injection and persistence checks for all eight affected use cases. | `7db8cff` | 277 Jest tests passed across 15 suites. TypeScript, Nest build and focused ESLint error checks passed. Hosted CI has not run. | 2026-12-28 |
| AUTH-04 · Phase 4D | Codex | [Enforced legal opinion ownership, assignment, document scope and verified payment evidence](#auth-04-phase-4d). AUTH-04 stays open. | Local working tree | All 19 endpoints passed. 108 HTTP checks on `exoln_lex_local` with rollback verified across 11 tables. 115 disposable checks included concurrent assignments, research versus cancellation and audit failure. 79 consultation regression checks and 293 Jest tests passed. TypeScript, Nest build, focused ESLint and Prisma schema comparison passed. | 2026-12-28 |
| CASE-02 · Partial | Codex | Added exact opinion workflow status and preserved draft versions. CASE-02 stays open for historical reconciliation, reviewer and independent financial fields. | Local working tree | Verified draft edit, submission, reassignment, research, drafting, internal review, revision, second review and completion with reloads. The main opinion had 14 history rows and 18 audit records. Also verified cancellation, rejection, soft deletion and a legacy mutation hold. | 2026-12-28 |
| AUTH-04 · Phase 4E | Codex | [Enforced litigation ownership, assignment, quote, settlement and document checks](#auth-04-phase-4e). AUTH-04 stays open. | Local working tree | All 16 endpoints passed. 164 HTTP checks on `exoln_lex_local` with rollback verified across 11 tables. 171 disposable checks included competing assignments, duplicate acceptance and forced audit failure. Passed 115 opinion checks, 79 consultation checks and 302 Jest tests. TypeScript, Nest build, focused ESLint and Prisma schema comparison passed. | 2026-12-28 |
| CASE-03 · Partial | Codex | Verified full payment and refund evidence. CASE-03 stays open for reconciliation, upstream integration and accurate partial balances. | Local working tree | Checked expiry, stale quotes, provider changes, settlement mismatch, reversals, partial refund holds, full refund before cancellation and duplicate transitions. The main case recorded 14 history rows and 18 audit events. | 2026-12-28 |
| AUTH-04 · Phase 4F | Codex | [Enforced call ownership, participant visibility, assignment and session controls](#auth-04-phase-4f). AUTH-04 stays open. | Local working tree | All 18 endpoints passed with 140 HTTP checks on `exoln_lex_local` and rollback verified across 11 tables. The 148 disposable checks included concurrent assignment, duplicate completion and forced audit failure. The main call recorded 11 history rows and 11 audit events. Passed 171 litigation, 115 opinion and 79 consultation checks, 313 Jest tests, 3 application health checks, production and test TypeScript, Nest build, focused ESLint and Prisma drift checks. | 2026-12-28 |
| CALL-01 · Partial | Codex | Checked booked intervals on scheduling and rescheduling. CALL-01 stays open. | Local working tree | Confirmed an overlapping appointment was refused and an adjacent interval was available. Cross-writer database enforcement remains pending. | 2026-12-28 |
| CALL-02 and MEM-05 · Partial | Codex | Bound completion notifications and derived usage ownership from the saved call. Both findings stay open. | Local working tree | Simulated 17 minutes of elapsed time and verified the summary and wrapper identity. Concurrent completion produced one audit event and one dispatch to a test sender. Actual quota deductions and durable delivery remain unverified. | 2026-12-28 |
| AUTH-04 · Phase 4G | Codex | [Enforced support ticket ownership, assignment, reporting and attachment visibility](#auth-04-phase-4g). AUTH-04 stays open. | Local working tree | All 23 endpoints passed with 207 HTTP checks on `exoln_lex_local`. Rollback restored counts across 11 tables. The disposable suite passed 213 checks. Also passed 148 call, 171 litigation, 115 opinion and 79 consultation checks, 323 Jest tests including 10 new policy tests, 3 health checks, production and test TypeScript, Nest build, focused ESLint and Prisma schema comparison. | 2026-12-28 |
| SUP-01 · Partial | Codex | Recorded ticket history and redacted audits in one transaction. SUP-01 stays open. | Local working tree | Verified 18 matching history and audit entries, the preserved original complaint, one winner when two supervisors chose different agents, duplicate resolution protection and rollback on audit failure. | 2026-12-28 |
| DOC-02 and DOC-03 · Partial | Codex | Restricted ticket attachments by parent and audience. Both findings stay open. | Local working tree | Verified storage preflight, reassignment, unclassified and internal file isolation, generic URL denial, scoped verification, soft deletion and deleted parent denial. Auth0, real file delivery, cleanup and hosted CI remain unverified. | 2026-12-28 |
| AUTH-04 · Phase 4H | Codex | [Verified cross-module ownership](#auth-04-phase-4h). AUTH-04 stays open pending staging. | Local working tree | All 185 routes passed on both local PostgreSQL targets. Verified 163 second-actor denials, role and permission revocation, rollback and concurrency. All seven earlier PostgreSQL suites, 323 Jest tests, 4 HTTP tests, TypeScript, Nest build, scoped lint and Prisma comparison passed. See the [report](AUTH_04_VERIFICATION_REPORT.md) for temporary grants and staging gates. | 2026-12-28 |
| ACCESS-01, ACCESS-02, ACCESS-03 and TEST-03 · Partial | Codex | Checked the seven-controller public allowlist, restricted provider workload and inbox routes, and shared HTTP validation and error handling. | Local working tree | Broader administration, dispatch, application-wide public exposure and hosted CI remain open. | 2026-12-28 |
| ACCESS-01 · Phases 1–7 | Codex | [Restricted public and financial operations](#access-01-financial-and-membership-routes). ACCESS-01 and AUTH-04 remain open pending staging. | Local working tree | Passed 1,546 project and 1,536 disposable PostgreSQL requests, 70 identity and membership tests, 13 billing tests, 338 Jest tests, 4 HTTP tests, TypeScript, scoped lint, Nest build and Prisma comparison. Verified rollback of 74 tables and the tier sequence. [Deployment impact and remaining evidence](ACCESS_01_VERIFICATION_REPORT.md). | 2026-12-28 |
| ACCESS-02 · Phases 1–9 | Codex | [Protected routing administration](#access-02-routing-administration). ACCESS-02 stays open pending staging. | Local working tree | Passed all 14 routing endpoints within 1,794 project and 1,796 disposable PostgreSQL requests, 355 unit tests and the Nest build. [Grant review, client changes and remaining evidence](ACCESS_02_VERIFICATION_REPORT.md). | 2026-12-28 |
| ACCESS-03 · Phases 1–9 and NEST-03 | Codex | [Protected notifications and template publication](#access-03-notification-and-template-access). NEST-03 closed locally. ACCESS-03 stays open for staging. | Local working tree | Verified 33 handlers within 2,171 project and 2,181 disposable PostgreSQL requests. Passed 373 unit tests, four HTTP tests, TypeScript, scoped lint, Nest build and Prisma comparison. [Remaining evidence and client changes](ACCESS_03_VERIFICATION_REPORT.md). | 2026-12-28 |
| ACCESS-04 · Phases 1–9 | Codex | [Enforced provider organization boundaries](#access-04-provider-organization-boundaries). ACCESS-04 stays open pending staging. PROV-01 remains open. | Local working tree | Passed all 46 routes within 2,360 project and 2,371 disposable PostgreSQL requests. Passed 383 Jest tests, 4 HTTP tests, TypeScript, scoped lint and the Nest build. [Deployment dependencies and verification limits](ACCESS_04_VERIFICATION_REPORT.md). | 2026-12-28 |
| DOC-01 · Phases 1–9 | Codex | [Scoped document deletion and restoration](#doc-01-document-lifecycle). DOC-01, DOC-02 and DOC-03 stay open. Permanent purge disabled. | Local working tree | All 15 routes passed within 2,466 project and 2,484 disposable PostgreSQL requests. Passed all four parent suites, 395 Jest tests, TypeScript, scoped lint and Nest build. [Rollout and remaining verification](DOC_01_VERIFICATION_REPORT.md). | 2026-12-28 |
| DOC-02 · Phases 1–9 | Codex | [Private document access and delivery](#doc-02-document-downloads). DOC-01, DOC-02 and DOC-03 remain open. Permanent purge disabled. | Local working tree | All 16 routes passed within 2,560 project and 2,581 disposable PostgreSQL requests. Four parent suites, 417 Jest tests, TypeScript, scoped lint and Nest build passed. [Verification and staging checklist](DOC_02_VERIFICATION_REPORT.md). | 2026-12-28 |
| DOC-03 · Phases 1–9 | Codex | [Preserved version and decision history](#doc-03-document-history). DOC-01, DOC-02 and DOC-03 stay open. Permanent purge disabled. | [bca8f6d](https://github.com/KhalidEssam/law-firm-platform/commit/bca8f6d8597d11aa72b18c1a06d60be6cc1e559e) | Passed 19/19 routes within 2,638 project and 2,662 disposable PostgreSQL requests, four parent suites, 428 Jest tests, TypeScript, Nest build, Prisma validation and scoped lint. [Evidence and remaining checks](DOC_03_VERIFICATION_REPORT.md). | 2026-12-28 |
| STORAGE-01 · Proposal | Codex | [AWS storage transition](AWS_STORAGE_TRANSITION.md) documented separately. Resume the baseline P0 review at FIN-01. | Documentation only | No migration, provisioning or provider changes. No findings closed. | 2026-12-28 |
| FIN-01 · Phases 1–9 | Codex | Paymob test adapter, EGP checkout, settlement and reconciliation. FIN-01 through FIN-05 remain open. Production settlement disabled. | Local working tree | [Verification report](FIN_01_VERIFICATION_REPORT.md). 443 Jest tests, 2,693 project and 2,722 disposable PostgreSQL requests. No live payments. | 2026-12-28 |
| FIN-02 · Phases 1–9 | Codex | Added membership purchases, single-use grants, renewal, quota allocation and retry handling. FIN-01 through FIN-05 stay open. Production settlement and automatic charging disabled. | Local working tree | [Verification report](FIN_02_VERIFICATION_REPORT.md). 455 Jest tests, 70 identity suite tests, 2,746 project and 2,776 disposable PostgreSQL requests. | 2026-12-29 |
| FIN-03 · Phases 1–9 | Codex | Added Paymob test refunds, EGP reservations, independent approval and processing, duplicate protection and entitlement reconciliation. FIN-01 through FIN-05 stay open. Production refunds, settlement and automatic charging disabled. | Local working tree | [Verification report](FIN_03_VERIFICATION_REPORT.md). 460 Jest tests, 15 billing tests, 2,789 local and 2,819 disposable PostgreSQL requests across 185 routes. | 2026-12-29 |
| FIN-04 · Phases 1–9 | Codex | Added consented Paymob test card verification, EGP settlement checks, recovery, protected history and default uniqueness. FIN-01 through FIN-05 and DATA-01 stay open. Production payments disabled. | Local working tree | [Verification report](FIN_04_VERIFICATION_REPORT.md). 472 Jest tests, 15 billing tests, 2,934 project and 2,968 disposable PostgreSQL requests across 185 routes. | 2026-12-29 |
| FIN-05 · Phases 1–9 | Codex | Added integer minor units, EGP defaults, discount reservations, test wallet entries and currency-specific reporting. Financial release remains on hold. | Local working tree | [Verification report](FIN_05_VERIFICATION_REPORT.md). 488 Jest tests, 15 billing tests, 2,940 project and 2,974 disposable PostgreSQL requests across 185 routes. | 2026-12-29 |
| NEST-02 · Phases 1–9 | Codex | Enforced runtime request contracts and verified all 406 application handlers. Staging verification remains open. | Local working tree | [Verification report](NEST_02_VERIFICATION_REPORT.md). 511 Jest tests passed. All 406 application handlers passed on both PostgreSQL runs. Project rollback verified across 74 tables. | 2026-12-29 |
| Auth0 · Phase 4 | Codex | Applied the approved development catalog, removed temporary access and preserved identity-only login. | [Phase 4 report](AUTH0_PHASE_4.md) | No missing mappings, conflicts or user/group assignments. 548 Jest tests passed. Local PostgreSQL covered 406/406 handlers and verified rollback across 74 tables. Anonymous redirect unchanged. | 2026-12-29 |
| Auth0 · Phase 5 | Codex | Added identity and timestamp Actions, strict JWT claim handling and onboarding compatibility. Saved two unbound drafts. | [Phase 5 report](AUTH0_PHASE_5.md) | Six hosted simulations, 21 Action tests, 562 Jest tests and 72 PostgreSQL identity tests passed. Verified 406/406 handlers and rollback across 74 tables. Signed tenant tokens and deployment pending. | 2026-12-29 |
| Auth0 · Phase 6 | Codex | Enforced issuer, client, principal, scope and local grant checks. Added transactional onboarding, migration rehearsal and an isolated PKCE verifier. | [Phase 6 report](AUTH0_PHASE_6.md) | 597 Jest, 74 identity, 21 Action and 4 E2E tests passed. All 406 handlers passed across 3,094 project and 3,143 disposable requests. Rollback verified across 74 tables. Local RS256 verification passed. Auth0-issued staging tokens remain pending. | 2026-12-29 |
| Auth0 · Phase 7A–7B | Codex | Published an isolated public staging Worker backed by the read-only Lightsail catalog. Preserved live login. | [Phase 7 report](AUTH0_PHASE_7.md) | 47 web tests, 4 local browser regressions, 28 local and 28 remote API checks passed. Three consecutive hosted English desktop and Arabic mobile runs passed. SSH closed. | 2026-12-29 |
| Auth0 · Phase 7C (open) | Codex | Confirmed tenant limit. Added isolated Action generation, stricter PKCE verification, refresh rotation, cleanup and post-revocation checks. | [Phase 7C evidence](AUTH0_PHASE_7.md#7c--isolated-token-verification) | 27 offline tests and 406/406 handlers across 3,170 disposable PostgreSQL requests passed. 28 hosted public API checks, bilingual preview isolation and the live redirect passed. No Auth0-issued staging token, subscription or live change. | 2026-12-30 |
| SESSION-01 (open) | Codex | Added opt-in code exchange, versioned sessions, replay detection, local identity revocation, bilingual web device controls and rollback rehearsal. | [Session verification](SESSION_01.md) | Seven session handlers passed with a local signed issuer. Both default-mode PostgreSQL runs passed 406/406 handlers. Verified rollback across 74 tables. 601 Jest, 74 identity, 28 Action, 11 browser and 49 web tests passed. Hosted verification pending. | 2026-12-30 |
| Auth0 · Phase 7D (open) | Codex | Integrated isolated NestJS session summaries, device controls, bilingual navigation and owner-only ticket reads. Corrected the admin tier fixture and isolated the quote acceptance regression. Live login and public staging remain unchanged. | [Phase 7D verification](AUTH0_PHASE_7.md#7d--application-sessions) | All nine isolated session routes passed local signed-issuer tests. Both default-mode PostgreSQL runs passed 406/406. Verified rollback across 74 tables. 609 Jest, 28 offline Action, 52 web and 115/115 Playwright tests passed. Hosted verification remains open. | 2026-12-30 |
| Auth0 · Phase 7E (open) | Codex | Implemented the private mTLS gateway, restricted session runtime, issuer relay and staging Worker transport locally. Live login unchanged. | [Verification and hosted gates](AUTH0_PHASE_7E.md) | Passed 9/9 session routes. Blocked all 406 default routes and metrics at private ingress. Default PostgreSQL passed 406/406. Verified 13 database denials, six privilege changes, outages and rollback. Passed 611 Jest, 28 Action and 54 web tests. The final full Playwright run passed 115/115 on Edge with two workers and zero retries after the sign-in helper adjustment. Hosted verification remains open. | 2026-12-30 |
| Auth0 · Phase 7F (open) | Codex | Connected the real Next.js session flow to Caddy, NestJS and disposable PostgreSQL using a local Worker adapter and signed test issuer. Fixed isolated form origins and rehearsal cleanup. Live login unchanged. | [Local evidence and hosted prerequisites](AUTH0_PHASE_7F.md) | The dedicated browser journey passed all nine session routes including ownership, grant changes, replay and outage recovery. Default PostgreSQL passed 406/406 in 3,170 requests. Passed 611 Jest, 28 Action, 54 web and three plan tests. Final Edge run passed 115/115 with zero retries. Hosted verification remains open. | 2026-12-30 |
