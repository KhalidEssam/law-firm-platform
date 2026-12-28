-- No implicit assignment or deletion of historical rows.
ALTER TABLE "ServiceRequest" ADD COLUMN "documentManagerId" TEXT,
  ADD CONSTRAINT "ServiceRequest_documentManagerId_fkey" FOREIGN KEY ("documentManagerId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "ServiceRequest_documentManagerId_idx" ON "ServiceRequest"("documentManagerId");

ALTER TABLE "Document"
  DROP CONSTRAINT "Document_consultationId_fkey",
  ADD CONSTRAINT "Document_consultationId_fkey" FOREIGN KEY ("consultationId") REFERENCES "ConsultationRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT "Document_legalOpinionId_fkey",
  ADD CONSTRAINT "Document_legalOpinionId_fkey" FOREIGN KEY ("legalOpinionId") REFERENCES "LegalOpinionRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT "Document_serviceRequestId_fkey",
  ADD CONSTRAINT "Document_serviceRequestId_fkey" FOREIGN KEY ("serviceRequestId") REFERENCES "ServiceRequest"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT "Document_litigationCaseId_fkey",
  ADD CONSTRAINT "Document_litigationCaseId_fkey" FOREIGN KEY ("litigationCaseId") REFERENCES "LitigationCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  DROP CONSTRAINT "Document_supportTicketId_fkey",
  ADD CONSTRAINT "Document_supportTicketId_fkey" FOREIGN KEY ("supportTicketId") REFERENCES "SupportTicket"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Document_single_parent" CHECK (num_nonnulls("consultationId", "legalOpinionId", "serviceRequestId", "litigationCaseId", "supportTicketId") <= 1) NOT VALID;
