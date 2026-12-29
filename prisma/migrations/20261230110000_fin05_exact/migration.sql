-- Additive bridge. Reject excess precision on new writes. Existing ambiguous values stay NULL.
CREATE FUNCTION fin05_units(value double precision) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE STRICT SET extra_float_digits = 3 AS $fin$
DECLARE scaled numeric;
BEGIN
  IF value < 0 OR value > 45035996273704.95 THEN RETURN NULL; END IF;
  scaled := value::text::numeric * 100;
  IF scaled <> trunc(scaled) OR scaled > 4503599627370495 OR
     (scaled / 100)::double precision <> value THEN RETURN NULL; END IF;
  RETURN scaled::bigint;
END;
$fin$;

CREATE FUNCTION fin05_bridge() RETURNS trigger LANGUAGE plpgsql AS $fin$
DECLARE
  legacy text := TG_ARGV[0];
  exact text := TG_ARGV[1];
  fields jsonb := to_jsonb(NEW);
  expected bigint := fin05_units((fields->>legacy)::double precision);
  supplied bigint := (fields->>exact)::bigint;
BEGIN
  IF fields->>legacy IS NOT NULL AND expected IS NULL THEN
    RAISE EXCEPTION 'Invalid precision in %.%', TG_TABLE_NAME, legacy;
  END IF;
  IF TG_NARGS=3 AND fields->>legacy IS NOT NULL AND fields->>TG_ARGV[2] IS NULL THEN
    RAISE EXCEPTION 'Missing currency';
  END IF;
  IF (exact='discountBps' OR fields->>'discountType'='percentage') AND expected>10000 THEN
    RAISE EXCEPTION 'Rate exceeds 100 percent';
  END IF;
  IF TG_OP='UPDATE' AND TG_TABLE_NAME='TransactionLog' AND
    (fields->legacy IS DISTINCT FROM to_jsonb(OLD)->legacy OR fields->'currency' IS DISTINCT FROM to_jsonb(OLD)->'currency' OR fields->'userId' IS DISTINCT FROM to_jsonb(OLD)->'userId' OR fields->'type' IS DISTINCT FROM to_jsonb(OLD)->'type') THEN
    RAISE EXCEPTION 'Ledger terms are immutable';
  END IF;
  IF supplied IS DISTINCT FROM expected AND NOT (
    (TG_OP='INSERT' AND supplied IS NULL) OR
    (TG_OP='UPDATE' AND fields->exact IS NOT DISTINCT FROM to_jsonb(OLD)->exact AND fields->legacy IS DISTINCT FROM to_jsonb(OLD)->legacy)
  ) THEN RAISE EXCEPTION 'Inconsistent minor units'; END IF;
  NEW := jsonb_populate_record(NEW,jsonb_build_object(exact,expected));
  RETURN NEW;
END;
$fin$;

