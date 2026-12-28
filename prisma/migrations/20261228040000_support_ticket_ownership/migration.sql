BEGIN;
-- No guessed assignees or backfilled visibility for legacy attachments.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "SupportTicket" t LEFT JOIN "User" u ON u.id = t."assignedTo"
             WHERE t."assignedTo" IS NOT NULL AND (u.id IS NULL OR u.id = t."subscriberId")) THEN
    RAISE EXCEPTION 'Review orphaned or self-assigned support tickets before migration';
  END IF;
END $$;
ALTER TABLE "SupportTicket" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "SupportTicket_assignedTo_fkey" FOREIGN KEY ("assignedTo") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "SupportTicket_distinct_agent" CHECK ("subscriberId" <> "assignedTo");

CREATE TYPE "TicketAudience" AS ENUM ('evidence', 'internal', 'released');
ALTER TABLE "Document" ADD COLUMN "ticketAudience" "TicketAudience";
CREATE INDEX "Document_supportTicketId_ticketAudience_idx" ON "Document"("supportTicketId", "ticketAudience");

CREATE TABLE "SupportTicketHistory" (
  "id" TEXT PRIMARY KEY,
  "ticketId" TEXT NOT NULL REFERENCES "SupportTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "previousStatus" "TicketStatus",
  "status" "TicketStatus" NOT NULL,
  "previousAgentId" TEXT,
  "assignedTo" TEXT,
  "previousPriority" "Priority",
  "priority" "Priority" NOT NULL,
  "previousSubject" TEXT,
  "previousDescription" TEXT,
  "documentId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "SupportTicketHistory_ticketId_version_key" ON "SupportTicketHistory"("ticketId", "version");
CREATE INDEX "SupportTicketHistory_actorId_createdAt_idx" ON "SupportTicketHistory"("actorId", "createdAt");
COMMIT;
