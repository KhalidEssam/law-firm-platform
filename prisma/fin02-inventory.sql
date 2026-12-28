-- Run before migration on an approved replica. Payment status alone cannot establish entitlement.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SELECT count(*) AS memberships,
 count(*) FILTER (WHERE m."isActive" AND m."endDate" <= now()) AS expired_active,
 count(*) FILTER (WHERE m."endDate" IS NULL OR m."startDate" >= m."endDate") AS invalid_dates,
 count(*) FILTER (WHERE m."isActive" AND t.price > 0 AND NOT EXISTS (
   SELECT 1 FROM "MembershipInvoice" i JOIN "MembershipPayment" p ON p."invoiceId"=i.id
   WHERE i."membershipId"=m.id AND i.status='paid' AND p.status='paid' AND
   p.amount=i.amount AND p.currency=i.currency AND p."providerTxnId" IS NOT NULL
 )) AS missing_paid_reference,
 count(*) FILTER (WHERE m."isActive" AND NOT EXISTS (
   SELECT 1 FROM "MembershipQuotaUsage" q WHERE q."membershipId"=m.id AND q."periodStart"<=now() AND q."periodEnd">now()
 )) AS missing_current_quota
FROM "Membership" m JOIN "MembershipTier" t ON m."tierId"=t.id;

SELECT count(*) AS overlapping_quota_pairs FROM "MembershipQuotaUsage" a
JOIN "MembershipQuotaUsage" b ON a."membershipId"=b."membershipId" AND a.id<b.id
AND a."periodStart"<b."periodEnd" AND b."periodStart"<a."periodEnd";

SELECT (SELECT count(*) FROM "MembershipTier") tiers,
 (SELECT count(*) FROM "MembershipPayment") payments,
 (SELECT count(*) FROM "MembershipInvoice") invoices,
 (SELECT count(*) FROM "MembershipQuotaUsage") quota_rows;
ROLLBACK;
