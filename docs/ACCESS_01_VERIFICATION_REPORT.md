# ACCESS-01 financial access verification

**2026-12-28 · Local checks complete · ACCESS-01 and AUTH-04 open pending staging**

## Deployment impact

The [financial evidence policy](../src/core/application/auth/financial-evidence.policy.ts) blocks the following actions with 403 even for authorized operators. No gateway receipt or entitlement ledger currently supplies independent evidence.

- Create, renew, resume or reactivate a paid membership, or switch to a nonzero-price tier. The check on resume also applies to paid accounts paused before deployment. Review paused accounts before rollout. A zero-price tier passes this check but remains subject to ordinary tier rules. The tier creation DTO still requires a positive price.
- Complete a membership payment, post a paid invoice or transaction, post a transaction refund or process an approved refund. Approval, rejection, pending requests and ordinary bookkeeping retain their own checks.

A customer cannot verify an instrument by supplying a code or choosing it as the default. The system-only confirmation endpoint returns 503 for an existing instrument until a gateway verifier is implemented. There is no live customer verification workflow in this patch. Historical verification flags still require reconciliation under FIN-04. Review the effects on existing clients and payment integrations before deploying.

## What changed

| Phase | Enforcement and evidence |
|---|---|
| 1. Public endpoints | [Exact public templates](../src/auth/public-routes.ts) are checked by the global JWT guard. Unlisted public route metadata, conflicting role or permission metadata and missing or duplicate routes fail regression checks. [Runtime discovery](../test/support/ownership-assertions.ts) covers class and method decorators. |
| 2. Catalog | [Membership responses](../src/interface/http/membership.controller.ts) explicitly select customer-visible tier, quota and service fields. Disabled tiers, services and relationships are excluded. |
| 3. Payment methods | [Payment method operations](../src/interface/http/payment-method.controller.ts) bind self-service writes to the local account. Customers cannot clear blocks by activation or restoration. Default selection checks eligibility and updates in a transaction with an account lock and a stale-write check. API responses omit raw instrument details. Wallet top-ups check owner, active state, deletion, verified status and failure count. |
| 4. Financial authority | [Billing policy](../src/core/application/billing/policies/billing-access.policy.ts) and route metadata require operation-specific grants. Approval and processing can be assigned independently. A mandatory two-person rule has not been introduced. |
| 5. Reporting | [Report policy](../src/core/application/reports/report-access.policy.ts) scopes lists, detail, deletion, statistics and recent dashboard entries before aggregation. Generation records the authenticated actor. Financial and performance generation reject unsupported provider filters. The provider dashboard requires current membership in an active approved organization and counts only that provider's assignment metrics. |
| 6. Permission reconciliation | [Reconciliation](../prisma/reconcile-access.ts) defaults to a read-only comparison. Reviewed additions are transactional, preserve existing grants and refuse to reactivate disabled mappings. The tests also exercise an unauthorized addition and a repeat run. |
| 7. Regression and CI | The [signed JWT suite](../test/ownership.postgres.ts) runs in the [CI pipeline](../.github/workflows/ci.yml) with [extended access scenarios](../test/support/financial-access.ts). The application uses the closed evidence policy by default. Only test fixtures simulate acceptance to exercise downstream ownership behavior. |

## Public inventory

The 37 registered public Nest handlers include four operational probes, two identity callbacks, five login pages or assets, four membership catalog reads, eight provider directory reads, twelve specialization reads and two registration availability checks. The only public POSTs check registration availability. No public billing or payment-method writes are allowed. Directory field review remains under ACCESS-04. Registration enumeration, operational probe output, middleware and infrastructure outside Nest controllers require separate review.

## Grants and provisioning

The [proposed mappings](../prisma/access-permissions.ts) apply to fresh seed data and test fixtures. No existing account or Auth0 tenant was provisioned.

| Responsibility | New permission | Initial local seed role |
|---|---|---|
| Invoice and transaction settlement | `settle:invoices`, `settle:transactions` | `system_admin` |
| Transaction refund, refund review and execution | `refund:transactions`, `approve:refunds`, `process:refunds` | `system_admin` |
| Instrument recovery | `recover:payment-methods` | `system_admin` |
| Verification and usage or failure recording | `verify:payment-methods`, `record:payment-methods` | `system` |
| General report and analytics operations | Read, create and delete grants for reports and analytics | `system_admin` |
| Financial report access and generation | `read:financial-reports`, `create:financial-reports` in addition to general report read | `system_admin` |
| Dashboard | `read:dashboard` | `system_admin`, `provider`, `provider_admin` |

