# FIN-03 · Refund control and reconciliation

**Open pending staging and historical review.** All nine phases have a local implementation. FIN-01 through FIN-05 remain open. The normal Nest module registers a null refund gateway. Submission and processing require the test environment and an explicitly injected Paymob test adapter. Production refunds, settlement and automatic charging remain disabled. No live credentials, real payouts or Paymob sandbox account were used.

## Client contract

1. Send authenticated `POST /billing/refunds`. Include a new UUID v4 `requestKey` in the body for each deliberate request. Reuse it after a timeout with the same settlement, amount and reason. Either the membership payment ID or the FIN-01 ledger ID can identify the settlement. Send exactly one. Amounts are positive EGP values with at most two decimal places. Omit currency or send EGP. The following example uses an illustrative ID.

   ```json
   {
     "requestKey": "2b66de9a-7d3c-4200-9aa7-48bc363a0707",
     "paymentId": "membership-payment-id",
     "amount": 100.25,
     "reason": "Unused prepaid renewal"
   }
   ```

2. Independent staff with `approve:refunds` use `PATCH /billing/refunds/:id/approve` or `/reject`. A different operator with `process:refunds` submits an empty object to `PATCH /billing/refunds/:id/process`. Staff cannot supply a provider reference. The original transaction status shortcut remains gated.
3. Poll `GET /billing/refunds/:id`. Use `stage` for execution progress and `amountMinor` for exact piasters as a decimal string. Approval reserves funds. Processing enqueues the instruction. Only `confirmed` represents a verified refund. A reused key with changed terms or an unavailable balance returns a conflict.

| Stage | Meaning | Balance |
|---|---|---|
| legacy | Historical record without verified linkage | Investigate before processing related sources |
| requested | Waiting for review | No reservation |
| reserved, queued | Approved or waiting for the worker | Reserved |
| verifying, review | Submitted or uncertain | Retained until independent evidence |
| rejected, failed | Rejected by staff or definitive provider failure | Released |
| confirmed | Provider and original payment inquiry agree | Consumed once |

## Nine local phases

1. **Inventory and containment.** The [read-only inventory](../prisma/fin03-inventory.sql) checks historical references, source ownership, precision, review conflicts and totals by currency. The local project database had zero users and refunds. Existing rows retain their values with stage `legacy`. Open or processed legacy records linked to either source prevent new execution. Unlinked history requires separate manual reconciliation.
2. **Storage.** The [migration](../prisma/migrations/20261230090000_fin03_refunds/migration.sql) adds a settlement foreign key, exact integer amounts, unique request, provider and ledger keys, an append-only event history, transition checks and a partial unique index allowing one in-flight refund per settlement. Do not infer verified evidence from legacy status flags.
3. **Authorization.** The [command service](../src/core/application/billing/refunds/refund.service.ts) derives the payer from the authenticated actor, separates the payer, reviewer and processor, and rechecks active local staff grants before submission. Read-only billing queries retain their access policy.
4. **Balance.** Both source aliases share a locked settlement. Serializable approval reserves the requested amount after checking provider evidence, payer, source, currency and amount. Available piasters equal captured minus confirmed minus all outstanding reservations. A new reservation cannot spend a pending payout.
5. **Duplicate protection.** A payer-scoped key deduplicates requests. Expected-stage writes, a single in-flight instruction, scoped provider references, ledger links and unique signed provider events protect retries at separate stages.
6. **Paymob test execution.** The queued refund row is the durable work item. The [worker](../src/core/application/billing/refunds/refund.worker.ts) claims it before transport, outside any network transaction. A signed child callback can wake an inquiry. Independent parent and refund results must match the account, integration, transaction, currency, amount, instruction and cumulative total. A timeout or lost response never causes an automatic second submission.
7. **Financial reconciliation.** The confirmed refund, ledger credit, original payment status, affected service evidence, history and audit record commit together. Failure rolls them back. A failed local commit after provider acceptance retries inquiry only. Existing scalar totals are EGP-only. Statistics expose exact confirmed minor amounts and counts of unverified processed rows by currency. Legacy float projections still require FIN-05.
8. **Entitlements.** A partial refund preserves coverage and case workflow. A confirmed full refund revokes only the linked grant, preserves historical consumption and recalculates remaining coverage. A refunded future period can be purchased again at the same boundary. The purchase API exposes `refunded`. Full refunds reverse opinion payment evidence and run litigation through its verified full-refund workflow. Service requests retain work history and use the ledger for financial status. Unmatched partial refunds require reconciliation.
9. **Verification.** The billing integration suite exercises concurrent approval through both identifiers, stale permissions, issuer mismatch, replay, definitive failure, immutable history, and rollback after provider acceptance. The signed JWT suite exercises EGP service, litigation, opinion and membership payments. It includes a partial refund followed by the remaining balance, duplicated signed callbacks, an uncertain outcome and preservation of current spent quota after a prepaid renewal is refunded.

## Local checks

| Check | Local result |
|---|---|
| Jest | 460 tests passed across 29 suites |
| Disposable PostgreSQL billing suite | 15 tests passed |
| Disposable PostgreSQL cross-module suite | 2,819 requests, 185 successful routes, 163 denial comparisons |
| Project PostgreSQL rollback rehearsal | 2,789 requests, 185 successful routes, 163 denial comparisons, fingerprint verified across 74 tables |
| Historical inventory | Zero refunds and zero users in the local project database |

The project database predates the financial migrations. The harness applied them inside the rollback transaction and supplied the test permissions. No schema, test accounts or grants were left behind. The disposable database exercises concurrent requests and injected failures separately.

Run `npm run test:billing:postgres` and `npm run test:ownership:postgres` with PostgreSQL binaries available through `PG_BIN`. These use disposable clusters. The project database harness accepts only the empty local database and rehearses pending migrations in a transaction that is rolled back. Never point the fixture harness at staging or production.

## Remaining release gates

- [ ] Rehearse against an isolated populated snapshot. Match historical payment, ledger, provider and case records, including disconnected duplicates, chargebacks, disputes and manual refunds.
- [ ] Validate the Paymob Egypt sandbox for supported methods, original payment destination, parent and child inquiry, signature fields, partial amounts, fees, late callbacks, external refunds and provider reference uniqueness. The in-memory test transport does not establish the provider's live API contract.
- [ ] Approve the partial-refund benefit policy, consumed service handling, renewal gaps and case cancellation behavior. Check the client migration to required keys, new stages and currency-specific reporting.
- [ ] Exercise operator recovery for revoked permissions, stuck reservations, lost acknowledgements, crashes before transport, delayed inquiry and contradictory evidence. Hold funds until independently reconciled. Never clear a hold by resubmitting blindly.
- [ ] Complete reconciliation monitoring, alerts, historical migration, per-write failure injection and FIN-05 ledger precision work. Require separate review and authorization for any production provider, refund, settlement or charging activation.
