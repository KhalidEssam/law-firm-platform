-- Isolated workspace only. Nothing here grants direct table access to the runtime.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR customer_private.services_ready() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Requires isolated customer services'; END IF;
END $$;
RESET ROLE;

-- Operator-owned bilingual copy and explicit destination for notices which
-- lack a shared reference kind. No API permission to publish or edit these.
CREATE TABLE IF NOT EXISTS customer_private.notice_release (
 "notificationId" text PRIMARY KEY REFERENCES public."Notification"(id) ON DELETE CASCADE,
 "recipientId" text NOT NULL REFERENCES public."User"(id) ON DELETE CASCADE,
 "ticketId" text REFERENCES public."SupportTicket"(id) ON DELETE CASCADE,
 en text NOT NULL CHECK (length(btrim(en)) BETWEEN 1 AND 1000),
 ar text NOT NULL CHECK (length(btrim(ar)) BETWEEN 1 AND 1000)
);
REVOKE ALL ON customer_private.notice_release FROM PUBLIC,preview,session_runtime;
GRANT SELECT ON customer_private.notice_release TO customer_reader;
GRANT SELECT(id,"subscriberId","deletedAt") ON "ServiceRequest" TO customer_reader;
GRANT SELECT("workflowStatus") ON "LegalOpinionRequest" TO customer_reader;
GRANT SELECT(id,"uploadedBy","fileName","fileType","fileSize","uploadedAt","deletedAt",category,
 "deliveryState","reviewStatus","consultationId","legalOpinionId","litigationCaseId","supportTicketId",
 "serviceRequestId","opinionAudience","litigationAudience","ticketAudience","serviceAudience") ON "Document" TO customer_reader;
GRANT SELECT(id,"membershipId","invoiceNumber","dueDate","createdAt","amountMinor",currency,status)
 ON "MembershipInvoice" TO customer_reader;
GRANT SELECT(id,"invoiceId",currency,"amountMinor") ON "MembershipPayment" TO customer_reader;
GRANT SELECT(id,"userId",type,reference,"createdAt","amountMinor",currency,status) ON "TransactionLog" TO customer_reader;
GRANT SELECT(id,"userId","intentId",state) ON "PaymentAttempt" TO customer_reader;
GRANT SELECT(id,"userId","intentId","attemptId","verifiedAt","ledgerId","sourceType","obligationId",currency,"amountMinor") ON "PaymentSettlement" TO customer_reader;
GRANT SELECT(id,"userId",state,"sourceId","sourceType","obligationId",currency,"amountMinor") ON "PaymentIntent" TO customer_reader;
GRANT SELECT(id,"userId","transactionLogId","paymentId","settlementId",stage,"ledgerId",currency,"amountMinor",
 status,"processedAt","createdAt") ON "Refund" TO customer_reader;
GRANT SELECT(id,"userId","consultationId","legalOpinionId","litigationCaseId","serviceRequestId",
 status,"createdAt","resolvedAt") ON "Dispute" TO customer_reader;
GRANT SELECT(id,"userId","isRead","createdAt","relatedEntityType","relatedEntityKind","relatedEntityId")
 ON "Notification" TO customer_reader;
GRANT SELECT(id,"subscriberId","ticketNumber",version,subject,description,category,status,"createdAt","updatedAt",
 "resolvedAt","deletedAt") ON "SupportTicket" TO customer_reader;

