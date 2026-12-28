# AUTH-04 ownership matrix

**Phase 4H · Local verification complete · Staging pending**

The [ACCESS-01 report](ACCESS_01_VERIFICATION_REPORT.md) describes the new settlement and refund permissions, closed financial operations and simulated evidence used by ownership tests.

The [executable contract](../test/support/authorization-matrix.ts) is the source of truth for these seven controllers. The [test harness](../test/support/ownership-assertions.ts) compares the contract with registered Nest handlers, including roles, permissions, public metadata and local grant enforcement. It records the actual matched HTTP template. A request handled by a different route cannot fill a gap in coverage.

| Module | Routes | Public | Explicit permission guard | Second actor replay |
|---|---:|---:|---:|---:|
| Memberships | 41 | 4 | 18 | 35 |
| Billing | 53 | 0 | 36 | 49 |
| Consultations | 15 | 0 | 15 | 11 |
| Legal opinions | 19 | 0 | 19 | 16 |
| Litigation | 16 | 0 | 15 | 13 |
| Calls | 18 | 0 | 16 | 17 |
| Support tickets | 23 | 0 | 22 | 22 |
| **Total** | **185** | **4** | **141** | **163** |

## Reading the contract

- Private routes require an active local identity. Effective grants are the intersection of signed claims and current local assignments. Any listed role can satisfy the role guard. Each listed permission must also be present. A blank permission column leaves the ownership or conditional grant decision to the application policy.
- Anonymous requests to private routes return 401. Suspended accounts, accounts with no active matching roles and callers missing a required grant receive 403. A valid request from an unrelated actor receives 404 for a scoped identifier or 403 for a staff-only operation. Self-service collections apply the current actor before pagination and aggregation.
- A denied request must leave business records, histories, audit entries, storage and notification activity unchanged. The automatic replay covers 163 staff or identifier-based routes. The remaining 18 private routes use self-service, creation or collection scenarios. The four catalog reads are the entire public allowlist **within these seven controllers**.
- Access follows the saved parent and current assignment. The caller cannot confer access by naming another user, sending a staff field, changing a query filter or knowing a related record ID. Check state, audience and version again when committing a transition.

## Relationship key

| Rule | Policy after route guards |
|---|---|
| `public` | Catalog only |
| `own` | Act as the authenticated account, including referenced parents |
| `staff` | Listed staff or service role with the operation grant |
| `ownRead` | Owner or membership staff with read:memberships |
| `ownManage` | Owner or system admin with update:memberships |
| `ownPay` | Owner or system admin with create:membership-payments |
| `billingRead` | Owner or billing staff with `read:<resource>` |
| `evidence` | Owner or billing staff with update:disputes |
| `participant` | Owner, current eligible assignee or authorized staff |
| `assigned` | Current eligible assignee only |
| `work` | Current eligible assignee or authorized staff |
| `customerStaff` | Owner or authorized staff |
| `workerStaff` | Eligible worker acting as self or authorized staff |
| `cancelCase` | Owner with case:update or staff with case:manage |
| `cancelCall` | Owner with call:update or staff with call:manage |
| `reschedule` | Owner with call:update or current assignee or staff with call:schedule |
| `reopen` | Owner with update:support-tickets or supervisor with manage:support-tickets |

## Projections and effects

| Area | Boundary checked in the regression scenarios |
|---|---|
| Memberships | Distinct self views, owner-bound quota and usage, restricted tier, payment and reporting changes. |
| Billing | Member and service references, payment method ownership, invoice numbers, scoped totals and recorded refund and dispute reviewers. |
| Consultations | Personal and assigned queues, messages, documents, dispute ownership and loss of access after reassignment. |
| Legal opinions | Client lists, assigned work and visibility of documents before and after release. |
| Litigation | Quote acceptance, excluded payment references and revenue after refund. |
| Calls | Provider availability, subscriber minutes, restricted meeting links and notification recipient. |
| Support | Number lookup, attachment audiences, workload, redacted lists and paired history and audit entries. |

