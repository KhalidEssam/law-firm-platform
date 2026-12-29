# Client portal

[Local entry](http://127.0.0.1:3011/portal) requires [configured login](AUTHENTICATION.md). The normal preview has no test user. The [desktop](preview/portal.png), [Arabic phone](preview/portal-ar.png) and [Arabic quote](preview/quote-ar.png) screenshots show synthetic data from the isolated browser tests.

## Request paths

Onboarding keeps the chosen service above the workspace links. [English](preview/handoff.png) and [Arabic](preview/handoff-ar.png) show that step with a test account. Continue opens the corresponding list when the account has read access. Otherwise the user sees a contact link. Neither path submits a request.

The portal lists each available legal service separately. A service name opens its history, and New request appears only when the list loaded successfully and the account has the creation grant. The record shortcuts use the existing record permissions. The compact skyline, page transitions and expandable sections respect reduced motion.

The account overview links to the selected service and to `/portal`. The dashboard shows recent items from the first page of each accessible queue. `/portal/requests` groups these queues and links to their paginated lists. Each service has a list, `/new`, `/[id]` and `/[id]/timeline`. Creation posts to the corresponding collection. Status filters apply to the first three services. The subscriber call endpoint supports limit and offset only.

| Web path | Personal API read | Owner actions |
| --- | --- | --- |
| /portal/consultations | GET /consultation-requests/my/consultations | Subscriber with consultation:read. Separate grants for creation, messaging, rating, disputes and cancellation. Send text, check the receipt, cancel by PUT, rate after completion or dispute within 48 hours. |
| /portal/opinions | GET /legal-opinion-requests/my-requests | Client with opinion:read. Create a draft with opinion:create. Edit, submit or cancel with opinion:update when the state permits. Track research, reviews, revisions, version, delivery and costs when provided. |
| /portal/litigation | GET /litigation-cases/my-cases | Subscriber with case:read. Submit details and parties with case:create. Use case:update for editing, quote acceptance and cancellation. Editing can invalidate a quote. Only accept the displayed, unexpired version after confirmation and a fresh read. |
| /portal/calls | GET /call-requests/subscriber/{self} | Subscriber with call:read. Request a time with call:create. Use call:update for rescheduling in UTC or cancelling by DELETE. Attendance, duration and the last 30 days of total and billable minutes come from the API. |

## Data and permissions

The verified access token must carry the owner role in `https://exoln.com/roles` and operation grants in `permissions`. The identity must also qualify for GET /users/me. A subscriber and a client have different rights. Staff roles alone grant no personal queue. Signed claims limit the UI. The API checks current local grants and status. The profile response cannot predict a revoked individual write permission. A control may still appear until the API rejects it or the session is renewed.

Each page and write resolves the local user and checks the personal list. The call summary omits owner IDs, so its URL uses only the server-resolved self ID. Details require a matching record ID and owner, including for mixed-role accounts. Writes check origin, session key, payload, operation, current record state and the displayed update timestamp. Only the quote endpoint enforces a version atomically. Other concurrent changes still depend on the backend transaction. An uncertain result requires checking the list before resubmitting.

The join route requests fresh call details at click time. It checks the API-issued HTTPS meeting destination, platform, status and window from 15 minutes before start until scheduled end. It sends no referrer. Stored meeting destinations never appear in the rendered page.

## Projection limits and release checks

- Timelines use the timestamps in detail responses. The API has no complete client history or consultation thread read. Prior ratings are also absent, so a repeated attempt can be rejected. Only assignment status is shown because professional names are unavailable.
- Opinion and litigation attachment lists use GET /documents/request/{type}/{id} after owner verification. Show only names, dates and verification flags. The API can include staff files without audience labels, so mixed staff accounts do not get these lists. No stored file URLs, uploads, deletion or direct downloads. Consultation files require a staged document and lack a safe client list.
- Quote and payment state are informational. No payment evidence is fabricated. Completion, initial call scheduling, assignment, activation, closing, refund processing and review decisions belong to other actors.
- Run the checks in the [README](../README.md). The Playwright servers use disposable signed identities and in-memory request data. They exercise each workflow, role isolation, revoked reads, foreign records, stale quotes, privacy, English and Arabic widths of 360, 768 and 1280 pixels and sampled axe checks. No real accounts, messages or payment actions are needed.
- Before release, verify against an approved staging tenant and matching API. Include local grant revocation during an open form, expired sessions, repeated ratings, quote races, call overlaps, actual usage accounting, delivery and file audience checks. The [roadmap](ROADMAP.md) tracks the outstanding audit and integration gates.
