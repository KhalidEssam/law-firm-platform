-- Aggregates only. Use a read-only role against a replica or approved snapshot.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';

SELECT count(*) AS payments,
       count(*) FILTER (WHERE i.id IS NULL) AS missing_invoice,
       count(*) FILTER (WHERE i.amount <> p.amount OR i.currency <> p.currency) AS mismatch,
       count(*) FILTER (WHERE p.status = 'paid' AND i.status <> 'paid') AS inconsistent_paid,
       count(*) FILTER (WHERE p.status = 'paid' AND NULLIF(trim(p."providerTxnId"), '') IS NULL) AS missing_reference
FROM "MembershipPayment" p LEFT JOIN "MembershipInvoice" i ON p."invoiceId" = i.id;

SELECT count(*) AS repeated_references FROM (
  SELECT provider, "providerTxnId" FROM "MembershipPayment"
  WHERE "providerTxnId" IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1
) duplicates;

SELECT count(*) AS invoices,
       count(*) FILTER (WHERE i.status='paid' AND
         (SELECT count(*) FROM "MembershipPayment" p WHERE p."invoiceId"=i.id AND p.status='paid') <> 1
       ) AS inconsistent_paid
FROM "MembershipInvoice" i;

SELECT (SELECT count(*) FROM "OpinionSettlement") AS opinions,
       (SELECT count(*) FROM "LitigationSettlement") AS litigation,
       (SELECT count(*) FROM "TransactionLog") AS ledger;

-- Rehearse conversion. Never group totals from different currencies together.
WITH legacy AS (
 SELECT 'membership_payment' AS source, amount, currency FROM "MembershipPayment"
 UNION ALL SELECT 'invoice', amount, currency FROM "MembershipInvoice"
 UNION ALL SELECT 'ledger', amount, currency FROM "TransactionLog"
 UNION ALL SELECT 'opinion', "quoteAmount", "quoteCurrency" FROM "LegalOpinionRequest"
 UNION ALL SELECT 'litigation', "quoteAmount", "quoteCurrency" FROM "LitigationCase"
 UNION ALL SELECT 'service', amount, currency FROM "ServiceQuote"
), converted AS (
 SELECT source, currency, amount::text::numeric * 100 AS minor FROM legacy WHERE amount IS NOT NULL
)
SELECT source, currency, count(*) AS rows,
 count(*) FILTER (WHERE currency IS NULL OR minor NOT BETWEEN 1 AND 9007199254740991 OR minor <> trunc(minor)) AS review,
 sum(minor) FILTER (WHERE currency IS NOT NULL AND minor BETWEEN 1 AND 9007199254740991 AND minor = trunc(minor)) AS eligible_minor
FROM converted GROUP BY source, currency ORDER BY source, currency;
ROLLBACK;
