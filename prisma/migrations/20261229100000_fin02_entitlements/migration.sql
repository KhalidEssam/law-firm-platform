-- CreateEnum
CREATE TYPE "MembershipLifecycle" AS ENUM ('legacy', 'pending_payment', 'active', 'paused', 'expired', 'cancelled', 'revoked');

-- CreateEnum
CREATE TYPE "MembershipGrantSource" AS ENUM ('paid', 'free', 'trial', 'manual');

-- CreateEnum
CREATE TYPE "PurchaseOperation" AS ENUM ('activate', 'renew', 'reactivate');

-- CreateEnum
CREATE TYPE "PurchaseState" AS ENUM ('pending', 'confirmed', 'applied', 'expired', 'review');

-- AlterTable
ALTER TABLE "Membership" ADD COLUMN     "lifecycle" "MembershipLifecycle" NOT NULL DEFAULT 'legacy',
ADD COLUMN     "revision" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "autoRenew" SET DEFAULT false;

-- AlterTable
ALTER TABLE "MembershipTier" ADD COLUMN     "freeEnrollment" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "MembershipPurchase" (
    "id" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "operation" "PurchaseOperation" NOT NULL,
    "source" "MembershipGrantSource" NOT NULL,
    "state" "PurchaseState" NOT NULL DEFAULT 'pending',
    "tierId" INTEGER NOT NULL,
    "tierName" TEXT NOT NULL,
    "billingCycle" "BillingCycle" NOT NULL,
    "currency" "Currency" NOT NULL,
    "amountMinor" BIGINT NOT NULL,
    "terms" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,
    "invoiceId" TEXT,
    "paymentId" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MembershipPurchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipEntitlement" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "settlementId" TEXT,
    "source" "MembershipGrantSource" NOT NULL,
    "grantedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "MembershipEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipPeriod" (
    "id" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "entitlementId" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "anchorDay" INTEGER NOT NULL,

    CONSTRAINT "MembershipPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipQuotaWindow" (
    "id" TEXT NOT NULL,
    "periodId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "endsAt" TIMESTAMP(3) NOT NULL,
    "monthly" INTEGER,
    "annual" INTEGER,
    "used" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MembershipQuotaWindow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MembershipEntitlementEvent" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MembershipEntitlementEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPurchase_invoiceId_key" ON "MembershipPurchase"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPurchase_paymentId_key" ON "MembershipPurchase"("paymentId");

-- CreateIndex
CREATE INDEX "MembershipPurchase_state_nextCheck_idx" ON "MembershipPurchase"("state", "nextCheck");

-- CreateIndex
CREATE INDEX "MembershipPurchase_membershipId_createdAt_idx" ON "MembershipPurchase"("membershipId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPurchase_userId_requestKey_key" ON "MembershipPurchase"("userId", "requestKey");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipEntitlement_purchaseId_key" ON "MembershipEntitlement"("purchaseId");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipEntitlement_settlementId_key" ON "MembershipEntitlement"("settlementId");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPeriod_entitlementId_key" ON "MembershipPeriod"("entitlementId");

-- CreateIndex
CREATE INDEX "MembershipPeriod_membershipId_endsAt_idx" ON "MembershipPeriod"("membershipId", "endsAt");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipPeriod_membershipId_startsAt_key" ON "MembershipPeriod"("membershipId", "startsAt");

-- CreateIndex
CREATE INDEX "MembershipQuotaWindow_periodId_code_startsAt_idx" ON "MembershipQuotaWindow"("periodId", "code", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipQuotaWindow_periodId_serviceId_startsAt_key" ON "MembershipQuotaWindow"("periodId", "serviceId", "startsAt");

-- CreateIndex
CREATE UNIQUE INDEX "MembershipEntitlementEvent_purchaseId_kind_key" ON "MembershipEntitlementEvent"("purchaseId", "kind");

-- AddForeignKey
ALTER TABLE "MembershipPurchase" ADD CONSTRAINT "MembershipPurchase_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipPurchase" ADD CONSTRAINT "MembershipPurchase_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "MembershipInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipPurchase" ADD CONSTRAINT "MembershipPurchase_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "MembershipPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipEntitlement" ADD CONSTRAINT "MembershipEntitlement_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "MembershipPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipEntitlement" ADD CONSTRAINT "MembershipEntitlement_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "PaymentSettlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipPeriod" ADD CONSTRAINT "MembershipPeriod_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "Membership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipPeriod" ADD CONSTRAINT "MembershipPeriod_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "MembershipEntitlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipQuotaWindow" ADD CONSTRAINT "MembershipQuotaWindow_periodId_fkey" FOREIGN KEY ("periodId") REFERENCES "MembershipPeriod"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MembershipEntitlementEvent" ADD CONSTRAINT "MembershipEntitlementEvent_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "MembershipPurchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Unresolved purchases block a second commercial decision.
CREATE UNIQUE INDEX "MembershipPurchase_open" ON "MembershipPurchase" ("membershipId")
 WHERE state IN ('pending','confirmed');
ALTER TABLE "MembershipPurchase" ADD CONSTRAINT "MembershipPurchase_source" CHECK (
 ("source"='paid' AND "amountMinor" BETWEEN 1 AND 9007199254740991 AND "invoiceId" IS NOT NULL AND "paymentId" IS NOT NULL)
 OR ("source"='free' AND "amountMinor"=0 AND "invoiceId" IS NULL AND "paymentId" IS NULL)
);
ALTER TABLE "MembershipEntitlement" ADD CONSTRAINT "MembershipEntitlement_source" CHECK (
 ("source"='paid' AND "settlementId" IS NOT NULL) OR ("source"='free' AND "settlementId" IS NULL)
);
ALTER TABLE "MembershipPeriod" ADD CONSTRAINT "MembershipPeriod_valid" CHECK ("startsAt"<"endsAt" AND "anchorDay" BETWEEN 1 AND 31);
ALTER TABLE "MembershipQuotaWindow" ADD CONSTRAINT "MembershipQuotaWindow_valid" CHECK (
 "startsAt"<"endsAt" AND "used">=0 AND ("monthly" IS NULL OR "used"<="monthly") AND ("annual" IS NULL OR "used"<="annual")
);

CREATE TABLE "MembershipEventDelivery" (
 "eventId" TEXT PRIMARY KEY REFERENCES "MembershipEntitlementEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "attempts" INTEGER NOT NULL DEFAULT 0,
 "nextCheck" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "deliveredAt" TIMESTAMP(3)
);
CREATE INDEX "MembershipEventDelivery_deliveredAt_nextCheck_idx" ON "MembershipEventDelivery"("deliveredAt","nextCheck");
ALTER TABLE "MembershipTier" ADD CONSTRAINT "MembershipTier_free" CHECK (NOT "freeEnrollment" OR price = 0);

-- Commercial terms cannot change after checkout. Events are append-only.
CREATE FUNCTION "rejectMembershipHistoryChange"() RETURNS trigger LANGUAGE plpgsql AS $fin$
BEGIN
 RAISE EXCEPTION 'Immutable membership history';
END;
$fin$;
CREATE TRIGGER "MembershipEntitlementEvent_immutable" BEFORE UPDATE OR DELETE ON "MembershipEntitlementEvent"
 FOR EACH ROW EXECUTE FUNCTION "rejectMembershipHistoryChange"();
CREATE TRIGGER "MembershipPurchase_terms" BEFORE UPDATE OF "userId", "membershipId", "requestKey", "operation", "source", "tierId", "tierName", "billingCycle", "currency", "amountMinor", "terms", "revision", "invoiceId", "paymentId", "createdAt"
 ON "MembershipPurchase" FOR EACH ROW EXECUTE FUNCTION "rejectMembershipHistoryChange"();
