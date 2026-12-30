# Auth0 Phase 7I · Authenticated customer workspaces

**Open.** Milestones 7I-A through 7I-E are local only. The hosted
preview remains anonymous and live login remains identity-only. No hosted Auth0
roles, scopes, clients, callbacks, Actions or deployment settings changed.

## 7I-A · Access matrix

A customer can read their own account overview without purchasing a plan.
A valid application session must resolve to an active human account with
the baseline `user` role in both signed and current local grants. Additional
customer roles are limited to `client` and `subscriber`. Neither is assigned
by this change. A business role or an unused quota alone confers no access.

| Principal or change | Dashboard and profile | Ticket summaries |
| --- | --- | --- |
| Active customer with `user` | Own records only | Own records with delegated and local `read:support-tickets` |
| Same customer with `client`, `subscriber` or both | Same | Same |
| `client` or `subscriber` without `user` | Deny | Deny |
| Staff, service identity or mixed customer and staff roles | Deny | Deny |
| Pending, suspended, deleted or revoked account or identity | Deny | Deny |
| Anonymous, onboarding-only, expired, rotated-out or revoked credential | Deny | Deny |
| Customer loses the support permission | Retain self-service | Deny |
| Customer loses the baseline role or gains a staff grant | Deny on next request | Deny on next request |

The matrix applies to the local workspace pilot. A valid session is required
for each request. The read-only pages add no separate MFA prompt. Existing
session rules for linked, social and privileged logins still apply. The
customer reads require no membership, payment, quota or broad `read:users`
permission. Profile edits and all new business operations remain disabled.

## Request flow

1. The Next.js server retrieves the application session from its host-only
   cookie. It checks the current capabilities before rendering either page.
   The optional `capabilities.customer` object contains `dashboard`, `profile`
   and `editProfile`. The last is always false. The existing portal, account,
   work and admin flags remain false.
2. The private gateway accepts only the two exact GET paths below in the
   workspace pilot. It rejects query strings, alternate paths and writes.
   Next.js ignores browser-supplied account selectors and sends no user ID.
   The public gateway and Worker expose neither private API path.
3. NestJS verifies the gateway caller, application credential and current
   grants. It independently enforces the [customer policy](../src/auth/sessions/customer-policy.ts).
   The [workspace service](../src/auth/sessions/customer-workspace.ts)
   rejects bodies and selectors and uses the authenticated principal.
4. The [database function](../deploy/staging/sessions/migrations/customer-read.sql)
   checks the session ID, account, credential digest, expiry, active identity,
   current roles and emergency stop in one query. A non-login reader has
   limited column grants. The session runtime receives execution rights
   without direct access to the new profile columns. The capability check
   returns no personal values.
5. The server validates strict response fields. Pages use private no-store
   responses, no private link prefetch and English or Arabic text. Access
   denial, expiry and upstream failures do not display stale personal data.

| Next.js page | Private NestJS GET | Returned fields |
| --- | --- | --- |
| `/session/dashboard` | `/customer/dashboard` | Full name, email and mobile verification flags, active session count |
| `/session/profile` | `/customer/profile` | Full name, city, profession and the two verification flags |

No email address, phone number, database ID, identity subject, raw role list,
case information, financial amount or storage metadata is included in either
customer response. Session controls stay at `/session`. Ticket summaries stay
at `/session/tickets`. The staff support queue is separate.

## 7I-B · Read-only membership and legal history

### Access decisions

The [session exchange](../src/auth/sessions/session-oidc.ts) requests four
additional read scopes only during ordinary sign-in in the local workspace.
Enrollment retains the original limited scope. An approved new customer
keeps the baseline `user` role until separate grants are reviewed. Neither
a plan nor a remaining allowance assigns a role. No tenant grants changed.

Each section requires 7I-A access. The service reads also require the role
and delegated permission below, intersected with current local grants.
[PostgreSQL](../deploy/staging/sessions/migrations/customer-services.sql)
checks the role and permission together for navigation and record access.
This matters when a customer has two roles. A subscriber may hold
`opinion:read`, but the opinion controller still requires the client grant.

