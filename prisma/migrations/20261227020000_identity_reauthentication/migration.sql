BEGIN;

CREATE TYPE "IdentityOperation" AS ENUM ('unlink', 'set_primary');
CREATE TYPE "IdentityChallengeStatus" AS ENUM ('pending', 'verifying', 'verified', 'consumed', 'cancelled', 'expired', 'failed');

CREATE TABLE "IdentityChallenge" (
  "id" TEXT PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "operation" "IdentityOperation" NOT NULL,
  "targetIdentityId" TEXT NOT NULL,
  "proofIdentityId" TEXT NOT NULL,
  "proofSubject" TEXT NOT NULL,
  "connection" TEXT NOT NULL,
  "issuer" TEXT NOT NULL,
  "initiatingSubject" TEXT NOT NULL,
  "sessionHash" TEXT NOT NULL,
  "stateHash" TEXT NOT NULL,
  "browserHash" TEXT NOT NULL,
  "status" "IdentityChallengeStatus" NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "verifiedAt" TIMESTAMP(3),
  "consumedAt" TIMESTAMP(3),
  CHECK ("operation" <> 'unlink' OR "targetIdentityId" <> "proofIdentityId"),
  CHECK ("status" NOT IN ('verified', 'consumed') OR "verifiedAt" IS NOT NULL),
  CHECK (("status" = 'consumed') = ("consumedAt" IS NOT NULL))
);
CREATE UNIQUE INDEX "IdentityChallenge_stateHash_key" ON "IdentityChallenge" ("stateHash");
CREATE UNIQUE INDEX "IdentityChallenge_one_open" ON "IdentityChallenge" ("userId")
  WHERE "status" IN ('pending', 'verifying', 'verified');
CREATE INDEX "IdentityChallenge_userId_createdAt_idx" ON "IdentityChallenge" ("userId", "createdAt");
CREATE INDEX "IdentityChallenge_expiresAt_idx" ON "IdentityChallenge" ("expiresAt");

COMMIT;
