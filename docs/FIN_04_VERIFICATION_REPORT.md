# FIN-04 payment method verification

**Open after local implementation.** FIN-01 through FIN-05 and DATA-01 remain open. Production payment verification, checkout, settlement, refunds and automatic charging remain disabled. The test transport has no network connection to Paymob. Saving a card grants no authority to charge it.

## What changed

Previously a JSON flag could satisfy billing even though the verification endpoint was disabled. Restoring a deleted method could restore that flag. An expired card could appear usable through one path and fail through another. Concurrent writes had no database constraint protecting the default.

A new card now needs a customer-authorized checkout, a settled EGP payment, a signed token notice and matching evidence from the test vault. An unsuccessful attempt leaves the previous default alone. A previously valid card that loses eligibility cannot authorize a new wallet top-up.

| Phase | Implemented locally |
|---|---|
| 1. Inventory | [Aggregate SQL](../prisma/fin04-inventory.sql) counts historical flags, possible credentials, inactive or missing owners, invalid expiry and conflicting defaults. No records are exported. |
| 2. Persistence | [Migration](../prisma/migrations/20261230100000_fin04_methods/migration.sql) adds typed state, expiration, failure count, last use and revision, plus consent, verification, token, delivery and append-only event tables. It records historical default choices, clears them and marks old rows legacy. |
| 3. Data protection | Manual entry accepts only allowed display metadata. Card and account numbers are restricted to four digits. Nested credentials and verification flags are rejected. Responses mask details. Structured logs redact request bodies and token fields. The database retains an opaque provider ID, keyed fingerprint and masked suffix. |
| 4. Paymob test adapter | EGP checkout accepts explicit save-card consent. The webhook handles signed transaction and token messages separately. The synthetic vault models an independent lookup of customer, order, credential status, expiry and usage. |
| 5. Reconciliation | The [worker](../src/core/application/payment-method/card-verification.service.ts) binds owner, consent, intent, merchant, integration, test environment, order, transaction, settled amount, currency and token evidence. Either callback can arrive first. Durable jobs retry missing evidence. Unique event keys, token IDs and fingerprints prevent replay. |
| 6. Defaults | A partial unique index allows at most one nondeleted default per owner. A user lock, revision check and transaction protect selection, including rollback if the event write fails. Verification never chooses a default automatically. |
| 7. Lifecycle | Expiry is the UTC start of the month following the printed date. Editing credentials or removing a card withdraws local consent and revokes the association. Restoring a method or resetting failures cannot re-establish verification. Financial evidence is retained. |
| 8. Enforcement | The [shared policy](../src/core/application/payment-method/method-policy.ts) checks current evidence, owner status, activity, expiration, deletion and failure limits for billing and defaults. Filters use typed verification and last-use data. Membership activation still requires FIN-02 evidence. No saved-card debit or recurring billing route is enabled. |
| 9. Verification | Signed HTTP tests, synthetic historical migration, concurrent requests, forced transaction failure and local rollback are covered below. |

## Client and operator contract

1. Collect the customer's explicit choice before sending `POST /payments/intents`. Use a UUID v4 `Idempotency-Key`, the owned source and its UUID. Include `"cardConsent": "save_card"` only when selected. Saving requires the payment-method write grant. Reusing a key with a different consent choice returns 409. The server derives the amount and currency.
2. Card entry belongs in the provider checkout. The signed callback design follows Paymob's [card token flow](https://developers.paymob.com/paymob-docs/developers/pay-with-saved-cards/create-card-token) and [token HMAC field order](https://developers.paymob.com/paymob-docs/developers/webhook-callbacks-and-hmac/hmac/hmac-for-card-tokens). The adapter obtains expiry separately. The simulated customer mapping and vault lookup need confirmation in staging.
3. Poll `GET /payments/intents/:id` as the payer. Read `cardVerification.state` and `methodId` separately from settlement. A webhook acknowledgement only confirms receipt. A pending verification expires after 24 hours. The worker rechecks verified cards hourly. Proof older than 24 hours stops qualifying even during an outage. These are local policy choices pending review.
4. Select a verified default explicitly. Manual methods, wallets, bank transfers and unsupported types remain ineligible. A failed, revoked, expired or review case needs investigation or a fresh consented checkout. Do not promote historical flags or copy tokens across accounts.
5. A system operator can request a recheck via `POST /payment-methods/:id/verify` with an empty object. A verification code cannot promote a method. The system-only `mark-as-used` and `record-failed-attempt` actions take a numeric provider `eventId` as a string. The test vault must confirm the outcome. Three distinct failures disable the method and remove its default. Administrative counter recovery requires the current recovery grant.
6. Wallet top-ups require a current owned card and use EGP. A pending billing record does not represent a provider charge or authorize membership renewal.

## Local verification

| Check | Result |
|---|---|
| Jest | 472 passed in 30 suites |
| Disposable PostgreSQL billing | 15 passed |
| Project PostgreSQL rollback | 2,934 requests across 185 successful routes and 163 denial comparisons. Original fingerprints matched across 74 tables. |
| Disposable PostgreSQL 16 | 2,968 requests across 185 successful routes and 163 denial comparisons. Concurrent default selection, rejected owner change, immutable events and an injected failure during default switching passed. |
| Historical inventory | Zero payment methods in the project database. Two synthetic legacy defaults with verification flags were quarantined during the disposable migration rehearsal. |

The project database predates the financial migrations. Pending migrations and fixtures were applied inside a rolled-back transaction. No persistent project migration or provider operation was performed.

Run `npm test -- --runInBand`, `npm run test:billing:postgres` and `npm run test:ownership:postgres` with the PostgreSQL binaries available through `PG_BIN`. The latter two create disposable databases. The project rehearsal uses `NODE_ENV=test` and `npm run test:ownership:postgres -- --local-rollback` only with the guarded empty local database. Do not run fixtures against shared data.

## Remaining release gates

- [ ] Run the read-only inventory on an isolated populated snapshot. Review historical credentials under restricted access. Approve retention, redaction, customer notification, duplicate resolution and re-enrollment before migrating. The aggregate query cannot identify every possible historical credential format.
- [ ] Verify Paymob Egypt sandbox customer association, hosted consent, signed payloads, supported card types, token inquiry, provider-side revocation, outages, late or contradictory callbacks and refunds. Verify the vault and key-rotation plan before any real credentials are accepted.
- [ ] Test client migration, sole-default removal and withdrawal during pending checkout. The existing delete route requires changing the default first. Local revocation does not revoke a remote card. Review the time limits, usage failure policy, retry monitoring and operator escalation.
- [ ] Complete DATA-01 testing with populated records and FIN-05 currency precision work. Rehearse deployment, rollback and reconciliation. Require separate authorization before enabling production payments, refunds or automatic charging.