## Route inventory

This snapshot records the reviewed role and permission metadata. The conditional rules above apply in addition. See the [verification report](AUTH_04_VERIFICATION_REPORT.md) for test data, permission drift and release gates.

### /memberships

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /memberships` | own | user, partner, platform, system admin | — |
| `GET /memberships/me` | own | user, partner, platform, system admin | — |
| `GET /memberships/user/:userId` | staff | system admin, platform | read:memberships |
| `DELETE /memberships/:id` | ownManage | user, system admin | — |
| `POST /memberships/:id/renew` | ownManage | user, system admin | — |
| `PATCH /memberships/:id/auto-renew` | ownManage | user, system admin | — |
| `GET /memberships/tiers` | public | — | — |
| `GET /memberships/tiers/:id` | public | — | — |
| `GET /memberships/:id` | staff | system admin, platform | read:memberships |
| `POST /memberships/tiers` | staff | system admin | create:tiers |
| `PUT /memberships/tiers/:id` | staff | system admin | update:tiers |
| `DELETE /memberships/tiers/:id` | staff | system admin | delete:tiers |
| `POST /memberships/:id/coupons/apply` | ownManage | user, system admin | — |
| `GET /memberships/:id/quota/:resource` | ownRead | user, partner, platform, system admin | — |
| `PUT /memberships/:id/quota/:resource/consume` | staff | platform, system admin | update:quotas |
| `POST /memberships/:id/payments` | ownPay | user, system admin | — |
| `POST /memberships/payments/:paymentId/complete` | staff | platform, system admin | complete:membership-payments |
| `POST /memberships/tiers/:tierId/services` | staff | system admin | create:tier-services |
| `GET /memberships/tiers/:tierId/services` | public | — | — |
| `PUT /memberships/tier-services/:id` | staff | system admin | update:tier-services |
| `DELETE /memberships/tier-services/:id` | staff | system admin | delete:tier-services |
| `GET /memberships/tiers/:tierId/services/:serviceId/quota` | public | — | — |
| `POST /memberships/:id/service-usage` | staff | platform, system admin | create:service-usage |
| `GET /memberships/:id/service-usage` | ownRead | user, system admin | — |
| `GET /memberships/:id/service-usage/summary` | ownRead | user, system admin | — |
| `GET /memberships/:id/service-usage/:serviceId/remaining` | ownRead | user, platform, system admin | — |
| `GET /memberships/:id/service-usage/unbilled` | staff | platform, system admin | read:memberships |
| `PATCH /memberships/service-usage/:usageId/bill` | staff | platform, system admin | update:service-usage |
| `POST /memberships/:id/change-tier` | ownManage | user, system admin | — |
| `POST /memberships/:id/upgrade` | ownManage | user, system admin | — |
| `POST /memberships/:id/downgrade` | ownManage | user, system admin | — |
| `GET /memberships/:id/change-history` | ownRead | user, system admin | — |
| `POST /memberships/:id/pause` | ownManage | user, system admin | — |
| `POST /memberships/:id/resume` | ownManage | user, system admin | — |
| `POST /memberships/:id/reactivate` | ownManage | user, system admin | — |
| `GET /memberships/:id/status` | ownRead | user, system admin | — |
| `GET /memberships/admin/list` | staff | system admin, platform | read:memberships |
| `GET /memberships/admin/statistics` | staff | system admin, platform | read:statistics |
| `GET /memberships/admin/tier-distribution` | staff | system admin, platform | read:statistics |
| `GET /memberships/admin/tier-change-stats` | staff | system admin, platform | read:statistics |
| `GET /memberships/admin/expiring` | staff | system admin, platform | read:memberships |

### /billing

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /billing/invoices` | staff | system admin, platform | create:invoices |
| `GET /billing/invoices` | staff | system admin, platform | read:invoices |
| `GET /billing/invoices/overdue` | staff | system admin, platform | read:invoices |
| `GET /billing/invoices/due-soon` | staff | system admin, platform | read:invoices |
| `GET /billing/invoices/number/:invoiceNumber` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/invoices/membership/:membershipId` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/invoices/membership/:membershipId/unpaid` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/invoices/:id` | billingRead | user, partner, platform, system admin | — |
| `PATCH /billing/invoices/:id/paid` | staff | system admin, platform | settle:invoices |
| `PATCH /billing/invoices/:id/overdue` | staff | system admin, platform | update:invoices |
| `DELETE /billing/invoices/:id` | staff | system admin | delete:invoices |
| `POST /billing/transactions/subscription` | staff | system admin, platform | create:transactions |
| `POST /billing/transactions/wallet-topup` | own | user, partner, platform, system admin | — |
| `POST /billing/transactions/service-payment` | own | user, partner, platform, system admin | — |
| `GET /billing/transactions` | staff | system admin, platform | read:transactions |
| `GET /billing/transactions/pending` | staff | system admin, platform | read:transactions |
| `GET /billing/transactions/failed` | staff | system admin, platform | read:transactions |
| `GET /billing/transactions/reference/:reference` | staff | system admin, platform | read:transactions |
| `GET /billing/transactions/user/:userId` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/transactions/user/:userId/summary` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/transactions/user/:userId/total-spent` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/transactions/:id` | billingRead | user, partner, platform, system admin | — |
| `PATCH /billing/transactions/:id/paid` | staff | system admin, platform | settle:transactions |
| `PATCH /billing/transactions/:id/failed` | staff | system admin, platform | update:transactions |
| `PATCH /billing/transactions/:id/refunded` | staff | system admin, platform | refund:transactions |
| `POST /billing/refunds` | own | user, partner, platform, system admin | — |
| `GET /billing/refunds` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/pending` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/approved` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/statistics` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/total-refunded` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/pending-amount` | staff | system admin, platform | read:refunds |
| `GET /billing/refunds/user/:userId` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/refunds/:id` | billingRead | user, partner, platform, system admin | — |
| `PATCH /billing/refunds/:id/approve` | staff | system admin, platform | approve:refunds |
| `PATCH /billing/refunds/:id/reject` | staff | system admin, platform | approve:refunds |
| `PATCH /billing/refunds/:id/process` | staff | system admin, platform | process:refunds |
| `POST /billing/disputes` | own | user, partner, platform, system admin | — |
| `GET /billing/disputes` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/open` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/active` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/escalated` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/high-priority` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/requiring-attention` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/statistics` | staff | system admin, platform | read:disputes |
| `GET /billing/disputes/user/:userId` | billingRead | user, partner, platform, system admin | — |
| `GET /billing/disputes/:id` | billingRead | user, partner, platform, system admin | — |
| `PATCH /billing/disputes/:id/review` | staff | system admin, platform | update:disputes |
| `PATCH /billing/disputes/:id/escalate` | staff | system admin, platform | update:disputes |
| `PATCH /billing/disputes/:id/resolve` | staff | system admin, platform | update:disputes |
| `PATCH /billing/disputes/:id/close` | staff | system admin, platform | update:disputes |
| `PATCH /billing/disputes/:id/priority` | staff | system admin, platform | update:disputes |
| `PATCH /billing/disputes/:id/evidence` | evidence | user, partner, platform, system admin | — |

