-- Aggregate only. Safe to run before the migration in a read-only session.
SELECT count(*) AS methods,
 count(*) FILTER (WHERE details->'isVerified'='true'::jsonb) AS historical_flags,
 count(*) FILTER (WHERE "isDefault") AS historical_defaults,
 count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id="PaymentMethod"."userId" AND u."deletedAt" IS NULL AND u."profileStatus"='active')) AS owner_review,
 count(*) FILTER (WHERE details ?| ARRAY['token','gatewayToken','providerTokenId'] OR details->'data' ?| ARRAY['token','gatewayToken','providerTokenId']) AS legacy_token_review,
 count(*) FILTER (WHERE "isDefault" AND (NOT "isActive" OR "deletedAt" IS NOT NULL)) AS invalid_defaults,
 count(*) FILTER (WHERE details ?| ARRAY['token','cvv','pan'] OR details->'data' ?| ARRAY['token','cvv','pan','iban'] OR length(details#>>'{data,cardNumber}')>4) AS sensitive_review,
 count(*) FILTER (WHERE type IN ('credit_card','debit_card') AND CASE
 WHEN details#>>'{data,expiryYear}' ~ '^[0-9]{4}$' AND details#>>'{data,expiryMonth}' ~ '^(0?[1-9]|1[012])$'
 THEN (details#>>'{data,expiryYear}')::int*100+(details#>>'{data,expiryMonth}')::int < to_char(current_date,'YYYYMM')::int ELSE true END) AS expired_or_unknown
FROM "PaymentMethod";
SELECT count(*) AS conflicting_owners FROM (
 SELECT "userId" FROM "PaymentMethod" WHERE "isDefault" AND "deletedAt" IS NULL GROUP BY 1 HAVING count(*)>1
) conflicts;
