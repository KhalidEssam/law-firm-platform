-- Run in a read-only transaction. Compatible with databases predating FIN-01.
SELECT count(*) AS refunds,
  count(*) FILTER (WHERE num_nonnulls(r."paymentId",r."transactionLogId")<>1) AS ambiguous_source,
  count(*) FILTER (WHERE r."userId"=r."reviewedBy") AS self_review,
  count(*) FILTER (WHERE r.amount<=0 OR r.amount::numeric<>round(r.amount::numeric,2)) AS invalid_precision,
  count(*) FILTER (WHERE r."transactionLogId" IS NOT NULL AND
    (t.id IS NULL OR t."userId"<>r."userId" OR t.type='refund' OR t.currency<>r.currency OR t.amount<r.amount)) AS suspect_ledger,
  count(*) FILTER (WHERE r."paymentId" IS NOT NULL AND
    (m.id IS NULL OR m."userId"<>r."userId" OR p.currency<>r.currency OR p.amount<r.amount)) AS suspect_payment
FROM "Refund" r LEFT JOIN "TransactionLog" t ON t.id=r."transactionLogId"
LEFT JOIN "MembershipPayment" p ON p.id=r."paymentId"
LEFT JOIN "MembershipInvoice" i ON p."invoiceId"=i.id LEFT JOIN "Membership" m ON i."membershipId"=m.id;
SELECT count(*) AS duplicate_references FROM (
 SELECT "refundReference" FROM "Refund" WHERE "refundReference" IS NOT NULL GROUP BY 1 HAVING count(*)>1
) d;
SELECT currency,status,count(*) AS records,sum(amount::numeric) AS historical_amount FROM "Refund" GROUP BY currency,status;