### /consultation-requests

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /consultation-requests` | own | subscriber | consultation:create |
| `GET /consultation-requests` | participant | subscriber, provider, admin | consultation:read |
| `GET /consultation-requests/my/consultations` | own | subscriber | consultation:read |
| `GET /consultation-requests/assigned/me` | assigned | provider | consultation:read |
| `GET /consultation-requests/statistics/overview` | staff | admin, analytics | consultation:view-statistics |
| `POST /consultation-requests/sla/update` | staff | admin, system | consultation:update-sla |
| `GET /consultation-requests/:id` | participant | subscriber, provider, admin | consultation:read |
| `PUT /consultation-requests/:id/assign` | staff | admin | consultation:assign |
| `PUT /consultation-requests/:id/in-progress` | work | provider, admin | consultation:update |
| `PUT /consultation-requests/:id/complete` | work | provider, admin | consultation:complete |
| `PUT /consultation-requests/:id/cancel` | customerStaff | subscriber, admin | consultation:cancel |
| `POST /consultation-requests/:id/dispute` | customerStaff | subscriber, admin | consultation:dispute |
| `POST /consultation-requests/:id/documents` | participant | subscriber, provider, admin | consultation:upload-document |
| `POST /consultation-requests/:id/messages` | participant | subscriber, provider, admin | consultation:send-message |
| `POST /consultation-requests/:id/rating` | own | subscriber | consultation:rate |

### /legal-opinion-requests

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /legal-opinion-requests` | own | client | opinion:create |
| `PUT /legal-opinion-requests/:id` | own | client | opinion:update |
| `POST /legal-opinion-requests/:id/submit` | own | client | opinion:update |
| `GET /legal-opinion-requests/my-requests` | own | client | opinion:read |
| `POST /legal-opinion-requests/:id/cancel` | customerStaff | client, admin | opinion:update |
| `GET /legal-opinion-requests/my-assignments` | assigned | lawyer, provider | opinion:read |
| `POST /legal-opinion-requests/:id/start-research` | assigned | lawyer, provider | opinion:update |
| `POST /legal-opinion-requests/:id/start-drafting` | assigned | lawyer, provider | opinion:update |
| `POST /legal-opinion-requests/:id/submit-for-review` | assigned | lawyer, provider | opinion:update |
| `GET /legal-opinion-requests` | staff | admin | opinion:read |
| `POST /legal-opinion-requests/:id/assign` | staff | admin | opinion:assign |
| `POST /legal-opinion-requests/:id/set-estimated-cost` | staff | admin | opinion:manage |
| `POST /legal-opinion-requests/:id/mark-as-paid` | staff | admin | opinion:manage |
| `POST /legal-opinion-requests/:id/request-revision` | staff | admin | opinion:manage |
| `POST /legal-opinion-requests/:id/complete` | staff | admin | opinion:manage |
| `POST /legal-opinion-requests/:id/reject` | staff | admin | opinion:manage |
| `DELETE /legal-opinion-requests/:id` | staff | admin, system admin | opinion:delete |
| `GET /legal-opinion-requests/statistics` | staff | admin | opinion:read |
| `GET /legal-opinion-requests/:id` | participant | client, lawyer, provider, admin | opinion:read |

