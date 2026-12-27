BEGIN;

-- No automatic repairs. Evaluate the same records that the constraints will cover.
LOCK TABLE "User", "UserIdentity" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "UserIdentity"
    GROUP BY "providerUserId" HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Review duplicate identity subjects (including revoked links) before applying AUTH-02';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "UserIdentity"
    WHERE ("deletedAt" IS NOT NULL AND "isPrimary") OR btrim("providerUserId") = ''
  ) THEN
    RAISE EXCEPTION 'Review revoked primary identities and blank subjects before applying AUTH-02';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "UserIdentity"
    WHERE "deletedAt" IS NULL
    GROUP BY "userId" HAVING count(*) FILTER (WHERE "isPrimary") <> 1
  ) THEN
    RAISE EXCEPTION 'Review accounts with zero or multiple active primary identities before applying AUTH-02';
  END IF;

  IF EXISTS (
    SELECT 1 FROM "User" u JOIN "UserIdentity" i ON u."auth0Id" = i."providerUserId"
    WHERE u."id" <> i."userId"
  ) THEN
    RAISE EXCEPTION 'Review conflicting legacy and linked identity owners before applying AUTH-02';
  END IF;
END $$;

-- One trusted Auth0 issuer. The full subject remains reserved after revocation.
CREATE UNIQUE INDEX "UserIdentity_providerUserId_key" ON "UserIdentity" ("providerUserId");
DROP INDEX IF EXISTS "UserIdentity_providerUserId_idx";
CREATE UNIQUE INDEX "UserIdentity_active_primary_key" ON "UserIdentity" ("userId")
  WHERE "isPrimary" AND "deletedAt" IS NULL;
ALTER TABLE "UserIdentity"
  ADD CONSTRAINT "UserIdentity_primary_is_active" CHECK (NOT "isPrimary" OR "deletedAt" IS NULL),
  ADD CONSTRAINT "UserIdentity_subject_present" CHECK (btrim("providerUserId") <> '');

COMMIT;