| Next.js page under `/session` | Private GET under `/customer` | Additional requirements |
| --- | --- | --- |
| `/membership` | `/membership` | Own plan only |
| `/quotas` | `/quotas` | Own coverage and usage only |
| `/consultations` and `/consultations/[id]` | `/consultations` and `/consultations/:id` | subscriber with consultation:read |
| `/opinions` and `/opinions/[id]` | `/opinions` and `/opinions/:id` | client with opinion:read |
| `/cases` and `/cases/[id]` | `/cases` and `/cases/:id` | subscriber with case:read |
| `/calls` and `/calls/[id]` | `/calls` and `/calls/:id` | subscriber with call:read |

### What the customer sees

- The dashboard links to authorized English and Arabic views. On each
  request, the server checks capabilities, validates a strict response
  schema and uses the private no-store transport. The Worker blocks direct
  customer API requests. No legacy portal or staff workspace is enabled.
- The [benefits projection](../src/auth/sessions/customer-benefits.ts)
  reads the purchase snapshot, coverage and quota windows together. It
  distinguishes no plan, pending payment, pending activation, review,
  inactive coverage and verified coverage. A legacy record, missing grant,
  refunded period, duplicate coverage or contradictory allocation cannot
  produce a verified balance. The renewal field is a preference only.
- The five resource codes use FIN-02's UTC anniversary and monthly cap
  calculation. The UI distinguishes excluded, unavailable, exhausted,
  finite and unlimited benefits and measures calls in minutes. A window
  end is a boundary, without a promise of future renewal. MEM-04 and
  MEM-05 remain open for catalog reconciliation and atomic usage recording.
- History survives a membership lapse if current access is valid. Each
  query filters by authenticated owner and excludes soft-deleted records.
  Private lists accept only an optional `?page=1` through `?page=9999`
  and return up to ten records ordered by submission time and ID. Details
  require a canonical UUID v4. Missing and foreign records produce the
  same 404 for authorized readers.
- History includes the record ID, reference, request status and submission
  date. Details add scheduling or completion dates where available. Notes,
  attachments, descriptions, meeting URLs, recordings, payment references,
  provider data and storage metadata stay outside the projection.
- No booking, filing, cancellation, renewal, payment, refund, quota debit or
  document operation was enabled. FIN-01 through FIN-05, AUTH-04, CASE-02,
  CASE-03, CALL-01, CALL-02 and the outstanding membership findings stay open.

## 7I-C · Customer records and communications

The isolated workspace adds 14 GET handlers in seven pairs. Each Next.js
list has a corresponding `/[id]` page. Each private API list has a
corresponding `/:id` route. The billing overview at `/session/billing`
combines the four financial collections without another API endpoint.

| Next.js path | Private list | Additional visibility rule |
| --- | --- | --- |
| `/session/documents` | `/customer/documents` | Standalone uploader or authorized parent and permitted audience |
| `/session/billing/invoices` | `/customer/invoices` | Invoice belongs to the customer's membership |
| `/session/billing/transactions` | `/customer/transactions` | Own ledger entries with a matched refund for refund credits |
| `/session/billing/refunds` | `/customer/refunds` | Own source, intent, attempt, settlement and original charge. Processed refunds require the matching confirmed credit |
| `/session/billing/disputes` | `/customer/disputes` | Own dispute and exactly one current, owned matter |
| `/session/notifications` | `/customer/notifications` | Own recipient record. Independently authorize every related destination |
| `/session/tickets` | `/customer/tickets` | Own ticket and signed, current `read:support-tickets` grant on the user role |

### How the checks work

1. The [Nest workspace](../src/auth/sessions/customer-workspace.ts) applies the
   7I-A customer policy without requiring current membership. No new role,
   login scope or grant is issued. The existing session ticket summary
   endpoint remains available for the earlier pilot.
2. [Caddy](../deploy/staging/sessions/Caddyfile) accepts the exact private
   GET routes, canonical UUID v4 details and the same bounded list pages
   as 7I-B. Nest rejects selectors, duplicate page values and bodies.
   Missing and foreign records have a common 404. Denied sections return 403.
3. The [local migration](../deploy/staging/sessions/migrations/customer-records.sql)
   gives the non-login reader selected columns. Only the credential-bound
   records function and its readiness check gain runtime execution grants.
   The function rechecks the identity, session, emergency switch and
   current grants in the same snapshot as its owner-scoped queries.
4. Next.js validates section, page, ID and strict field schemas on the
   server. The English and Arabic dashboard exposes links and an unread
   count. Document names, amounts, complaints and message contents stay off
   the dashboard. Lists show up to ten records. Pages are private, use
   no-store and disable link prefetch.

