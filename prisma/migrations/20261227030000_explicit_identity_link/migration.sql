BEGIN;
ALTER TYPE "IdentityOperation" ADD VALUE 'link';
ALTER TABLE "UserIdentity" ADD COLUMN "linkedAt" TIMESTAMP(3);
ALTER TABLE "IdentityChallenge"
  ALTER COLUMN "targetIdentityId" DROP NOT NULL,
  ADD COLUMN "requestedProvider" "AuthProvider",
  ADD COLUMN "candidateStartedAt" TIMESTAMP(3),
  ADD COLUMN "candidateVerifiedAt" TIMESTAMP(3),
  ADD COLUMN "candidateSubject" TEXT,
  ADD COLUMN "candidateHint" TEXT,
  ADD CONSTRAINT "IdentityChallenge_intent" CHECK (
    CASE WHEN "operation"::text = 'link' THEN
      "targetIdentityId" IS NULL AND "requestedProvider" IS NOT NULL AND
      "proofSubject" = "initiatingSubject" AND
      ("candidateStartedAt" IS NULL OR "verifiedAt" IS NOT NULL) AND
      ("candidateVerifiedAt" IS NULL OR ("candidateStartedAt" IS NOT NULL AND "candidateSubject" IS NOT NULL)) AND
      ("status" <> 'consumed' OR "candidateVerifiedAt" IS NOT NULL)
    ELSE "targetIdentityId" IS NOT NULL AND "requestedProvider" IS NULL AND "candidateStartedAt" IS NULL END
  );

CREATE TABLE "IdentityLinkNotice" (
  "identityId" TEXT PRIMARY KEY REFERENCES "UserIdentity"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "recipient" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sentAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3)
);
CREATE INDEX "IdentityLinkNotice_sentAt_cancelledAt_nextAttemptAt_idx"
  ON "IdentityLinkNotice" ("sentAt","cancelledAt","nextAttemptAt");

COMMIT;
