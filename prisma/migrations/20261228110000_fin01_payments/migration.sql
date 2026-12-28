-- CreateEnum
CREATE TYPE "SettlementState" AS ENUM ('created', 'pending', 'authorized', 'captured', 'verified', 'settled', 'failed', 'cancelled', 'expired', 'reversed', 'partially_refunded', 'refunded', 'reconciliation_required');

-- CreateEnum
CREATE TYPE "PaymentSource" AS ENUM ('membership', 'opinion', 'litigation', 'service');

-- AlterEnum
ALTER TYPE "Currency" ADD VALUE 'EGP';

-- CreateTable
CREATE TABLE "PaymentIntent" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sourceType" "PaymentSource" NOT NULL,
    "sourceId" TEXT NOT NULL,
    "obligationId" TEXT NOT NULL,
    "sourceRevision" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL,
    "state" "SettlementState" NOT NULL DEFAULT 'created',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentIntent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentAttempt" (
    "id" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "integrationId" TEXT NOT NULL,
    "orderId" TEXT,
    "state" "SettlementState" NOT NULL DEFAULT 'created',
    "nextCheck" TIMESTAMP(3),
    "checks" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentProviderEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "attemptId" TEXT,
    "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),
    "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checks" INTEGER NOT NULL DEFAULT 0,
    "outcome" TEXT,

    CONSTRAINT "PaymentProviderEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentSettlement" (
    "id" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "sourceType" "PaymentSource" NOT NULL,
    "obligationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "environment" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "transactionId" TEXT NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "currency" "Currency" NOT NULL,
    "userId" TEXT NOT NULL,
    "ledgerId" TEXT NOT NULL,
    "verifiedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentSettlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReconciliation" (
    "id" TEXT NOT NULL,
    "attemptId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentReconciliation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentOutbox" (
    "id" TEXT NOT NULL,
    "settlementId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "checks" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PaymentOutbox_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PaymentIntent_userId_sourceType_obligationId_idx" ON "PaymentIntent"("userId", "sourceType", "obligationId");

-- CreateIndex
CREATE INDEX "PaymentAttempt_nextCheck_idx" ON "PaymentAttempt"("nextCheck");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_userId_requestKey_key" ON "PaymentAttempt"("userId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentAttempt_provider_environment_merchant_orderId_key" ON "PaymentAttempt"("provider", "environment", "merchant", "orderId");

-- CreateIndex
CREATE INDEX "PaymentProviderEvent_processedAt_nextCheck_idx" ON "PaymentProviderEvent"("processedAt", "nextCheck");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentProviderEvent_provider_environment_merchant_eventId_key" ON "PaymentProviderEvent"("provider", "environment", "merchant", "eventId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlement_intentId_key" ON "PaymentSettlement"("intentId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlement_attemptId_key" ON "PaymentSettlement"("attemptId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlement_ledgerId_key" ON "PaymentSettlement"("ledgerId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlement_provider_environment_merchant_transaction_key" ON "PaymentSettlement"("provider", "environment", "merchant", "transactionId");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentSettlement_sourceType_obligationId_key" ON "PaymentSettlement"("sourceType", "obligationId");

-- CreateIndex
CREATE INDEX "PaymentReconciliation_attemptId_createdAt_idx" ON "PaymentReconciliation"("attemptId", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentOutbox_deliveredAt_nextCheck_idx" ON "PaymentOutbox"("deliveredAt", "nextCheck");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentOutbox_settlementId_kind_key" ON "PaymentOutbox"("settlementId", "kind");

-- AddForeignKey
ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentProviderEvent" ADD CONSTRAINT "PaymentProviderEvent_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSettlement" ADD CONSTRAINT "PaymentSettlement_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "PaymentIntent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentSettlement" ADD CONSTRAINT "PaymentSettlement_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReconciliation" ADD CONSTRAINT "PaymentReconciliation_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "PaymentAttempt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentOutbox" ADD CONSTRAINT "PaymentOutbox_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "PaymentSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "PaymentAttempt" ADD CONSTRAINT "PaymentAttempt_sandbox" CHECK ("environment" = 'test');

ALTER TABLE "PaymentProviderEvent" ADD CONSTRAINT "PaymentProviderEvent_sandbox" CHECK ("environment" = 'test');

ALTER TABLE "PaymentSettlement" ADD CONSTRAINT "PaymentSettlement_sandbox" CHECK ("environment" = 'test');

ALTER TABLE "PaymentIntent" ADD CONSTRAINT "PaymentIntent_amount" CHECK ("amountMinor" BETWEEN 1 AND 9007199254740991);

ALTER TABLE "PaymentSettlement" ADD CONSTRAINT "PaymentSettlement_amount" CHECK ("amountMinor" BETWEEN 1 AND 9007199254740991);

-- Other requests for the same obligation must wait for a terminal outcome.
CREATE UNIQUE INDEX "PaymentIntent_one_active" ON "PaymentIntent" ("sourceType", "obligationId")
WHERE "state" IN ('created','pending','authorized','captured','verified','settled');