### Data boundaries

- **Documents.** Only active private metadata is eligible. Exclude unknown
  review state, contradictory parents, general service uploads and stale
  audience fields. Consultations require current access. Opinions require
  an explicit workflow and allow evidence plus completed deliverables.
  Litigation permits evidence and delivered files. Tickets permit evidence
  and released files. No object keys, storage URLs, checksums, signed links,
  download grants, reviews or file bytes are returned.
- **Billing.** Exact minor amounts are serialized as strings and formatted
  with integer arithmetic. Group outstanding invoices, gross service and
  subscription charges and confirmed refunds separately by currency. Do
  not subtract credits twice. A missing amount makes its group unavailable.
  Mismatched refund sources and unsupported legacy refunds are withheld.
  No payment method, gateway metadata, evidence, staff note or payment
  operation is included.
- **Notifications.** The database authorizes the related record again
  before exposing a typed link. Unsupported and foreign targets have no
  link. The shared notification constraint has no support-ticket kind.
  The isolated operator-owned `customer_private.notice_release` table can
  supply reviewed English and Arabic plain text for an otherwise unlinked
  notice and an optional explicit ticket reference. Only a matching recipient
  can see that text on the detail page. Ticket links and text disappear
  together when support access or ticket ownership changes. The session
  runtime cannot publish copy. Only synthetic releases exist here.
  Other notices use local labels. Raw message bodies, arbitrary URLs and
  template controls are excluded. Viewing a notice never marks it read.
- **Support.** Details include the current subject and submitted complaint,
  dates and up to ten recent eligible attachment references. Agent IDs,
  revisions and unclassified message threads stay private. Message audience
  rules require a separate review before exposing replies.

No Phase 7I-C endpoint changes business records. Upload, download, deletion,
permanent purge, payment, settlement, automatic charging, dispute submission,
refund requests, preference changes, dispatch and ticket edits remain disabled
in the read-only workspace. Keep AUTH-04, ACCESS-01, ACCESS-03, DOC-01 through DOC-04,
STORAGE-01, FIN-01 through FIN-05, DATA-01 and SUP-01 open.

## 7I-D · Controlled changes and recovery

The default customer workspace remains read-only. Only the local simulator
selects `TARGET_CUSTOMER_MUTATIONS=local` alongside the 7I-C switches.
An absent flag disables writes. Both runtimes reject an inconsistent
deployment. The simulator uses a separate random `LOCAL_MUTATION_KEY`
in NestJS and an internal signing issuer. No hosted login was exercised.

### Seven business operations

| Method | Private path | Rule |
| --- | --- | --- |
| PATCH | `/customer/profile` | Own city and profession, or a separate confirmed full-name change. Require the current profile revision |
| PATCH | `/customer/notifications/:id/read` | Recipient only. Preserve the timestamp when already read |
| PATCH | `/customer/notifications/:id/unread` | Recipient only. Clear the read timestamp |
| POST | `/customer/notifications/read-all` | Only the current recipient's unread items in the transaction |
| POST | `/customer/tickets` | Signed and current user-role read and create grants. Owner comes from the session |
| PATCH | `/customer/tickets/:id` | Signed and current read and update grants, owner, open status and current version |
| POST | `/customer/tickets/:id/reopen` | Same grants and ownership, resolved or closed status, current version and fresh confirmation |

### Nine implementation decisions

1. **Capabilities.** Reuse the customer-only role policy and recalculate
   edit, notification, ticket creation and update access. Only the local
   simulator asks for the two additional ticket scopes during ordinary
   login and verification. Enrollment retains its original restriction.
2. **Contracts.** The [NestJS controller](../src/auth/sessions/customer-mutations.ts)
   accepts explicit fields, canonical UUID v4 identifiers and bounded
   strings. Profile and ticket responses include revision tokens only in
   the mutation pilot. A changed version returns 409. Customers cannot
   supply the acting identity, assignee, priority, lifecycle state or
   verification flags.
3. **Transport.** English and Arabic forms post to a same-origin Next.js
   handler. It checks the origin, fetch metadata, body size, duplicate
   fields and a form proof bound to the credential, operation, target,
   revision, stage and key. The server uses its private mTLS binding.
   Caddy checks exact methods, original paths, JSON and an 8 KB limit.
   The public preview has no private routes. The form limits ticket
   descriptions to 1,500 characters to leave room for encoded input.
