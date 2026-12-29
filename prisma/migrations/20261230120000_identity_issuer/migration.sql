BEGIN;
SET LOCAL lock_timeout = '5s';
-- Empty issuer quarantines historical subjects until their provenance is verified.
-- Never infer it from the deployment environment, provider name or email.
ALTER TABLE "UserIdentity" ADD COLUMN issuer TEXT NOT NULL DEFAULT '';
ALTER TABLE "UserIdentity" ALTER COLUMN issuer DROP DEFAULT;
UPDATE "UserIdentity" SET "reviewState"='historical' WHERE "reviewState" IN ('current','reviewed');
ALTER TABLE "LegacyIdentityReservation" ADD COLUMN issuer TEXT NOT NULL DEFAULT '';
ALTER TABLE "LegacyIdentityReservation" ALTER COLUMN issuer DROP DEFAULT;
ALTER TABLE "LegacyIdentityReservation" DROP CONSTRAINT "LegacyIdentityReservation_pkey",
  ADD PRIMARY KEY (issuer,subject);
DROP INDEX "UserIdentity_providerUserId_key";
DROP INDEX "UserIdentity_provider_providerUserId_key";
CREATE UNIQUE INDEX "UserIdentity_issuer_providerUserId_key" ON "UserIdentity"(issuer,"providerUserId");
CREATE INDEX "UserIdentity_providerUserId_idx" ON "UserIdentity"("providerUserId");
-- Keep the single active primary per account. Reject cross-issuer links even
-- if application code skips the challenge check. Serialize on the owner.
CREATE OR REPLACE FUNCTION guard_reserved_subject() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.issuer = '' OR (TG_OP = 'UPDATE' AND OLD.issuer <> '' AND NEW.issuer <> OLD.issuer) THEN
    RAISE EXCEPTION 'Missing or changed identity issuer';
  END IF;
  PERFORM 1 FROM "User" WHERE id=NEW."userId" FOR UPDATE;
  IF EXISTS (SELECT 1 FROM "LegacyIdentityReservation" WHERE subject=NEW."providerUserId"
    AND issuer IN ('',NEW.issuer) AND "userId"<>NEW."userId") THEN
    RAISE EXCEPTION 'Conflicting historical subject owner';
  END IF;
  IF EXISTS (SELECT 1 FROM "UserIdentity" WHERE id<>NEW.id AND
    ((issuer='' AND "providerUserId"=NEW."providerUserId") OR
    ("userId"=NEW."userId" AND issuer NOT IN ('',NEW.issuer)))) THEN
    RAISE EXCEPTION 'Unresolved or conflicting issuer';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER "UserIdentity_reserved_owner" ON "UserIdentity";
CREATE TRIGGER "UserIdentity_reserved_owner" BEFORE INSERT OR UPDATE OF issuer,"providerUserId","userId"
  ON "UserIdentity" FOR EACH ROW EXECUTE FUNCTION guard_reserved_subject();
COMMIT;