ALTER TABLE "MembershipTier" ADD COLUMN "priceMinor" BIGINT;
UPDATE "MembershipTier" SET "priceMinor"=fin05_units("price") WHERE fin05_units("price") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "MembershipTier" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_priceMinor" BEFORE INSERT OR UPDATE OF "price", "priceMinor", "currency"
ON "MembershipTier" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('price','priceMinor','currency');
ALTER TABLE "MembershipInvoice" ADD COLUMN "amountMinor" BIGINT;
UPDATE "MembershipInvoice" SET "amountMinor"=fin05_units("amount") WHERE fin05_units("amount") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "MembershipInvoice" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_amountMinor" BEFORE INSERT OR UPDATE OF "amount", "amountMinor", "currency"
ON "MembershipInvoice" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('amount','amountMinor','currency');
ALTER TABLE "MembershipPayment" ADD COLUMN "amountMinor" BIGINT;
UPDATE "MembershipPayment" SET "amountMinor"=fin05_units("amount") WHERE fin05_units("amount") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "MembershipPayment" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_amountMinor" BEFORE INSERT OR UPDATE OF "amount", "amountMinor", "currency"
ON "MembershipPayment" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('amount','amountMinor','currency');
ALTER TABLE "TransactionLog" ADD COLUMN "amountMinor" BIGINT;
UPDATE "TransactionLog" SET "amountMinor"=fin05_units("amount") WHERE fin05_units("amount") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "TransactionLog" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_amountMinor" BEFORE INSERT OR UPDATE OF "amount", "amountMinor", "currency", "userId", type
ON "TransactionLog" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('amount','amountMinor','currency');
ALTER TABLE "Service" ADD COLUMN "basePriceMinor" BIGINT;
UPDATE "Service" SET "basePriceMinor"=fin05_units("basePrice") WHERE fin05_units("basePrice") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "Service" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_basePriceMinor" BEFORE INSERT OR UPDATE OF "basePrice", "basePriceMinor", "currency"
ON "Service" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('basePrice','basePriceMinor','currency');
ALTER TABLE "ServiceQuote" ADD COLUMN "amountMinor" BIGINT;
UPDATE "ServiceQuote" SET "amountMinor"=fin05_units("amount") WHERE fin05_units("amount") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "ServiceQuote" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_amountMinor" BEFORE INSERT OR UPDATE OF "amount", "amountMinor", "currency"
ON "ServiceQuote" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('amount','amountMinor','currency');
ALTER TABLE "ServiceUsage" ADD COLUMN "chargedAmountMinor" BIGINT;
UPDATE "ServiceUsage" SET "chargedAmountMinor"=fin05_units("chargedAmount") WHERE fin05_units("chargedAmount") IS NOT NULL AND "currency" IS NOT NULL;
ALTER TABLE "ServiceUsage" ALTER COLUMN "currency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_chargedAmountMinor" BEFORE INSERT OR UPDATE OF "chargedAmount", "chargedAmountMinor", "currency"
ON "ServiceUsage" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('chargedAmount','chargedAmountMinor','currency');
ALTER TABLE "LegalOpinionRequest" ADD COLUMN "quoteAmountMinor" BIGINT;
UPDATE "LegalOpinionRequest" SET "quoteAmountMinor"=fin05_units("quoteAmount") WHERE fin05_units("quoteAmount") IS NOT NULL AND "quoteCurrency" IS NOT NULL;
ALTER TABLE "LegalOpinionRequest" ALTER COLUMN "quoteCurrency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_quoteAmountMinor" BEFORE INSERT OR UPDATE OF "quoteAmount", "quoteAmountMinor", "quoteCurrency"
ON "LegalOpinionRequest" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('quoteAmount','quoteAmountMinor','quoteCurrency');
ALTER TABLE "LitigationCase" ADD COLUMN "quoteAmountMinor" BIGINT;
UPDATE "LitigationCase" SET "quoteAmountMinor"=fin05_units("quoteAmount") WHERE fin05_units("quoteAmount") IS NOT NULL AND "quoteCurrency" IS NOT NULL;
ALTER TABLE "LitigationCase" ALTER COLUMN "quoteCurrency" SET DEFAULT 'EGP';
CREATE TRIGGER "fin05_quoteAmountMinor" BEFORE INSERT OR UPDATE OF "quoteAmount", "quoteAmountMinor", "quoteCurrency"
ON "LitigationCase" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('quoteAmount','quoteAmountMinor','quoteCurrency');
ALTER TABLE "ProviderService" ADD COLUMN "minPriceMinor" BIGINT;
UPDATE "ProviderService" SET "minPriceMinor"=fin05_units("minPrice") WHERE fin05_units("minPrice") IS NOT NULL;
CREATE TRIGGER "fin05_minPriceMinor" BEFORE INSERT OR UPDATE OF "minPrice", "minPriceMinor"
ON "ProviderService" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('minPrice','minPriceMinor');
ALTER TABLE "ProviderService" ADD COLUMN "maxPriceMinor" BIGINT;
UPDATE "ProviderService" SET "maxPriceMinor"=fin05_units("maxPrice") WHERE fin05_units("maxPrice") IS NOT NULL;
CREATE TRIGGER "fin05_maxPriceMinor" BEFORE INSERT OR UPDATE OF "maxPrice", "maxPriceMinor"
ON "ProviderService" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('maxPrice','maxPriceMinor');
ALTER TABLE "TierService" ADD COLUMN "discountBps" BIGINT;
UPDATE "TierService" SET "discountBps"=fin05_units("discountPercent") WHERE fin05_units("discountPercent") IS NOT NULL AND "discountPercent"<=100;
CREATE TRIGGER "fin05_discountBps" BEFORE INSERT OR UPDATE OF "discountPercent", "discountBps"
ON "TierService" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('discountPercent','discountBps');
ALTER TABLE "MembershipCoupon" ADD COLUMN "discountUnits" BIGINT;
UPDATE "MembershipCoupon" SET "discountUnits"=fin05_units("discountValue") WHERE fin05_units("discountValue") IS NOT NULL AND ("discountType"='fixed' OR "discountValue"<=100);
CREATE TRIGGER "fin05_discountUnits" BEFORE INSERT OR UPDATE OF "discountValue", "discountUnits", "discountType"
ON "MembershipCoupon" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('discountValue','discountUnits');
ALTER TABLE "DiscountCampaign" ADD COLUMN "discountUnits" BIGINT;
UPDATE "DiscountCampaign" SET "discountUnits"=fin05_units("discountValue") WHERE fin05_units("discountValue") IS NOT NULL AND ("discountType"='fixed' OR "discountValue"<=100);
CREATE TRIGGER "fin05_discountUnits" BEFORE INSERT OR UPDATE OF "discountValue", "discountUnits", "discountType"
ON "DiscountCampaign" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('discountValue','discountUnits');
ALTER TABLE "MembershipCouponRedemption" ADD COLUMN "discountAmountMinor" BIGINT;
UPDATE "MembershipCouponRedemption" SET "discountAmountMinor"=fin05_units("discountAmount") WHERE fin05_units("discountAmount") IS NOT NULL;
CREATE TRIGGER "fin05_discountAmountMinor" BEFORE INSERT OR UPDATE OF "discountAmount", "discountAmountMinor"
ON "MembershipCouponRedemption" FOR EACH ROW EXECUTE FUNCTION fin05_bridge('discountAmount','discountAmountMinor');

