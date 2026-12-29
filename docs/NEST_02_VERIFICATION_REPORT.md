# NEST-02 request contracts and verification

**Open pending staging verification** | 2026-12-29 | Baseline after FIN-05 at `2b1dd19`

The [original audit](NESTJS_FEATURE_AUDIT.md) and [381-handler inventory](NESTJS_HTTP_INVENTORY.md) remain historical records. The runtime application now has 406 handlers in 34 controllers. The separate Prometheus exporter is exercised in addition to those handlers.

## Implementation checklist

- [x] **1. Inventory and immediate risks.** Inspect registered handlers, reflected argument types and per-parameter pipes. Distinguish provider DTOs bound through an explicit expected type from inputs that lack a runtime contract. Remove unsafe boolean conversion and the fallback on destructive retention input.
- [x] **2. Shared validation.** Add [common decorators and pipes](../src/common/request-validation.ts) for optional fields, canonical decimal queries, booleans, identifier syntax, ISO dates, ordered periods, pagination and bounded JSON.
- [x] **3. SLA.** Repair create, update, list, calculation, status and breach inputs. Preserve the raw array on batch check, validate every entry, enforce time ordering and apply related policy time changes together. Clearing escalation time is an explicit nullable operation.
- [x] **4. Reports and analytics.** Bind four report generators and four metric commands to [runtime DTOs](../src/interface/http/reports.requests.ts). Validate formats, dimensions, intervals, date ranges, filters and ordering. Derive the operator from the authenticated principal. Validate retention again in the use case and record the result transactionally.
- [x] **5. Membership and users.** Validate JSON booleans, user filters, tier settings, nested quotas, pause dates, usage history, change history and expiring memberships. Verify that a rejected string flag cannot enable renewal. Correct a user-list failure when rehydrating emails with top-level domains longer than four characters.
- [x] **6. Documents and payment methods.** Replace 15 document query records and individually extracted fields with [explicit contracts](../src/interface/http/document.requests.ts). Preserve parent, authorization, grant, lifecycle and storage policies. Check multipart fields, unique bulk UUIDs, payment method display details, event IDs, sort allowlists and date ranges.
- [x] **7. Remaining modules.** Check path parameters, enum filters, numeric versions, nested objects, dates, intentionally empty inputs and authority boundaries. Keep existing permission and ownership checks, the Paymob signature over raw bytes, and FIN-05 exact amounts. Financial metadata and dispute evidence are bounded to 8 KiB, 100 entries and five levels of nesting. Existing financial policies continue to control reserved fields.
- [x] **8. Global enforcement.** Share the [request pipe](../src/common/request-pipe.ts) between production and integration tests. Reject unknown DTO values and fields. Disable implicit conversion and prevent Nest primitive conversion from running ahead of route pipes. Validation errors retain field paths and constraint names while suppressing values and unknown keys. Check representative request schemas in the generated OpenAPI document.
- [x] **9. Regression and rollout preparation.** Exercise the registered routes over HTTP using the real Nest application, signed test tokens and PostgreSQL. Keep the release gate open until staging evidence is recorded.

## Runtime inventory

| Bound input | Before NEST-02 | After NEST-02 |
|---|---|---|
| Whole bodies | 119 validated, eight erased types, seven classes without validators and one bare array | 141 validated DTO bindings and one array with an explicit batch pipe |
| Whole queries | 65 validated, 15 manually checked document records and two undecorated SLA queries | 97 validated DTO bindings |
| Individual fields | 15 body and 38 query bindings | No individual body fields. One signed webhook query field |
| Route arguments | 263 | 264 including a whole metric-name parameter DTO |

These are argument counts. Several handlers take more than one argument. The validated totals include 30 provider bindings that explicitly supply a runtime type. The additional bindings include a membership tier query and new whole-object contracts replacing individual fields.

## Client changes

| Input | Expected behavior |
|---|---|
| JSON flags | Send native `true` or `false`. Omit optional fields instead of sending unsupported nulls. |
| Query and multipart flags | Send the exact strings `true` or `false`. Repeated scalar parameters are invalid. |
| Pagination | Use decimal digits. Standard limit is 1 to 100, offset 0 to 100000 and page 1 to 10000. Individual contracts can be narrower. |
| Dates and sorting | Supply valid ISO dates in chronological order and select a supported column. |
| Reports | Omit `generatedBy`. The server sets it. Supply `providerId` on the provider dashboard. A missing ID returns 400 and a foreign provider remains hidden. |
| Batches | SLA accepts an array. Analytics accepts an object with `metrics`. Both accept 1 to 100 objects and reject the whole batch before a write if an item is invalid. Document bulk verification accepts 1 to 100 distinct document UUIDs. |
| Error handling | Expect HTTP 400 for invalid DTOs. For example, `metrics.1.value` identifies the second metric. Authorization guards still run first. |

