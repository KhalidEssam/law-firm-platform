# Target firm LLC | Auth0 Phase 3

**Local implementation complete. Phase 4 provisioning remains pending.** This checklist concerns the new development tenant. Historical identity migration under AUTH-02 and staging evidence for the main audit remain separate.

## Reconciliation checklist

- [x] **3A. Catalog** — [Version 1](../src/authorization/catalog/index.ts) supplies 19 roles, 150 permissions and 401 explicit mappings. No category automatically grants new privileges to system administrators.
- [x] **3B. Names** — Use lowercase snake case for roles. At input boundaries accept only listed historical aliases such as `system admin`. Unknown claims confer no grants. Reject unknown names in management commands and ambiguous remote records during comparison. Keep the existing token claim namespace and permission spellings.
- [x] **3C. Grants** — Retain the prior 385 mappings and add 16 reviewed mappings across the roles below. Keep `system` outside human assignment.
- [x] **3D. Enforcement** — [Typed identifiers](../src/authorization/catalog/identifiers.ts) cover decorators, guards and policy checks. Permission-protected handlers check active local grants. The effective permissions must exist in the signed claims, active database mappings and catalog for the matching roles. Resource and identity policies continue to apply.
- [x] **3E. Role administration** — Both controllers use the [same service](../src/core/application/auth/role.service.ts) for changes. Require a different active system administrator with the operation grant. Lock account rows, recheck operator grants, protect the last active system administrator during role removal, and record each successful change in the same transaction.
- [x] **3F. Reconciliation** — [Compare roles](../src/authorization/role-policy.ts) against a complete paginated snapshot for an eligible original primary identity. Recheck identity and authority after the remote read. Record differences or failure. Never replace local assignments from an external snapshot.
- [x] **3G. PostgreSQL** — Apply missing catalog records in a serializable transaction. Block unexpected or archived records. The local apply command also refuses populated accounts. Existing grant revocations require separate review.
- [x] **3H. Regression and CI** — Verify alias handling, human and machine separation, grant drift, disabled mappings, operator revocation, remote ambiguity, pagination, reporting boundaries and document reviewer scope. Jest checks the manifest. The [HTTP suite](../test/support/request-contracts.ts) checks registered handler metadata and successful requests in CI.
- [x] **3I. Verification and handoff** — Verify all 406 handlers locally and generate the [offline Phase 4 manifest](auth0-phase4.review.json).
- [ ] **Phase 4** — Compare the manifest with a fresh tenant inventory, review application access and bootstrap assignments, then provision only approved differences. No provisioning was performed in Phase 3.

## Grant changes

| Role | Added grants |
| --- | --- |
| `system_admin` | `roles:read`, `roles:assign`, `roles:remove`, `roles:sync`, `manage:sla`, `read:compliance-reports`, `create:compliance-reports` |
| `admin` | `roles:read`, `documents:verify` |
| `verifier` | `documents:verify` |
| `finance_admin` | `read:reports`, `read:financial-reports`, `create:financial-reports` |
| `compliance_officer` | `read:reports`, `read:compliance-reports`, `create:compliance-reports` |

A verifier can review eligible documents and read restricted review history under existing document policies. No new deletion, payment, settlement or refund powers are included. A standalone finance administrator sees financial reports only. A standalone compliance officer sees compliance reports only. Multi-role accounts retain the report types allowed by their other authorized roles.

## Client and operator changes

| Endpoint | Required authorization and behavior |
| --- | --- |
| `GET /roles`, `GET /admin/roles/**` | `admin` or `system_admin` with `roles:read`. The deprecated list returns active human role names. |
| `POST /roles/assign` | Deprecated external-subject adapter. Resolves the subject and maps the role name or Auth0 role ID into the same local assignment policy. |
| `POST /admin/roles/users/:userId/assign` | `system_admin` with `roles:assign`. Use a local account ID and canonical role name. |
| `DELETE /admin/roles/users/:userId/roles/:roleName` | `system_admin` with `roles:remove`. |
| `POST /admin/roles/users/:userId/sync` | `system_admin` with `roles:sync`. Returns `differences.missingInAuth0` and `differences.onlyInAuth0`. It makes no assignment changes. |

Generic user-edit permissions no longer authorize role changes. Use explicit assignment and removal for reviewed differences. No human accounts or initial administrator credentials are created by the catalog. Plan a separately reviewed first-administrator bootstrap before enabling administration.

Leave `AUTH0_ROLE_WRITES_ENABLED` unset or false. Assignment and removal record pending delivery in the audit log. Optional remote delivery records the outcome separately. Pending and failed items need review. There is no automatic retry. Phase 3 exercised remote behavior using test doubles only.

## Local evidence

| Measurement | Before | After |
| --- | ---: | ---: |
| Repository role definitions | 16 | 19 |
| Repository permissions | 142 | 150 |
| Repository mappings | 385 | 401 |
| Local PostgreSQL roles | 16 | 19 |
| Local PostgreSQL permissions | 76 | 150 |
| Local PostgreSQL mappings | 283 | 401 |
| Local account assignments | 0 | 0 |
| Handlers blocked by missing catalog permissions | 13 | 0 |

The local database received only the additive catalog update. The configured database run used signed test tokens, exercised **406/406 handlers in 3,082 requests**, and verified rollback across 74 tables. A separate disposable PostgreSQL run covered all 406 handlers across 3,131 requests, including concurrency and migration scenarios. The metadata inventory found 18 distinct role names and 133 distinct permissions used directly in controllers. The remaining role, `provider_manager`, is used in organization persistence. Some permissions are checked below the controller layer.

Verification included 523 Jest tests, 72 PostgreSQL identity tests, 15 billing integration tests, supplemental consultation, legal opinion, litigation, call and support suites, TypeScript, ESLint and the Nest build. Authentication, storage and payment providers were simulated. These results do not establish staging behavior, authenticated live sign-in or live role delivery.

## Repeatable commands

| Command | Purpose |
| --- | --- |
| `npm run auth:catalog` | Read-only inventory of `127.0.0.1:5432/exoln_lex_local` |
| `npm run auth:catalog -- --check` | Fail if any catalog entries differ or archived rows require review |
| `npm run auth:catalog -- --apply-local` | Add missing entries to an empty local project database after reviewing the inventory |
| `npm run --silent auth:manifest` | Print the proposed catalog as JSON without contacting Auth0 |
| `npm test -- --runInBand` | Unit tests and manifest consistency |
| `npm run test:auth:postgres` | Disposable identity and reconciliation tests |
| `npm run test:ownership:postgres` | Full HTTP suite on a disposable cluster |
| `npm run test:ownership:postgres -- --local-rollback` | Empty local project database, serial fixtures, rollback and fingerprint comparison |

The manifest targets `rwaq.eu.auth0.com` and `urn:target-firm:api`. It contains 18 human roles, 145 permissions and 392 mappings. The internal `system` role and five machine-only permissions are excluded. Review those separately before authorizing service clients. Application scopes such as `read:users` belong to the custom API and are separate from identically spelled Management API scopes.

Keep the current identity-only web login, backend runtime credentials and Auth0 configuration unchanged until their separate rollout phases.
