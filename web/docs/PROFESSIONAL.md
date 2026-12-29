# Professional workspace

[Local entry](http://127.0.0.1:3011/work) requires a configured [Auth0 login](AUTHENTICATION.md) and access to the signed-in profile. The [English overview](preview/work.png), [Arabic mobile overview](preview/work-ar.png), [assignment filters](preview/work-assignments.png), [call calendar](preview/calendar.png), [Arabic mobile calendar](preview/calendar-ar.png) and [Arabic quote form](preview/work-quote-ar.png) show synthetic test records.

## Navigation and motion

The workspace shares the account header and skyline with the client portal. The overview and assignment pages use the same service order. Counts reflect each permitted queue before status filtering. The calendar link requires call access. On smaller screens, the availability shortcut jumps past the upcoming calls. Checking a time returns to the form and its result.

The skyline, section entrances and action panels follow the device’s reduced motion preference. Assignment titles retain their own reading direction and align with their reference in either interface language.

## Assignment scope

The account page links to the workspace for a signed provider or lawyer with a matching read permission. The web session retains a reduced grant list. The Nest API checks the current local principal and effective permissions on each request. The self profile supplies the actor UUID. A service role alone cannot satisfy the additional role requirement on GET /users/me. The profile does not expose effective write permissions. A control can therefore remain visible until the API rejects a revoked grant.

The overview uses the four scoped lists below. It omits services returning 403 and shows failures separately from empty results. Call summaries omit participant IDs and totals. The server builds the provider URL exclusively from the profile and requests one extra row to detect another page. The other lists return pagination totals. Status filters are limited to the three services whose assigned lists accept them.

| Area | Server reads | Actions |
|---|---|---|
| Consultations | GET /consultation-requests/assigned/me for a provider with consultation:read | PUT in-progress with consultation:update, POST messages with consultation:send-message and PUT complete with consultation:complete |
| Opinions | GET /legal-opinion-requests/my-assignments for a lawyer or provider with opinion:read | opinion:update for POST start-research, start-drafting and submit-for-review. The drafting route also starts a requested revision. Review returns an incremented draft version. |
| Cases | GET /litigation-cases/my-assignments for a provider or lawyer with case:read | case:update for POST send-quote on an editable unpaid assignment. The API accepts SAR, USD or EUR, a future UTC expiry and optional notes. Each quote replaces the previous version. |
| Calls | GET /call-requests/provider/{self} and its upcoming and availability routes for a provider or lawyer with call:read | call:schedule for POST schedule, POST reschedule and PATCH call-link. Separate call:conduct for POST start, end and no-show. Rescheduling clears the existing link. |

Each detail and mutation first rechecks access to the assigned list. The detail must match the requested UUID, the professional's local identity and a different client. The web layer excludes service combinations where a mixed staff role could trigger a broader Nest scope. Client controls stay in the owner portal. Assignment, settlement, fee approval, recording, internal reviewer decisions and organization operations stay outside this workspace.

The browser submits a session-bound form, an explicit confirmation and a narrow set of fields. The server compares the latest status, update time, draft and quote versions and appointment time before a write. It checks the response identity and transition before refreshing. The quote creation DTO has no expected-version field. A change between the final read and write remains possible. Reassignment takes effect on the next read or action. Open tabs have no push updates.

## Meetings and documents

The calendar shows upcoming calls in UTC. The availability check queries one prospective slot and never reserves it. Scheduling still depends on the API conflict check. Joining makes a fresh participant request and checks the time window from 15 minutes before the scheduled start until the scheduled end. Only approved Google Meet, Zoom and Teams HTTPS destinations matching the returned platform can redirect. Server-rendered records omit links and recording locations.

The opinion and case screens use the assigned parent and GET /documents/request/{legal_opinion|litigation_case}/{id}. Only file names, upload times and verification flags are displayed. The API controls internal and delivered audiences. File transfer and consultation attachments remain gated by the document safety work. Consultation messages use the text receipt. There is no supported thread history read or legal opinion draft body editor in these controllers.

## Release gates and verification

ACCESS-04 remains open. Organization profiles, team, service catalogs, provider schedules, specializations and organization dashboards require verified tenant scope. The availability page checks only personal call conflicts. PROV-01, relevant document gates, and the [ownership checks](../../docs/AUTH_04_OWNERSHIP_MATRIX.md) still need staging evidence.

The [unit tests](../tests/work.test.ts) exercise authorization, transition rules, time boundaries, payloads, stale forms and response identity. The [browser tests](../tests/work.spec.ts) run with the local issuer and [disposable API](../tests/work-fixture.mjs). They cover assignments, messages, revisions, replacement quotes, conflicts, join redirects, attendance, reassignment, role separation and English and Arabic layouts. The layout checks cover English and Arabic at 320, 360, 768, 1024 and 1280 pixels. A separate keyboard test covers reduced motion and an account without call access. The tests never follow meetings externally. Real identity, local grant reconciliation, two-tenant isolation, concurrency and delivery require separately authorized integration testing.
