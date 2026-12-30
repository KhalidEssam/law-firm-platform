# Target firm LLC

See the [legal blog publishing guide](docs/BLOG.md) for bilingual posts, editorial permissions, SEO settings, storage and verification.

The Next.js App Router site covers the seven frontend milestones in the [page and permission roadmap](docs/ROADMAP.md). The [brief](docs/WEB-BRIEF.md) and [backend index](docs/API-index.md) are original copies. NestJS baseline 5eb9163 stays separate.

## Public deployment

[Target firm LLC on Cloudflare Workers](https://target-firm.rwaq.app/) serves the public site with Auth0 hosted sign-in and the catalog fallback. The signed-in landing screen keeps private records and workspace access disabled until the law-firm API is connected. It uses the Next.js server through [OpenNext](https://opennext.js.org/cloudflare/get-started) for language switching, routing and access checks. The Worker uses encrypted environment bindings for authentication.

Cloudflare serves `target-firm.rwaq.app` as a Worker Custom Domain. The old Workers address redirects page links to the custom domain. Start a new login on the custom domain if you previously used the old address.

Deploy manually from `web/` on the `web/target-firm` branch using Node 22 and a Wrangler account with access to `target-firm-web`. Build from a clean checkout without local environment files. Stop any local Next server using this build directory before rebuilding.

```sh
npm ci
npm run build:worker
npm run preview:worker
```

Check the local Worker URL in a second terminal with `node tests/check-deployment.mjs http://127.0.0.1:8787`. After checking the bundle and stopping the preview, run `npm run deploy` to publish it. Verify the hosted login release with `node tests/check-deployment.mjs https://target-firm.rwaq.app https://rwaq.eu.auth0.com`. A GitHub push alone does not deploy.

The Worker disables the loopback API fallback. To integrate a live API later, configure its HTTPS origin and the [identity settings](docs/AUTHENTICATION.md) in Cloudflare. Keep credentials in Worker secrets. Remove the identity-only mode binding only when the API accepts the correct issuer and audience. Update the smoke checks when enabling those services.

## Local preview

Use Node 22 (tested on 22.23.2) and npm from this directory. No root install or database setup is needed.

```sh
npm ci
npm run dev
```

Open [the site](http://127.0.0.1:3011/). Port 3011 avoids existing listeners on 3001. For a production preview use `npm run build` followed by `npm start` instead of the development server. Stop the preview before rebuilding.

The default server-side API origin is `http://127.0.0.1:3000`. Override `API_ORIGIN` in a frontend-only `.env.local` if needed. Supply an HTTPS origin or loopback HTTP without a path, credentials, query or fragment. See [.env.example](.env.example). Never copy the backend environment.

## What's available

- Home, about, services, consultations, legal opinions, litigation, scheduled calls, memberships, plan detail, contact, help and the sign-in handoff. Short service aliases redirect to canonical pages. The navigation shell includes a keyboard skip link, collapsible phone menu, direct telephone links and a language switch. English is the default. A first-party locale cookie retains Arabic with RTL layout.
- The bilingual landing page starts with consultations. Visitors can choose from four situations, follow a three-step client portal walkthrough and compare memberships. Motion for React animates the skyline and service panels. The walkthrough advances only on request. Reduced motion keeps the artwork still and makes the controls immediate.
- Public pages share the illustrated Cairo skyline, motion preferences and single-column layout through `components/public.tsx`, `components/public-motion.tsx` and `app/public.css`. The service directory, membership catalog, help, sign-in and account guidance preserve the same links and access rules across both languages.
- The [header logo](docs/preview/brand.png) pairs the transparent [winged T and scales](public/brand/target-firm-mark.svg) with the firm name in Newsreader. The [browser icon](public/brand/target-firm-icon.svg) keeps the T and scales on navy. The supplied [square logo](public/brand/target-firm-logo.png) is preserved unchanged. The Cairo skyline is a separate generated illustration. The fonts are packaged locally. No third-party analytics.
- The catalog consumes the four anonymous GET operations under `/memberships/tiers` without a session. The server-only entry point in `lib/api.ts` uses validated public projections, no forwarded credentials, a five-second timeout, no redirects and no cache. See the [controller](../src/interface/http/membership.controller.ts) and [ownership tests](../test/ownership.postgres.ts). Active plan prices and cycles come from the response. A missing limit displays as unlisted. Only an explicit unlimited flag establishes an unlimited service. Service references are shown because the relationship payload omits names. Quota checks only use IDs returned for that tier.
- Public intake explains what to prepare and passes an allowlisted service slug to sign-in. The signed-in overview preserves the service selection and links eligible accounts to the corresponding queue.
- The [client portal](docs/CLIENT-PORTAL.md) covers personal consultation, opinion, litigation and call workflows. Service grants are independent. Private forms require the relevant owner role and API access. Payments and file transfer remain deferred.
- [Personal records and support](docs/PERSONAL-RECORDS.md) adds attachment listings, plan and usage views, automatic renewal settings, invoices, transactions, masked payment methods, refund and dispute requests, support tickets, notifications and preferences.
- The [professional workspace](docs/PROFESSIONAL.md) covers individual assignments, consultation messages, opinion reviews and revisions, quote versions, call bookings and attendance. Organization management remains gated by ACCESS-04.
- [Support operations](docs/SUPPORT-OPERATIONS.md) adds assigned queues, supervisor filters, ticket lifecycle controls, workload and period statistics. Staff requests remain separate from the personal support portal.
- [Administration and publishing](docs/ADMINISTRATION.md) covers staff directories, request assignment, membership and financial review, reporting, SLA monitoring, versioned rules, message templates and separate notification grants. The coverage notes identify deferred actions and staging requirements.
- [Authentication and onboarding](docs/AUTHENTICATION.md) covers the Auth0 web client, encrypted session, self profile, mobile code flow, security settings, recovery and sign-out. Login needs the frontend configuration in [.env.example](.env.example). The public preview still works without it.

## Verification

The [bilingual UI review](docs/UI-REVIEW.md) summarizes the screen coverage, navigation and motion changes, and local verification limits.

Run in this directory. Browser tests require a production build and installed Chrome. Set `BROWSER_CHANNEL=msedge` for installed Edge.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

Playwright starts a disposable HTTP fixture on 127.0.0.1 port 3121 and separate Next servers on 3122 (public), 3123 (local test issuer with API) and 3124 (identity only). The test-only records in `tests/fixture.mjs` never supply the normal preview. With the normal preview running, `node tests/preview.mjs` captures the homepage at 1440, 820 and 390 pixels, plus full-page services, help and membership previews at 1280 and 390 pixels. Both languages are saved under ignored `test-results/`.

The suite covers the original logo digest, phone URI, service selection, public routes, denied private paths, menu keyboard behavior, RTL persistence, all four public envelopes, active and missing plans, null quotas, throttling, outages and retry. The identity tests exercise signed login, incorrect nonce and audience, stale forms after switching sessions, authorization failures, profile writes, mobile checks, recovery, privacy, sign-out and bilingual account layout. The public suite checks six widths from 320 to 1440 pixels. It runs axe in both languages at desktop and phone widths on the homepage, service list, four service pages, about, contact, help, sign-in, recovery, account status screens, catalog, plan details and missing pages. Manual visual checks used desktop, tablet and phone viewports. This is not a full accessibility certification or physical-device test.

[Desktop preview](docs/preview/desktop.png) · [Arabic desktop](docs/preview/desktop-ar.png) · [Phone preview](docs/preview/phone.png) · [Arabic phone](docs/preview/phone-ar.png) · [Service directory](docs/preview/services.png) · [Arabic help](docs/preview/help-ar.png)

## Integration boundary

The local API returned 401 for anonymous GET /memberships/tiers. The [catalog investigation](docs/CATALOG-401.md) documents the likely older route order, what was checked and how to confirm the fix in a matching environment. The site keeps the catalog anonymous and offers a retry and a call when it is unavailable.

The local preview has no frontend Auth0 credentials. API-backed sign-in, separate login settings and mobile delivery still need staging verification. The account screenshots use disposable fixtures from the isolated test suite.

[Desktop account](docs/preview/account.png) · [Arabic phone account](docs/preview/account-ar.png) · [Desktop profile](docs/preview/profile.png) · [Selected service after sign-in](docs/preview/handoff.png) · [Arabic service selection](docs/preview/handoff-ar.png)

[Desktop portal](docs/preview/portal.png) · [Arabic phone portal](docs/preview/portal-ar.png) · [Quote details](docs/preview/quote-ar.png)

[Desktop inbox](docs/preview/inbox.png) · [Arabic phone inbox](docs/preview/inbox-ar.png) · [Arabic usage](docs/preview/usage-ar.png) · [Support form](docs/preview/support.png)

[Professional overview](docs/preview/work.png) · [Arabic phone overview](docs/preview/work-ar.png) · [Call calendar](docs/preview/calendar.png) · [Arabic quote form](docs/preview/work-quote-ar.png)

[Support queue](docs/preview/support-queue.png) · [Arabic phone queue](docs/preview/support-queue-ar.png) · [Ticket assignment](docs/preview/support-ticket-ar.png) · [Arabic statistics](docs/preview/support-stats-ar.png)

[Administration overview](docs/preview/admin.png) · [Arabic administration](docs/preview/admin-ar.png) · [Template editor](docs/preview/admin-template.png) · [Arabic notification form](docs/preview/admin-send-ar.png)

Policy pages need approved copy. Provider organization features and public profile data await ACCESS-04.
