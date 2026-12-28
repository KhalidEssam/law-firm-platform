# FIN-02 · Membership purchase and entitlement verification

**2026-12-29 · Local implementation · Open pending staging and historical review**

A customer can now start a first purchase without an active membership. In the test harness, FIN-01 settles the EGP invoice. FIN-02 then consumes that settlement once and grants coverage. The normal Nest application has no payment provider or membership delivery transport. Production settlement and automatic charging remain disabled. No real Paymob account was used.

## API and client flow

1. Send an authenticated `POST /membership-purchases` with a UUID v4 `Idempotency-Key`. Use a new key for each deliberate purchase. Repeat the original key after a network timeout. Only the authenticated user's account is eligible.
2. Supply just the tier and the intended operation. Supported operations are `activate`, `renew` and `reactivate`. The example uses an illustrative tier ID.

   ```json
   { "tierId": 12, "operation": "activate" }
   ```

3. A paid response includes the purchase ID, inactive or existing membership ID, invoice ID, payment ID, tier, billing cycle, currency, integer minor amount as a string and checkout expiry. For a test payment, send `sourceType: "membership"` and the returned payment ID as `sourceId` to [FIN-01 checkout](FIN_01_VERIFICATION_REPORT.md). Use a separate checkout idempotency key. The client cannot choose the owner, price, term length, grant source, settlement or final state.
4. Poll authenticated `GET /membership-purchases/:id`. The owner alone can see the purchase. A payment callback, redirect, or a successful checkout response is insufficient to enable benefits.

| Purchase state | Client behavior |
|---|---|
| pending | Await payment. An explicitly enabled free tier grants synchronously without a checkout. |
| confirmed | Payment settled. Wait for activation. Do not submit another payment. |
| applied | The grant and coverage dates are recorded. Read the membership and current quota. An early renewal starts when the previous period ends. |
| expired | The unpaid purchase closed. A new purchase needs a new key. |
| review | Contact support. The service blocks further purchases until reconciliation. |

The legacy membership creation, renewal, reactivation and tier-change handlers do not accept a price alone as proof, including a price of zero. Move clients to the purchase endpoints before rollout. The membership ID stays stable across renewals. Existing membership reads and quota routes retain their ownership controls.

## Nine implementation phases

1. **Inventory and containment.** The [read-only inventory](../prisma/fin02-inventory.sql) checks payment references, dates, overlapping usage periods and absent allocations. The local project database had zero tiers, memberships, invoices, payments and quota rows. No populated historical records were available. The migration labels pre-existing rows `legacy` without issuing grants, changing historical totals or interpreting an active flag as payment evidence.
2. **Persistence.** The [migration](../prisma/migrations/20261229100000_fin02_entitlements/migration.sql) adds purchase, entitlement, period, quota window, immutable event and delivery records. Unique constraints protect request keys, open purchases, invoice and payment references, grant source settlements and period allocations. Database triggers protect purchased commercial terms and append-only events. The delivery record tracks retries separately.
3. **Eligibility.** The [policy](../src/core/application/membership/entitlements/membership-entitlement.policy.ts) distinguishes free and paid sources. Free enrollment requires a zero-priced active tier deliberately created with `freeEnrollment: true` by an authorized tier administrator. A zero-priced legacy tier is ineligible by default. Trials and manual grants are reserved and disabled. No administrator can supply a settlement ID to activate a membership.
4. **Purchase and settlement.** The [purchase service](../src/core/application/membership/entitlements/membership-purchase.service.ts) freezes the EGP piaster amount, tier ID, tier name, cycle and included service IDs, codes and limits. The paid flow creates an inactive membership when needed, invoice and payment in one transaction. FIN-01 marks the linked purchase confirmed in its settlement transaction. Unrelated receipts cannot grant benefits. A 30-minute checkout validity period is a provisional local default.
5. **Atomic activation.** The [grant service](../src/core/application/membership/entitlements/membership-entitlement.service.ts) locks the membership and checks the revision, active owner, tier, invoice, payment, provider scope, currency, amount, settlement and prior consumption. The grant, coverage, quota windows, membership state, audit, event and delivery job commit together. A failed grant leaves the existing settlement intact for retry.
6. **Renewal and reactivation.** [UTC calendar calculations](../src/core/application/membership/entitlements/membership-period.ts) preserve the original billing day and clamp short months. Active coverage extends from the current end. Expired coverage and paid reactivation start at grant time. Cancellation ends current benefits. Future prepaid periods and unresolved purchases prevent automatic cancellation. Free coverage cannot stack through early renewal or immediate reactivation. Auto-renew defaults to false on new purchases. Changing the preference never submits a charge.
7. **Quota allocation.** The [quota checks](../src/core/application/membership/entitlements/membership-quota.ts) use inclusive start and exclusive end times, with one window per included service per billing month. A yearly tier with three services receives 36 windows. Absent services are excluded. Zero means no included units. An included service with no monthly or annual cap is unlimited. Finite annual caps use the coverage anniversary. Membership writes lock the row and guard counter updates. Early renewal leaves the current balance unchanged.
8. **Recovery.** The [worker](../src/core/application/membership/entitlements/membership-entitlement.worker.ts) checks expiry and queued grants every 30 seconds. Conditional claims, retry timestamps and an eight-attempt budget protect retries. It cancels abandoned unpaid invoices without unresolved attempts. Ambiguous captures and eligibility mismatches enter review. Reversal of current or prepaid coverage conservatively suspends the membership for review. A 15-minute check flags missing periods and allocation count mismatches without resetting consumption. Review does not issue a refund. Delivery uses stable event IDs and a local test dispatcher. No external notifications were sent.
9. **Regression verification.** See the [HTTP and PostgreSQL tests](../test/support/entitlements.ts), [calendar and eligibility tests](../src/core/application/membership/entitlements/membership-period.spec.ts) and [production boundary test](../src/core/application/membership/entitlements/membership-safety.spec.ts).

