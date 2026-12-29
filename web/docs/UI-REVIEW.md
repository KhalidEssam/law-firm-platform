# English and Arabic interface review

The public site, account screens, client portal, professional workspace, support desk and administration console share the Cairo skyline, the navy and gold palette, and the same easing curve. The page title stays the primary focal point in the signed-in areas. The skyline lighting runs on public introductions, while workspace changes use a smaller title and content entrance.

## Findings and corrections

| Area | Finding | Change |
| --- | --- | --- |
| Site navigation | Short links were hard to hit. The open menu could extend below a short landscape screen. | Increased header, footer, breadcrumb and action targets to at least 44 by 44 CSS pixels. The menu scrolls within the viewport and resets at the desktop breakpoint. |
| Help and motion | The open question indicator extended past its row. Some hover icons and generated underlines still moved with reduced motion. | Reserved space for the indicator and disabled decorative movement for people who prefer reduced motion. |
| Account | A profile loading failure lost the account header. | Kept the same account title area, one sign-out control, a localized explanation, retry and phone help. |
| Client requests and assignments | Long mobile files separated the subject from the available actions. Mixed-language titles could change the alignment of an entire row. | Added a keyboard-accessible jump to next steps on stacked layouts and isolated the direction of record text. |
| Personal records | The mobile section menu looked like a primary action. Disclosure controls were small. | Aligned the menu with administration, added chevrons, and matched usage bars to support reports. |
| Staff and client forms | Success and error messages had different emphasis across workspaces. | Standardized feedback color, spacing, and entrance timing. The existing text and alert roles communicate the result without color. |

## Review matrix

| Area | Screens and states checked |
| --- | --- |
| Public | Landing, about, directory, four service pages, membership list and details, contact, help, sign-in, recovery, access states and missing pages |
| Account | Overview, selected service, profile, mobile, security and account throttling |
| Client | Dashboard, request list, service queues, new requests, request details, quotes, timeline, documents, memberships, usage, payments, invoices, transactions, refunds, disputes, tickets, notifications and preferences |
| Professional | Dashboard, assignment queue, calendar, availability and assigned matter details |
| Support | Queue and filters, ticket actions, workload and statistics |
| Administration | Overview, all 17 sections including template editing and notification publishing, and selected filters and reports |

Run the [verification commands](../README.md#verification) from `web/`. Chrome checks English and Arabic at desktop, tablet and phone widths, including 320 pixels. The [shared control checks](../tests/consistency.spec.ts) also cover reduced motion, short landscape navigation and recovery. Area-specific suites check workflows, access boundaries, overflow and automated accessibility rules. Screenshots use synthetic records.

This review uses responsive browser viewports. Physical devices, other rendering engines, live identity delivery and assistive technology sessions remain outside the local checks.

[Public services](preview/services.png) · [Arabic account recovery](preview/account-failure-ar.png) · [Client inbox](preview/inbox.png) · [Arabic quote](preview/quote-ar.png) · [Professional calendar](preview/calendar.png) · [Arabic support](preview/support-queue-ar.png) · [Template editor](preview/admin-template.png)
