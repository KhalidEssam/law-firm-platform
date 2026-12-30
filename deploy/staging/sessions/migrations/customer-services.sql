-- Optional isolated workspace. Reuse the 7I-A credential and customer predicate.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR customer_private.ready() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Requires isolated customer workspace'; END IF;
END $$;
RESET ROLE;
GRANT SELECT (permissions) ON "ApplicationSession" TO customer_reader;
GRANT SELECT ("roleId","permissionId","deletedAt") ON "RolePermission" TO customer_reader;
GRANT SELECT (id,name,"deletedAt") ON "Permission" TO customer_reader;
GRANT SELECT (id,"subscriberId","requestNumber",status,"submittedAt","completedAt","deletedAt") ON "ConsultationRequest" TO customer_reader;
GRANT SELECT (id,"subscriberId","requestNumber",status,"submittedAt","deliveredAt","deletedAt") ON "LegalOpinionRequest" TO customer_reader;
GRANT SELECT (id,"subscriberId","caseNumber",status,"submittedAt","closedAt","deletedAt") ON "LitigationCase" TO customer_reader;
GRANT SELECT (id,"subscriberId","requestNumber",status,"submittedAt","completedAt","scheduledAt","deletedAt") ON "CallRequest" TO customer_reader;
GRANT SELECT (id,"userId","tierId",lifecycle,"isActive","startDate","endDate","autoRenew") ON "Membership" TO customer_reader;
GRANT SELECT (id,"membershipId","tierId","userId","tierName","billingCycle",state,terms,"refundedAt","createdAt","expiresAt") ON "MembershipPurchase" TO customer_reader;
GRANT SELECT (id,"purchaseId","revokedAt") ON "MembershipEntitlement" TO customer_reader;
GRANT SELECT (id,"membershipId","entitlementId","startsAt","endsAt","refundedAt") ON "MembershipPeriod" TO customer_reader;
GRANT SELECT ("periodId","serviceId",code,"startsAt","endsAt",monthly,annual,used) ON "MembershipQuotaWindow" TO customer_reader;

SET LOCAL ROLE customer_reader;
-- Navigation and history share the exact same per-role grants. An empty
-- array denotes a valid baseline customer. NULL denotes an invalid session.
CREATE OR REPLACE FUNCTION customer_private.service_access(sid text,uid text,credential text)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH policy(section,role_name,permission_name) AS (VALUES
   ('consultations','subscriber','consultation:read'), ('opinions','client','opinion:read'),
   ('cases','subscriber','case:read'), ('calls','subscriber','call:read')
 )
 SELECT ARRAY(
   SELECT p.section FROM policy p JOIN public."ApplicationSession" s ON s.id=sid
   JOIN public."Role" r ON r.name=p.role_name AND r."deletedAt" IS NULL
   JOIN public."UserRole" ur ON ur."roleId"=r.id AND ur."userId"=uid AND ur."deletedAt" IS NULL
   JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp."deletedAt" IS NULL
   JOIN public."Permission" g ON g.id=rp."permissionId" AND g."deletedAt" IS NULL
   WHERE g.name=p.permission_name AND r.name=ANY(s.roles) AND g.name=ANY(s.permissions)
 )
 FROM customer_private.self_read(sid,uid,credential,'access');
$$;

CREATE OR REPLACE FUNCTION customer_private.matters(sid text,uid text,credential text,area text,record_id text,page_no int)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
 WITH history AS (
   SELECT id,"requestNumber" AS reference,status,"submittedAt","completedAt" AS "finishedAt",null::timestamp AS "scheduledAt"
   FROM public."ConsultationRequest" WHERE area='consultations' AND "subscriberId"=uid AND "deletedAt" IS NULL
   UNION ALL SELECT id,"requestNumber",status,"submittedAt","deliveredAt",null
   FROM public."LegalOpinionRequest" WHERE area='opinions' AND "subscriberId"=uid AND "deletedAt" IS NULL
   UNION ALL SELECT id,"caseNumber",status,"submittedAt","closedAt",null
   FROM public."LitigationCase" WHERE area='cases' AND "subscriberId"=uid AND "deletedAt" IS NULL
   UNION ALL SELECT id,"requestNumber",status,"submittedAt","completedAt","scheduledAt"
   FROM public."CallRequest" WHERE area='calls' AND "subscriberId"=uid AND "deletedAt" IS NULL
 ), selected AS (
   SELECT * FROM history WHERE record_id IS NULL OR id=record_id
   ORDER BY "submittedAt" DESC,id LIMIT 11 OFFSET (page_no-1)*10
 )
 SELECT coalesce((SELECT jsonb_agg(to_jsonb(h) ORDER BY h."submittedAt" DESC,h.id) FROM selected h),'[]')
 WHERE page_no BETWEEN 1 AND 9999 AND (record_id IS NULL OR page_no=1)
 AND area=ANY(customer_private.service_access(sid,uid,credential));
