-- CreateEnum
CREATE TYPE "MethodState" AS ENUM ('legacy', 'unverified', 'pending', 'verified', 'failed', 'expired', 'revoked', 'review');

-- AlterTable
ALTER TABLE "PaymentMethod" ADD COLUMN     "expiresAt" TIMESTAMP(3),
ADD COLUMN     "failedAttempts" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "lastUsedAt" TIMESTAMP(3),
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "state" "MethodState" NOT NULL DEFAULT 'legacy';

-- CreateTable
CREATE TABLE "PaymentMethodConsent" (
    "attemptId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "withdrawnAt" TIMESTAMP(3),

    CONSTRAINT "PaymentMethodConsent_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "PaymentMethodVerification" (
    "attemptId" TEXT NOT NULL,
    "state" "MethodState" NOT NULL DEFAULT 'pending',
    "methodId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "verifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentMethodVerification_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "PaymentMethodToken" (
    "attemptId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "providerTokenId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "lastFour" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "PaymentMethodToken_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "PaymentMethodDelivery" (
    "attemptId" TEXT NOT NULL,
    "nextCheck" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentMethodDelivery_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "PaymentMethodEvent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "methodId" TEXT,
    "attemptId" TEXT,
    "kind" TEXT NOT NULL,
    "eventKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentMethodEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodVerification_methodId_key" ON "PaymentMethodVerification"("methodId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodToken_eventKey_key" ON "PaymentMethodToken"("eventKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodToken_provider_environment_merchant_providerTo_key" ON "PaymentMethodToken"("provider", "environment", "merchant", "providerTokenId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodToken_provider_environment_merchant_fingerprin_key" ON "PaymentMethodToken"("provider", "environment", "merchant", "fingerprint");

-- CreateIndex
CREATE INDEX "PaymentMethodDelivery_nextCheck_idx" ON "PaymentMethodDelivery"("nextCheck");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentMethodEvent_eventKey_key" ON "PaymentMethodEvent"("eventKey");

-- CreateIndex
CREATE INDEX "PaymentMethodEvent_methodId_createdAt_idx" ON "PaymentMethodEvent"("methodId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentMethod_state_expiresAt_idx" ON "PaymentMethod"("state", "expiresAt");

-- CreateIndex
CREATE INDEX "PaymentMethod_userId_lastUsedAt_idx" ON "PaymentMethod"("userId", "lastUsedAt");

-- AddForeignKey
ALTER TABLE "PaymentMethodConsent" ADD CONSTRAINT "PaymentMethodConsent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodVerification" ADD CONSTRAINT "PaymentMethodVerification_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentMethodConsent"("attemptId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodVerification" ADD CONSTRAINT "PaymentMethodVerification_methodId_fkey" FOREIGN KEY ("methodId") REFERENCES "PaymentMethod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodToken" ADD CONSTRAINT "PaymentMethodToken_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentMethodVerification"("attemptId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentMethodDelivery" ADD CONSTRAINT "PaymentMethodDelivery_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentMethodVerification"("attemptId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Retain history without trusting any former verification or default flag.
INSERT INTO "PaymentMethodEvent"(id,"userId","actorId","methodId",kind)
SELECT 'legacy-'||id,"userId",'migration',id,CASE WHEN "isDefault" THEN 'legacy_default' ELSE 'legacy' END FROM "PaymentMethod";
UPDATE "PaymentMethod" SET "isDefault"=false WHERE "isDefault";
CREATE UNIQUE INDEX "PaymentMethod_one_default" ON "PaymentMethod"("userId") WHERE "isDefault" AND "deletedAt" IS NULL;
ALTER TABLE "PaymentMethod" ADD CONSTRAINT "method_state" CHECK (
 "failedAttempts" >= 0 AND (state <> 'verified' OR ("expiresAt" IS NOT NULL AND type IN ('credit_card','debit_card'))) AND
 (NOT "isDefault" OR (state='verified' AND "isActive" AND "deletedAt" IS NULL AND "failedAttempts"<3)));
ALTER TABLE "PaymentMethodConsent" ADD CONSTRAINT "method_scope" CHECK (scope='save_card');
ALTER TABLE "PaymentMethodToken" ADD CONSTRAINT "method_token_scope" CHECK (provider='paymob' AND environment='test' AND "lastFour" ~ '^[0-9]{4}$');
CREATE FUNCTION protect_method_history() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
 IF TG_OP='DELETE' OR TG_TABLE_NAME='PaymentMethodEvent' THEN
  RAISE EXCEPTION 'Payment method history is immutable';
 END IF;
 IF TG_TABLE_NAME='PaymentMethodConsent' THEN
  IF OLD."withdrawnAt" IS NOT NULL OR NEW."withdrawnAt" IS NULL OR (to_jsonb(NEW)-'withdrawnAt')<>(to_jsonb(OLD)-'withdrawnAt') THEN
   RAISE EXCEPTION 'Invalid consent update';
  END IF;
 ELSE
  IF OLD."revokedAt" IS NOT NULL OR NEW."revokedAt" IS NULL OR (to_jsonb(NEW)-'revokedAt')<>(to_jsonb(OLD)-'revokedAt') THEN
   RAISE EXCEPTION 'Invalid payment token update';
  END IF;
 END IF;
 RETURN NEW;
END;
$fin$;
CREATE TRIGGER method_event_guard BEFORE UPDATE OR DELETE ON "PaymentMethodEvent" FOR EACH ROW EXECUTE FUNCTION protect_method_history();
CREATE TRIGGER method_token_guard BEFORE UPDATE OR DELETE ON "PaymentMethodToken" FOR EACH ROW EXECUTE FUNCTION protect_method_history();
CREATE TRIGGER method_consent_guard BEFORE UPDATE OR DELETE ON "PaymentMethodConsent" FOR EACH ROW EXECUTE FUNCTION protect_method_history();

CREATE FUNCTION method_owner_guard() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
 IF TG_TABLE_NAME='PaymentMethod' THEN
   IF OLD."userId"<>NEW."userId" THEN RAISE EXCEPTION 'Immutable payment method owner'; END IF;
 ELSE
   IF TG_OP='UPDATE' AND (OLD."attemptId"<>NEW."attemptId" OR (OLD."methodId" IS NOT NULL AND OLD."methodId" IS DISTINCT FROM NEW."methodId")) THEN
     RAISE EXCEPTION 'Immutable method association';
   END IF;
   IF NEW.state='verified' AND (NEW."verifiedAt" IS NULL OR NOT EXISTS(
     SELECT 1 FROM "PaymentMethod" m JOIN "PaymentMethodConsent" c ON m."userId"=c."userId"
       JOIN "PaymentAttempt" a ON a.id=c."attemptId" AND a."userId"=c."userId"
       JOIN "PaymentSettlement" s ON s."attemptId"=a.id AND s."userId"=a."userId"
       JOIN "PaymentMethodToken" t ON t."attemptId"=a.id AND t.provider=a.provider AND t.merchant=a.merchant AND t.environment=a.environment AND t."integrationId"=a."integrationId"
     WHERE m.id=NEW."methodId" AND a.id=NEW."attemptId" AND a.state='settled' AND s.currency='EGP'
       AND c."withdrawnAt" IS NULL AND t."revokedAt" IS NULL
   )) THEN RAISE EXCEPTION 'Unbound card verification'; END IF;
 END IF;
 RETURN NEW;
END;
$fin$;
CREATE TRIGGER method_identity BEFORE UPDATE ON "PaymentMethod" FOR EACH ROW EXECUTE FUNCTION method_owner_guard();
CREATE TRIGGER method_evidence BEFORE INSERT OR UPDATE ON "PaymentMethodVerification" FOR EACH ROW EXECUTE FUNCTION method_owner_guard();