SET LOCAL ROLE customer_reader;
-- The views are private implementation details. Only the credential-bound function is executable.
CREATE OR REPLACE VIEW customer_private.refund_sources AS
 SELECT r.id,r."userId",r.status,r."amountMinor",r.currency,r."createdAt",r."processedAt",
        r."ledgerId",s."ledgerId" AS original,s."amountMinor" AS gross
 FROM public."Refund" r
 JOIN public."PaymentSettlement" s ON r."settlementId"=s.id AND s."userId"=r."userId" AND r.currency=s.currency
 JOIN public."PaymentIntent" i ON i.id=s."intentId" AND i."userId"=s."userId" AND i."sourceType"=s."sourceType"
   AND i."obligationId"=s."obligationId" AND i.currency=s.currency AND i."amountMinor"=s."amountMinor"
 JOIN public."PaymentAttempt" a ON a.id=s."attemptId" AND a."intentId"=i.id AND a."userId"=r."userId"
   AND a.state='settled' AND i.state='settled' AND s."verifiedAt"<=statement_timestamp() AT TIME ZONE 'UTC'
 JOIN public."TransactionLog" t ON t.id=s."ledgerId" AND t."userId"=s."userId" AND t.currency=s.currency
   AND t."amountMinor"=s."amountMinor" AND t.reference=i."sourceId"
   AND t.status IN ('paid','partially_refunded','refunded')
   AND ((s."sourceType"='membership' AND t.type='subscription') OR (s."sourceType"<>'membership' AND t.type='service_payment'))
 WHERE num_nonnulls(r."paymentId",r."transactionLogId")=1
 AND (r."transactionLogId"=s."ledgerId" OR (s."sourceType"='membership' AND r."paymentId"=i."sourceId"))
 AND CASE s."sourceType"
 WHEN 'service' THEN EXISTS(SELECT FROM public."ServiceRequest" x WHERE x.id=i."sourceId" AND x."subscriberId"=r."userId" AND x."deletedAt" IS NULL)
 WHEN 'opinion' THEN EXISTS(SELECT FROM public."LegalOpinionRequest" x WHERE x.id=i."sourceId" AND x."subscriberId"=r."userId" AND x."deletedAt" IS NULL)
 WHEN 'litigation' THEN EXISTS(SELECT FROM public."LitigationCase" x WHERE x.id=i."sourceId" AND x."subscriberId"=r."userId" AND x."deletedAt" IS NULL)
 WHEN 'membership' THEN EXISTS (
   SELECT FROM public."MembershipPayment" p JOIN public."MembershipInvoice" v ON p."invoiceId"=v.id
   JOIN public."Membership" m ON m.id=v."membershipId"
   WHERE p.id=i."sourceId" AND m."userId"=r."userId" AND v.id=s."obligationId"
     AND p.currency=s.currency AND p."amountMinor"=s."amountMinor" AND v.currency=s.currency AND v."amountMinor"=s."amountMinor"
 ) ELSE false END
 AND r."amountMinor" BETWEEN 1 AND s."amountMinor" AND r.stage<>'legacy'
 AND ((r.status<>'processed' AND r.stage<>'confirmed' AND r."ledgerId" IS NULL)
   OR (r.status='processed' AND r.stage='confirmed' AND r."processedAt" IS NOT NULL AND EXISTS (
     SELECT FROM public."TransactionLog" credit WHERE credit.id=r."ledgerId" AND credit."userId"=r."userId"
     AND credit.currency=r.currency AND credit."amountMinor"=r."amountMinor" AND credit.type='refund' AND credit.status='paid'
   )));

