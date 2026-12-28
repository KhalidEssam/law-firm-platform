-- A null workflow or audience requires reconciliation. Never infer either from legacy status.
CREATE TYPE "OpinionWorkflow" AS ENUM ('draft', 'submitted', 'under_review', 'assigned', 'research_phase', 'drafting', 'internal_review', 'revision_requested', 'revising', 'completed', 'cancelled', 'rejected');
CREATE TYPE "OpinionAudience" AS ENUM ('evidence', 'internal', 'delivered');
ALTER TABLE "LegalOpinionRequest" ADD COLUMN "workflowStatus" "OpinionWorkflow";
ALTER TABLE "Document" ADD COLUMN "opinionAudience" "OpinionAudience";
CREATE TABLE "OpinionSettlement" (
  "opinionId" TEXT PRIMARY KEY,
  "reference" TEXT NOT NULL,
  "subscriberId" TEXT NOT NULL,
  "amount" DECIMAL(18,2) NOT NULL CHECK ("amount" > 0),
  "currency" "Currency" NOT NULL,
  "verifiedAt" TIMESTAMP(3) NOT NULL,
  "reversedAt" TIMESTAMP(3),
  CONSTRAINT "OpinionSettlement_opinionId_fkey" FOREIGN KEY ("opinionId") REFERENCES "LegalOpinionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OpinionSettlement_reference_key" ON "OpinionSettlement"("reference");
