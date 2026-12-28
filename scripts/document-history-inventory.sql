-- Aggregate-only inventory. Supports pre-DOC-02 databases as well.
BEGIN READ ONLY;
WITH files AS (
 SELECT to_jsonb(d) AS f FROM "Document" d
), facts AS (
 SELECT f, num_nonnulls(f->>'consultationId', f->>'serviceRequestId',
   f->>'litigationCaseId', f->>'legalOpinionId', f->>'supportTicketId') AS parents,
   count(*) OVER (PARTITION BY f->>'storageProvider',f->>'objectKey',f->>'storageVersion') AS copies
 FROM files
)
SELECT count(*) AS documents,
 count(*) FILTER (WHERE parents>1) AS ambiguous_parent,
 count(*) FILTER (WHERE f->>'category' IS NULL) AS missing_category,
 count(*) FILTER (WHERE f->>'fileUrl' IS NOT NULL) AS legacy_url_column,
 count(*) FILTER (WHERE f->>'checksum' IS NULL) AS missing_checksum,
 count(*) FILTER (WHERE f->>'objectKey' IS NULL OR f->>'storageProvider' IS NULL
    OR f->>'deliveryMode' IS NULL OR f->>'storageVersion' IS NULL OR f->>'resourceType' IS NULL) AS incomplete_identity,
 count(*) FILTER (WHERE f->>'objectKey' IS NOT NULL AND copies>1) AS repeated_identity,
 count(*) FILTER (WHERE (f->>'reviewStatus'='verified') IS DISTINCT FROM (f->>'isVerified')::boolean
    AND f->>'reviewStatus' IS NOT NULL) AS contradictory_review,
 count(*) FILTER (WHERE f->>'reviewStatus' IS NULL OR f->>'reviewStatus'='unknown') AS unknown_review,
 count(*) FILTER (WHERE (f->>'serviceRequestId' IS NOT NULL AND f->>'serviceAudience' IS NULL)
    OR (f->>'legalOpinionId' IS NOT NULL AND f->>'opinionAudience' IS NULL)
    OR (f->>'litigationCaseId' IS NOT NULL AND f->>'litigationAudience' IS NULL)
    OR (f->>'supportTicketId' IS NOT NULL AND f->>'ticketAudience' IS NULL)) AS unclassified
FROM facts;
ROLLBACK;
