-- Historical templates keep their state, but must be reviewed and published before dispatch.
ALTER TABLE "MessageTemplate"
  ALTER COLUMN "isActive" SET DEFAULT false,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "publishedAt" TIMESTAMP(3);

-- Non-request integrations must not extend the shared RequestType enum.
ALTER TABLE "Notification" ADD COLUMN "relatedEntityKind" TEXT,
  ADD CONSTRAINT "Notification_reference_kind" CHECK (
    "relatedEntityKind" IS NULL OR (
      "relatedEntityType" IS NULL AND "relatedEntityId" IS NOT NULL AND
      "relatedEntityKind" IN ('membership', 'invoice', 'transaction', 'refund', 'role', 'user')
    )
  );