## Verification

| Check | Result |
|---|---|
| Jest | 455 passed in 29 suites, including the production provider boundary and calendar cases. |
| Project PostgreSQL | Full suite passed with 2,746 HTTP requests, including both new purchase endpoints. All 185 baseline ownership routes passed. Rollback verified across 74 existing tables. The pre-fixture catalog still showed 102 differences and 12 missing route permissions. No permanent grants were added. |
| Disposable PostgreSQL 16 | Full suite passed with 2,776 HTTP requests. Tested commercial history protection, duplicate purchase and worker races, last-unit contention, missing windows, failed allocation, failed audit, rollback and recovery. |
| Identity and membership PostgreSQL | 70 tests passed in the isolated authentication and ownership suite. |
| Build | TypeScript, Nest build, scoped ESLint and Prisma validation passed. Prisma retains its pre-existing driverAdapters deprecation warning. |

The tests exercised foreign ownership denial, blocked manual and trial sources, free enrollment, coverage end dates, paid reactivation, failed payments, mismatched currency, stale invoice amounts, changed catalog pricing, duplicate callbacks, reversal, and delivery retry.

The local rollback harness requires an empty project database and verifies pre-existing table contents and the membership tier sequence. Its FIN-01 enum workaround is documented in the [settlement report](FIN_01_VERIFICATION_REPORT.md). The isolated PostgreSQL cluster runs the actual migration chain. The broader ownership fixtures explicitly simulate proof for older command tests. FIN-02 runs with the real evidence policy and synthetic provider responses.

```powershell
node --require ts-node/register test/ownership.postgres.ts --local-rollback --entitlements-only
node --require ts-node/register test/ownership.postgres.ts --entitlements-only
node node_modules/jest/bin/jest.js --runInBand
```

For full coverage omit `--entitlements-only`. Disposable tests require local PostgreSQL binaries configured through `PG_BIN`.

## Rollout gates

- [ ] Apply and rehearse the migration in staging before starting the new workers. The project database verification rolled back the migration.
- [ ] Run the inventory on an approved populated snapshot. Match historical records to provider evidence, purchase terms, usage and coverage. Keep ambiguous historical rows under review. The legacy status may remain visible, but the entitlement-backed quota path refuses unverified balances. No automatic historical conversion is provided.
- [ ] Complete real Paymob sandbox verification, including delayed capture, reversal timing, merchant and payer identification, checkout expiry and lost callback recovery. Validate EGP prices and all legacy ledger conversions with FIN-05.
- [ ] Approve free renewal eligibility, cancellation behavior, UTC anniversary boundaries, trial rules, manual grants and pause or tier-change behavior. Managed pause, resume and tier changes remain blocked pending MEM-01 and MEM-02.
- [ ] Assign operators for review records, expired attempts, missing allocations and exhausted deliveries. Reconstruct missing usage from trusted evidence before restoration. Connect an idempotent notification transport in a separate rollout.
- [ ] Verify rollover, call-minute measurement and request-level usage idempotency across all modules under MEM-04 and MEM-05. FIN-03 refund handling and FIN-04 method verification remain separate. Production settlement and automatic charging require separate approval and implementation.
