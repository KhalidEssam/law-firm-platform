# FIN-01 · Payment settlement verification

**2026-12-28 · Local test implementation · Open · Production settlement disabled**

Paymob is the primary provider for the new checkout flow. Only EGP is eligible. The [adapter](../src/infrastructure/payments/paymob.gateway.ts) implements checkout mapping, callback verification and inquiry normalization. The [test transport](../test/support/test-paymob.ts) records synthetic orders and supplies independent inquiry results. No HTTP transport, Paymob credentials, payment links, real card data or external deliveries were used. Paymob staging remains unverified.

## Why this changed

The existing membership flow could create a pending payment after validating its invoice. A submitted reference, a local payment row or permission to manage an invoice cannot establish that the processor received money. ACCESS-01 therefore blocked the final write. The [legacy policy](../src/core/application/auth/financial-evidence.policy.ts) stays closed. FIN-01 adds a separate, test-only path from an owned obligation to verified evidence.

## Nine phases

1. **Inventory and containment.** Ran [read-only inventory](../prisma/fin01-inventory.sql) on `exoln_lex_local`. Zero membership payments, invoices, ledger rows, opinion settlements and litigation settlements. No duplicate references or discrepancies surfaced. There were no historical amounts to rehearse. Repeat against an approved populated snapshot before any migration of financial history. Never infer settlement from a historical status.
2. **Exact money.** EGP is available in Prisma, DTO validation, membership and billing mappings and quote validation. A checkout for EGP 10.01 stores 1,001 piasters as a positive bounded bigint. Reject fractional piasters, nonpositive values, overflow and unsafe legacy conversions. Existing currencies, defaults and stored totals retain their meaning. FIN-05 still covers legacy floats, reporting and rounding.
3. **Persistence and state.** The [migration](../prisma/migrations/20261228110000_fin01_payments/migration.sql) adds intents, attempts, authenticated provider events, settlements, reconciliation records and an outbox. Constraints cover per-user request keys, active obligations, scoped orders, event digests, provider transactions, settled obligations and outbox delivery keys. A settled receipt remains recorded when later evidence requires review.
4. **Provider isolation.** The [Nest module](../src/infrastructure/modules/payments.module.ts) binds the provider and dispatcher to null. Checkout and callbacks return 503 when disabled. Scheduled work exits before reading payment tables. Only the test harness supplies a Paymob adapter with a test account and synthetic transport. The adapter expects explicit test evidence. Database checks also restrict attempt, event and settlement environments to test. No environment switch enables production settlement.
5. **Webhook and independent inquiry.** A single exact POST path is exempt from JWT authentication. The raw JSON body is parsed for Paymob's ordered transaction fields. The adapter checks the SHA-512 HMAC in constant time and validates integration ID. A durable inbox stores identifiers and a digest, excluding the signature, raw payload and card details. A 202 means receipt only. The worker performs a separate lookup before taking a settlement lock. Authorization alone leaves funds unposted.
6. **Atomic posting.** The [settlement handler](../src/core/application/payments/settlement.ts) locks the attempt and rechecks the active account, source revision, obligation, merchant, environment, integration, order, attempt reference, transaction, exact amount and currency. It commits evidence, source changes, billing ledger, audit and outbox together at serializable isolation. Provider calls run outside the transaction. A conflicting or late capture requires reconciliation.
7. **Business workflows.** The [source checks](../src/core/application/payments/payment-source.ts) bind the authenticated user to the payment and invoice or to the subscriber's request. Membership marks the matched invoice and payment paid. Opinion and litigation create evidence for their existing guarded workflows. Litigation checks the accepted quote version and provider. An accepted service quote produces a receipt and ledger entry. No automatic fulfilment, membership activation, quota, wallet credit, refund or stored-method verification follows.
8. **Recovery.** The [worker](../src/core/application/payments/payment.worker.ts) claims batches of 25 with a conditional counter and retry timestamp. It retries missed notifications by order, checks settled transactions again, and sends outbox jobs using stable delivery keys. Provider inquiries and delivery each have an eight-attempt budget. Ambiguous creation timeouts go to review without repeating checkout. Unknown orders and exhausted deliveries remain inspectable in the inbox and outbox. Conflicting evidence suspends the use of case receipts. A reversal never posts a compensating entry automatically.
9. **Verification.** Ran the [HTTP and database suite](../test/support/payments.ts), [adapter tests](../src/infrastructure/payments/paymob.gateway.spec.ts) and existing cross-module regressions. See below.

