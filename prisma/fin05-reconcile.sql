-- Run after the additive migration in an isolated rehearsal.
-- Each row reports a count. Investigate every nonzero value before cutover.
SELECT 'unconverted' AS finding, count(*) AS affected FROM (
  SELECT id::text FROM "MembershipTier" WHERE "priceMinor" IS NULL
  UNION ALL SELECT id FROM "MembershipInvoice" WHERE "amountMinor" IS NULL
  UNION ALL SELECT id FROM "MembershipPayment" WHERE "amountMinor" IS NULL
  UNION ALL SELECT id FROM "TransactionLog" WHERE "amountMinor" IS NULL
  UNION ALL SELECT id FROM "ServiceQuote" WHERE "amountMinor" IS NULL
  UNION ALL SELECT id FROM "ServiceUsage" WHERE "chargedAmount" IS NOT NULL AND "chargedAmountMinor" IS NULL
  UNION ALL SELECT id FROM "LegalOpinionRequest" WHERE "quoteAmount" IS NOT NULL AND "quoteAmountMinor" IS NULL
  UNION ALL SELECT id FROM "LitigationCase" WHERE "quoteAmount" IS NOT NULL AND "quoteAmountMinor" IS NULL
  UNION ALL SELECT id FROM "Service" WHERE "basePrice" IS NOT NULL AND "basePriceMinor" IS NULL
  UNION ALL SELECT id FROM "ProviderService" WHERE ("minPrice" IS NOT NULL AND "minPriceMinor" IS NULL) OR ("maxPrice" IS NOT NULL AND "maxPriceMinor" IS NULL)
  UNION ALL SELECT id FROM "MembershipCouponRedemption" WHERE currency IS NULL OR "priceMinor" IS NULL OR "discountAmountMinor" IS NULL
  UNION ALL SELECT id FROM "MembershipCoupon" WHERE "discountUnits" IS NULL OR "discountType"='fixed'
  UNION ALL SELECT id FROM "DiscountCampaign" WHERE "discountUnits" IS NULL OR "discountType"='fixed'
  UNION ALL SELECT id::text FROM "TierService" WHERE "discountPercent" IS NOT NULL AND "discountBps" IS NULL
) ambiguous
UNION ALL SELECT 'legacy_wallet',count(*) FROM "User" WHERE "walletBalance"<>0
UNION ALL SELECT 'invoice_mismatch',count(*) FROM "MembershipPayment" p
JOIN "MembershipInvoice" i ON i.id=p."invoiceId"
WHERE (p."amountMinor",p.currency) IS DISTINCT FROM (i."amountMinor",i.currency)
UNION ALL SELECT 'unmatched_posting',count(*) FROM "PaymentSettlement" s
LEFT JOIN "TransactionLog" l ON l.id=s."ledgerId"
WHERE (l."amountMinor",l.currency,l."userId") IS DISTINCT FROM (s."amountMinor",s.currency,s."userId")
UNION ALL SELECT 'refund_review',count(*) FROM "Refund" r
LEFT JOIN "TransactionLog" l ON l.id=r."ledgerId"
LEFT JOIN "PaymentSettlement" s ON s.id=r."settlementId"
WHERE r.stage='legacy' OR r."amountMinor" IS DISTINCT FROM fin05_units(r.amount)
 OR (r.stage='confirmed' AND (l."amountMinor",l.currency,l."userId",s.currency,s."userId") IS DISTINCT FROM
 (r."amountMinor",r.currency,r."userId",r.currency,r."userId"))
UNION ALL SELECT 'over_refunded',count(*) FROM "PaymentSettlement" s
WHERE s."amountMinor"<(SELECT sum(r."amountMinor") FROM "Refund" r WHERE r."settlementId"=s.id AND r.stage='confirmed')
UNION ALL SELECT 'wallet_mismatch',count(*) FROM "WalletAccount" w
WHERE w."balanceMinor"<>COALESCE((SELECT sum(e."deltaMinor") FROM "WalletEntry" e WHERE e."accountId"=w.id),0);