### Analytics cleanup

Only a system administrator with `delete:analytics` may request cleanup. Use `DELETE /analytics/metrics/cleanup?olderThanDays=90&preview=true` to inspect the cutoff and matched count. Preview creates an audit record and deletes zero metrics. **Omitting preview or setting it to false executes deletion.** The cutoff is recalculated on each call. Only rows strictly older than the cutoff qualify. The audit records actor, mode, age, cutoff and counts. The implementation accepts 1 through 3650 whole days as provisional technical bounds. The organization must approve the operational retention policy before use.

## HTTP evidence

[Registration checks](../test/support/request-contracts.ts) compare Nest method and route metadata with the matched Express route and final response status. Every application route must have a 2xx result. A 401, 403, 404 or a request matched by a different controller cannot satisfy that check. The inventory also checks validation metadata for whole bodies and queries, including explicit provider types and the SLA batch pipe. Paymob's signed webhook HMAC is a separate scalar contract. The check covers every handler, without claiming exhaustive input combinations for every route.

| Controller group | Successful application handlers |
|---|---:|
| Root, health and metrics health | 5 |
| Roles and role administration | 10 |
| Users, identity challenges and login settings | 39 |
| Billing | 53 |
| Memberships and purchases | 43 |
| Payment methods and payments | 21 |
| Calls, consultations, opinions, litigation and tickets | 91 |
| Documents | 19 |
| Notifications, dispatch, preferences and templates | 33 |
| Provider profiles, users, services, schedules and specializations | 45 |
| Routing | 14 |
| Reports, analytics and dashboards | 18 |
| SLA | 15 |
| **Total** | **406** |

[Focused tests](../src/common/request-pipe.spec.ts) cover type conversion, dates, pagination, extra properties, nested shapes, metadata bounds and error redaction. [HTTP scenarios](../test/support/request-flows.ts) include SLA, batch atomicity, retention preview and execution, administration, OTP and identity flows. External identity verification, remote session revocation, role administration, messaging, storage and payment providers use local test doubles. Database persistence, permission gates and request validation run in the application.

## Verification record

| Check | Result |
|---|---|
| Jest | 511 tests passed in 32 suites, including 23 new request contract tests |
| Project PostgreSQL | 3,078 matched requests across all 406 application handlers plus the exporter. Rollback verified across 74 tables and sequence state. |
| Disposable PostgreSQL 16 | 3,112 matched requests across all 406 application handlers plus the exporter. Includes the disposable-only conflict and migration rehearsals. |
| Existing authorization matrix | 185 routes with successful responses and 163 denial comparisons on each full run |
| Static checks | TypeScript, Nest build, ESLint error checks and Git whitespace checks passed. |

The local project started with 102 known role-permission assignments missing relative to the seed catalog and zero extra assignments. Within the ownership matrix, 12 required permissions had no active role grant. These counts overlap. The harness verified denied access first, reconciled the expected grants for testing, and used synthetic claims for additional privileged scenarios. The disposable catalog had no missing or extra assignments. The project database still requires separate grant reconciliation. The test did not authorize or persist that change.

The rollback harness now handles Prisma's array and callback transaction forms, so the admin role listing runs against the same isolated connection. No production provider, real user account or live database was involved.

Run `npm test -- --runInBand` and `npm run test:ownership:postgres` with local PostgreSQL binaries available through `PG_BIN`. Append `-- --contracts-only` for the focused HTTP scenarios. Full coverage requires the complete ownership suite. The separate `-- --local-rollback` mode checks the empty loopback project database, applies pending migrations and grant fixtures inside a transaction, then checks table fingerprints and sequences after rollback. No schema migration is required for NEST-02.

## Staging gate

- [ ] Compare generated API schemas with deployed web, mobile, integration and operator clients. Replay valid requests and representative invalid inputs through production-equivalent body parsing, proxies, authentication, multipart limits and logging.
- [ ] Review retention bounds and preview results on realistic history. Verify audit access and rollback behavior using disposable metrics. Confirm the proposed batch, pagination, field length and metadata limits.
- [ ] Reconcile deployed grants, check route denials and verify real identity, callback, OTP, notification, storage and Paymob sandbox integrations. Preserve all existing financial and permanent purge restrictions.
- [ ] Record the build, environment, results and sign-off before closing NEST-02. TEST-03 and all earlier staging gates remain separate.