## Test-only API

| Request | Contract |
|---|---|
| POST `/payments/intents` | Active owner JWT, UUID v4 `Idempotency-Key`, JSON with only `sourceType` and UUID `sourceId`. Accepted sources are `membership` (pending payment ID), `opinion`, `litigation` and `service` (request or case ID). The server calculates the amount and selects the provider. Only the initial checkout returns a transient client secret. A retry with the same key and source returns the intent summary. |
| GET `/payments/intents/:id` | Owner only. Returns a decimal string for integer `amountMinor`, currency, state and source identifiers. A settled intent includes the internal settlement reference. |
| POST `/payments/webhooks/paymob?hmac=…` | Paymob transaction callback with a valid signature. Invalid signatures are refused before persistence. Browser redirects and client-supplied transaction IDs cannot post payments. |

The existing membership payment creation endpoint defaults to Paymob when the provider is omitted. Send EGP explicitly when pricing the underlying invoice or quote. The test account cannot settle SAR, USD or EUR.

## Verification evidence

| Check | Observed result |
|---|---|
| Automated checks | 443 tests in 27 Jest suites passed, including the disabled Nest provider configuration. TypeScript, Nest build and Prisma validation passed. |
| Project PostgreSQL | 2,693 requests in the full harness. All 185 baseline ownership routes covered, plus the three FIN-01 routes. All 74 pre-existing table fingerprints and the tier sequence matched after rollback. The harness reports 102 pre-fixture catalog differences and 12 missing route permissions. Fixture grants were rolled back. |
| Disposable PostgreSQL 16 | Applied the migration chain as written. 2,722 requests, all four payment sources, concurrent idempotent creation, simultaneous workers and forced audit failure followed by recovery passed. |
| Negative cases | Invalid signature, unowned and suspended accounts, ambiguous checkout, fractional piasters, unauthorized fields, stale quote version, changed invoice, mismatched amount and currency, reused transaction, authorization, failed then late capture, missing inquiry, partial refund and missed void covered. |
| Recovery | Duplicate receipt, missed callback, provider inquiry exhaustion, failed outbox delivery and subsequent retry tested with local fixtures. |

The project harness requires an empty local database. PostgreSQL cannot use a newly added enum value within the same uncommitted transaction. The rollback harness temporarily reconstructs the currency enum and preserves column defaults. The disposable cluster tests the actual additive enum migration. No persistent schema changes were applied to the project database.

Run from the repository root with the project development dependencies installed. Omit `--payments-only` for the complete suites. The second command uses the PostgreSQL binaries configured in `PG_BIN`.

```powershell
node --require ts-node/register test/ownership.postgres.ts --local-rollback --payments-only
node --require ts-node/register test/ownership.postgres.ts --payments-only
node node_modules/jest/bin/jest.js --runInBand
```

## Before considering production

- [ ] Obtain an isolated Egyptian Paymob test account. Implement an authenticated, timeout-bounded transport and validate [intention creation](https://developers.paymob.com/paymob-docs/intention-apis/create-intention), [transaction HMAC](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-transaction-callback) and [transaction inquiry](https://developers.paymob.com/paymob-docs/payments-and-features/core-features/transaction-inquiry-and-reports) using actual sandbox responses. Confirm test-mode identification, merchant, integration, order reference, payer binding, refund semantics, capture flags and pending states. The fixture's normalized fields are assumptions until verified.
- [ ] Validate the hosted checkout, abandoned and expired sessions, interrupted creation, credential rotation, rate limits, delayed capture, reversals, settlement exports and redaction of query signatures in upstream logs. Confirm a recovery path for lost checkout secrets and orders with more than one transaction.
- [ ] Reconcile a populated snapshot by currency. Approve rounding, conversion, transaction reference uniqueness and payer identification. Resolve legacy discrepancies with an audit trail. Confirm follow-up cadence and assign operators to stale attempts, unknown orders, quarantined receipts and exhausted outbox jobs.
- [ ] Verify production authorization and grants separately. Require explicit code and schema review before registering any production provider or enabling settlement. Preserve FIN-02 entitlement checks, FIN-03 refund controls, FIN-04 payment-method restrictions and FIN-05 money migration work. All five findings remain open.
