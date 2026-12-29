# Target firm LLC | Auth0 Phase 4

Development catalog reconciliation for `rwaq.eu.auth0.com`, audience `urn:target-firm:api`. Only the [custom API](https://manage.auth0.com/dashboard/eu/rwaq/apis/6b33dcfa7536039d7eef1ef8/settings) and [tenant roles](https://manage.auth0.com/dashboard/eu/rwaq/roles) are managed. The [reviewed manifest](auth0-phase4.review.json) lists every scope, description and mapping.

## Execution record

| Stage | Roles | API scopes | Mappings | Proposed additions (roles / scopes / mappings) |
| --- | ---: | ---: | ---: | --- |
| First read-only plan | 0 | 0 | 0 | 18 / 145 / 392 |
| Resume plan after blocked membership reads | 18 | 145 | 0 | 0 / 0 / 392 |
| Apply readback | 18 | 145 | 392 | 0 / 0 / 0 |
| Independent verification | 18 | 145 | 392 | 0 / 0 / 0 |
| Final dry run | 18 | 145 | 392 | 0 / 0 / 0 |

All comparisons were conflict-free. The first apply stopped on HTTP 403 before mapping any permissions. Auth0 required separate user and group membership reads. After approval we added only `read:role_members` and `read:group_roles` to the temporary client and generated a fresh plan. The tool now requires both up front. The second apply preserved the previously created objects.

SHA-256 values cover parsed JSON serialized by the CLI. They identify this run and will differ if an Auth0 ID or configuration changes.

| Artifact | SHA-256 |
| --- | --- |
| Manifest v1 | `164338de2fbd8f782116cce8da65fcc33054c307dca0c75176d4e41ed0d9cd10` |
| Initial plan | `fd8b2af2c118faedbb3b31edd9b5b48c8f8cef8c3c464a728bd7c2f0c87f9a05` |
| Resume plan | `454fbb767dc811bf5bcfbf23dd1d5e2482b9870af2997ab76ca21adc00b49630` |
| Final state | `28562f2b07466b00d16c9f1f0940c136fc3887e61f5c29934f7cc5df79c8613b` |

## Checklist

- [x] **4A** Validate the pinned API, [catalog](../src/authorization/catalog/index.ts), reviewed checksum, names and counts. The local `system` role and five machine-only scopes remain excluded.
- [x] **4B** Isolate temporary Management API access. No additional permissions for NestJS or the web client.
- [x] **4C** Inspect RS256, RBAC, access-token permissions, per-app policies, application grants, role identities, mappings and direct user and enterprise group assignments. The test application had one client grant with an empty scope list. The dashboard confirmed automatic future permissions were unchecked. Auth0 omitted the false flag and the empty initial API scope collection.
- [x] **4D** Compare before writing. Reject drift, unexpected grants, assigned roles and duplicate or noncanonical records. Retain only assignment flags.
- [x] **4E** Populate the complete scope list and read it back. Auth0's [scope update](https://auth0.com/docs/get-started/apis/add-api-permissions) replaces the collection. Avoid simultaneous tenant edits during this operation.
- [x] **4F** Create 18 empty roles and retain their Auth0 IDs in the local report.
- [x] **4G** Add the 392 [role permissions](https://auth0.com/docs/manage-users/access-control/configure-core-rbac/roles/add-permissions-to-roles) in batches of up to 50. Check membership and exact mappings between batches. Process administrative roles last.
- [x] **4H** Independent verification and the final dry run matched the apply checksum. All five reports had identical custom API settings and grant fingerprints. No direct user or group assignments were found. The 25 new regression cases passed with all 548 Jest tests across 35 suites. Local PostgreSQL exercised 406/406 handlers across 3,082 requests and verified rollback across 74 tables. The database catalog check found no differences. TypeScript and Nest build passed. ESLint had zero errors and 2,787 warnings across the repository.
- [x] **4I** On 2026-12-29 Auth0 confirmed deletion of the temporary eight-scope Management API grant. The client showed zero permissions before removal. The refreshed dashboard and the application inventory both confirmed that `Target firm LLC Phase 4 (Temporary)` was gone. The separate NestJS client retained its three permissions. Removed the isolated credential file and local connector state, then verified their absence. Retained sanitized reports outside Git and rechecked the identity-only redirect.

The deleted client cannot obtain new tokens. [Auth0 Management API access tokens](https://auth0.com/docs/secure/tokens/access-tokens/management-api-access-tokens) already issued can remain valid until expiry. The CLI held tokens in memory and did not include them in the reports.

No user bootstrap, application authorization, Auth0 Action, production rollout or account migration is included. The public login redirect returned HTTP 307 to the existing web client with `openid`, code flow, S256 PKCE, the original callback and no audience. No sign-in was completed. The HTTP tests used signed test tokens. Runtime tenant integration, signed application claims and staging remain separate.

## Reconciliation and recovery

Use the [CLI](../scripts/auth0/provision.ts) only for this development catalog before assigning users. The [API adapter](../scripts/auth0/provision-api.ts) requests five read scopes for inventory and adds three write scopes for apply. A newly approved temporary machine client needs `read:resource_servers`, `read:client_grants`, `read:roles`, `read:role_members`, `read:group_roles`, `update:resource_servers`, `create:roles` and `update:roles`. It needs no user edits, grant edits or deletes.

Supply its domain, client ID and secret as `AUTH0_DOMAIN`, `AUTH0_CLIENT_ID` and `AUTH0_CLIENT_SECRET` through the isolated, ignored `.tmp/auth0-phase4/.env.local` file. Set `AUTH0_PHASE4_EXPECTED_CLIENT` separately to its verified public ID. Keep the project runtime environment unchanged.

1. Run `npm run auth:provision:plan`. Inspect the sanitized inventory, changes and conflicts saved under `.tmp/auth0-phase4/<sha>.json`. The current test client grant and API ID are pinned. Review any changed baseline separately.
2. Only after approval, run `npm run auth:provision:apply -- <sha>`. The [reconciler](../scripts/auth0/provision-catalog.ts) recomputes the full plan before writing. A checksum binds the plan to the reviewed state. It does not authorize the operator.
3. Run `npm run auth:provision:verify` and repeat the plan. Require exact equality and zero changes. Compare the application grant fingerprint and settings fingerprint with the initial snapshot.
4. If interrupted, inspect the timestamped JSONL journal and repeat step 1. An operation with a start entry only may have succeeded remotely. Verify before retrying. A changed inventory invalidates the previous approval. Investigate any assignment or unexpected grant with the tenant administrator.
5. Never automatically delete roles or replace the API with an old snapshot. If reversal is needed, freeze concurrent edits and compare current permissions, users, groups and application access with the saved inventory. Separately review removal of only the newly introduced mappings, unused roles and scopes, in that order. Verify again.
6. Revoke the temporary grant, remove the temporary client and clear its credentials. Preserve only sanitized evidence. Keep `AUTH0_ROLE_WRITES_ENABLED` disabled and the web application in identity-only mode.
