# Target firm LLC account launch readiness

**30 December 2026 · PROD-01 and PROD-02 · Local verification only**

**Hold the rollout.** The live site still runs identity-only login. No production database, API connection, Worker deployment, DNS change, tenant modification or role grant was made. A successful local inventory never authorizes deployment. Auth0 Phase 7I remains open.

## PROD-01 · Inventory and boundaries

| Surface | Evidence | Decision before enabling accounts |
| --- | --- | --- |
| Production web | Local tracking ref `origin/web/target-firm` at `f30b661` declares Worker `target-firm-web`, entry `worker.mjs`, custom host `target-firm.rwaq.app`, assets, self-reference and `BLOG` bound to `BlogLibrary` with SQLite migration `blog-v1`. `keep_vars` and `workers_dev` are true. | Preserve blog content, class export, migrations and bindings. Review alternate host, exact origins, deployed variables and current rollback version before merging. |
| Integration web | `web/phase-7ab` at `20de38b` before these edits. Two commits unique to production and twelve unique to integration. | Reconcile both histories. Test blog reads and writes and identity-only login before switching traffic. Never replace the production manifest with the staging one. |
| Public preview | Separate `target-firm-web-staging` Worker and `worker.staging.mjs` at `target-firm-staging.rwaq.app`. Catalog preview only. Login methods, SDK, mobile verification, alternate host and local API fallback disabled. | Keep separate. No private gateway credentials on the public preview. |
| Staging API | `api-staging.rwaq.app`, Lightsail Frankfurt per [deployment notes](../deploy/staging/README.md). `sessions-staging.rwaq.app` is the local simulation gateway name. | Never connect live users to staging data, credentials, issuer or gateway. |
| Live identity | The production branch documents a Regular Web Application at `rwaq.eu.auth0.com`, `AUTH0_MODE=identity-only`, scope `openid`, callback `https://target-firm.rwaq.app/auth/callback`, same-origin logout and encrypted `target_identity` cookie. | Preserve the SDK flow. It supplies no NestJS session or provisioning authority. Do not silently reuse its cookie or call legacy provisioning routes such as `/users/me`. |
| Production backend | No verified production API, private gateway, database or recovery evidence in this inventory. `api.target-firm.rwaq.app` is a candidate only. | Establish dedicated infrastructure, independent PostgreSQL roles, migrations, backups and restore proof, TLS, mTLS, monitoring and rollback. No production host is selected by the new policy. |

### Read-only evidence and limits

Unauthenticated public checks on 30 December returned HTTP 200 for the live sign-in and blog pages, the staging sign-in page, staging API readiness with database ready, and the Auth0 discovery document with the expected issuer. Live sign-in advertised identity-only access and linked to `/auth/login`. The preview returned an unavailable sign-in page without a login link. Expect that page to return 200 at this revision. These checks did not exercise a user login.

The Auth0 connector reported unavailable CLI configuration. The dedicated client, callbacks, logout URLs, allowed origins, API audience, grants, connections, Actions and tenant isolation still need authenticated verification. Public discovery cannot prove these settings. Hosted Worker values and secrets, certificate bindings, DNS ownership, firewall, database privileges and backup recovery also remain unverified. The local manifest check does not read secret values or query provider control planes.

Before rollout, compare the presence and rotation owners of `APP_BASE_URL`, `AUTH0_MODE`, `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID`, `AUTH0_CLIENT_SECRET` and `AUTH0_SECRET` to the live identity-only baseline. Keep API audience, session client, BFF key and mTLS binding separate for each environment. Confirm no retained variables activate new paths. Record names, versions and pass/fail evidence only.

## PROD-02 · Account feature policy

The local harness explicitly selects `TARGET_RELEASE_PROFILE=accounts`. It requires `TARGET_DEPLOYMENT_MODE=local-isolated`, `TARGET_SESSION_MODE=isolated`, `TARGET_ONBOARDING_MODE=local` and `TARGET_CUSTOMER_MODE=read-only`. Customer mutations and legal submissions must stay disabled. The existing preview and live paths have no release flags. With no profile and no flags the previous behavior is preserved.

