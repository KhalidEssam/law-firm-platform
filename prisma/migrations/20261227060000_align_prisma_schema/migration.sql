BEGIN;
SET LOCAL lock_timeout = '10s';

-- Some local installations were created with db push. Reuse existing enum
-- types only when their labels and ordering agree with the Prisma schema.
DO $$
DECLARE
  spec record;
  existing text[];
  labels text;
BEGIN
  FOR spec IN SELECT * FROM (VALUES
    ('VerificationStatus', ARRAY['pending', 'approved', 'rejected', 'suspended']),
    ('ProviderUserRole', ARRAY['account_manager', 'lawyer', 'assistant']),
    ('RequestStatus', ARRAY['pending', 'assigned', 'scheduled', 'in_progress', 'quote_sent', 'quote_accepted', 'completed', 'disputed', 'cancelled', 'closed', 'no_show', 'rescheduled']),
    ('PaymentStatus', ARRAY['pending', 'paid', 'failed', 'refunded', 'partially_refunded']),
    ('InvoiceStatus', ARRAY['unpaid', 'paid', 'overdue', 'cancelled']),
    ('Priority', ARRAY['low', 'normal', 'high', 'urgent']),
    ('PaymentMethodType', ARRAY['credit_card', 'debit_card', 'wallet', 'bank_transfer', 'google_pay', 'apple_pay', 'mada']),
    ('DiscountType', ARRAY['percentage', 'fixed']),
    ('BillingCycle', ARRAY['monthly', 'quarterly', 'yearly']),
    ('Currency', ARRAY['SAR', 'USD', 'EUR']),
    ('RequestType', ARRAY['consultation', 'legal_opinion', 'service', 'litigation', 'call']),
    ('RoutingStrategy', ARRAY['round_robin', 'load_balanced', 'specialized', 'manual']),
    ('DisputeStatus', ARRAY['open', 'under_review', 'resolved', 'escalated', 'closed']),
    ('RefundStatus', ARRAY['pending', 'approved', 'rejected', 'processed']),
    ('NotificationChannel', ARRAY['email', 'sms', 'push', 'in_app', 'whatsapp']),
    ('MessageType', ARRAY['text', 'info_request', 'document_request', 'system']),
    ('JobStatus', ARRAY['pending', 'processing', 'completed', 'failed', 'retrying']),
    ('JobType', ARRAY['email', 'sms', 'notification', 'report_generation', 'data_export']),
    ('HearingType', ARRAY['initial', 'follow_up', 'verdict', 'appeal']),
    ('AddressType', ARRAY['home', 'work', 'billing']),
    ('TicketCategory', ARRAY['technical', 'billing', 'general', 'complaint']),
    ('TicketStatus', ARRAY['open', 'in_progress', 'resolved', 'closed']),
    ('CollaboratorRole', ARRAY['lead', 'support', 'reviewer']),
    ('CollaboratorStatus', ARRAY['pending', 'accepted', 'rejected']),
    ('LogLevel', ARRAY['error', 'warning', 'info', 'debug']),
    ('ReportType', ARRAY['financial', 'operational', 'performance', 'compliance']),
    ('SLAStatus', ARRAY['on_track', 'at_risk', 'breached']),
    ('TransactionType', ARRAY['subscription', 'wallet_topup', 'service_payment', 'refund']),
    ('QuoteStatus', ARRAY['pending', 'accepted', 'rejected', 'expired']),
    ('SystemMessageType', ARRAY['banner', 'modal', 'alert']),
    ('Severity', ARRAY['info', 'warning', 'error', 'success'])
  ) AS enums(name, expected)
  LOOP
    SELECT array_agg(e.enumlabel::text ORDER BY e.enumsortorder)
      INTO existing FROM pg_enum e WHERE e.enumtypid = to_regtype(quote_ident(spec.name));
    IF existing IS NULL THEN
      SELECT string_agg(quote_literal(label), ', ' ORDER BY position)
        INTO labels FROM unnest(spec.expected) WITH ORDINALITY AS values_list(label, position);
      EXECUTE format('CREATE TYPE %I AS ENUM (%s)', spec.name, labels);
    ELSIF existing IS DISTINCT FROM spec.expected THEN
      RAISE EXCEPTION 'Review incompatible enum % before migrating', spec.name;
    END IF;
  END LOOP;
