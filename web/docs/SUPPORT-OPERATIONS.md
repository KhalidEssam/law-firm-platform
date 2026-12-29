# Support operations

Open the [support queue](http://127.0.0.1:3011/support/queue) from the signed-in account overview. This workspace is separate from [personal support](PERSONAL-RECORDS.md) under /portal/support.

[English queue](preview/support-queue.png) · [Arabic phone queue](preview/support-queue-ar.png) · [Ticket assignment](preview/support-ticket-ar.png) · [Agent workload](preview/support-workload.png) · [Arabic statistics](preview/support-stats-ar.png)

## Using the desk

Use **Find ticket** for an exact ticket number. Staff with reporting access can change queues using the links on desktop or **Switch queue** on smaller screens. The matching count comes from the API and includes personal tickets excluded from the staff list. The personal support link appears only when that account has access.

On phones, **Ticket actions** jumps to the available controls below the ticket and attachment details. The shortcut is hidden when there are no permitted actions. The account skyline, disclosures and report bars respect the device’s reduced motion setting.

## Access and API contracts

The frontend uses the [support controller](../../src/interface/http/support-ticket.controller.ts), [request schemas](../../src/core/application/support-ticket/dto/support-ticket.dto.ts), [policy](../../src/core/application/support-ticket/support-ticket-access.policy.ts) and [authorization matrix](../../test/support/authorization-matrix.ts) at 5eb9163. All ticket paths below are relative to /support-tickets.

The server resolves the local ID through GET /users/me on every screen and action. That route requires user, partner, platform or system admin. A support agent or admin with no qualifying profile role cannot enter through the current account flow. Signed roles and permissions control the available interface. Nest intersects them with current role-specific grants and checks account status, ownership and assignment. An agent needs local read and update permissions on the support agent role to qualify, even when the signed token grants read alone. The self profile does not list effective write grants. The API can reject a displayed action after a role change.

| Screen | Access | Reads |
|---|---|---|
| /support/queue | Agent with read:support-tickets | GET /assigned/{self} with limit and offset |
| /support/queue | Supervisor with read:support-tickets and report:support-tickets | GET collection with date, status, category, priority, assignment state, sort and pagination. Dedicated GET /open, /active, /unassigned, /high-priority, /overdue and /requiring-attention views |
| /support/tickets/[id] | Current assigned agent or supervisor with read:support-tickets | GET /number/{ticketNumber} for lookup, GET /{id} for detail and GET /documents/request/support_ticket/{id} at the API root for attachment metadata |
| /support/workload | Agent for self or supervisor with read:support-tickets | GET /agent/{agentId}/workload and linked /assigned/{agentId} |
| /support/statistics | Supervisor with both read and report | GET /statistics with optional fromDate and toDate. The chart groups by status, priority and category. The period uses creation dates in UTC with an inclusive end and a maximum of 366 days when both dates are present. |

Supervisors are platform, admin and system admin. Assigned queues use the API's priority order. Only the collection accepts general filters and returns a total. Other queues request an extra record for pagination. Overdue searches accept 1–3650 days. The individual overdue badge uses the API flag with its standard three-day threshold. Personal complaints remain hidden in staff lists and blocked on staff detail, lookup and writes. Aggregate reporting totals still include them.

## Changes

| Operation | Rule |
|---|---|
| PATCH /{id}/start-progress or /resolve | Current assigned support agent with update:support-tickets. Start an open ticket. Resolve an open or in-progress ticket. |
| PATCH /{id}/assign | Supervisor with assign:support-tickets. Assign or reassign an active ticket using assignedTo. Nest checks target eligibility. |
| PATCH /{id}/priority | Supervisor with manage:support-tickets on a ticket that is not closed. The only field is priority. |
| PATCH /{id}/close or /reopen | Supervisor with manage:support-tickets. Close a resolved ticket. Reopen a resolved or closed ticket. |
| DELETE /{id} | System admin with delete:support-tickets and explicit confirmation on a closed ticket. The API performs a soft deletion and returns 204. |

Supervisors enter the target agent's UUID for assignments and workload queries. An assigned ticket also links to that agent's workload. The support API has no eligible-agent directory. The workspace avoids requesting the wider administration user directory. A zero workload does not establish agent eligibility.

Each write validates the origin, session key, confirmation, strict payload and latest ticket. A fingerprint covers the ID, assignment, requester, update time, status and priority. The server checks the returned record before refreshing. A missing or reassigned ticket closes the agent view on the next read or action. The API handles the final transaction and version check. It does not accept a caller-supplied expected version. Open tabs have no live push updates.

## Verification and release limits

The [unit tests](../tests/support.test.ts) and [browser tests](../tests/support.spec.ts) exercise scope, permission combinations, pagination, report periods, ticket transitions, reassignment during resolution, rejected changes, attachment redaction and bilingual layouts. The [isolated test API](../tests/support-fixture.mjs) stores synthetic records in memory. The normal preview has no test login. The layout checks cover English and Arabic at 320, 360, 768, 1024 and 1280 pixels. Mobile tests also cover keyboard navigation, reduced motion and read-only agents.

The staff ticket projection exposes the current description and timestamps. There is no separate reply, internal note or history read contract. Staff can see permitted file names, times and verification states. File URLs, uploads and downloads remain disabled. AUTH-04, SUP-01 and document safety work still require staging checks, including retention, historical complaints and competing live transactions.