4. **Reauthentication.** `POST /customer/changes/start` creates a five-minute
   draft for a name change or ticket reopening. The existing PKCE, nonce,
   state, issuer, audience, signature, fresh authentication time and MFA
   rules apply. `POST /customer/changes/verify` claims the callback once,
   checks the same subject and issuer, and authorizes only the pending
   operation. A callback cannot commit a business change. The customer
   reviews the draft and submits a separate confirmation using the
   original revision and key. `POST /customer/changes/cancel` discards it.
5. **Retries.** A UUID identifies one form submission. The private ledger
   stores a keyed fingerprint over the normalized command and target.
   Owner and key locks serialize concurrent attempts. A matching retry
   returns its authorized receipt for 24 hours. A different payload with
   the same key conflicts. Independent forms have independent keys.
   A deliberately repeated ticket submitted with a fresh key can create
   another ticket. The ledger does not compare complaints across keys.
6. **Database.** The [optional migration](../deploy/staging/sessions/migrations/customer-write.sql)
   creates a non-login writer with selected column privileges. The
   runtime gets execution only. Each action rechecks credentials, expiry,
   account and identity epochs, current roles, grants and ownership.
   The database commits the change, ticket history where applicable,
   redacted audit and result together. Original edited complaints stay
   in restricted ticket history. The writer limits new attempts to 30
   per account and action per minute in addition to session limits.
7. **Recovery.** `GET /customer/changes/:key` checks ownership and current
   access before returning a receipt. A signed-in customer can check a
   completed operation after reconnecting. Pending approvals require the
   original session. An expired or cancelled draft cannot execute.
   The operator can pause writes using `customer_write.control` while
   preserving the 26 existing customer views. The full emergency stop
   remains separate.
8. **Customer experience.** The UI disables a submitted button and shows
   progress, conflicts, unavailable results and confirmation screens.
   The dashboard can reopen the last receipt in the current tab when tab
   storage is available. Only its UUID is stored there. Temporary drafts
   are encrypted separately in PostgreSQL. A new challenge or the
   operator cleanup removes expired ciphertext. The disposable ledger
   retains replay markers beyond the receipt window. Define production
   retention and scheduled cleanup before any hosted rollout.
9. **Isolation.** The [SQL checks](../deploy/staging/sessions/mutations-test.sql)
   run inside a rolled-back transaction. The browser uses synthetic
   identities, signed tokens, the private gateway and real PostgreSQL.
   The separate read-only run probes all eleven mutation and recovery
   routes with the switch off.

Keep identity linking, email and mobile changes, ticket messaging, legal
service submissions, quota debits, file changes, permanent purge, settlement,
charging and refunds outside the 7I-D pilot. Review hosted operations,
retention and recovery independently before enabling them.

## 7I-E · Local legal service submissions

The disposable rehearsal enables `TARGET_CUSTOMER_SUBMISSIONS=local`
in addition to the 7I-D switches. The default is disabled. No Auth0 tenant,
live callback, public preview, service grant or production data changes.

| Private request | Additional signed and current local grant | Effect |
| --- | --- | --- |
| GET `/customer/submissions/eligibility` | Baseline customer | Six action decisions for the session owner. No write or reservation. |
| POST `/customer/consultations` | Subscriber with `consultation:create` | Confirm and consume one consultation. |
| POST `/customer/opinions` | Client with `opinion:create` | Save a draft at revision 1. |
| PATCH `/customer/opinions/:id` | Client with `opinion:update` | Replace an owned, unassigned draft at the supplied revision. |
| POST `/customer/opinions/:id/submit` | Client with `opinion:update` | Verify again, confirm that revision and consume one opinion. |
| POST `/customer/cases` | Subscriber with `case:create` | Verify again, confirm the reviewed fields and consume one litigation request. |
| POST `/customer/calls` | Subscriber with `call:create` | Confirm a callback request. Minutes remain unchanged until scheduling. |

1. **Isolation.** The local controller and private gateway require the
   submission switch. The application session credential cannot use the
   general business controllers in this mode. The public gateway remains
   anonymous. Run the migration only in the disposable simulator.
2. **Authority.** Each write also requires the corresponding 7I-B read
   permission, the customer-only role policy and current database grants.
   No automatic role assignment. Server-side contracts reject supplied
   owner, billing, workflow, provider, time and quota fields.