END $$;

-- Historical deadlines cannot be inferred from the current SLA policy.
ALTER TABLE "CallRequest"
  ADD COLUMN IF NOT EXISTS "slaDeadline" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "slaStatus" "SLAStatus";
ALTER TABLE "LegalOpinionRequest"
  ADD COLUMN IF NOT EXISTS "slaDeadline" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "slaStatus" "SLAStatus";
ALTER TABLE "LitigationCase"
  ADD COLUMN IF NOT EXISTS "slaDeadline" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "slaStatus" "SLAStatus";
ALTER TABLE "ServiceRequest"
  ADD COLUMN IF NOT EXISTS "slaDeadline" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "slaStatus" "SLAStatus";

-- Preserve data and constraints. An unsupported historical value aborts the
-- transaction rather than being reclassified or replaced with a default.
ALTER TABLE "AuditLog"
  ALTER COLUMN "entityType" TYPE "RequestType" USING "entityType"::text::"RequestType";

ALTER TABLE "CallRequest"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RequestStatus" USING "status"::text::"RequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "CaseHearing"
  ALTER COLUMN "hearingType" TYPE "HearingType" USING "hearingType"::text::"HearingType";

ALTER TABLE "ConsultationRequest"
  ALTER COLUMN "urgency" DROP DEFAULT,
  ALTER COLUMN "urgency" TYPE "Priority" USING "urgency"::text::"Priority",
  ALTER COLUMN "urgency" SET DEFAULT 'normal',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RequestStatus" USING "status"::text::"RequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending',
  ALTER COLUMN "slaStatus" TYPE "SLAStatus" USING "slaStatus"::text::"SLAStatus";

ALTER TABLE "DataExportRequest"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "JobStatus" USING "status"::text::"JobStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "DiscountCampaign"
  ALTER COLUMN "discountType" TYPE "DiscountType" USING "discountType"::text::"DiscountType";

ALTER TABLE "Dispute"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "DisputeStatus" USING "status"::text::"DisputeStatus",
  ALTER COLUMN "status" SET DEFAULT 'open',
  ALTER COLUMN "priority" DROP DEFAULT,
  ALTER COLUMN "priority" TYPE "Priority" USING "priority"::text::"Priority",
  ALTER COLUMN "priority" SET DEFAULT 'normal';

ALTER TABLE "ErrorLog"
  ALTER COLUMN "level" TYPE "LogLevel" USING "level"::text::"LogLevel";

ALTER TABLE "JobQueue"
  ALTER COLUMN "type" TYPE "JobType" USING "type"::text::"JobType",
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "JobStatus" USING "status"::text::"JobStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "LegalOpinionRequest"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RequestStatus" USING "status"::text::"RequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending',
  ALTER COLUMN "quoteCurrency" DROP DEFAULT,
  ALTER COLUMN "quoteCurrency" TYPE "Currency" USING "quoteCurrency"::text::"Currency",
  ALTER COLUMN "quoteCurrency" SET DEFAULT 'SAR',
  ALTER COLUMN "paymentStatus" DROP DEFAULT,
  ALTER COLUMN "paymentStatus" TYPE "PaymentStatus" USING "paymentStatus"::text::"PaymentStatus",
  ALTER COLUMN "paymentStatus" SET DEFAULT 'pending';

ALTER TABLE "LitigationCase"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RequestStatus" USING "status"::text::"RequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending',
  ALTER COLUMN "quoteCurrency" DROP DEFAULT,
  ALTER COLUMN "quoteCurrency" TYPE "Currency" USING "quoteCurrency"::text::"Currency",
  ALTER COLUMN "quoteCurrency" SET DEFAULT 'SAR',
  ALTER COLUMN "paymentStatus" DROP DEFAULT,
  ALTER COLUMN "paymentStatus" TYPE "PaymentStatus" USING "paymentStatus"::text::"PaymentStatus",
  ALTER COLUMN "paymentStatus" SET DEFAULT 'pending';