### /litigation-cases

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /litigation-cases` | own | subscriber | case:create |
| `PUT /litigation-cases/:id` | own | subscriber | case:update |
| `GET /litigation-cases/my-cases` | own | subscriber | case:read |
| `POST /litigation-cases/:id/accept-quote` | own | subscriber | case:update |
| `POST /litigation-cases/:id/cancel` | cancelCase | subscriber, platform, admin | — |
| `GET /litigation-cases/my-assignments` | assigned | provider, lawyer | case:read |
| `POST /litigation-cases/:id/send-quote` | assigned | provider, lawyer | case:update |
| `GET /litigation-cases` | staff | platform, admin | case:read |
| `POST /litigation-cases/:id/assign` | staff | platform, admin | case:assign |
| `POST /litigation-cases/:id/mark-as-paid` | staff | platform, admin | case:manage |
| `POST /litigation-cases/:id/activate` | staff | platform, admin | case:manage |
| `POST /litigation-cases/:id/close` | staff | platform, admin | case:manage |
| `POST /litigation-cases/:id/refund` | staff | platform, admin | case:manage |
| `DELETE /litigation-cases/:id` | staff | admin, system admin | case:delete |
| `GET /litigation-cases/statistics` | staff | platform, admin | case:read |
| `GET /litigation-cases/:id` | participant | subscriber, provider, lawyer, platform, admin | case:read |

### /call-requests

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /call-requests` | own | subscriber | call:create |
| `GET /call-requests` | staff | platform, admin, system admin | call:read |
| `DELETE /call-requests/:id` | cancelCall | subscriber, platform, admin, system admin | — |
| `POST /call-requests/:id/assign` | staff | platform, admin, system admin | call:assign |
| `POST /call-requests/:id/schedule` | work | provider, lawyer, platform, admin, system admin | call:schedule |
| `POST /call-requests/:id/reschedule` | reschedule | subscriber, provider, lawyer, platform, admin, system admin | — |
| `PATCH /call-requests/:id/call-link` | work | provider, lawyer, platform, admin, system admin | call:schedule |
| `POST /call-requests/:id/start` | assigned | provider, lawyer | call:conduct |
| `POST /call-requests/:id/end` | assigned | provider, lawyer | call:conduct |
| `POST /call-requests/:id/no-show` | assigned | provider, lawyer | call:conduct |
| `GET /call-requests/subscriber/:subscriberId` | customerStaff | subscriber, platform, admin, system admin | call:read |
| `GET /call-requests/subscriber/:subscriberId/minutes` | customerStaff | subscriber, platform, admin, system admin | call:read |
| `GET /call-requests/provider/:providerId` | workerStaff | provider, lawyer, platform, admin, system admin | call:read |
| `GET /call-requests/provider/:providerId/upcoming` | workerStaff | provider, lawyer, platform, admin, system admin | call:read |
| `GET /call-requests/provider/:providerId/availability` | workerStaff | provider, lawyer, platform, admin, system admin | call:read |
| `GET /call-requests/admin/overdue` | staff | platform, admin, system admin | call:read |
| `GET /call-requests/admin/scheduled` | staff | platform, admin, system admin | call:read |
| `GET /call-requests/:id` | participant | subscriber, provider, lawyer, platform, admin, system admin | call:read |

