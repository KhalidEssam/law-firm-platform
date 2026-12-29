SELECT 'MembershipTier.price' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "price"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "price">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "MembershipTier" WHERE "price" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'MembershipInvoice.amount' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "amount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "amount">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "MembershipInvoice" WHERE "amount" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'MembershipPayment.amount' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "amount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "amount">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "MembershipPayment" WHERE "amount" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'TransactionLog.amount' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "amount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "amount">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "TransactionLog" WHERE "amount" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'Service.basePrice' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "basePrice"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "basePrice">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "Service" WHERE "basePrice" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'ServiceQuote.amount' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "amount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "amount">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "ServiceQuote" WHERE "amount" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'ServiceUsage.chargedAmount' AS field, "currency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "chargedAmount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "chargedAmount">45035996273704.95 OR "currency" IS NULL) AS review
 FROM "ServiceUsage" WHERE "chargedAmount" IS NOT NULL GROUP BY "currency"
UNION ALL
SELECT 'LegalOpinionRequest.quoteAmount' AS field, "quoteCurrency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "quoteAmount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "quoteAmount">45035996273704.95 OR "quoteCurrency" IS NULL) AS review
 FROM "LegalOpinionRequest" WHERE "quoteAmount" IS NOT NULL GROUP BY "quoteCurrency"
UNION ALL
SELECT 'LitigationCase.quoteAmount' AS field, "quoteCurrency"::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "quoteAmount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "quoteAmount">45035996273704.95 OR "quoteCurrency" IS NULL) AS review
 FROM "LitigationCase" WHERE "quoteAmount" IS NOT NULL GROUP BY "quoteCurrency"
UNION ALL
SELECT 'ProviderService.minPrice' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "minPrice"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "minPrice">45035996273704.95) AS review
 FROM "ProviderService" WHERE "minPrice" IS NOT NULL
UNION ALL
SELECT 'ProviderService.maxPrice' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "maxPrice"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "maxPrice">45035996273704.95) AS review
 FROM "ProviderService" WHERE "maxPrice" IS NOT NULL
UNION ALL
SELECT 'TierService.discountPercent' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "discountPercent"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "discountPercent">45035996273704.95) AS review
 FROM "TierService" WHERE "discountPercent" IS NOT NULL
UNION ALL
SELECT 'MembershipCoupon.discountValue' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "discountValue"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "discountValue">45035996273704.95) AS review
 FROM "MembershipCoupon" WHERE "discountValue" IS NOT NULL
UNION ALL
SELECT 'DiscountCampaign.discountValue' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "discountValue"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "discountValue">45035996273704.95) AS review
 FROM "DiscountCampaign" WHERE "discountValue" IS NOT NULL
UNION ALL
SELECT 'MembershipCouponRedemption.discountAmount' AS field, NULL::text AS currency, count(*) AS rows,
 count(*) FILTER (WHERE "discountAmount"::text !~ '^[0-9]+([.][0-9]{1,2})?$' OR "discountAmount">45035996273704.95) AS review
 FROM "MembershipCouponRedemption" WHERE "discountAmount" IS NOT NULL
UNION ALL SELECT 'User.walletBalance',NULL,count(*),count(*) FILTER (WHERE "walletBalance"<>0) FROM "User";
