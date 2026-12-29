# FIN-05 financial precision and currency handling

**Open after local implementation.** FIN-01 through FIN-05, MEM-03, DATA-01 and RPT-01 remain open. Production payments, settlement, refunds, wallet posting and automatic charging stay disabled. The Paymob test adapter uses synthetic EGP evidence. No production provider has been connected.

## Problems reproduced

- Adding 0.10 and 0.20 produced 0.30000000000000004. The old display showed 0.30 while the gateway conversion rejected it.
- The usage invoice builder combined 100 EGP and 20 SAR and labeled the resulting invoice 120 SAR.
- After a 25 EGP partial refund on a 100 EGP payment, the transaction summary excluded the original debit and returned a positive 25 EGP movement.
- Membership coupon application returned a discount but saved zero. Checkout used the undiscounted tier price.

## Implementation by phase

| Phase | Local behavior |
|---|---|
| 1. Inventory | [Read-only inventory](../prisma/fin05-inventory.sql) groups non-null legacy amounts by field and currency and flags suspect precision and unattributed wallet balances. The guarded local database had five SAR service prices, zero user balances and no populated payment history. |
| 2. Domain | [Amount functions](../src/core/domain/payments/amount.ts) parse decimal inputs, calculate in bigint minor units, validate currencies, distribute a remainder deterministically and round calculated ratios half-up. EGP, SAR, USD and EUR use two decimal places. There is no FX conversion. |
| 3. Persistence | [Additive migration](../prisma/migrations/20261230110000_fin05_exact/migration.sql) adds exact columns, currency-specific wallets, wallet history, coupon snapshots and PostgreSQL write guards. Compatible legacy values are backfilled without changing their currency. Old float fields remain for compatibility. |
| 4. API | Financial DTOs validate the submitted value before implicit conversion. Use a decimal string such as `"10.05"` for a major-unit input. Existing numeric inputs remain compatible within range. Exact response amounts are base-10 strings such as `"1005"` in `amountMinor`. Do not round-trip these strings through a JavaScript number. |
| 5. Billing | Settlement, entitlement and refund checks use exact amounts. Ledger and payment writes retain checked legacy projections where required. Mixed usage invoices fail before any write. Group the usage by currency and submit a separate invoice for each group. The default for new business amounts is EGP. |
| 6. Membership and legal services | A percentage coupon records the original price, tier, currency and rounded discount. One purchase consumes the reservation. The invoice, payment and checkout share the discounted amount. Tier proration uses an integer ratio and rejects mixed currencies. Opinion and litigation quotes have exact columns. Existing decimal settlement evidence remains intact. |
| 7. Wallet and reporting | [Test wallet posting](../src/core/application/billing/wallet.service.ts) is internal and test-only. Each balance change requires a unique ledger entry. An owner lock, atomic update and nonnegative balance check prevent duplicate credit and overspend. The legacy user balance is read-only. Financial summaries separate currencies and preserve gross debits after refunds. |
| 8. Rehearsal | A disposable pre-migration fixture preserves a SAR 19.99 tier as 1,999 minor units and leaves an EGP 1.005 tier unresolved. [Reconciliation SQL](../prisma/fin05-reconcile.sql) identifies unresolved amounts, mismatched invoices, unmatched postings, refund discrepancies and wallet inconsistencies. |
| 9. Verification | Regression coverage includes arithmetic, invalid requests, mixed-currency totals, coupon use at renewal, partial and full refunds, concurrent wallet debits, replay, historical migration and rollback. |

## Client and finance decisions

