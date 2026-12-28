# ACCESS-04 · Provider organization boundaries

**Open pending staging verification** · 2026-12-28 · PROV-01 remains open

## What changed

Previously, passing a route guard could leave the target firm unchecked. A public directory lookup could return internal account links or credentials. Profile creation accepted the owner in the body. A provider could submit verification fields that routing consumed. A case result lacked a case reference.

The [controllers](../src/interface/http/provider.controller.ts) and [specialization routes](../src/interface/http/specialization.controller.ts) now use strict inputs and the authenticated local actor. The [organization policy](../src/core/application/provider/provider-organization.policy.ts) checks authority at the actual parent. The [transaction](../src/infrastructure/persistence/provider/organization-transaction.ts) locks current grants and the relevant organization relationship, narrows the actor to roles carrying this permission, scopes changes and writes a redacted audit entry. An audit failure rolls the mutation back. Global catalog administration and independent platform reviews have distinct rules.

### HTTP contract

| Route family | Total | Public | Allowed operations |
|---|---:|---:|---|
| `/provider-profiles` | 7 | 2 | Public directory and detail. Active applicants create their own pending application and can correct or withdraw it. Approved owners need provider authority. Independent system or platform administrators review pending applications. |
| `/provider-users` | 5 | 0 | Owner or authorized account manager reads and manages the firm's team. Only the owner manages other account managers. No role transfer, self-management or owner removal. |
| `/provider-services` | 5 | 2 | Active offerings with an active service catalog entry. Owner or manager maintains offerings. |
| `/provider-schedules` | 5 | 2 | Available hours only. Owner or manager maintains one valid interval per weekday. |
| `/specializations` | 10 | 5 | Active catalog only. Admin or system admin maintains the catalog. Linked entries can be disabled. Edits and deletion require an unreferenced entry. |
| `/provider-specializations` | 13 | 7 | Visible expertise, filtered counts and verified rankings. Owner or manager declares expertise. Independent reviewers verify or revoke credentials. Only the system role can consume case evidence. |
| `/dashboard/provider/summary` | 1 | 0 | Active lawyer or account manager membership in the requested approved firm plus dashboard role and grant. Only that firm's assignment counters are counted. |
| **Total** | **46** | **18** | **28 protected.** The dashboard is also covered by ACCESS-01. |

The [signed HTTP suite](../test/support/provider-access.ts) discovers these routes from Nest metadata and requires success on every registered path. Anonymous callers and signed accounts without grants are denied on all 28 private routes. The application public allowlist now contains 35 routes overall.

### Client changes

- Omit `userId` at registration. Omit verification flags, immutable parent IDs on updates and the old `soft` query parameter. Both profile and team removal preserve records. A pending or rejected profile is absent from public results. Approval does not assign a global role, create a team membership or grant dashboard access.
- Profile directory responses contain only organization ID, names and descriptions. Internal IDs linking users to firms, license and tax details, contact records, review state, documents and timestamps are withheld. Team endpoints require authorization. All public provider queries require an approved, active, undeleted parent. Catalog, service and schedule visibility rules apply to detail and collection reads. See [projections](../src/infrastructure/persistence/provider/provider-directory.ts).
- Use `limit` from 1 to 100 and a nonnegative `offset` of at most six digits on paged routes. Default page size is 25. Do not send visibility overrides. Use the response wrappers and fields in the two controllers above. A hidden detail returns 404. A filtered collection can be empty.
- Add team members only from active accounts with an eligible local role. Lawyer entries require lawyer or provider, account managers require provider admin, assistants require provider manager, provider or lawyer. New entries start with request acceptance off. Only eligible lawyer entries may be enabled. Global roles remain independently provisioned. The membership pair is unique, including historical removals. Reinstatement requires separate review.
- Submit `serviceId` from the service catalog instead of the former free-form type. An optional price specifies fixed or hourly amount, or a minimum and maximum for ranges, with SAR, USD or EUR. Private pricing overrides are excluded from public listings. Hours use weekday 0–6 and 24-hour HH:mm, with start before end.
- Provider expertise accepts declared years. Public verified years and credential-based routing use only current, independently reviewed records. The verification endpoint takes name, issuingAuthority, certificateNumber, experienceYears and a future ISO expiryDate. Revoke an existing record by name before replacing it. A reviewer who owns or has a membership record in the firm cannot verify it. Credential identifiers and supporting data stay private.
- Send only `caseId` to `POST /provider-specializations/record-case-result`. A trusted upstream adjudication process must supply one `ProviderCaseOutcome` per case, pinning the historical organization through the expertise row, professional and outcome. The API cannot create evidence. No automated adjudication import exists in this patch. Missing evidence fails closed. The consumer checks case closure, timing and assignee, claims the evidence once, and recomputes totals atomically. Replays do not add a second result. Inconsistent historical totals require reconciliation.
- Assignment metrics must carry an active organization profile ID, type `counter` and value 1. Never substitute the assigned professional's user ID. Existing dashboard permissions still apply.

