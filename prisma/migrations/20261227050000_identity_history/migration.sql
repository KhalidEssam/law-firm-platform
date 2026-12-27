BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE "User", "UserIdentity" IN SHARE ROW EXCLUSIVE MODE;

-- A mirror value never authorizes a login. Preserve reservations independently
-- of deletion, primary changes and revocation. Do not merge or backfill links.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" u JOIN "UserIdentity" i
    ON u."auth0Id" = i."providerUserId" WHERE u.id <> i."userId") THEN
    RAISE EXCEPTION 'Conflicting historical subject owners require review';
  END IF;
  IF EXISTS (SELECT 1 FROM "UserIdentity" WHERE "deletedAt" IS NULL
    GROUP BY "userId" HAVING count(*) FILTER (WHERE "isPrimary") <> 1) THEN
    RAISE EXCEPTION 'Active identities require exactly one primary before cutover';
  END IF;
END $$;

CREATE TABLE "LegacyIdentityReservation" (
  "subject" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL UNIQUE
);
INSERT INTO "LegacyIdentityReservation" ("subject","userId")
  SELECT "auth0Id","id" FROM "User" WHERE "auth0Id" IS NOT NULL;

-- Fail loudly on old binaries attempting to write a new mirror value.
CREATE FUNCTION freeze_legacy_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW."auth0Id" IS NOT NULL) OR
     (TG_OP = 'UPDATE' AND NEW."auth0Id" IS DISTINCT FROM OLD."auth0Id") THEN
    RAISE EXCEPTION 'Legacy identity field is frozen';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "User_freeze_legacy_subject" BEFORE INSERT OR UPDATE OF "auth0Id"
  ON "User" FOR EACH ROW EXECUTE FUNCTION freeze_legacy_subject();

CREATE TYPE "IdentityReviewState" AS ENUM ('current','historical','reviewed','held');
ALTER TABLE "UserIdentity" ADD COLUMN "reviewState" "IdentityReviewState" NOT NULL DEFAULT 'current';
-- Neither a matching legacy mirror nor primary status proves how a login was linked.
-- Keep removed historical links out of self-service pending review, too.
UPDATE "UserIdentity" i SET "reviewState" = 'historical'
WHERE i."linkedAt" IS NULL OR NOT EXISTS (
  SELECT 1 FROM "AuditLog" a
  WHERE a."userId" = i."userId" AND a."entityId" = i.id
    AND a."action" IN ('IDENTITY_LINKED','IDENTITY_RELINKED')
);

ALTER TABLE "UserIdentity" ADD CONSTRAINT "UserIdentity_held_inactive"
  CHECK ("reviewState" <> 'held' OR ("deletedAt" IS NOT NULL AND NOT "isPrimary"));

-- Releasing a removed method for future proof cannot itself reactivate it.
ALTER TABLE "UserIdentity" ADD CONSTRAINT "UserIdentity_reviewed_session"
  CHECK ("reviewState" <> 'reviewed' OR "deletedAt" IS NOT NULL OR
    ("linkedAt" IS NOT NULL AND "restoredAt" IS NOT NULL));

CREATE FUNCTION guard_reserved_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM "LegacyIdentityReservation"
             WHERE subject = NEW."providerUserId" AND "userId" <> NEW."userId") THEN
    RAISE EXCEPTION 'Conflicting historical subject owner';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "UserIdentity_reserved_owner" BEFORE INSERT OR UPDATE OF "providerUserId","userId"
  ON "UserIdentity" FOR EACH ROW EXECUTE FUNCTION guard_reserved_subject();
COMMIT;