ALTER TABLE "MembershipCoupon"
  ALTER COLUMN "discountType" TYPE "DiscountType" USING "discountType"::text::"DiscountType";

ALTER TABLE "MembershipInvoice"
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "InvoiceStatus" USING "status"::text::"InvoiceStatus",
  ALTER COLUMN "status" SET DEFAULT 'unpaid';

ALTER TABLE "MembershipPayment"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "PaymentStatus" USING "status"::text::"PaymentStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending',
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR';

ALTER TABLE "MembershipTier"
  ALTER COLUMN "billingCycle" DROP DEFAULT,
  ALTER COLUMN "billingCycle" TYPE "BillingCycle" USING "billingCycle"::text::"BillingCycle",
  ALTER COLUMN "billingCycle" SET DEFAULT 'monthly',
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR';

ALTER TABLE "MessageTemplate"
  ALTER COLUMN "channel" TYPE "NotificationChannel" USING "channel"::text::"NotificationChannel";

ALTER TABLE "Notification"
  ALTER COLUMN "relatedEntityType" TYPE "RequestType" USING "relatedEntityType"::text::"RequestType";

ALTER TABLE "NotificationPreference"
  ALTER COLUMN "channel" TYPE "NotificationChannel" USING "channel"::text::"NotificationChannel";

ALTER TABLE "PaymentMethod"
  ALTER COLUMN "type" TYPE "PaymentMethodType" USING "type"::text::"PaymentMethodType";

ALTER TABLE "ProviderProfile"
  ALTER COLUMN "verificationStatus" DROP DEFAULT,
  ALTER COLUMN "verificationStatus" TYPE "VerificationStatus" USING "verificationStatus"::text::"VerificationStatus",
  ALTER COLUMN "verificationStatus" SET DEFAULT 'pending';

ALTER TABLE "ProviderUser"
  ALTER COLUMN "role" TYPE "ProviderUserRole" USING "role"::text::"ProviderUserRole";

ALTER TABLE "Refund"
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RefundStatus" USING "status"::text::"RefundStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "Report"
  ALTER COLUMN "reportType" TYPE "ReportType" USING "reportType"::text::"ReportType",
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "JobStatus" USING "status"::text::"JobStatus",
  ALTER COLUMN "status" SET DEFAULT 'completed';

ALTER TABLE "RequestCollaborator"
  ALTER COLUMN "role" TYPE "CollaboratorRole" USING "role"::text::"CollaboratorRole",
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "CollaboratorStatus" USING "status"::text::"CollaboratorStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "RequestMessage"
  ALTER COLUMN "messageType" DROP DEFAULT,
  ALTER COLUMN "messageType" TYPE "MessageType" USING "messageType"::text::"MessageType",
  ALTER COLUMN "messageType" SET DEFAULT 'text';

ALTER TABLE "RoutingRule"
  ALTER COLUMN "requestType" TYPE "RequestType" USING "requestType"::text::"RequestType",
  ALTER COLUMN "routingStrategy" TYPE "RoutingStrategy" USING "routingStrategy"::text::"RoutingStrategy";

ALTER TABLE "SLAPolicy"
  ALTER COLUMN "requestType" TYPE "RequestType" USING "requestType"::text::"RequestType",
  ALTER COLUMN "priority" DROP DEFAULT,
  ALTER COLUMN "priority" TYPE "Priority" USING "priority"::text::"Priority",
  ALTER COLUMN "priority" SET DEFAULT 'normal';

ALTER TABLE "Service"
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR';

ALTER TABLE "ServiceQuote"
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "QuoteStatus" USING "status"::text::"QuoteStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "ServiceRequest"
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "RequestStatus" USING "status"::text::"RequestStatus",
  ALTER COLUMN "status" SET DEFAULT 'pending';