## Verification record

| Target | Result |
|---|---|
| Empty local project database `exoln_lex_local` | Final run passed 46/46 routes in 189 provider requests, 2,360 requests overall, 185 original ownership routes and 163 comparison denials. All 74 original table fingerprints and the membership tier sequence matched after rollback. |
| Disposable PostgreSQL 16 | Full migration chain and fresh seed passed. 46/46 routes in 190 provider requests, 2,371 overall. Concurrent submissions counted once. A forced audit constraint failure rolled back the schedule edit. This run preceded the final dual-role regression and grant refinements, which passed on the project database. |
| Application checks | 383 Jest tests and 4 HTTP smoke tests passed. TypeScript, Nest build and scoped ESLint error checks passed. The HTTP runner reported delayed shutdown and exited successfully. |
| Schema check | Prisma client generation succeeded. The standalone Prisma schema diff could not run under the sandbox. Automatic approval review could not complete because the workspace had exhausted its credits. Repeat the comparison before deployment. |

The tests use a local signing issuer and substitute external delivery services. They cover two firms, multiple memberships, an assistant relationship, account manager and lawyer boundaries, stale grants on an existing token, suspended and removed profiles, public field sets, filters and counts, disabled service catalog rows, expired or revoked credentials, historical claims, outcome mismatch and duplicate submission. The suite checks database fingerprints around denied operations.

Reproduce with `npm run test:ownership:postgres -- --local-rollback --provider-only` on the empty local project database. Omit `--provider-only` for the full suite. For the temporary cluster, set `PG_BIN` to the PostgreSQL binary directory and run `npm run test:ownership:postgres`. Concurrent tests require the disposable cluster.

## Deployment and staging gates

- [ ] Apply the [additive migration](../prisma/migrations/20261228070000_provider_access/migration.sql) before switching traffic. Generate the Prisma client and compare schema and migration history on a representative copy. The project rehearsal rolled back both added tables. Deploying code alone would break credential-dependent reads.
- [ ] Review the [permission catalog](../prisma/access-permissions.ts) against Auth0 and local grant inventory. The final project run found 93 missing mappings across the cumulative audit changes and zero extras. Reconciliation was temporary. Do not grant all differences automatically. Verify signed scopes, current local grants, multi-role revocation and the worker identity.
- [ ] Inventory historical credentials, memberships, owners, organization IDs in metrics and legacy performance totals. Verify credentials independently. Never promote legacy certification booleans, JSON records or self-reported experience into trusted routing evidence. Confirm the authoritative outcome producer and access controls for its import.
- [ ] Repeat all 46 routes on staging with real tokens, two firms, a multi-firm manager, separate reviewers and service credentials. Exercise membership revocation during an edit, suspended firms, credential expiry, duplicate outcomes, and redacted audit failures. Check the revised contracts with the web client.
- [ ] Attach hosted CI results, migration rehearsal and staging evidence before closing ACCESS-04. Keep PROV-01 open for unified manual and automatic eligibility, capacity, assignment history and notifications.
