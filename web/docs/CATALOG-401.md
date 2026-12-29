# Public membership catalog investigation

The anonymous list failure is reproducible directly on the local Nest origin, independently of Next.js. The strongest explanation is the older route order in the running API. No backend process was restarted, instrumented or modified to test this.

| Read-only observation | Result |
|---|---|
| GET /health/live | 200 |
| GET /memberships/tiers without cookies or bearer | 401 on both localhost and 127.0.0.1 port 3000 |
| GET /memberships/tiers/1 | 404 |
| GET /memberships/tiers/1/services | 200 |
| GET /api/docs-json | The running API lists /memberships/{id} before /memberships/tiers. |
| Local Node listener on port 3000 | Started December 27, 2026 at 23:09 local time, before the membership route-order fix. |

In the earlier controller at `0c31779`, protected GET `:id` at line 284 precedes public GET `tiers` at line 305. That ordering allows the single segment `tiers` to match the protected route before the public handler. The change in `9d0ac70` at 23:51 local time moved the literal route first. At `5eb9163`, [the controller](../../src/interface/http/membership.controller.ts#L322) puts public GET `tiers` at line 323 and protected GET `:id` at line 350. The [allowlist](../../src/auth/public-routes.ts) and [signed ownership suite](../../test/ownership.postgres.ts#L98) also specify anonymous access. Process time and the published route order support the diagnosis. They do not prove which handler processed the live request.

The frontend continues to request only the public catalog with no credentials, even after account sign-in. It displays an unavailable state for a denial and never converts it into an empty catalog, zero price or forced sign-in. No alternate route, token or database workaround is used.

When a matching API instance is available, verify an anonymous 200 with a valid `{ tiers }` envelope, then check a returned active tier, its service references and a selected quota. Recheck on the signed-in and public pages. Confirming the runtime handler or restarting the API remains separate from this frontend work.