### /support-tickets

| Method and path | Rule | Any role | Required permission |
|---|---|---|---|
| `POST /support-tickets` | own | user | create:support-tickets |
| `GET /support-tickets` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/open` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/active` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/unassigned` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/high-priority` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/overdue` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/requiring-attention` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/statistics` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/category/:category` | staff | platform, admin, system admin | report:support-tickets, read:support-tickets |
| `GET /support-tickets/number/:ticketNumber` | participant | user, support agent, platform, admin, system admin | read:support-tickets |
| `GET /support-tickets/user/:userId` | customerStaff | user, platform, admin, system admin | read:support-tickets |
| `GET /support-tickets/assigned/:agentId` | workerStaff | support agent, platform, admin, system admin | read:support-tickets |
| `GET /support-tickets/agent/:agentId/workload` | workerStaff | support agent, platform, admin, system admin | read:support-tickets |
| `GET /support-tickets/:id` | participant | user, support agent, platform, admin, system admin | read:support-tickets |
| `PATCH /support-tickets/:id/assign` | staff | platform, admin, system admin | assign:support-tickets |
| `PATCH /support-tickets/:id/start-progress` | assigned | support agent | update:support-tickets |
| `PATCH /support-tickets/:id/resolve` | assigned | support agent | update:support-tickets |
| `PATCH /support-tickets/:id/close` | staff | platform, admin, system admin | manage:support-tickets |
| `PATCH /support-tickets/:id/reopen` | reopen | user, platform, admin, system admin | — |
| `PATCH /support-tickets/:id/priority` | staff | platform, admin, system admin | manage:support-tickets |
| `PATCH /support-tickets/:id` | own | user | update:support-tickets |
| `DELETE /support-tickets/:id` | staff | system admin | delete:support-tickets |
