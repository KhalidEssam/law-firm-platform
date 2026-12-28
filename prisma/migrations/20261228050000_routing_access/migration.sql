-- Preserve existing activation decisions. New rules require an explicit activation.
ALTER TABLE "RoutingRule"
  ALTER COLUMN "isActive" SET DEFAULT false,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "lastAssignedProviderId" TEXT;
