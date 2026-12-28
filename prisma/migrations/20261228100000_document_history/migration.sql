-- CreateEnum
CREATE TYPE "DocumentReviewStatus" AS ENUM ('unknown', 'not_requested', 'pending', 'verified', 'rejected', 'expired');

-- CreateEnum
CREATE TYPE "DocumentOperationState" AS ENUM ('pending', 'uploading', 'uploaded', 'committed', 'failed', 'retry_pending', 'reconciliation_required');

ALTER TABLE "Document" RENAME COLUMN "reviewStatus" TO "legacyReviewStatus";
-- AlterTable
ALTER TABLE "Document" ADD COLUMN "legacyIsVerified" BOOLEAN, ADD COLUMN "assetId" TEXT,
ADD COLUMN     "checksum" TEXT,
ADD COLUMN     "currentVersion" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "reviewRevision" INTEGER NOT NULL DEFAULT 0,

ADD COLUMN     "reviewStatus" "DocumentReviewStatus" NOT NULL DEFAULT 'not_requested',
ALTER COLUMN "fileUrl" DROP NOT NULL;

-- CreateTable
CREATE TABLE "DocumentStorageOperation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "objectKey" TEXT NOT NULL,
    "checksum" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "requestType" TEXT,
    "requestId" TEXT,
    "state" "DocumentOperationState" NOT NULL DEFAULT 'pending',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL,
    "assetId" TEXT,
    "storageVersion" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentStorageOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentVersion" (
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "fileType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "category" TEXT,
    "checksum" TEXT,
    "storageProvider" TEXT,
    "objectKey" TEXT,
    "assetId" TEXT,
    "resourceType" TEXT,
    "deliveryMode" TEXT,
    "storageVersion" TEXT,
    "uploadedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DocumentVersion_pkey" PRIMARY KEY ("documentId","version")
);

-- CreateTable
CREATE TABLE "DocumentEvent" (
    "sequence" BIGSERIAL NOT NULL,
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "actorId" TEXT,
    "kind" TEXT NOT NULL,
    "correlationId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentEvent_pkey" PRIMARY KEY ("sequence")
);

-- CreateTable
CREATE TABLE "DocumentReview" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "revision" INTEGER NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "previous" "DocumentReviewStatus" NOT NULL,
    "decision" "DocumentReviewStatus" NOT NULL,
    "reason" TEXT,
    "notes" TEXT,
    "correlationId" TEXT NOT NULL,
    "reviewedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentReview_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DocumentStorageOperation_documentId_key" ON "DocumentStorageOperation"("documentId");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentStorageOperation_objectKey_key" ON "DocumentStorageOperation"("objectKey");