$$;

-- Read the owner, current grant and usage in a single statement snapshot.
-- Never call a quota debit or a renewal handler from this path.
CREATE OR REPLACE FUNCTION customer_private.benefits(sid text,uid text,credential text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
 WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS ts),
 owner_plan AS (
   SELECT m.id,m."tierId",m.lifecycle,m."startDate",m."endDate",m."isActive",m."autoRenew",ts
   FROM public."Membership" m CROSS JOIN clock WHERE m."userId"=uid
 ), current_grants AS (
   SELECT t.id,p.terms,p."tierName",p."billingCycle",t."startsAt",t."endsAt"
   FROM owner_plan m JOIN public."MembershipPeriod" t ON t."membershipId"=m.id
   JOIN public."MembershipEntitlement" e ON e.id=t."entitlementId"
   JOIN public."MembershipPurchase" p ON e."purchaseId"=p.id AND p."membershipId"=m.id
   WHERE p."userId"=uid AND p."tierId"=m."tierId" AND p.state='applied'
     AND e."revokedAt" IS NULL AND p."refundedAt" IS NULL AND t."refundedAt" IS NULL
     AND t."startsAt"<=ts AND t."endsAt">ts
   LIMIT 2
 ), recent AS (
   SELECT p."tierName",p."billingCycle",
     CASE WHEN p.state='pending' AND p."expiresAt"<=ts THEN 'expired' ELSE p.state::text END AS state
   FROM owner_plan m JOIN public."MembershipPurchase" p ON p."membershipId"=m.id
   WHERE p."userId"=uid AND p."tierId"=m."tierId" AND p."createdAt"<=ts
   ORDER BY p."createdAt" DESC,p.id LIMIT 1
 ), windows AS (
   SELECT w."serviceId",w.code,w.monthly,w.annual,w.used,w."startsAt",w."endsAt",
     w."periodId" IN (SELECT id FROM current_grants) AND w."endsAt">ts AS current
   FROM owner_plan m JOIN public."MembershipPeriod" t ON t."membershipId"=m.id
   JOIN public."MembershipQuotaWindow" w ON w."periodId"=t.id
   WHERE w."startsAt"<=ts AND (w."endsAt">ts OR w."startsAt">=ts-interval '367 days')
 )
 SELECT jsonb_build_object('plan',(SELECT to_jsonb(m)-'id'-'tierId' FROM owner_plan m),
    'recent',(SELECT to_jsonb(r) FROM recent r),
    'grants',coalesce((SELECT jsonb_agg(to_jsonb(g)-'id') FROM current_grants g),'[]'),
    'windows',coalesce((SELECT jsonb_agg(to_jsonb(w)) FROM windows w),'[]'))
 FROM customer_private.self_read(sid,uid,credential,'access');
$$;
CREATE OR REPLACE FUNCTION customer_private.services_ready() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT customer_private.ready()
 AND NOT EXISTS (SELECT FROM unnest(ARRAY['ConsultationRequest','LegalOpinionRequest','LitigationCase','CallRequest',
    'Membership','MembershipPurchase','MembershipEntitlement','MembershipPeriod','MembershipQuotaWindow']) t
   WHERE has_any_column_privilege('customer_reader',format('public.%I',t),'INSERT,UPDATE')
   OR has_table_privilege('customer_reader',format('public.%I',t),'DELETE,TRUNCATE')
   OR has_any_column_privilege(current_user,format('public.%I',t),'SELECT,INSERT,UPDATE'))
 AND NOT has_column_privilege('customer_reader','public."CallRequest"','recordingUrl','SELECT')
 AND NOT EXISTS (SELECT FROM pg_proc WHERE pronamespace='customer_private'::regnamespace
   AND (has_function_privilege('preview',oid,'EXECUTE') OR NOT has_function_privilege(oid,'EXECUTE')));
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA customer_private FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_private.service_access(text,text,text),customer_private.benefits(text,text,text),
 customer_private.matters(text,text,text,text,text,int),customer_private.services_ready() TO session_runtime;
RESET ROLE;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF customer_private.services_ready() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Invalid service privileges'; END IF;
END $$;
COMMIT;