Flags are server configuration. In the accounts profile, omitted flags are off. Only lowercase `true` and `false` are accepted. Unknown flags, a flag without the accounts profile, conflicting modes, or attempts to enable reserved features stop Nest startup and make the Worker return 503. A disabled route returns 404. These switches narrow access. They never replace owner, role, verified identity, CSRF, session expiry or certificate checks.

| Switch | Effective behavior |
| --- | --- |
| `FEATURE_ACCOUNT_LOGIN` + `FEATURE_EMAIL_VERIFICATION` | Both required for login, callback and current session. The local issuer must return verified email. Login requests only `openid email` and rejects extra scopes, business permissions and noncustomer roles. |
| `FEATURE_ACCOUNT_PROFILE` | Requires login. Allows the authenticated customer's dashboard and read-only profile. No editing, records or other customer data. |
| `FEATURE_SESSION_MANAGEMENT` | Requires login. Allows device listing, rotation and revoking individual or all sessions. Logout here remains available even during a pause. |
| `FEATURE_ACCOUNT_REGISTRATION` + `FEATURE_MOBILE_VERIFICATION` | Both and login required. Allows explicit enrollment, pending registration, profile completion, simulated mobile proof and review submission. No automatic approval, linking by email, real SMS or relaxing verification. |

The following reserved switches are locked off. Setting one to true is a configuration error even if another dependency is disabled.

- Identity controls include `FEATURE_PASSWORD_RECOVERY` and `FEATURE_IDENTITY_LINKING`.
- Finance includes `FEATURE_MEMBERSHIP_PURCHASE`, `FEATURE_PAYMENTS` and `FEATURE_REFUNDS`.
- Services include `FEATURE_CONSULTATIONS`, `FEATURE_LEGAL_OPINIONS`, `FEATURE_LITIGATION` and `FEATURE_CALL_REQUESTS`.
- Records and staff access include `FEATURE_DOCUMENTS`, `FEATURE_NOTIFICATIONS`, `FEATURE_SUPPORT_TICKETS`, `FEATURE_PROVIDER_WORKSPACE` and `FEATURE_ADMIN_WORKSPACE`.

### Enforcement and rollback

1. The Worker accepts only specified public pages, assets, account pages and methods. The Next.js server filters links, reads, onboarding and actions. Public catalog information can remain visible while transactions are closed. Browser flags and headers grant nothing.
2. The private gateway intersects the existing mTLS route rules with the selected flags. NestJS independently checks the original method, URI and enrollment intent before dispatch. A disabled enrollment cannot ride through the shared login endpoint. Callback completion consumes and rejects a paused transaction before token exchange.
3. The session response filters capabilities and returns no service permissions. Login alone cannot grant a workspace. The previous full pilot remains separate.
4. To pause in the rehearsal, keep the accounts profile selected, disable registration first, then disable login and restart with matching settings across services. Leave logout available. Do **not** remove the profile to simulate a pause. That restores the older pilot. Pausing gates access but does not itself revoke all stored sessions. For compromise, apply session revocation before reopening. A future hosted rollback must restore the prior Worker version and bindings and close private ingress.

## Local verification

Use the backend root and the matching trusted integration checkout. The inventory reads existing Git refs. The parity test loads both repositories' policy modules. Use Node 22, installed dependencies, local PostgreSQL, Docker and Edge. The browser rehearsals use a local signed issuer and disposable databases. Run the rehearsals sequentially.

