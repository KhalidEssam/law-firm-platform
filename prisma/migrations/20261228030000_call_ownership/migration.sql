-- Old links have no confirmed issuer or assignment. Require a fresh link.
ALTER TABLE "CallRequest" ADD COLUMN "callLinkProviderId" TEXT;

CREATE TABLE "CallRecordingEvidence" (
  "callRequestId" TEXT PRIMARY KEY REFERENCES "CallRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "subscriberId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "recordingUrl" TEXT NOT NULL UNIQUE,
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3)
);
