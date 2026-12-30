BEGIN;
CREATE TABLE "LoginTransaction" (
 "stateHash" TEXT PRIMARY KEY, "browserHash" TEXT NOT NULL, issuer TEXT NOT NULL, "clientId" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "expiresAt" TIMESTAMP(3) NOT NULL, "consumedAt" TIMESTAMP(3)
);
CREATE INDEX "LoginTransaction_expiresAt_idx" ON "LoginTransaction" ("expiresAt");
CREATE TABLE "SessionEpoch" (key TEXT PRIMARY KEY, version INTEGER NOT NULL, "changedAt" TIMESTAMP(3) NOT NULL);
CREATE TABLE "ApplicationSession" (
 id TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "identityId" TEXT NOT NULL REFERENCES "UserIdentity"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 issuer TEXT NOT NULL, subject TEXT NOT NULL, "clientId" TEXT NOT NULL, roles TEXT[] NOT NULL, permissions TEXT[] NOT NULL,
 "identityVersion" INTEGER NOT NULL, "securityVersion" INTEGER NOT NULL,
 "authenticatedAt" TIMESTAMP(3) NOT NULL, "mfaAt" TIMESTAMP(3),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "idleExpiresAt" TIMESTAMP(3) NOT NULL, "absoluteExpiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3), "revocationReason" TEXT,
 CHECK ("idleExpiresAt" <= "absoluteExpiresAt")
);
CREATE INDEX "ApplicationSession_userId_revokedAt_idx" ON "ApplicationSession" ("userId","revokedAt");
CREATE INDEX "ApplicationSession_identityId_revokedAt_idx" ON "ApplicationSession" ("identityId","revokedAt");
CREATE INDEX "ApplicationSession_absoluteExpiresAt_idx" ON "ApplicationSession" ("absoluteExpiresAt");
CREATE TABLE "SessionCredential" (
 digest TEXT PRIMARY KEY, "sessionId" TEXT NOT NULL REFERENCES "ApplicationSession"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 "issuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "consumedAt" TIMESTAMP(3)
);
CREATE INDEX "SessionCredential_sessionId_idx" ON "SessionCredential" ("sessionId");
CREATE UNIQUE INDEX "SessionCredential_one_active" ON "SessionCredential" ("sessionId") WHERE "consumedAt" IS NULL;
CREATE TABLE "SessionEvent" (
 id TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text, "sessionId" TEXT NOT NULL REFERENCES "ApplicationSession"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 kind TEXT NOT NULL, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "SessionEvent_sessionId_createdAt_idx" ON "SessionEvent" ("sessionId","createdAt");

-- All identity writers, including review and restoration, share this transaction boundary.
CREATE FUNCTION invalidate_application_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  account BOOLEAN := TG_TABLE_NAME = 'User';
  stamp TIMESTAMP(3) := clock_timestamp() AT TIME ZONE 'UTC';
BEGIN
  INSERT INTO "SessionEpoch" (key,version,"changedAt")
  VALUES ((CASE WHEN account THEN 'account:' ELSE 'identity:' END) || OLD.id,1,stamp)
  ON CONFLICT (key) DO UPDATE SET version="SessionEpoch".version+1, "changedAt"=stamp;
  WITH invalidated AS (
    UPDATE "ApplicationSession" SET "revokedAt"=stamp, "revocationReason"='security_change'
    WHERE "revokedAt" IS NULL AND
      (CASE WHEN account THEN "userId" ELSE "identityId" END)=OLD.id
    RETURNING id
  ) INSERT INTO "SessionEvent" ("sessionId",kind) SELECT id,'security_change' FROM invalidated;
  RETURN NEW;
END $$;
CREATE TRIGGER application_account_change AFTER UPDATE ON "User" FOR EACH ROW
WHEN ((OLD."profileStatus", OLD."deletedAt") IS DISTINCT FROM (NEW."profileStatus", NEW."deletedAt"))
EXECUTE FUNCTION invalidate_application_sessions();
CREATE TRIGGER application_identity_change AFTER UPDATE ON "UserIdentity" FOR EACH ROW
WHEN ((OLD."deletedAt",OLD."reviewState",OLD."linkedAt",OLD."restoredAt",OLD."userId",OLD.issuer,OLD."providerUserId",OLD.provider)
 IS DISTINCT FROM (NEW."deletedAt",NEW."reviewState",NEW."linkedAt",NEW."restoredAt",NEW."userId",NEW.issuer,NEW."providerUserId",NEW.provider))
EXECUTE FUNCTION invalidate_application_sessions();
COMMIT;