ALTER TABLE "ServiceUsage"
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR';

ALTER TABLE "SupportTicket"
  ALTER COLUMN "category" TYPE "TicketCategory" USING "category"::text::"TicketCategory",
  ALTER COLUMN "priority" DROP DEFAULT,
  ALTER COLUMN "priority" TYPE "Priority" USING "priority"::text::"Priority",
  ALTER COLUMN "priority" SET DEFAULT 'normal',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "TicketStatus" USING "status"::text::"TicketStatus",
  ALTER COLUMN "status" SET DEFAULT 'open';

ALTER TABLE "SystemMessage"
  ALTER COLUMN "type" TYPE "SystemMessageType" USING "type"::text::"SystemMessageType",
  ALTER COLUMN "severity" TYPE "Severity" USING "severity"::text::"Severity";

ALTER TABLE "TransactionLog"
  ALTER COLUMN "type" TYPE "TransactionType" USING "type"::text::"TransactionType",
  ALTER COLUMN "currency" DROP DEFAULT,
  ALTER COLUMN "currency" TYPE "Currency" USING "currency"::text::"Currency",
  ALTER COLUMN "currency" SET DEFAULT 'SAR',
  ALTER COLUMN "status" TYPE "PaymentStatus" USING "status"::text::"PaymentStatus";

ALTER TABLE "UserAddress"
  ALTER COLUMN "type" DROP DEFAULT,
  ALTER COLUMN "type" TYPE "AddressType" USING "type"::text::"AddressType",
  ALTER COLUMN "type" SET DEFAULT 'home';