3. **Coverage.** The database checks active membership, matching applied
   purchase, unrevoked entitlement, period, immutable terms, active service
   and one current window. Missing, duplicated or mismatched evidence blocks
   use. Unlimited requires explicit null limits. Count consumed and reserved
   units against both monthly and anniversary-year limits.
4. **Concurrency.** Recheck under the owner, operation, membership and
   window locks. An exhausted allowance or stale revision returns 409.
   The same key and content replay the saved result without another debit.
   A different payload cannot reuse that key.
5. **Approval.** Drafting requires coverage but consumes nothing, even at
   zero remaining. The 7I-D five-minute challenge binds the session, owner,
   operation and draft revision or litigation content. A successful callback
   only authorizes a separate confirmation. Grant loss or draft edits prevent
   completion. No automatic retries after a timeout.
6. **Persistence.** The request, history, audit entry, applicable quota
   debit, zero-cost EGP usage, receipt and pending routing and notification
   rows share one transaction. One consumption per request. No delivery
   worker, payment, refund or automatic charging runs in this pilot.
7. **Calls.** A database trigger on pilot calls holds the scheduled minutes,
   replaces a hold on rescheduling and releases it on cancellation or a
   no-show before start. Completion rounds positive elapsed server time up
   to whole minutes once and releases the remainder. Overruns and changed
   coverage require reconciliation. The rehearsal emulates provider changes
   with SQL. It does not expose provider controls to the customer.
8. **Customer experience.** The separate web branch provides English and
   Arabic pages for choosing a service, four creation forms, editing an
   opinion and reviewing it before submission. Only owned draft details
   expose editable text. A lost response is recoverable by receipt.
9. **Verification and rollback.** Use the [transaction checks](../deploy/staging/sessions/submissions-test.sql)
   and the browser run below. Pause writes with the 7I-D control, then
   disable the feature on the web, private gateway and NestJS. Destroy
   the disposable project. Do not transplant its triggers into a shared
   database or run the fixture scripts against customer data.

## Repeat locally