An eligible role alone is insufficient. The signed token and local database must both authorize the operation. Existing human staff receive no automatic grants. The service role is excluded from human recovery and settlement by default. Financial report generation records the local user ID. General report permissions alone do not expose financial results, file links or totals.

| Catalog | Roles | Permissions | Role mappings |
|---|---:|---:|---:|
| Existing local PostgreSQL | 16 | 76 | 283 |
| Current seed | 16 | 102 | 311 |
| Missing locally | 0 | 26 | 28 |

There were no additional mappings in the project database. Nine missing mappings predate this patch and 19 belong to ACCESS-01. The staging catalog has not been inspected.

### Read-only inventory and reviewed additions

Run `npm run access:reconcile` for a read-only inventory. Add `-- --check` to return a failing status on drift. An optional `--auth0=export.json` compares a normalized offline JSON array of role and permission pairs against the seed, for example `["system_admin/read:reports", "subscriber/call:recording:read"]`. Use the complete export for a meaningful comparison. Do not include credentials, user identifiers or tokens.

The optional `--apply=reviewed.json` accepts a separately reviewed subset of eligible missing mappings in the same format. This mode only targets the loopback project database. Review the dry run, explicitly approve any additions and repeat the inventory afterward. Do not use the full seed on existing data. No persistent apply was performed during verification.

## Local verification

- PostgreSQL 16.9 on `exoln_lex_local` handled 1,546 HTTP requests. The rollback transaction temporarily installed the missing mappings and verified the original contents of 74 tables and the tier sequence afterward.
- A migrated disposable PostgreSQL cluster handled 1,536 requests with no catalog drift. Independent transactions exercised the existing rollback and concurrent assignment checks.
- Both runs exercised the [185-route ownership matrix](AUTH_04_OWNERSHIP_MATRIX.md), 163 second-actor replays and 36 additional protected routes across payment methods, reports, analytics and dashboards. Of the additional routes, 35 returned a successful response for an authorized caller. The gateway confirmation route returned the expected 503. **These results do not certify real settlement.** The suite checks default denials before simulating evidence for positive financial workflows.
- The extended denial sweep covers anonymous, expired, invalidly signed, suspended, role-revoked and permissionless identities. Tests also check account separation, disabled catalog entries, denial without changes, report-type isolation, revoked financial access and provider dashboard isolation.
- The standalone PostgreSQL identity and membership suite passed 70 tests and the billing suite passed 13. All 338 Jest tests and four root and health HTTP tests passed. Production and test TypeScript, Nest build, scoped ESLint and Prisma schema comparison passed.

Reproduce with `npm run test:ownership:postgres` for an isolated cluster or `npm run test:ownership:postgres -- --local-rollback` for the empty loopback project database. The latter requires an idle database and transactional sequence restart privileges. See the [Phase 4H instructions](AUTH_04_VERIFICATION_REPORT.md#reproduce-locally) for prerequisites.

## Staging acceptance checklist

- [ ] Record the deployed revision, hosted CI result and approved public inventory. Verify actual gateway, middleware and proxy paths.
- [ ] Compare real Auth0 claims, roles, grant exports and database mappings. Review any proposed service or staff grants and separation of refund duties. Repeat with revoked, suspended and stale tokens.
- [ ] Exercise anonymous catalog reads, owner and unrelated accounts, staff operations and a second provider organization. Verify redaction and denial without persistent changes or external delivery.
- [ ] Confirm the blocked payment and paid-membership behavior with client owners. Keep FIN-01 through FIN-05 open for independent settlement, entitlements, refunds, instrument verification and precision. Keep RPT-01 open for financial accuracy.
- [ ] Complete the [AUTH-04 staging checks](AUTH_04_VERIFICATION_REPORT.md#required-before-closing-auth-04) and attach redacted evidence to the [audit log](AUDIT_FINDINGS_AND_FIXES.md#review-log). Close each finding only after its own acceptance review.