- Reject excess precision on inputs. A JSON number may have lost precision before validation. Prefer decimal strings. During coexistence, the maximum accepted minor amount is 4,503,599,627,370,495 and the major-unit projection must round-trip exactly. Keep the full bigint representation for calculations and string serialization.
- Use integer basis points for percentage rates. For 10% of 10.05 EGP, round 100.5 piasters to a 101-piaster discount. Charge 904 piasters. Sum finalized lines. Provider comparisons and refunds must be exact. The proposed rounding rule and supported upper limits require business approval.
- A percentage reservation is tied to the tier and price at redemption. A price mismatch blocks purchase. Full-price waivers, fixed discounts and non-EGP discounts are unsupported. A failed or expired purchase does not automatically return a coupon. Review release, expiry and replacement policy before rollout.
- Read `byCurrency` in transaction summaries, total spent and unpaid invoice responses. Legacy scalar totals are null when currencies differ. A customer debit of 100 EGP and refund of 25 EGP produce `debitsMinor="10000"`, `refundsMinor="2500"` and `netMinor="-7500"`. Wallet top-ups count separately. Gross spending retains the original charge.
- Membership revenue uses verified settlements and confirmed refunds in their own posting periods and environment. It excludes unverified historical payments. Case statistics describe evidence for those modules. Reconcile them separately with the ledger before financial close.
- A pending wallet top-up never credits an account by itself. No public wallet posting endpoint was added. The synthetic wallet adapter is for invariants and concurrency tests only.

## Rollout and rollback

1. Use an isolated populated snapshot. Archive inventory totals and check all defaults, currencies, rate scales and old reference associations. Existing SAR prices remain SAR. Never infer currency for historical wallet balances.
2. Rehearse the migration and run the reconciliation SQL. Investigate every unresolved record. A successful numeric conversion alone cannot establish settlement or ownership. Compare gross, refunds and net against independent provider totals for every currency, period and environment.
3. Exercise old and new clients, mixed-currency reports, transaction retries and deployment locks. Confirm reconciliation for all prior payment and refund IDs. Assess migration duration before applying to large tables.
4. Keep payment operations disabled throughout the rollout. If verification fails, roll back the rehearsal transaction. After a committed migration, pause writers and retain evidence. Rehearse a compatible application rollback or restore a validated snapshot with post-snapshot ledger reconciliation before resuming. The old application assumes SAR defaults and writable user wallet balances.
5. Separately approve retirement of float fields, migration of pre-existing wallet balances, refund allocation in secondary reports, staging Paymob contracts and any production enablement. No legacy columns were dropped.

## Verification record

| Check | Local result |
|---|---|
| Project PostgreSQL rehearsal | 2,940 HTTP requests, 185 successful routes, 163 denial comparisons. Fingerprints matched across 74 tables after rollback. |
| Disposable PostgreSQL 16 | 2,974 HTTP requests, 185 successful routes, 163 denial comparisons. Includes the pre-migration precision fixture, concurrent wallet writes and immutable history checks. |
| Jest | 488 tests passed in 31 suites. |
| Identity | All 70 PostgreSQL tests passed, including simultaneous profile edits and a wallet debit. |
| Billing | All 15 PostgreSQL tests passed. |
| Legal modules | All 19 opinion and 16 litigation routes passed their dedicated PostgreSQL suites. |
| Discount identity | A focused PostgreSQL rerun verified that the redemption ID returned at reservation matches the row attached to the renewal. A 10 percent discount on EGP 450 left exactly 40,500 piasters on the purchase, invoice and payment. |
| Static checks | Prisma validation, TypeScript, Nest build, ESLint error checks and Git whitespace checks passed. Prisma reports an existing deprecated driverAdapters preview flag. |

Run `npm test -- --runInBand`, `npm run test:billing:postgres`, `npm run test:ownership:postgres`, `npm run test:auth:postgres`, `npm run test:opinion:postgres` and `npm run test:litigation:postgres` with PostgreSQL binaries available through `PG_BIN`. The ownership suite supports `--money-only` and `--entitlements-only` for focused reruns. Only use the guarded `--local-rollback` option against the empty local project database. The project rehearsal applied pending migrations inside the rollback transaction. No project data or schema changes persisted.