CREATE OR REPLACE FUNCTION customer_private.records(sid text,uid text,credential text,area text,record_id text,page_no int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
DECLARE allowed text[]; support boolean; result jsonb;
BEGIN
 allowed:=customer_private.service_access(sid,uid,credential);
 IF allowed IS NULL OR area NOT IN ('documents','tickets','notifications','invoices','refunds','transactions','disputes')
   OR page_no IS NULL OR page_no NOT BETWEEN 1 AND 9999 OR (record_id IS NOT NULL AND page_no<>1)
 THEN RETURN NULL; END IF;
 support:=EXISTS (
   SELECT FROM public."ApplicationSession" s
   JOIN public."UserRole" ur ON ur."userId"=s."userId" AND ur."deletedAt" IS NULL
   JOIN public."Role" r ON r.id=ur."roleId" AND r.name='user' AND r."deletedAt" IS NULL
   JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp."deletedAt" IS NULL
   JOIN public."Permission" g ON g.id=rp."permissionId" AND g."deletedAt" IS NULL
   WHERE s.id=sid AND g.name='read:support-tickets' AND g.name=ANY(s.permissions));
 IF area='tickets' AND NOT support THEN RETURN NULL; END IF;

 WITH parents AS NOT MATERIALIZED (
   SELECT 'consultation' AS kind,'consultations' AS route,id,false AS complete FROM public."ConsultationRequest"
   WHERE "subscriberId"=uid AND "deletedAt" IS NULL AND 'consultations'=ANY(allowed)
   UNION ALL SELECT 'legal_opinion','opinions',id,"workflowStatus"='completed' FROM public."LegalOpinionRequest"
   WHERE "subscriberId"=uid AND "deletedAt" IS NULL AND "workflowStatus" IS NOT NULL AND 'opinions'=ANY(allowed)
   UNION ALL SELECT 'litigation','cases',id,false FROM public."LitigationCase"
   WHERE "subscriberId"=uid AND "deletedAt" IS NULL AND 'cases'=ANY(allowed)
   UNION ALL SELECT 'call','calls',id,false FROM public."CallRequest"
   WHERE "subscriberId"=uid AND "deletedAt" IS NULL AND 'calls'=ANY(allowed)
   UNION ALL SELECT 'support_ticket','tickets',id,false FROM public."SupportTicket"
   WHERE "subscriberId"=uid AND "deletedAt" IS NULL AND support
   UNION ALL SELECT 'invoice','invoices',v.id,false FROM public."MembershipInvoice" v
   JOIN public."Membership" m ON m.id=v."membershipId" WHERE m."userId"=uid
 ), files AS NOT MATERIALIZED (
   SELECT d.id,d."fileName",d."fileType",d."fileSize",d."uploadedAt",d.category,d."reviewStatus",
     p.route,p.id AS parent
   FROM public."Document" d
   LEFT JOIN parents p ON (p.kind='consultation' AND d."consultationId"=p.id)
     OR (p.kind='legal_opinion' AND d."legalOpinionId"=p.id)
     OR (p.kind='litigation' AND d."litigationCaseId"=p.id)
     OR (p.kind='support_ticket' AND d."supportTicketId"=p.id)
   WHERE d."deletedAt" IS NULL AND d."deliveryState"='private' AND d."reviewStatus"<>'unknown'
    AND d."serviceRequestId" IS NULL AND d."serviceAudience" IS NULL
    AND num_nonnulls(d."consultationId",d."legalOpinionId",d."litigationCaseId",d."supportTicketId")<=1
    AND (d."legalOpinionId" IS NOT NULL OR d."opinionAudience" IS NULL)
    AND (d."litigationCaseId" IS NOT NULL OR d."litigationAudience" IS NULL)
    AND (d."supportTicketId" IS NOT NULL OR d."ticketAudience" IS NULL)
    AND ((num_nonnulls(d."consultationId",d."legalOpinionId",d."litigationCaseId",d."supportTicketId")=0 AND d."uploadedBy"=uid)
      OR p.kind='consultation'
      OR (p.kind='legal_opinion' AND (d."opinionAudience"='evidence' OR (p.complete AND d."opinionAudience"='delivered')))
      OR (p.kind='litigation' AND d."litigationAudience" IN ('evidence','delivered'))
      OR (p.kind='support_ticket' AND d."ticketAudience" IN ('evidence','released')))
 ), money AS MATERIALIZED (
   SELECT v.id,v."createdAt" dt,v.currency,v."amountMinor" amount,v.status::text status,
     v.status IN ('unpaid','overdue') AS counted,
     jsonb_build_object('number',v."invoiceNumber",'due',v."dueDate" AT TIME ZONE 'UTC') extra
   FROM public."MembershipInvoice" v JOIN public."Membership" m ON m.id=v."membershipId"
   WHERE area='invoices' AND m."userId"=uid
   UNION ALL SELECT t.id,t."createdAt",t.currency,t."amountMinor",t.status::text,
     t.type IN ('subscription','service_payment') AND t.status IN ('paid','partially_refunded','refunded'),
     jsonb_build_object('type',t.type)
   FROM public."TransactionLog" t WHERE area='transactions' AND t."userId"=uid
    AND (t.type<>'refund' OR EXISTS (SELECT FROM customer_private.refund_sources r WHERE r."ledgerId"=t.id AND r."userId"=uid))
   UNION ALL SELECT r.id,r."createdAt",r.currency,r."amountMinor",r.status::text,r.status='processed',
     jsonb_build_object('processed',r."processedAt" AT TIME ZONE 'UTC','originalMinor',r.gross::text)
   FROM customer_private.refund_sources r WHERE area='refunds' AND r."userId"=uid
 ), totals AS (
   SELECT currency, CASE WHEN bool_and(amount IS NOT NULL) THEN sum(amount)::text END AS "amountMinor"
   FROM money WHERE counted GROUP BY currency
 ), entries AS (
   SELECT f.id,f."uploadedAt" dt,jsonb_build_object('name',f."fileName",'mime',f."fileType",'size',f."fileSize",
     'category',f.category,'review',f."reviewStatus",'target',CASE WHEN f.parent IS NOT NULL THEN
       jsonb_build_object('section',f.route,'id',f.parent) END) AS payload FROM files f WHERE area='documents'
   UNION ALL SELECT m.id,m.dt,m.extra||jsonb_build_object('status',m.status,'currency',m.currency,'amountMinor',m.amount::text)
   FROM money m
   UNION ALL SELECT d.id,d."createdAt",jsonb_build_object('status',d.status,'resolved',d."resolvedAt" AT TIME ZONE 'UTC')
   FROM public."Dispute" d WHERE area='disputes' AND d."userId"=uid
     AND num_nonnulls(d."consultationId",d."legalOpinionId",d."litigationCaseId",d."serviceRequestId")=1
     AND (EXISTS(SELECT FROM public."ConsultationRequest" x WHERE x.id=d."consultationId" AND x."subscriberId"=uid AND x."deletedAt" IS NULL)
       OR EXISTS(SELECT FROM public."LegalOpinionRequest" x WHERE x.id=d."legalOpinionId" AND x."subscriberId"=uid AND x."deletedAt" IS NULL)
       OR EXISTS(SELECT FROM public."LitigationCase" x WHERE x.id=d."litigationCaseId" AND x."subscriberId"=uid AND x."deletedAt" IS NULL)
       OR EXISTS(SELECT FROM public."ServiceRequest" x WHERE x.id=d."serviceRequestId" AND x."subscriberId"=uid AND x."deletedAt" IS NULL))
   UNION ALL SELECT n.id,n."createdAt",jsonb_build_object('read',n."isRead",'target',
     CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('section',p.route,'id',p.id) END,
     'content',CASE WHEN record_id=n.id AND approved."notificationId" IS NOT NULL
       AND (approved."ticketId" IS NULL OR p.route='tickets')
       THEN jsonb_build_object('en',approved.en,'ar',approved.ar) END)
   FROM public."Notification" n
   LEFT JOIN customer_private.notice_release approved ON approved."notificationId"=n.id AND approved."recipientId"=n."userId"
     AND num_nonnulls(n."relatedEntityId",n."relatedEntityType",n."relatedEntityKind")=0
   LEFT JOIN parents p ON (p.id=n."relatedEntityId"
     AND num_nonnulls(n."relatedEntityType",n."relatedEntityKind")=1 AND p.kind=coalesce(n."relatedEntityType"::text,n."relatedEntityKind"))
     OR (p.route='tickets' AND p.id=approved."ticketId")
   WHERE area='notifications' AND n."userId"=uid
   UNION ALL SELECT t.id,t."createdAt",jsonb_build_object('number',t."ticketNumber",'category',t.category,'status',t.status,
     'updated',t."updatedAt" AT TIME ZONE 'UTC','resolved',t."resolvedAt" AT TIME ZONE 'UTC')
     || CASE WHEN record_id=t.id THEN jsonb_build_object('version',t.version::text,'subject',t.subject,'description',t.description,'attachments',
       coalesce((SELECT jsonb_agg(a) FROM (SELECT f.id,f."fileName" AS name FROM files f
         WHERE f.route='tickets' AND f.parent=t.id ORDER BY f."uploadedAt" DESC,f.id LIMIT 10) a),'[]')) ELSE '{}' END
   FROM public."SupportTicket" t WHERE area='tickets' AND support AND t."subscriberId"=uid AND t."deletedAt" IS NULL
 ), selected AS (
   SELECT id,dt,payload FROM entries WHERE record_id IS NULL OR id=record_id ORDER BY dt DESC,id
   LIMIT 11 OFFSET (page_no-1)*10
 )
 SELECT jsonb_build_object(
   'items',coalesce((SELECT jsonb_agg(payload||jsonb_build_object('section',area,'id',id,'created',dt AT TIME ZONE 'UTC') ORDER BY dt DESC,id) FROM selected),'[]'),
   'totals',coalesce((SELECT jsonb_agg(t ORDER BY currency) FROM totals t WHERE record_id IS NULL),'[]'),
   'unread',CASE WHEN area='notifications' AND record_id IS NULL THEN (SELECT count(*) FROM public."Notification" WHERE "userId"=uid AND NOT "isRead") END
 ) INTO result;
 RETURN result;
END $$;

CREATE OR REPLACE FUNCTION customer_private.records_ready() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT customer_private.services_ready()
 AND NOT EXISTS(SELECT FROM unnest(ARRAY['Document','Notification','SupportTicket','Refund','MembershipInvoice','TransactionLog',
   'Dispute','PaymentSettlement','MembershipPayment','PaymentIntent','PaymentAttempt','ServiceRequest']) t
   WHERE has_any_column_privilege('customer_reader',format('public.%I',t),'INSERT,UPDATE')
   OR has_table_privilege('customer_reader',format('public.%I',t),'DELETE,TRUNCATE')
   OR (t<>'SupportTicket' AND has_any_column_privilege(current_user,format('public.%I',t),'SELECT')))
 AND NOT has_table_privilege('customer_private.refund_sources','SELECT')
 AND NOT has_any_column_privilege('customer_private.notice_release','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege('customer_reader','customer_private.notice_release','INSERT,UPDATE')
 AND NOT has_table_privilege('customer_reader','customer_private.notice_release','DELETE,TRUNCATE')
 AND NOT EXISTS (SELECT FROM (VALUES ('Document','objectKey'),('Document','fileUrl'),('Notification','message'),
    ('Refund','reviewNotes'),('TransactionLog','metadata'),('SupportTicket','assignedTo')) x(t,c)
   WHERE has_column_privilege('customer_reader',format('public.%I',t),c,'SELECT'));
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA customer_private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_private.records(text,text,text,text,text,int),customer_private.records_ready() TO session_runtime;
RESET ROLE;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF customer_private.records_ready() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Invalid record privileges'; END IF;
END $$;
COMMIT;
