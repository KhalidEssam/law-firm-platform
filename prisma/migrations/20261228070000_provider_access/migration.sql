CREATE TABLE "ProviderCredential" (
  "id" TEXT PRIMARY KEY,
  "expertiseId" TEXT NOT NULL REFERENCES "ProviderSpecialization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL, "issuingAuthority" TEXT NOT NULL, "certificateNumber" TEXT NOT NULL,
  "experienceYears" INTEGER NOT NULL CHECK ("experienceYears" BETWEEN 0 AND 80),
  "verifiedById" TEXT NOT NULL, "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL, "revokedAt" TIMESTAMP(3)
);
CREATE INDEX "ProviderCredential_expertiseId_revokedAt_expiresAt_idx" ON "ProviderCredential"("expertiseId","revokedAt","expiresAt");
CREATE UNIQUE INDEX "provider_current_credential" ON "ProviderCredential"("expertiseId",lower("name")) WHERE "revokedAt" IS NULL;
CREATE TABLE "ProviderCaseOutcome" (
  "caseId" TEXT PRIMARY KEY REFERENCES "LitigationCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "expertiseId" TEXT NOT NULL REFERENCES "ProviderSpecialization"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "professionalId" TEXT NOT NULL, "successful" BOOLEAN NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "countedAt" TIMESTAMP(3)
);
CREATE INDEX "ProviderCaseOutcome_expertiseId_countedAt_idx" ON "ProviderCaseOutcome"("expertiseId","countedAt");