Follow the [Phase 7H prerequisites](AUTH0_PHASE_7H.md#reproduce-the-integration).
Use a dedicated web checkout without environment files. If PostgreSQL
tools are outside PATH, set `$env:PG_BIN` to the local PostgreSQL 16 bin
directory before the two native database suites. From the backend root
run the following commands with Node 22, Edge, PostgreSQL 16 and Docker Desktop.

```powershell
Push-Location .tmp/phase7-web/web
$env:BROWSER_CHANNEL = 'msedge'
npm.cmd run build
npm.cmd test
npm.cmd run typecheck
npm.cmd run lint
npm.cmd run test:e2e -- --workers=3 --retries=0
Pop-Location
node node_modules/typescript/bin/tsc --noEmit --project tsconfig.eslint.json
npm.cmd test -- --runInBand
npm.cmd run test:auth:actions
npm.cmd run test:sessions:postgres
npm.cmd run test:ownership:postgres
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
node deploy/staging/sessions/rehearse.mjs --workspace .tmp/phase7-web/web
node deploy/staging/sessions/rehearse.mjs --mutations .tmp/phase7-web/web
node deploy/staging/sessions/rehearse.mjs --submissions .tmp/phase7-web/web
node deploy/staging/sessions/rehearse.mjs --submissions-only
node deploy/staging/sessions/rehearse.mjs --mutations-only
node deploy/staging/sessions/rehearse.mjs --records
node deploy/staging/sessions/rehearse.mjs
```

Use `--mutations-only` for the database and gateway checks without a browser.
The workspace runner creates a disposable `tf7ia-` project. The shorter
`node deploy/staging/sessions/rehearse.mjs --records` command runs the
gateway and database checks without opening the browser. Each workspace mode
selects `TARGET_CUSTOMER_MODE=read-only` and installs the customer projection
after the local 7H enrollment schema. The runner applies it twice and checks
for permission drift. Never apply the test fixture SQL to an existing database.
Run the commands sequentially because they share loopback port 18087.
Omit `--workspace` to verify that the original private pilot returns 404
for all customer paths. The session and onboarding controls retain their
own deployment switches. There is no automatic hosted activation.

## 7I-A local evidence · 2026-12-30

- [x] Backend and web type checks, changed backend lint, web lint and both
  builds passed. Regression runs passed 644 Jest, 28 Action and 57 web tests.
  The full Playwright suite passed 115 tests with zero retries.
- [x] The native PostgreSQL session suite passed. All 406 default handlers
  passed in 3,170 requests. Optional routes are counted separately.
- [x] The dedicated browser journey passed both customer reads, nine session
  operations and seven onboarding operations using a synthetic signed issuer.
  It covered a newly approved account, an MFA reviewer, two independent
  customers, a mixed-role denial and a 390-pixel Arabic viewport.
- [x] Database tests rejected mismatched account, credential and session
  combinations, consumed credentials and unintended privileges. A role
  change during a session blocked the next customer read. Removing ticket
  access preserved the dashboard and removed the ticket link.
- [x] The gateway rejected private API access from the public preview,
  selectors, wrong verbs and invalid credentials. The rehearsal also passed
  database restoration, certificate rotation, emergency revocation, log
  privacy, anonymous rollback and disposable resource cleanup.

## 7I-B local evidence · 2026-12-30

- [x] The NestJS image and Next.js build passed. Backend and web type
  checks, lint on changed backend TypeScript and web lint passed. All
  657 Jest, 28 Action and 59 web tests passed. Edge passed the 115-test
  Playwright suite with three workers and zero retries.
- [x] Native PostgreSQL 16 passed the session suite and all 406 default
  HTTP handlers in 3,170 requests. These counts exclude optional routes.
- [x] The isolated browser journey exercised all ten new private reads
  plus dashboard, profile, nine session and seven onboarding operations.
  It checked a synthetic plan, recorded usage, unlimited and excluded
  benefits, pagination, cross-account detail denial, a customer with
  history and no plan, and Arabic mobile layout. The total recorded
  usage remained unchanged.
- [x] The [disposable database fixtures](../deploy/staging/sessions/services-test.sql)
  exercised owner and credential mismatch, soft deletion, removal of
  signed grants and exclusion of revoked and refunded coverage. The
  session runtime could neither read recording URLs nor write usage.
  [Unit tests](../src/auth/sessions/customer-benefits.spec.ts) cover
  end-of-period expiry, annual caps, inactive plans, missing or duplicate
  allocations and unlimited versus exhausted balances.
- [x] Removing the client permission from a dual-role customer hid the
  opinion link and denied the page while the calls link stayed available.
  The separate workspace-disabled run returned 404 for customer routes.
  Both runs passed public rollback, log privacy and disposable resource
  cleanup. The workspace run also passed database restoration, certificate
  rotation and emergency revocation.
- [ ] Reconcile historical membership records. The local tests used
  synthetic identities and business data.

## 7I-C local evidence · 2026-12-30

- [x] The NestJS image and Next.js build passed, together with both
  type checks, lint on the changed backend TypeScript and web lint.
  All 673 Jest tests across 43 suites, 28 Action tests and 70 web tests
  passed. Edge passed 115 Playwright tests with three workers and zero retries.
- [x] Native PostgreSQL 16 passed the session suite and the 406 default
  handlers in 3,170 requests. The private workspace is tested separately.
- [x] The signed local browser journey exercised all seven list and seven
  detail routes through Next.js, the private gateway and NestJS against
  disposable PostgreSQL. A second customer could view their own lists
  and was denied each of the first customer's detail records. Checks
  included Arabic mobile layout, approved ticket copy, no read receipts
  and removal of affected links and attachments after grant revocation.
- [x] The [database fixtures](../deploy/staging/sessions/records-test.sql)
  checked owner and credential mismatch, document audiences, ticket
  deletion, notification links, unrelated refunds, verified credits,
  separate EGP and SAR totals and excess precision rejection. Direct
  runtime access to sensitive columns and notification updates failed
  as expected. The gateway rehearsal passed database restoration,
  certificate rotation, emergency revocation and public-only rollback.
- [x] A separate run with the workspace disabled returned 404 for all
  14 new private paths. Both runs passed log privacy and cleanup checks.
- [ ] Verify historical invoices and refunds with representative data in
  isolation. FIN-05 rejects new invoices with excess precision. The web
  regression covers unavailable totals for unresolved legacy amounts.

## 7I-D local evidence · 2026-12-30

- [x] Both builds, type checks, lint for changed backend TypeScript and
  web lint passed. The backend passed 695 Jest tests in 44 suites,
  28 Action tests and six offline readiness and operator checks. The
  frontend passed 73 unit tests. The full Edge Playwright suite passed
  all 115 tests with three workers and zero retries.
- [x] The native PostgreSQL 16 session and ownership suites passed.
  All 406 default HTTP handlers were exercised in 3,170 requests.
  Counts for the isolated customer routes are separate.
- [x] The signed local Edge journey used the seven business endpoints
  plus start, verify, cancel and receipt lookup. The two sensitive flows
  required confirmation after fresh sign-in. The browser rejected a
  different subject, an expired approval and changes to an approved name.
  It also checked cancellation, the Arabic mobile form and read access
  while the write switch was paused.
- [x] Two concurrent submissions shared a ticket key. The test dropped
  one successful response after commit. The owner recovered the result
  with a fresh login. The second account could not read another customer's
  receipt. The database tests covered stale versions, ticket ownership,
  permission removal during verification, rotated credentials and failed
  audit insertion. Failed audit persistence rolled back both the update
  and the receipt.
- [x] The browser run also passed restoration, certificate replacement,
  emergency revocation and gateway outage recovery. With writes disabled,
  all seven business and four recovery paths returned 404. Both runs
  passed log privacy, public preview rollback and disposable cleanup.

## 7I-E local evidence · 2026-12-30

- [x] Backend and web builds, type checks and lint passed for the changed
  TypeScript. The backend passed 709 Jest tests across 45 suites, 28 Action
  tests and six offline readiness checks. The web passed 74 unit tests
  and all 115 Edge Playwright tests with three workers and zero retries.
- [x] PostgreSQL 16 passed the session suite and 406 default HTTP handlers
  in 3,170 requests. The seven opt-in routes are counted separately.
- [x] Signed simulator sessions in Edge reached all seven routes through
  Next.js, mTLS, Caddy and NestJS. Two distinct operations raced for one
  consultation. One succeeded and the other returned 409. Exact replay
  succeeded, altered replay failed and the exhausted form was unavailable.
  The other customer without coverage had no form. The browser created,
  revised and submitted one opinion, opened a case after fresh login and
  recovered a lost call response through its receipt.
- [x] PostgreSQL rejected stale and foreign draft changes, missing permissions,
  inactive coverage, disabled catalog entries, overlapping windows and
  inconsistent terms. Prior usage exhausted an annual allowance despite
  monthly headroom. An injected outbox failure rolled back the request,
  usage and receipt. Extra runtime quota privileges failed readiness.
- [x] With 50 minutes available, a 30-minute reservation left 20. Increasing
  the hold to 51 was refused. A 16 minute 15 second call consumed 17 once,
  releasing 13. A second reservation changed from 30 to 32 and cancellation
  restored all 33 available minutes. No real provider call was made.
- [x] With 7I-D enabled and submissions disabled, the seven new method and
  path pairs returned 404. The independent preview remained anonymous.
- [x] After the browser journey the runner counted four intake records,
  six history entries, three zero-cost EGP usage rows and eight pending
  routing and notification entries. No encrypted challenge remained.
  Device rotation, database recovery, certificate replacement, emergency
  revocation, log privacy and public-only rollback passed. Docker removed
  the rehearsal containers, volumes and networks.
- [x] Regression checks wait for the competing browser tab to release
  its session rotation lock. The existing portal now disables legal
  form submission until its client handler is ready. The opinion test
  verifies the initial disabled state, submission and cancellation.

## Remaining milestones

- [ ] **7I-E hosted** Verify real delegated grants, fresh login, confirmation,
  receipts and concurrent requests with isolated identities. Reconcile
  legacy usage, outstanding reservations, expired windows, refunds and
  provider scheduling before any shared rollout. Review routing and
  notification delivery, approval retention and operational recovery.
  Keep Phase 7I and the related membership and call findings open.

- [ ] Confirm real customer role and scope assignments in isolated hosted
  staging. Review grant provisioning separately before enabling requests.
- [ ] **7I-C hosted** Verify private records against real isolated customer
  identities and representative historical data. Review the publication
  process for approved notices and the support message audience policy.
- [ ] **7I-D hosted** Verify real step-up, session expiry and receipt recovery
  in isolated staging. Review draft cleanup, replay marker retention, key
  rotation, grant revocation and parity with the existing support lifecycle.
- [ ] Verify real signed identities, private Worker binding, gateway,
  database isolation, account recovery and rollback on isolated hosted
  staging. Keep [7H](AUTH0_PHASE_7H.md) and Phase 7I open pending that evidence.
