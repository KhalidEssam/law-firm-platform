# AUTH-02 Phase 3 — Local inventory and migration rehearsal

**27 December 2026 · PostgreSQL 16.9 · Prisma CLI 7.1.0**

**Original rehearsal with 12 migrations.** The configured local database contained no accounts. There is no local identity history to migrate from this snapshot. The schema differences documented below describe the original 12-migration run.

**Subsequent local setup.** [Migration 13](../prisma/migrations/20261227060000_align_prisma_schema/migration.sql) brought the separate fresh local database into agreement with Prisma. The schema comparison returned exit code 0. All 70 models were readable and the NestJS readiness check passed. Populated upgrades remain a separate release check.

## Source inventory and isolation

The configured local `exoln_lex` database was accessed with read-only PostgreSQL sessions. The initial snapshot was taken at 20:57 UTC. A follow-up read confirmed the source retained five migration records, zero failed migrations and no Phase 3 reservation table. No migration, history repair, seed, account decision or schema change ran on the source.

| Source measurement | Count |
|---|---:|
| Public tables including Prisma history | 68 |
| Applied migrations | 5 |
| Users | 0 |
| Identity records including revoked logins | 0 |
| Legacy subjects | 0 |
| User role assignments | 0 |
| Accounts blocked by historical review | 0 |

A consistent PostgreSQL dump streamed through memory into a separate password-protected loopback cluster. The cluster system identifier, port and temporary data directory were checked before writes. The rehearsal matched the source version, collation, character classification and time zone. Restore excluded ownership and privileges. It did not exercise production permissions, Auth0, email, remote systems or production-scale locks. All temporary clusters were stopped and removed. No dump file was retained.

## Existing database upgrade

1. The five recorded migration checksums matched the repository. Seven migrations were pending, including [the payment method migration](../prisma/migrations/20251030113703_add_payment_method/migration.sql) and six identity migrations.
2. Normal deployment on the unmodified copy failed with Prisma `P3018` and PostgreSQL `42701`. The payment columns already existed. Both `deletedAt` and `updatedAt` were nullable timestamps without time zone at precision 3 with no default. The non-null boolean `isActive` defaulted to false. All three definitions matched the migration.
3. On the copy only, marking that migration applied allowed deployment to continue. All 12 migrations were then recorded as applied, with one rolled-back attempt and no failed or pending migrations. Prisma status and a second deployment succeeded.
4. The copy gained `IdentityChallenge`, `IdentityLinkNotice` and `LegacyIdentityReservation`. Row counts and normalized row fingerprints matched across all 67 original application tables, excluding the new review-state field. The release check exited 0 with zero accounts.

**Do not carry this migration-history repair over to a fresh database.** It was specific to the inspected copy. If another populated environment needs an upgrade, inspect its own schema, checksums, data and migration history before deciding how to proceed.

## Synthetic review test

A second isolated copy received six fictional accounts before migration. This run confirmed that recognizing the already-present payment columns before deployment avoided the failed attempt. All 12 migrations were recorded with zero rolled-back attempts. Original application rows were preserved.

| Synthetic measurement | Result |
|---|---:|
| Accounts | 6 |
| Identity rows, including one revoked | 6 |
| Legacy reservations preserved | 5 of 5 |
| Reservations with changed owners | 0 |
| Identities marked historical | 6 |
| Active accounts losing existing login access pending review | 3 |
| Additional active legacy-only account needing recovery | 1 |
| Blocked accounts | 4 |
| New active eligible logins, challenges or queued notices | 0 |

The [release check](../scripts/auth0/identity-history.ts) returned exit code 2 as expected. The suspended account and the pending local-only account accounted for the other two cases. These are synthetic results only. No user was approved, recovered or held during this rehearsal.

## Clean installation and remaining drift

Two independent clean runs began with zero public tables and used no project database credentials. Each applied all 12 migrations in order, produced 71 public tables, passed Prisma migration status, accepted a repeat deployment and passed the empty identity inventory. No manual history adjustment was needed.

After initializing the fresh local database, point the project's database configuration at that new target and verify the destination before running the normal setup commands.

```sh
npx prisma migrate deploy
npx prisma migrate status
npx prisma generate
npx prisma migrate diff --from-config-datasource --to-schema=prisma/schema.prisma --exit-code
```

The final comparison against [the Prisma schema](../prisma/schema.prisma) returned exit code 2 in both clean rehearsals. The generated comparison included `ALTER TABLE` statements for 35 distinct tables and additional index changes. There were no missing model tables. Comparing the generated client's scalar fields with the installed columns confirmed eight missing fields.

| Table | Missing columns |
|---|---|
| `LegalOpinionRequest` | `slaDeadline`, `slaStatus` |
| `ServiceRequest` | `slaDeadline`, `slaStatus` |
| `LitigationCase` | `slaDeadline`, `slaStatus` |
| `CallRequest` | `slaDeadline`, `slaStatus` |

Other differences include enum conversions for `ConsultationRequest.slaStatus`, `AuditLog.entityType`, `Notification.relatedEntityType` and `PaymentMethod.type`. Prisma also proposed indexes on `User.profileStatus`, `createdAt`, `subscriptionTier` and `deletedAt`. The comparison proposed dropping and recreating some columns. **Do not execute that generated diff directly.** No diff SQL was applied.

## Release decision

- The empty local database has no historical cases to adjudicate. The rehearsal used only disposable databases. The subsequent local setup preserved the original database.
- Keep [DEPLOY-02](AUDIT_FINDINGS_AND_FIXES.md) open for reviewed forward migrations, safe type conversions, backfills and representative application queries on both clean and upgraded schemas.
- Keep AUTH-02 open for host integration, authenticated staging verification and any populated environment's [individual inventory and ownership review](AUTH_02_IDENTITY_HISTORY.md). The empty local check cannot establish readiness for an environment with users.
