-- No historical issuers, acceptances, settlement evidence or file releases are inferred.
CREATE TYPE "LitigationAudience" AS ENUM ('evidence', 'internal', 'filing', 'delivered');
ALTER TABLE "Document" ADD COLUMN "litigationAudience" "LitigationAudience";
ALTER TABLE "LitigationCase"
  ADD COLUMN "quoteVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "quoteIssuerId" TEXT,
  ADD COLUMN "quoteIssuedAt" TIMESTAMP(3),
  ADD COLUMN "acceptedQuoteVersion" INTEGER,
  ADD COLUMN "quoteAcceptedBy" TEXT,
  ADD COLUMN "quoteInvalidatedAt" TIMESTAMP(3),
  ADD COLUMN "quoteInvalidationReason" TEXT,
  ADD COLUMN "refundReference" TEXT;

CREATE TABLE "LitigationSettlement" (
  "caseId" TEXT PRIMARY KEY REFERENCES "LitigationCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "subscriberId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "quoteVersion" INTEGER NOT NULL CHECK ("quoteVersion" > 0),
  "paymentReference" TEXT NOT NULL UNIQUE,
  "amount" DECIMAL(18,2) NOT NULL CHECK ("amount" > 0),
  "currency" "Currency" NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "reversedAt" TIMESTAMP(3),
  "refundReference" TEXT UNIQUE,
  "refundAmount" DECIMAL(18,2),
  "refundedAt" TIMESTAMP(3),
  CHECK (num_nonnulls("refundReference", "refundAmount", "refundedAt") IN (0, 3)),
  CHECK ("refundAmount" > 0 AND "refundAmount" <= "amount"),
  CHECK ("refundedAt" >= "verifiedAt" AND "refundReference" <> "paymentReference")
);
