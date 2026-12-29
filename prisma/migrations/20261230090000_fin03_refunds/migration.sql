-- Existing records stay unverified. Never infer a settlement or issue a refund during migration.
CREATE TYPE "RefundStage" AS ENUM ('legacy','requested','reserved','rejected','queued','verifying','review','failed','confirmed');
ALTER TABLE "Refund"
  ADD COLUMN "settlementId" TEXT REFERENCES "PaymentSettlement"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "requestKey" TEXT,
  ADD COLUMN "amountMinor" BIGINT,
  ADD COLUMN stage "RefundStage" NOT NULL DEFAULT 'legacy',
  ADD COLUMN "processorId" TEXT,
  ADD COLUMN "providerKey" TEXT,
  ADD COLUMN "ledgerId" TEXT REFERENCES "TransactionLog"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD COLUMN "nextCheck" TIMESTAMP(3),
  ADD CONSTRAINT "refund_terms" CHECK (
    (stage='legacy' AND "settlementId" IS NULL AND "requestKey" IS NULL AND "amountMinor" IS NULL)
    OR (stage<>'legacy' AND "settlementId" IS NOT NULL AND "requestKey" IS NOT NULL
      AND "amountMinor" IS NOT NULL AND "amountMinor">0 AND currency='EGP'
      AND amount = "amountMinor"::float8 / 100
      AND num_nonnulls("transactionLogId","paymentId")=1
      AND "reviewedBy" IS DISTINCT FROM "userId"
      AND ("processorId" IS NULL OR ("processorId"<>"userId" AND "processorId"<>"reviewedBy"))
      AND (stage='requested' OR "reviewedBy" IS NOT NULL)
      AND (stage NOT IN ('queued','verifying','review','confirmed','failed') OR "processorId" IS NOT NULL)
      AND ((stage='requested' AND status='pending') OR
           (stage IN ('failed','rejected') AND status='rejected') OR
           (stage IN ('reserved','queued','verifying','review') AND status='approved') OR
           (stage='confirmed' AND status='processed' AND "ledgerId" IS NOT NULL AND "providerKey" IS NOT NULL AND "refundReference" IS NOT NULL))));
CREATE UNIQUE INDEX "Refund_userId_requestKey_key" ON "Refund" ("userId","requestKey");
CREATE UNIQUE INDEX "Refund_providerKey_key" ON "Refund" ("providerKey");
CREATE UNIQUE INDEX "Refund_ledgerId_key" ON "Refund" ("ledgerId");
CREATE INDEX "Refund_settlementId_stage_idx" ON "Refund" ("settlementId",stage);
CREATE INDEX "Refund_stage_nextCheck_idx" ON "Refund" (stage,"nextCheck");
CREATE TABLE "RefundEvent" (
  id TEXT PRIMARY KEY,
  "refundId" TEXT NOT NULL REFERENCES "Refund"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  kind TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "evidenceKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "RefundEvent_evidenceKey_key" ON "RefundEvent"("evidenceKey");
CREATE INDEX "RefundEvent_refundId_createdAt_idx" ON "RefundEvent"("refundId","createdAt");
CREATE FUNCTION protect_refund() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
  IF TG_TABLE_NAME='RefundEvent' OR TG_OP='DELETE' THEN
    RAISE EXCEPTION 'Refund history is immutable';
  END IF;
  IF OLD.stage IN ('legacy','confirmed','failed','rejected') OR
    (OLD.id, OLD."userId", OLD."settlementId", OLD."requestKey", OLD."amountMinor", OLD."transactionLogId", OLD."paymentId", OLD.reason)
    IS DISTINCT FROM
    (NEW.id, NEW."userId", NEW."settlementId", NEW."requestKey", NEW."amountMinor", NEW."transactionLogId", NEW."paymentId", NEW.reason)
    OR (OLD."reviewedBy" IS NOT NULL AND OLD."reviewedBy" IS DISTINCT FROM NEW."reviewedBy")
    OR (OLD."processorId" IS NOT NULL AND OLD."processorId" IS DISTINCT FROM NEW."processorId") THEN
    RAISE EXCEPTION 'Refund terms are immutable';
  END IF;
  IF NEW.stage <> OLD.stage AND NOT (
    (OLD.stage='requested' AND NEW.stage IN ('reserved','rejected')) OR
    (OLD.stage='reserved' AND NEW.stage='queued') OR
    (OLD.stage='queued' AND NEW.stage='verifying') OR
    (OLD.stage IN ('verifying','review') AND NEW.stage IN ('review','failed','confirmed'))
  ) THEN
    RAISE EXCEPTION 'Invalid refund transition';
  END IF;
  RETURN NEW;
END $fin$;
CREATE TRIGGER refund_terms_guard BEFORE UPDATE OR DELETE ON "Refund" FOR EACH ROW EXECUTE FUNCTION protect_refund();
CREATE TRIGGER refund_event_guard BEFORE UPDATE OR DELETE ON "RefundEvent" FOR EACH ROW EXECUTE FUNCTION protect_refund();
CREATE UNIQUE INDEX refund_one_inflight ON "Refund" ("settlementId") WHERE stage IN ('verifying','review');

-- A fully refunded prepaid renewal can later be purchased again at the same boundary.
ALTER TABLE "MembershipPurchase" ADD COLUMN "refundedAt" TIMESTAMP(3);
ALTER TABLE "MembershipPeriod" ADD COLUMN "refundedAt" TIMESTAMP(3);
DROP INDEX "MembershipPeriod_membershipId_startsAt_key";
CREATE INDEX "MembershipPeriod_membershipId_startsAt_idx" ON "MembershipPeriod"("membershipId","startsAt");
CREATE UNIQUE INDEX "MembershipPeriod_live_start" ON "MembershipPeriod"("membershipId","startsAt") WHERE "refundedAt" IS NULL;