-- CreateIndex
CREATE INDEX "DocumentStorageOperation_state_nextAttemptAt_idx" ON "DocumentStorageOperation"("state", "nextAttemptAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentStorageOperation_userId_requestKey_key" ON "DocumentStorageOperation"("userId", "requestKey");

-- CreateIndex
CREATE INDEX "DocumentEvent_documentId_sequence_idx" ON "DocumentEvent"("documentId", "sequence");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentReview_documentId_revision_key" ON "DocumentReview"("documentId", "revision");

-- AddForeignKey
ALTER TABLE "DocumentVersion" ADD CONSTRAINT "DocumentVersion_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentEvent" ADD CONSTRAINT "DocumentEvent_documentId_version_fkey" FOREIGN KEY ("documentId", "version") REFERENCES "DocumentVersion"("documentId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_documentId_version_fkey" FOREIGN KEY ("documentId", "version") REFERENCES "DocumentVersion"("documentId", "version") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Preserve legacy values as evidence. Never invent a review, checksum or provider identity.
ALTER TABLE "Document" ALTER COLUMN "legacyReviewStatus" DROP DEFAULT,
 ALTER COLUMN "legacyReviewStatus" DROP NOT NULL;
UPDATE "Document" SET "legacyIsVerified"="isVerified","reviewStatus"=(CASE
 WHEN "isVerified" AND "legacyReviewStatus" IN ('pending','verified') THEN 'verified'
 WHEN NOT "isVerified" AND "legacyReviewStatus" IN ('expired','rejected') THEN "legacyReviewStatus"
 WHEN NOT "isVerified" AND "legacyReviewStatus"='pending' AND "reviewRequested" THEN 'pending'
 ELSE 'unknown' END)::"DocumentReviewStatus";
UPDATE "Document" SET "isVerified"=false WHERE "reviewStatus"='unknown' AND "isVerified";
ALTER TABLE "Document" ADD CONSTRAINT "Document_consistent_review" CHECK ("isVerified"=("reviewStatus"='verified')),
 ADD CONSTRAINT "Document_valid_digest" CHECK ("checksum" IS NULL OR "checksum" ~ '^[a-f0-9]{64}$');
ALTER TABLE "DocumentReview" ADD CONSTRAINT "DocumentReview_reason" CHECK ("decision"<>'rejected' OR ("reason" IS NOT NULL AND length(trim("reason"))>0));
INSERT INTO "DocumentVersion" ("documentId","version","fileType","fileSize","category","storageProvider","objectKey","resourceType","deliveryMode","storageVersion","uploadedAt")
 SELECT id,1,"fileType","fileSize","category","storageProvider","objectKey","resourceType","deliveryMode","storageVersion","uploadedAt" FROM "Document";
INSERT INTO "DocumentEvent" ("documentId","version","kind") SELECT id,1,'LEGACY_IMPORTED' FROM "Document";

CREATE FUNCTION document_initial_version() RETURNS trigger LANGUAGE plpgsql AS $doc$
BEGIN
 INSERT INTO "DocumentVersion" ("documentId","version","fileType","fileSize","category","storageProvider","objectKey","resourceType","deliveryMode","storageVersion","uploadedAt","assetId","checksum")
 VALUES (NEW.id,NEW."currentVersion",NEW."fileType",NEW."fileSize",NEW."category",NEW."storageProvider",NEW."objectKey",NEW."resourceType",NEW."deliveryMode",NEW."storageVersion",NEW."uploadedAt",NEW."assetId",NEW."checksum");
 INSERT INTO "DocumentEvent" ("documentId","version","actorId",kind)
 VALUES (NEW.id,NEW."currentVersion",NEW."uploadedBy",'DOCUMENT_UPLOADED');
 IF num_nonnulls(NEW."consultationId",NEW."legalOpinionId",NEW."supportTicketId",NEW."litigationCaseId",NEW."serviceRequestId")>0 THEN
  INSERT INTO "DocumentEvent" ("documentId","version","actorId",kind) VALUES (NEW.id,NEW."currentVersion",NEW."uploadedBy",'DOCUMENT_ATTACHED');
 END IF;
 IF NEW."reviewRequested" THEN
  INSERT INTO "DocumentEvent" ("documentId","version","actorId",kind) VALUES (NEW.id,NEW."currentVersion",NEW."uploadedBy",'REVIEW_REQUESTED');
 END IF;
 RETURN NEW;
END
$doc$;
CREATE TRIGGER document_initial_version AFTER INSERT ON "Document" FOR EACH ROW EXECUTE FUNCTION document_initial_version();

CREATE FUNCTION document_protect_history() RETURNS trigger LANGUAGE plpgsql AS $doc$
BEGIN
 RAISE EXCEPTION 'Document history is append only';
END
$doc$;
CREATE TRIGGER protect_version BEFORE UPDATE OR DELETE OR TRUNCATE ON "DocumentVersion" FOR EACH STATEMENT EXECUTE FUNCTION document_protect_history();
CREATE TRIGGER protect_review BEFORE UPDATE OR DELETE OR TRUNCATE ON "DocumentReview" FOR EACH STATEMENT EXECUTE FUNCTION document_protect_history();
CREATE TRIGGER protect_event BEFORE UPDATE OR DELETE OR TRUNCATE ON "DocumentEvent" FOR EACH STATEMENT EXECUTE FUNCTION document_protect_history();
REVOKE UPDATE, DELETE, TRUNCATE ON "DocumentVersion","DocumentEvent","DocumentReview" FROM PUBLIC;
CREATE TRIGGER protect_identity BEFORE UPDATE OF "checksum","assetId","storageProvider","objectKey","resourceType","deliveryMode","storageVersion","fileSize","fileType","currentVersion","uploadedBy","uploadedAt" ON "Document" FOR EACH ROW EXECUTE FUNCTION document_protect_history();

-- Publication remains separate from verification. Track any explicit release.
CREATE FUNCTION document_record_release() RETURNS trigger LANGUAGE plpgsql AS $doc$
BEGIN
 IF (NEW."opinionAudience"='delivered' AND OLD."opinionAudience" IS DISTINCT FROM NEW."opinionAudience")
 OR (NEW."litigationAudience"='delivered' AND OLD."litigationAudience" IS DISTINCT FROM NEW."litigationAudience")
 OR (NEW."ticketAudience"='released' AND OLD."ticketAudience" IS DISTINCT FROM NEW."ticketAudience") THEN
 INSERT INTO "DocumentEvent" ("documentId","version",kind) VALUES(NEW.id,NEW."currentVersion",'DOCUMENT_RELEASED');
 END IF;
 RETURN NEW;
END
$doc$;
CREATE TRIGGER document_record_release AFTER UPDATE OF "opinionAudience","litigationAudience","ticketAudience" ON "Document" FOR EACH ROW EXECUTE FUNCTION document_record_release();
