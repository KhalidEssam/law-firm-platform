# AUTH-04 verification report

**2026-12-28 · Phase 4H · Open pending staging verification**

The [ownership matrix](AUTH_04_OWNERSHIP_MATRIX.md) covers the 185 routes reviewed in Phases 4A–4G. Every route had a successful request in both PostgreSQL runs. The existing local database needed temporary grants for nine membership routes. See [catalog differences](#catalog-differences) before interpreting the positive results.

## Local evidence

| Run | Result | What it established |
|---|---|---|
| PostgreSQL 16.9 on `exoln_lex_local` | 1,228 HTTP requests, 185/185 routes | Tested the existing schema and recorded missing permissions before creating temporary fixtures. Rolled back a serializable transaction and compared all 74 Prisma tables and the tier ID sequence with their original state. |
| Disposable local PostgreSQL with migrations and the current seed catalog | 1,224 HTTP requests, 185/185 routes | Zero missing or extra role mappings. Used independent transactions for a forced audit failure and competing resolution and reassignment. The application database URL pointed at an unreachable loopback port. |
| Earlier PostgreSQL suites | All passed | 70 identity and membership tests, 13 billing tests, 79 consultation checks, 115 opinion checks, 171 litigation checks, 148 call checks and 213 support checks. |
| Application checks | Passed | 323 Jest tests across 19 suites, four root and health HTTP tests, production and test TypeScript, Nest build, scoped ESLint and Prisma schema comparison. |

The HTTP totals include denied requests, repeated workflows and connected routes. They count requests observed by the test application. The 185 figure counts distinct method and route templates in the seven-controller contract. Local-only grant denials and disposable-only transaction scenarios account for different request totals.

### Authentication and policy

- The [Nest harness](../test/support/authenticated-test-app.ts) signs short-lived RS256 tokens and publishes a temporary loopback JWKS. Requests go through the real JWT strategy, local identity lookup, guards, controller, application policy and PostgreSQL. Production and test apps share validation and exception handling. The harness disables scheduled jobs and substitutes external notification and file integrations.
- Each of the 181 private routes denied anonymous, suspended and role-revoked accounts. Each of the 141 routes with explicit permission metadata denied a signed-in actor with all eligible roles and no token permissions. Invalid signatures and expired tokens returned 401 on a representative private route. Pending, unlinked and revoked identities received 403 there.
- The [scenarios](../test/ownership.postgres.ts) repeated an accepted request under a different actor on 163 routes and checked the expected 403 or 404. Self-service and creation routes use actor-bound scenarios, including conflicting identifiers, filters, unrelated references and empty assignment queues. Four public GETs returned catalog data. This is route coverage with selected actor and state combinations.
- Reused the same bearer token while removing and restoring permission mappings and user roles on a representative staff read in **each** module. Checked suspension, identity revocation, legacy sessions, mixed roles and loss of access after reassignment.
- Followed membership, usage, payment, billing and dispute references. Checked consultation messages and documents, opinion release, quote and payment visibility, call links and minutes, ticket history, attachments and agent workload. Verified inbox isolation with a fixture based on the captured call notification recipient. Checked unauthorized report, SLA policy and routing workload requests.

### Denials, conflicts and rollback

The [fixture helper](../test/support/ownership-fixtures.ts) compares table counts and content digests. It also records the membership tier sequence state. The denial sweep and second-actor replays verify unchanged database fingerprints and captured integration activity. The local run uses savepoints for nested commands. The disposable run forces an audit insert failure and checks that the ticket, history and other persisted state remain unchanged. A resolution racing with reassignment committed one change, one history entry and one audit entry beyond the pre-race state.

After rollback the project database retained zero users, zero tiers, 16 roles, 76 permissions and 283 role mappings. The tier sequence remained uncalled at 1. Prisma reported no schema difference. No permanent data, grant or schema changes were applied.

## Catalog differences

The repository seed defines 85 permissions and 292 mappings. The project database lacks nine `system_admin` mappings and the corresponding permissions. There were no extra mappings.

| Missing grants | Effect in the project database |
|---|---|
| `complete:membership-payments` | One payment completion route denied |
| `create:tier-services`, `update:tier-services`, `delete:tier-services` | Three tier service routes denied |
| `create:service-usage`, `update:service-usage` | Two usage routes denied |
| `read:statistics` | Three membership reports denied |
| `update:memberships`, `create:membership-payments` | Two conditional staff overrides unavailable. Owner flows were exercised without adding these grants. |

The suite first verified denial of the nine affected routes even with the claimed permissions. It added only the first seven grants and mappings inside the rollback transaction to test successful behavior. A fresh disposable database used the seed definitions directly. Unexpected missing or extra mappings fail the check. Do not run a destructive reseed to repair an existing environment.

## Reproduce locally

With dependencies, Prisma client and PostgreSQL binaries installed, run from the repository root. Adjust `PG_BIN` to the installed PostgreSQL bin directory.

```powershell
$env:PG_BIN = 'C:\Program Files\PostgreSQL\16\bin'
npm run test:ownership:postgres
```

The default creates and removes an isolated cluster. The optional command below requires the empty project database on `127.0.0.1:5432/exoln_lex_local`, the public schema and permission to transactionally restart the tier sequence. It briefly holds a sequence lock. Run it with other writers stopped. It rejects nonempty user tables and other connection targets.

```powershell
npm run test:ownership:postgres -- --local-rollback
```

## Required before closing AUTH-04

- [ ] Record the staging revision, hosted CI result, reviewer and test date. Compare deployed routes against the matrix and reconcile all missing or excess grants using reviewed, additive changes. Confirm staff overrides, invoice issuance and `documents:verify` and `documents:delete` decisions.
- [ ] Use isolated staging accounts and real Auth0 tokens. Verify issuer, audience, roles, permissions, login and session timestamps, legacy identities and relinked accounts. Repeat revocation, suspension and assignment changes while keeping the original token.
- [ ] Run the seven workflows with separate customer, professional, support and staff accounts. Capture redacted request results, projections, aggregate counts and audit evidence. Include concurrent changes. Use staging test payment and notification destinations.
- [ ] Verify private file delivery, signed URL lifetime, loss of access after reassignment or deletion and recipient isolation with actual staging integrations. Confirm denied requests produce no business changes, dispatches or storage writes.
- [ ] Record evidence and resolve any discrepancies before checking off AUTH-04. Leave independent findings on financial correctness, routing administration, notifications, documents, scheduling and membership lifecycle open until separately verified.

Hosted CI, deployed Auth0 claims, external storage and delivery were outside these local runs. The no-extension resume path reproduced the independent MEM-01 issue. The successful resume scenario used an extension. The [audit checklist](AUDIT_FINDINGS_AND_FIXES.md#auth-04-phase-4h) tracks the remaining work.
