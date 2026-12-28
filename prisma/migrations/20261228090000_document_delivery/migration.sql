-- No access or delivery metadata is inferred from existing URLs.
ALTER TABLE "Document"
 ADD COLUMN "storageProvider" TEXT,
 ADD COLUMN "objectKey" TEXT,
 ADD COLUMN "resourceType" TEXT,
 ADD COLUMN "deliveryMode" TEXT,
 ADD COLUMN "storageVersion" TEXT,
 ADD COLUMN "deliveryState" TEXT NOT NULL DEFAULT 'legacy',
 ADD COLUMN "serviceAudience" TEXT,
 ADD COLUMN "category" TEXT,
 ADD COLUMN "reviewStatus" TEXT NOT NULL DEFAULT 'pending',
 ADD COLUMN "reviewRequested" BOOLEAN NOT NULL DEFAULT false,
 ADD CONSTRAINT "Document_service_audience" CHECK ("serviceAudience" IS NULL OR ("serviceRequestId" IS NOT NULL AND "serviceAudience" IN ('evidence','internal'))),
 ADD CONSTRAINT "Document_delivery_state" CHECK ("deliveryState" IN ('legacy','private','blocked'));
CREATE TABLE "DocumentDownloadGrant" (
 "scope" TEXT NOT NULL, "id" TEXT PRIMARY KEY, "userId" TEXT NOT NULL, "documentId" TEXT NOT NULL, "expiresAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "DocumentDownloadGrant_documentId_idx" ON "DocumentDownloadGrant"("documentId");
CREATE INDEX "DocumentDownloadGrant_expiresAt_idx" ON "DocumentDownloadGrant"("expiresAt");
