# Public staging on Cloudflare

[Target Firm staging](https://target-firm-staging.rwaq.app) uses the
`target-firm-web-staging` Worker. Its only API origin is
`https://api-staging.rwaq.app`. Browser requests stay on the staging site.
Next.js reads the public catalog on the server with a five-second timeout,
no shared response cache, and no cookies or bearer headers. A redirect or
invalid response is an error. Keep this preview separate from the
`target-firm-web` Worker and the existing identity-only login.

## Rehearsal and deployment

Run in `web/` on Node 22 with no live environment files. Use the staging
configuration explicitly on every Cloudflare command.

```sh
npm ci
npm test
npm run lint
npm run typecheck
npm run build:staging
npx wrangler deploy --config wrangler.staging.jsonc --name target-firm-web-staging --dry-run
npx wrangler deploy --config wrangler.staging.jsonc --name target-firm-web-staging
node tests/check-staging.mjs
```

Verify both the custom domain and self-reference in the dry run and deployment
output. Stop on a conflicting DNS record. Only the staging Worker should change.
The check uses installed Edge by default. Set `BROWSER_CHANNEL=chrome` for Chrome.
It checks the English desktop and Arabic mobile UI against the live sample API,
including the allowance link, and asserts that protected routes issue no cookies.
The public catalog assumes the explicit backend staging SQL fixture. The existing
local Playwright fixtures cover empty, error and retry states separately.

## Authentication boundary

The SESSION-01 pilot adds a separate `/session` device page and server routes.
The default preview explicitly blocks them. Only a future isolated build with
`TARGET_SESSION_MODE=isolated`, `PUBLIC_CATALOG_PREVIEW=false`,
`AUTH0_MODE=disabled`, the pinned staging origins and a separate server-only
`SESSION_BFF_KEY` and the Phase 7E mTLS binding may reach them. Configure the
matching NestJS deployment first using the backend runbook in
`docs/SESSION_01.md`. Never forward this key
to browsers or use it for the live site. The pilot authenticates existing
reviewed users only. Phase 7D adds a read-only view of the customer's own
support tickets. Onboarding, account changes, the full portal, support desk,
professional and admin workspaces remain blocked.

The preview rejects login, callback and private routes. The sign-in page
explains unavailability. Only a distinct random session secret is stored for
future use. No issuer or client credentials are configured. There are no new
Auth0 callback or logout registrations. A separate tenant, staging web client,
exact callback and logout URLs, reviewed claim mappings and signed-token
verification are pending Phase 7C. Do not reuse live cookies or client secrets.

To roll back, choose the prior verified version of **target-firm-web-staging**
only. If no known good version exists, disable the staging domain. Do not
deploy the default configuration to fix staging.

## Phase 7F · Full local browser journey

**Open for isolated hosted verification.** Build this checkout with
`npm run build` in `web`, with no runtime environment files. From the
companion backend checkout run
`node deploy/staging/sessions/rehearse.mjs --browser <absolute-path-to-web>`.
Use the backend runbook `docs/AUTH0_PHASE_7F.md` for Docker prerequisites.
The dedicated Playwright program in `tests/session-journey.mjs` is separate
from the fixture suite. Its test-only adapter in `tests/session-edge.mjs`
runs the actual Worker policy and calls Next.js on loopback. Docker handles
the mTLS request. No session API response comes from the web fixture.

Native form POSTs require the exact staging Origin. On the isolated Worker
only, successful HTML pages use `Referrer-Policy: same-origin` to preserve
that Origin. The Worker removes Referer before forwarding. The callback
retains `no-referrer`. Keep the null, missing and foreign origin tests.
Real Auth0 sign-in, MFA and the Cloudflare binding are still pending.

## Phase 7E · Private session transport

**Open pending hosted verification.** Leave the public Worker configuration
unchanged. The isolated Worker requires `SESSION_API_ORIGIN=https://sessions-staging.rwaq.app`
and a dedicated outbound mTLS certificate binding named `SESSION_MTLS`.
Keep `API_ORIGIN=https://api-staging.rwaq.app` for public data. Next.js uses
only the binding for sessions and fails closed if the Worker context is missing.
Keep the BFF key in server secrets. Never put private keys in Wrangler files.

The Worker strips incoming authorization and forwarding headers, replaces
`x-session-client` with a keyed digest of the edge client address and leaves
cookie handling to Next.js. Verify the trusted edge address, DNS-only gateway,
certificate rotation, no-store responses and blocked workspace routes with the
real binding before activation. Run `npm test` and the browser checks below.
The fixture simulates the binding. See the backend's `docs/AUTH0_PHASE_7E.md`
for the independent local mTLS rehearsal and rollback procedure.

On 2026-12-30 the full local suite passed 115/115 in headless Edge with
two workers and zero retries. Set `BROWSER_CHANNEL=msedge` and run
`npm run test:e2e -- --workers=2 --retries=0` after the production build.
Hosted verification of the actual Worker binding remains open.

## Phase 7D · Local verification

**Open pending isolated staging.** No Worker, gateway or issuer configuration
changed. Keep both preview and live settings as deployed.

- The header and private pages use the server-only request state in
  [web-session.ts](../lib/auth/web-session.ts). No SDK fallback is available
  with isolated settings. A session read never calls `/users/me`.
- [The transport](../lib/auth/application-sessions.ts) sends credentials only
  to the pinned NestJS origin. `GET /sessions/current` returns current
  capabilities. `GET /sessions/current/tickets` rechecks permission and
  ownership. No customer ID is sent. The bilingual `/session/tickets` view
  displays up to ten ticket numbers, statuses and creation dates.
- A stale page read redirects to `/session/expired` for a fresh check before
  cookie removal. Denial, conflict, throttling and service errors keep the
  credential. Manual rotation uses a browser lock and a same-origin POST.
  A browser without Web Locks can sign in again. Never retry a submitted
  rotation automatically.
- Run `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`
  and `npm run test:e2e -- application-sessions.spec.ts hosted-login.spec.ts`
  in this directory. The local fixture on port 3125 blocks outbound fetches.
  The browser tests exercise rendering, RTL, restricted grants, outages,
  disabled hosts, private response headers and competing tabs.
- Run `npm run test:e2e` for the complete regression suite. The admin
  catalog fixture includes the EGP price in minor units. Quote acceptance
  runs in a fresh browser session and checks persistence after reload.
  To repeat the accepted and stale quote cases use
  `npm run test:e2e -- portal.spec.ts -g "quote acceptance|portal boundaries stale" --repeat-each=5`.
- Before closing the phase, verify a real isolated sign-in, cookie and
  redirect behavior, two separate customers, immediate grant removal,
  logout across devices, recovery, gateway redaction and rollback. See
  the backend's `docs/AUTH0_PHASE_7.md` and `docs/SESSION_01.md`.

## Phase 7G · Local customer onboarding

**Open pending isolated hosted verification.** Leave the live site and
anonymous staging Worker unchanged. Do not set onboarding flags in Wrangler.
Build this checkout without environment files. Follow the backend's
`docs/AUTH0_PHASE_7G.md` to run the separate browser journey with
`node deploy/staging/sessions/rehearse.mjs --onboarding .tmp/phase7-web/web`
from the backend root. It supplies the local environment and a test-only
Worker binding. The regular Playwright suite uses independent fixtures.

The local entry point is `/session/register`. Sign-in starts a restricted
transaction. The Next.js server reads progress from the private gateway
and chooses the next page. Only explicit forms can create a pending
account, save consent, verify a mobile and submit for manual review.
The operator reads test codes from disposable memory via the runner.
No SMS or WhatsApp message is sent. Approval requires a separate fresh
sign-in. Never forward onboarding cookies to normal session endpoints.

## Phase 7H · Local operational verification

**Open pending isolated hosted verification.** The local harness supplies
`TARGET_DEPLOYMENT_MODE=local-isolated` and the session settings. The
staging Worker defaults to `public-preview` without private bindings.
An unexpected mode, a private binding on public preview or an attempted
`hosted-isolated` startup returns a configuration error. The live login
SDK stays on its existing default configuration. Leave Wrangler unchanged.

The browser rehearsal now signs a separate test administrator in through
the synthetic issuer. It verifies denial without fresh MFA and uses a
private test pipe to exercise the operator workflow. The public Worker
has no review route or database access. The customer must sign in again
after an independent grant check. See the backend's
`docs/AUTH0_PHASE_7H.md` for the full run and the rollback procedure.

## Phase 7I-A · Read-only customer workspace

Phase 7I remains open. The separate local rehearsal uses
`node deploy/staging/sessions/rehearse.mjs --workspace .tmp/phase7-web/web`
from the backend root after building both projects. The harness supplies
`TARGET_CUSTOMER_MODE=read-only` alongside the isolated session and local
onboarding settings. Keep this flag out of deployed Worker settings.

The session page links to `/session/dashboard` when the server grants
access. The dashboard links to `/session/profile`, sign-in management
and the existing ticket summaries when permitted. Both pages use
server-only reads, strict response schemas and private no-store responses.
English and Arabic share the same UI. The Worker denies direct customer
API requests, staff routes and the legacy portal. The pilot has no profile
write action. See the backend's `docs/AUTH0_PHASE_7I.md` for the role matrix.

## Phase 7I-B · Membership and legal history

The same local switch adds English and Arabic pages for membership, recorded
allowances, consultations, opinions, litigation cases and calls. Use the links
on `/session/dashboard`. Each history page opens individual records and shows
ten items per page. The server derives the account from the application session.
Only a record UUID or a bounded page number can reach the private gateway.

A customer can have access to their history without having current benefits.
The dashboard checks the customer's current service grants and shows only
authorized sections. Quota figures reflect recorded usage. A balance does
not authorize booking, payment, renewal or submission. None of these actions
is enabled here. The hosted preview and live sign-in configuration are unchanged.

## Phase 7I-C · Customer records

In the same read-only local workspace, open the dashboard links for
documents, billing, notifications and tickets. Billing combines invoices,
transactions, refunds and disputes. All seven collections have private
detail pages. The existing ticket summary page still works outside the
extended workspace. Keep the customer flag out of hosted settings.

The server accepts only a bounded page number or canonical UUID and validates
each response against its section. Amounts retain their currency and exact
minor units. A missing amount is shown as under review. Documents show metadata
only. Notification copy requires an explicit local release. Other notices
use translated labels and authorized targets. Opening a notice leaves it unread.
Ticket messages and agent history are withheld. See the backend's
`docs/AUTH0_PHASE_7I.md` for verification and outstanding hosted checks.

## Phase 7I-D · Local customer forms

Use `node deploy/staging/sessions/rehearse.mjs --mutations .tmp/phase7-web/web`
from the backend after both builds. The runner supplies the temporary
`TARGET_CUSTOMER_MUTATIONS=local` flag in the isolated workspace.
Leave this flag and all simulator secrets out of deployed settings.
The regular `--workspace` journey remains read-only.

- Profile edits cover city and profession. Changing a name requires fresh
  authentication and a second confirmation. Ticket creation accepts a
  category, subject and description. Only open tickets can be edited.
  Reopening a closed or resolved ticket also requires fresh confirmation.
- Notification controls explicitly mark one item read or unread, or all
  read. Opening an item does not submit a form.
- A form posts to `/session/change` with a session-bound proof. After a
  timeout, check the receipt on `/session/recovery/[key]` before retrying.
  The dashboard can reopen the last submitted receipt in the same tab.
  Only the opaque operation key is kept in tab storage. Reauthenticate
  after expiry and check the receipt again. Unfinished approvals cannot
  move to a new session. A pending verification never submits changes
  automatically.
- Review a version conflict on the latest record. No draft survives
  logout in browser storage. Keep financial, file, legal service and
  support messaging actions disabled in the 7I-D configuration.

## Phase 7I-E local legal service forms

Run `node deploy/staging/sessions/rehearse.mjs --submissions .tmp/phase7-web/web`
from the backend after both builds. The disposable runner alone supplies
`TARGET_CUSTOMER_SUBMISSIONS=local`. Keep it off in all hosted environments.

- Start at `/session/services` in English or Arabic. Use `/new` under
  consultations, opinions, cases or calls. Opinion details link to
  `/session/opinions/[id]/edit` and `/session/opinions/[id]/submit`.
- Check service availability again when sending. The server enforces
  membership and quota. A consultation uses one request. Opinion drafts
  are free. Final opinions and cases require fresh login and a second
  confirmation before one request is consumed.
- Requesting a call does not reserve minutes. Scheduling reserves them.
  The quota view separates reservations from completed usage.
- Recover an interrupted request using the receipt. On conflict reload
  the record and allowance before starting a new request. The browser
  never saves the legal text to tab storage. No external dispatch or
  payment is enabled.

## PROD-01 and PROD-02 account rehearsal

Leave both deployed Worker configurations unchanged. The live site uses
identity-only login. The preview serves a disabled sign-in page. Neither
should receive account flags or the simulator credentials.

In the backend checkout use the local `deploy/production/inventory.mjs`
and `inventory.test.mjs` scripts with the path to this web directory.
The second checks that both servers agree for all 64 flag combinations.
After a web build the backend session rehearsal accepts `--accounts`,
`--accounts-register` or `--accounts-paused` followed by this directory.

Only the isolated rehearsal uses `TARGET_RELEASE_PROFILE=accounts`.
Login requires verified email. Profile and device controls require their
own flags. Registration requires both registration and mobile verification.
Logout stays available during a pause. The Worker filters routes before
rendering and the server independently checks actions and session reads.
Do not place switches in browser storage or expose the BFF key to the client.
Keep hosted verification and Phase 7I open.