ALTER TABLE "MembershipCouponRedemption"
 ADD COLUMN currency "Currency", ADD COLUMN "priceMinor" BIGINT,
 ADD COLUMN "tierId" INTEGER, ADD COLUMN "purchaseId" TEXT UNIQUE REFERENCES "MembershipPurchase"(id);
CREATE UNIQUE INDEX one_open_discount ON "MembershipCouponRedemption" ("membershipId")
 WHERE "purchaseId" IS NULL AND "priceMinor" IS NOT NULL;

ALTER TABLE "Refund" ALTER COLUMN currency SET DEFAULT 'EGP';
ALTER TABLE "Refund" ADD CONSTRAINT refund_exact CHECK ("amountMinor" IS NULL OR
  (fin05_units(amount) IS NOT NULL AND "amountMinor"=fin05_units(amount))) NOT VALID;

CREATE TABLE "WalletAccount" (
 id TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 currency "Currency" NOT NULL, "balanceMinor" BIGINT NOT NULL DEFAULT 0 CHECK ("balanceMinor">=0),
 version INTEGER NOT NULL DEFAULT 0, UNIQUE ("userId",currency)
);
CREATE TABLE "WalletEntry" (
 "ledgerId" TEXT PRIMARY KEY REFERENCES "TransactionLog"(id) ON DELETE RESTRICT,
 "accountId" TEXT NOT NULL REFERENCES "WalletAccount"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
 "deltaMinor" BIGINT NOT NULL CHECK ("deltaMinor"<>0),
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WalletEntry_accountId_createdAt_idx" ON "WalletEntry"("accountId","createdAt");
CREATE FUNCTION fin05_wallet_guard() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'Immutable wallet entry'; END IF;
 IF NOT EXISTS (SELECT 1 FROM "WalletAccount" a JOIN "TransactionLog" l
    ON l."userId"=a."userId" AND l.currency=a.currency
    WHERE a.id=NEW."accountId" AND l.id=NEW."ledgerId" AND l.status='paid' AND l.currency='EGP'
    AND l."amountMinor"=abs(NEW."deltaMinor")
    AND ((NEW."deltaMinor">0 AND l.type='wallet_topup') OR (NEW."deltaMinor"<0 AND l.type IN ('subscription','service_payment')))
    AND l.metadata->>'funding'='wallet') THEN RAISE EXCEPTION 'Invalid wallet evidence'; END IF;
 UPDATE "WalletAccount" SET "balanceMinor"="balanceMinor"+NEW."deltaMinor", version=version+1 WHERE id=NEW."accountId";
 RETURN NEW;
END;
$fin$;
CREATE TRIGGER wallet_guard AFTER INSERT OR UPDATE OR DELETE ON "WalletEntry"
 FOR EACH ROW EXECUTE FUNCTION fin05_wallet_guard();

CREATE FUNCTION fin05_wallet_balance_guard() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
 IF TG_TABLE_NAME='User' THEN
   IF (TG_OP='INSERT' AND NEW."walletBalance"<>0) OR
      (TG_OP='UPDATE' AND NEW."walletBalance" IS DISTINCT FROM OLD."walletBalance") THEN
     RAISE EXCEPTION 'Legacy balance is read-only';
   END IF;
 ELSIF TG_OP='INSERT' THEN
   IF NEW."balanceMinor"<>0 OR NEW.version<>0 OR NOT EXISTS(SELECT 1 FROM "User" u WHERE u.id=NEW."userId" AND u."walletBalance"=0) THEN
     RAISE EXCEPTION 'Reconcile wallet opening balance';
   END IF;
 ELSIF pg_trigger_depth()<>2 OR NEW."userId"<>OLD."userId" OR NEW.currency<>OLD.currency THEN
   RAISE EXCEPTION 'Wallet entries required';
 END IF;
 RETURN NEW;
END;
$fin$;
CREATE TRIGGER wallet_balance_guard BEFORE INSERT OR UPDATE ON "WalletAccount" FOR EACH ROW EXECUTE FUNCTION fin05_wallet_balance_guard();
CREATE TRIGGER wallet_legacy_guard BEFORE INSERT OR UPDATE OF "walletBalance" ON "User" FOR EACH ROW EXECUTE FUNCTION fin05_wallet_balance_guard();