```powershell
$web = '.tmp/phase7-web/web'
node deploy/production/inventory.mjs $web
node deploy/production/inventory.test.mjs $web
npm.cmd test -- --runInBand
# Point PG_BIN at the installed PostgreSQL tools when they are outside PATH.
$env:PG_BIN = 'C:\Program Files\PostgreSQL\16\bin'
npm.cmd run test:sessions:postgres
npm.cmd run test:ownership:postgres
docker build -t target-firm-api:phase7e-local -f deploy/staging/Dockerfile .
$env:BROWSER_CHANNEL = 'msedge'
Push-Location $web
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run test:e2e -- --workers=3 --retries=0
Pop-Location
node deploy/staging/sessions/rehearse.mjs --accounts-off
node deploy/staging/sessions/rehearse.mjs --accounts-paused $web
node deploy/staging/sessions/rehearse.mjs --accounts $web
node deploy/staging/sessions/rehearse.mjs --accounts-register $web
```

### Evidence from the isolated rehearsals

- Backend and frontend builds passed. The runs covered 744 Jest tests in 47 suites, 77 frontend tests, 115 Edge Playwright tests with retries disabled and three cross-branch inventory tests. The final Playwright run passed both the bilingual accessibility scan and the professional access fixture that failed on the first run.
- Native PostgreSQL 16 passed the signed-session test and the ownership and contract suite. With the original application policy, 406 of 406 handlers passed in 3,170 contract requests. With the separate account gateway, all 406 were denied. The two results verify different entry points.
- The manifest baseline matched both local refs. Regression cases detected route and binding swaps, missing blog storage, preview login, unintended mTLS bindings and environment drift.
- The cross-branch test compared all 64 configurations and 13 pairs of browser and API actions per configuration. Invalid modes, unknown values and all 14 locked switches were rejected.
- The local signed browser flow used a pilot customer, an explicit registration with a synthetic newcomer and a separate all-off configuration. The registration test stopped after confirming a single pending record and cancellation. It did not approve an account or test live delivery.
- The gateway denied all 406 default routes and metrics. Direct-origin tests covered the login and registration gates, stale feature headers, query variants, private records, writes and legacy routes. Database tests checked role restrictions, permission drift, unchanged quotas, private logs, revocation and a return to public-only service.

## Remaining rollout gates

- [x] PROD-03A — [Offline infrastructure and isolation rehearsal](../deploy/production/README.md). Local migration, restoration, rollback and route denials passed. The [Frankfurt estimate](../deploy/production/COSTS.md) is $207.06/month for the complete health stack.
- [x] PROD-03A.1 — [Local profile comparison and benchmarks](../deploy/production/PROFILES.md). Five named configurations, two x86 controls, both images, ten linted templates and 161 rejected policy regressions. The original profile remains the default. The private ARM option estimates $158.17/month.
- [ ] PROD-03B profile verification — Cold starts at 0.25 vCPU failed under ARM emulation. Repeat on native ARM with fresh TLS at the configured limits. Verify RDS memory, connections, credits, failover and backup under load. For routed tasks, independently review prefix list ownership, coverage, update process, quotas and ingress denials. The Single-AZ option is for synthetic pilots only.
- [ ] PROD-03B — Confirm spend, production account isolation and the managed database runner before provisioning. Verify AWS-specific privilege behavior, mTLS, health checks, backups, restore time, alert delivery, failover and rollback. Keep production login unchanged.
- [ ] PROD-04 — Verify tenant isolation, exact callbacks, delegated claims, verified email and real signed tokens. Hosted Phase 7C remains blocked by tenant availability.
- [ ] PROD-05 — Approve signup, account recovery, mobile requirements and staff review policy. Verify delivery and duplicate-account handling.
- [ ] PROD-06 — Verify application session cookies, revocation, rotation and private transport on approved hosted origins.
- [ ] PROD-07 — Reconcile the production web branch, preserve blog storage and retest both languages, login and disabled routes.
- [ ] PROD-08 — Exercise abuse limits, audit privacy, failure handling and emergency revocation.
- [ ] PROD-09 — Obtain separate release approval, test a restricted rollout and rehearse the return to identity-only access. Keep Phase 7I open pending isolated hosted verification.
