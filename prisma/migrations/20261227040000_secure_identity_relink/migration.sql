BEGIN;
ALTER TYPE "IdentityOperation" ADD VALUE 'relink';
ALTER TABLE "UserIdentity"
  ADD COLUMN "restoredAt" TIMESTAMP(3),
  ADD CONSTRAINT "UserIdentity_restored_boundary" CHECK (
    "restoredAt" IS NULL OR ("linkedAt" IS NOT NULL AND "linkedAt" = "restoredAt")
  );

ALTER TABLE "IdentityChallenge"
  ADD COLUMN "revokedSubject" TEXT,
  ADD COLUMN "revokedAt" TIMESTAMP(3),
  ADD COLUMN "revocationStartedAt" TIMESTAMP(3),
  DROP CONSTRAINT "IdentityChallenge_intent",
  ADD CONSTRAINT "IdentityChallenge_intent" CHECK (
    CASE WHEN "operation"::text IN ('link', 'relink') THEN
      ("targetIdentityId" IS NULL) = ("operation"::text = 'link') AND
      "requestedProvider" IS NOT NULL AND "proofSubject" = "initiatingSubject" AND
      ("candidateStartedAt" IS NULL OR "verifiedAt" IS NOT NULL) AND
      ("candidateVerifiedAt" IS NULL OR ("candidateStartedAt" IS NOT NULL AND "candidateSubject" IS NOT NULL)) AND
      ("status" <> 'consumed' OR "candidateVerifiedAt" IS NOT NULL)
    ELSE "targetIdentityId" IS NOT NULL AND "requestedProvider" IS NULL AND "candidateStartedAt" IS NULL END
  ),
  ADD CONSTRAINT "IdentityChallenge_restoration" CHECK (
    CASE WHEN "operation"::text = 'relink' THEN
      "revokedAt" IS NOT NULL AND "revokedSubject" IS NOT NULL AND
      "revokedSubject" <> "proofSubject" AND "targetIdentityId" <> "proofIdentityId" AND
      ("candidateSubject" IS NULL OR "candidateSubject" = "revokedSubject") AND
      ("revocationStartedAt" IS NULL OR "candidateVerifiedAt" IS NOT NULL) AND
      ("status" <> 'consumed' OR "revocationStartedAt" IS NOT NULL)
    ELSE "revokedAt" IS NULL AND "revokedSubject" IS NULL AND "revocationStartedAt" IS NULL END
  );

-- Keep all existing delivery records. A login can be restored more than once.
ALTER TABLE "IdentityLinkNotice"
  ADD COLUMN "id" TEXT,
  ADD COLUMN "restored" BOOLEAN NOT NULL DEFAULT false;
UPDATE "IdentityLinkNotice" SET "id" = "identityId";
ALTER TABLE "IdentityLinkNotice" DROP CONSTRAINT "IdentityLinkNotice_pkey", ADD PRIMARY KEY ("id");
CREATE INDEX "IdentityLinkNotice_identityId_idx" ON "IdentityLinkNotice" ("identityId");
COMMIT;