-- The existing NotificationPreference composite unique index survives the in-place cast.
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_entityId_idx" ON "AuditLog"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_entityType_action_createdAt_idx" ON "AuditLog"("entityType", "action", "createdAt");
CREATE INDEX IF NOT EXISTS "AuditLog_userId_action_createdAt_idx" ON "AuditLog"("userId", "action", "createdAt");
CREATE INDEX IF NOT EXISTS "AvailabilitySlot_date_isBooked_providerId_idx" ON "AvailabilitySlot"("date", "isBooked", "providerId");
CREATE INDEX IF NOT EXISTS "AvailabilitySlot_providerId_isBooked_date_idx" ON "AvailabilitySlot"("providerId", "isBooked", "date");
CREATE INDEX IF NOT EXISTS "AvailabilitySlot_date_startTime_idx" ON "AvailabilitySlot"("date", "startTime");
CREATE INDEX IF NOT EXISTS "CallRequest_subscriberId_status_idx" ON "CallRequest"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "CallRequest_status_scheduledAt_idx" ON "CallRequest"("status", "scheduledAt");
CREATE INDEX IF NOT EXISTS "CallRequest_createdAt_idx" ON "CallRequest"("createdAt");
CREATE INDEX IF NOT EXISTS "CallRequest_slaStatus_slaDeadline_idx" ON "CallRequest"("slaStatus", "slaDeadline");
CREATE INDEX IF NOT EXISTS "CaseHearing_hearingDate_idx" ON "CaseHearing"("hearingDate");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_subscriberId_status_idx" ON "ConsultationRequest"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_assignedProviderId_status_idx" ON "ConsultationRequest"("assignedProviderId", "status");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_status_slaDeadline_idx" ON "ConsultationRequest"("status", "slaDeadline");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_status_urgency_idx" ON "ConsultationRequest"("status", "urgency");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_createdAt_idx" ON "ConsultationRequest"("createdAt");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_slaStatus_slaDeadline_idx" ON "ConsultationRequest"("slaStatus", "slaDeadline");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_subscriberId_createdAt_idx" ON "ConsultationRequest"("subscriberId", "createdAt");
CREATE INDEX IF NOT EXISTS "ConsultationRequest_status_assignedProviderId_slaDeadline_idx" ON "ConsultationRequest"("status", "assignedProviderId", "slaDeadline");
CREATE INDEX IF NOT EXISTS "DataExportRequest_userId_status_idx" ON "DataExportRequest"("userId", "status");
CREATE INDEX IF NOT EXISTS "DataExportRequest_status_createdAt_idx" ON "DataExportRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "DiscountCampaign_targetType_isActive_idx" ON "DiscountCampaign"("targetType", "isActive");
CREATE INDEX IF NOT EXISTS "Dispute_userId_status_idx" ON "Dispute"("userId", "status");
CREATE INDEX IF NOT EXISTS "Dispute_status_priority_idx" ON "Dispute"("status", "priority");
CREATE INDEX IF NOT EXISTS "Dispute_createdAt_idx" ON "Dispute"("createdAt");
CREATE INDEX IF NOT EXISTS "ErrorLog_level_createdAt_idx" ON "ErrorLog"("level", "createdAt");
CREATE INDEX IF NOT EXISTS "ErrorLog_userId_createdAt_idx" ON "ErrorLog"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ErrorLog_requestId_createdAt_idx" ON "ErrorLog"("requestId", "createdAt");
CREATE INDEX IF NOT EXISTS "ErrorLog_level_userId_createdAt_idx" ON "ErrorLog"("level", "userId", "createdAt");
CREATE INDEX IF NOT EXISTS "JobQueue_status_scheduledAt_idx" ON "JobQueue"("status", "scheduledAt");
CREATE INDEX IF NOT EXISTS "JobQueue_type_status_idx" ON "JobQueue"("type", "status");
CREATE INDEX IF NOT EXISTS "JobQueue_status_priority_scheduledAt_idx" ON "JobQueue"("status", "priority", "scheduledAt");
CREATE INDEX IF NOT EXISTS "JobQueue_createdAt_idx" ON "JobQueue"("createdAt");
CREATE INDEX IF NOT EXISTS "JobQueue_status_attempts_scheduledAt_idx" ON "JobQueue"("status", "attempts", "scheduledAt");
CREATE INDEX IF NOT EXISTS "JobQueue_type_status_priority_idx" ON "JobQueue"("type", "status", "priority");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_subscriberId_status_idx" ON "LegalOpinionRequest"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_assignedProviderId_status_idx" ON "LegalOpinionRequest"("assignedProviderId", "status");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_status_paymentStatus_idx" ON "LegalOpinionRequest"("status", "paymentStatus");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_createdAt_idx" ON "LegalOpinionRequest"("createdAt");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_quoteValidUntil_idx" ON "LegalOpinionRequest"("quoteValidUntil");
CREATE INDEX IF NOT EXISTS "LegalOpinionRequest_slaStatus_slaDeadline_idx" ON "LegalOpinionRequest"("slaStatus", "slaDeadline");
CREATE INDEX IF NOT EXISTS "LitigationCase_subscriberId_status_idx" ON "LitigationCase"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "LitigationCase_assignedProviderId_status_idx" ON "LitigationCase"("assignedProviderId", "status");
CREATE INDEX IF NOT EXISTS "LitigationCase_caseType_status_idx" ON "LitigationCase"("caseType", "status");
CREATE INDEX IF NOT EXISTS "LitigationCase_createdAt_idx" ON "LitigationCase"("createdAt");
CREATE INDEX IF NOT EXISTS "LitigationCase_slaStatus_slaDeadline_idx" ON "LitigationCase"("slaStatus", "slaDeadline");
CREATE INDEX IF NOT EXISTS "Membership_isActive_endDate_idx" ON "Membership"("isActive", "endDate");
CREATE INDEX IF NOT EXISTS "Membership_tierId_isActive_idx" ON "Membership"("tierId", "isActive");
CREATE INDEX IF NOT EXISTS "Membership_userId_isActive_endDate_idx" ON "Membership"("userId", "isActive", "endDate");
CREATE INDEX IF NOT EXISTS "MembershipCoupon_isActive_validFrom_validUntil_idx" ON "MembershipCoupon"("isActive", "validFrom", "validUntil");
CREATE INDEX IF NOT EXISTS "MembershipInvoice_status_dueDate_idx" ON "MembershipInvoice"("status", "dueDate");
CREATE INDEX IF NOT EXISTS "MembershipInvoice_createdAt_idx" ON "MembershipInvoice"("createdAt");
CREATE INDEX IF NOT EXISTS "MembershipPayment_status_createdAt_idx" ON "MembershipPayment"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "MembershipPayment_provider_providerTxnId_idx" ON "MembershipPayment"("provider", "providerTxnId");
CREATE INDEX IF NOT EXISTS "MembershipTier_isActive_sortOrder_idx" ON "MembershipTier"("isActive", "sortOrder");
CREATE INDEX IF NOT EXISTS "MessageTemplate_code_channel_idx" ON "MessageTemplate"("code", "channel");
CREATE INDEX IF NOT EXISTS "MessageTemplate_channel_isActive_idx" ON "MessageTemplate"("channel", "isActive");
CREATE INDEX IF NOT EXISTS "Notification_userId_type_isRead_idx" ON "Notification"("userId", "type", "isRead");
CREATE INDEX IF NOT EXISTS "Notification_createdAt_idx" ON "Notification"("createdAt");
CREATE INDEX IF NOT EXISTS "Notification_relatedEntityType_relatedEntityId_idx" ON "Notification"("relatedEntityType", "relatedEntityId");
CREATE INDEX IF NOT EXISTS "Notification_type_createdAt_idx" ON "Notification"("type", "createdAt");
CREATE INDEX IF NOT EXISTS "NotificationPreference_userId_enabled_idx" ON "NotificationPreference"("userId", "enabled");
CREATE INDEX IF NOT EXISTS "PaymentMethod_userId_isActive_idx" ON "PaymentMethod"("userId", "isActive");
CREATE INDEX IF NOT EXISTS "ProviderProfile_verificationStatus_idx" ON "ProviderProfile"("verificationStatus");
CREATE INDEX IF NOT EXISTS "ProviderProfile_isActive_verificationStatus_idx" ON "ProviderProfile"("isActive", "verificationStatus");
CREATE INDEX IF NOT EXISTS "ProviderProfile_createdAt_idx" ON "ProviderProfile"("createdAt");
CREATE INDEX IF NOT EXISTS "ProviderReview_providerId_isVerified_createdAt_idx" ON "ProviderReview"("providerId", "isVerified", "createdAt");
CREATE INDEX IF NOT EXISTS "ProviderReview_userId_createdAt_idx" ON "ProviderReview"("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "ProviderReview_createdAt_idx" ON "ProviderReview"("createdAt");
CREATE INDEX IF NOT EXISTS "ProviderUser_userId_isActive_idx" ON "ProviderUser"("userId", "isActive");
CREATE INDEX IF NOT EXISTS "Refund_userId_status_idx" ON "Refund"("userId", "status");
CREATE INDEX IF NOT EXISTS "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "Refund_transactionLogId_idx" ON "Refund"("transactionLogId");
CREATE INDEX IF NOT EXISTS "Refund_reviewedBy_status_idx" ON "Refund"("reviewedBy", "status");
CREATE INDEX IF NOT EXISTS "Report_reportType_generatedAt_idx" ON "Report"("reportType", "generatedAt");
CREATE INDEX IF NOT EXISTS "Report_status_generatedAt_idx" ON "Report"("status", "generatedAt");
CREATE INDEX IF NOT EXISTS "RequestCollaborator_status_idx" ON "RequestCollaborator"("status");
CREATE INDEX IF NOT EXISTS "RequestMessage_senderId_sentAt_idx" ON "RequestMessage"("senderId", "sentAt");
CREATE INDEX IF NOT EXISTS "RoutingRule_requestType_isActive_idx" ON "RoutingRule"("requestType", "isActive");
CREATE INDEX IF NOT EXISTS "RoutingRule_isActive_priority_idx" ON "RoutingRule"("isActive", "priority");
CREATE INDEX IF NOT EXISTS "SLAPolicy_requestType_priority_idx" ON "SLAPolicy"("requestType", "priority");
CREATE INDEX IF NOT EXISTS "SLAPolicy_isActive_idx" ON "SLAPolicy"("isActive");
CREATE INDEX IF NOT EXISTS "Service_isActive_sortOrder_idx" ON "Service"("isActive", "sortOrder");
CREATE INDEX IF NOT EXISTS "ServiceQuote_status_validUntil_idx" ON "ServiceQuote"("status", "validUntil");
CREATE INDEX IF NOT EXISTS "ServiceQuote_providerId_status_createdAt_idx" ON "ServiceQuote"("providerId", "status", "createdAt");
CREATE INDEX IF NOT EXISTS "ServiceQuote_createdAt_idx" ON "ServiceQuote"("createdAt");
CREATE INDEX IF NOT EXISTS "ServiceRequest_subscriberId_status_idx" ON "ServiceRequest"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "ServiceRequest_assignedProviderId_status_idx" ON "ServiceRequest"("assignedProviderId", "status");
CREATE INDEX IF NOT EXISTS "ServiceRequest_createdAt_idx" ON "ServiceRequest"("createdAt");
CREATE INDEX IF NOT EXISTS "ServiceRequest_status_createdAt_idx" ON "ServiceRequest"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "ServiceRequest_slaStatus_slaDeadline_idx" ON "ServiceRequest"("slaStatus", "slaDeadline");
CREATE INDEX IF NOT EXISTS "ServiceUsage_isBilled_usedAt_idx" ON "ServiceUsage"("isBilled", "usedAt");
CREATE INDEX IF NOT EXISTS "ServiceUsage_serviceId_usedAt_idx" ON "ServiceUsage"("serviceId", "usedAt");
CREATE INDEX IF NOT EXISTS "ServiceUsage_periodStart_periodEnd_idx" ON "ServiceUsage"("periodStart", "periodEnd");
CREATE INDEX IF NOT EXISTS "SupportTicket_subscriberId_status_idx" ON "SupportTicket"("subscriberId", "status");
CREATE INDEX IF NOT EXISTS "SupportTicket_status_priority_idx" ON "SupportTicket"("status", "priority");
CREATE INDEX IF NOT EXISTS "SupportTicket_createdAt_idx" ON "SupportTicket"("createdAt");
CREATE INDEX IF NOT EXISTS "SupportTicket_assignedTo_status_idx" ON "SupportTicket"("assignedTo", "status");
CREATE INDEX IF NOT EXISTS "SystemMessage_type_isActive_idx" ON "SystemMessage"("type", "isActive");
CREATE INDEX IF NOT EXISTS "TransactionLog_type_status_idx" ON "TransactionLog"("type", "status");
CREATE INDEX IF NOT EXISTS "TransactionLog_createdAt_idx" ON "TransactionLog"("createdAt");
CREATE INDEX IF NOT EXISTS "TransactionLog_reference_idx" ON "TransactionLog"("reference");
CREATE INDEX IF NOT EXISTS "User_profileStatus_idx" ON "User"("profileStatus");
CREATE INDEX IF NOT EXISTS "User_createdAt_idx" ON "User"("createdAt");
CREATE INDEX IF NOT EXISTS "User_subscriptionTier_idx" ON "User"("subscriptionTier");
CREATE INDEX IF NOT EXISTS "User_deletedAt_idx" ON "User"("deletedAt");
CREATE INDEX IF NOT EXISTS "UserActivity_sessionId_createdAt_idx" ON "UserActivity"("sessionId", "createdAt");
CREATE INDEX IF NOT EXISTS "UserActivity_page_createdAt_idx" ON "UserActivity"("page", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookLog_status_createdAt_idx" ON "WebhookLog"("status", "createdAt");
CREATE INDEX IF NOT EXISTS "WebhookLog_provider_status_createdAt_idx" ON "WebhookLog"("provider", "status", "createdAt");

COMMIT;
