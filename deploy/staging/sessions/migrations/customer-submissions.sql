-- Optional isolated DB only. Historical fixtures are loaded before enforcing the new intake path.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR customer_write.ready() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Isolated customer commands required'; END IF;
END $$;
RESET ROLE;
SELECT to_regclass('customer_write.intake') IS NULL AS install_legal \gset
\if :install_legal
-- The FIN-05 compatibility trigger resolves fin05_units by name.
ALTER FUNCTION public.fin05_bridge() SET search_path=pg_catalog,public,pg_temp;
GRANT EXECUTE ON FUNCTION customer_private.service_access(text,text,text),customer_private.benefits(text,text,text) TO customer_writer;
GRANT EXECUTE ON FUNCTION customer_private.matters(text,text,text,text,text,int) TO customer_writer;
GRANT SELECT(roles) ON "ApplicationSession" TO customer_writer;
-- UPDATE(id) is needed for row locks. No direct grants to the login role.
GRANT SELECT(id,"userId","tierId",lifecycle,"startDate","endDate","isActive"),UPDATE(id) ON "Membership" TO customer_writer;
GRANT SELECT(id,"membershipId","entitlementId","startsAt","endsAt","refundedAt"),UPDATE(id) ON "MembershipPeriod" TO customer_writer;
GRANT SELECT(id,"purchaseId","revokedAt"),UPDATE(id) ON "MembershipEntitlement" TO customer_writer;
GRANT SELECT(id,"membershipId","tierId","userId",state,terms,"refundedAt"),UPDATE(id) ON "MembershipPurchase" TO customer_writer;
GRANT SELECT,UPDATE(used) ON "MembershipQuotaWindow" TO customer_writer;
GRANT SELECT(id,code,"isActive"),UPDATE(id) ON "Service" TO customer_writer;
GRANT INSERT(id,"membershipId","serviceId","consultationId","legalOpinionId","litigationCaseId","callRequestId",
 "periodStart","periodEnd","chargedAmount","chargedAmountMinor",currency) ON "ServiceUsage" TO customer_writer;
GRANT SELECT(id,"subscriberId","deletedAt"),INSERT(id,"subscriberId","requestNumber","consultationType",subject,description,"updatedAt")
 ON "ConsultationRequest" TO customer_writer;
GRANT SELECT(id,"subscriberId","deletedAt",subject,description,"caseDetails","workflowStatus","assignedProviderId"),
 INSERT(id,"subscriberId","requestNumber",subject,description,"caseDetails","workflowStatus","updatedAt"),
 UPDATE(subject,description,"caseDetails","workflowStatus","updatedAt","submittedAt") ON "LegalOpinionRequest" TO customer_writer;
GRANT SELECT(id,"subscriberId","deletedAt"),INSERT(id,"subscriberId","caseNumber","caseType",title,description,"updatedAt") ON "LitigationCase" TO customer_writer;
GRANT SELECT(id,"subscriberId","deletedAt"),INSERT(id,"subscriberId","requestNumber",purpose,"updatedAt") ON "CallRequest" TO customer_writer;
GRANT INSERT(id,"consultationId","legalOpinionId","litigationCaseId","callRequestId","fromStatus","toStatus","changedBy") ON "RequestStatusHistory" TO customer_writer;
SET LOCAL ROLE customer_writer;
CREATE TABLE customer_write.intake(
 request_id text PRIMARY KEY, owner text NOT NULL, code text NOT NULL CHECK(code IN ('CONSULTATION','LEGAL_OPINION','LITIGATION','CALL_REQUEST')),
 operation_id uuid UNIQUE NOT NULL REFERENCES customer_write.operation(key) DEFERRABLE INITIALLY DEFERRED,
 revision int NOT NULL DEFAULT 1 CHECK(revision>0)
);
CREATE TABLE customer_write.usage_event(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),request_id text NOT NULL REFERENCES customer_write.intake,
 operation_id uuid NOT NULL REFERENCES customer_write.operation(key) DEFERRABLE INITIALLY DEFERRED,
 window_id text NOT NULL, service_id text NOT NULL,kind text NOT NULL CHECK(kind IN ('reserve','consume','release')),
 units int NOT NULL CHECK(units>0),occurred timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE UNIQUE INDEX one_debit ON customer_write.usage_event(request_id) WHERE kind='consume';
CREATE TABLE customer_write.held(
 request_id text PRIMARY KEY REFERENCES customer_write.intake,
 window_id text NOT NULL,units int NOT NULL CHECK(units>0)
);
CREATE INDEX reservations_by_window ON customer_write.held(window_id);
CREATE TABLE customer_write.outbox(
 operation_id uuid NOT NULL REFERENCES customer_write.operation(key) DEFERRABLE INITIALLY DEFERRED,
 request_id text NOT NULL REFERENCES customer_write.intake, topic text NOT NULL CHECK(topic IN ('notify','route','call_completed')),
 created timestamptz NOT NULL DEFAULT clock_timestamp(), delivered timestamptz,
 PRIMARY KEY(operation_id,topic)
);
CREATE TABLE customer_write.policy(action text PRIMARY KEY,area text,role_name text,permission_name text,code text);
INSERT INTO customer_write.policy VALUES
 ('consult','consultations','subscriber','consultation:create','CONSULTATION'),
 ('draft','opinions','client','opinion:create','LEGAL_OPINION'),
 ('revise','opinions','client','opinion:update','LEGAL_OPINION'),
 ('submit','opinions','client','opinion:update','LEGAL_OPINION'),
 ('litigation','cases','subscriber','case:create','LITIGATION'),
 ('call','calls','subscriber','call:create','CALL_REQUEST');

CREATE FUNCTION customer_write.authorized(sid text,uid text,proof text,op text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT EXISTS(SELECT FROM customer_write.policy p
 JOIN public."ApplicationSession" s ON s.id=sid
 JOIN public."Role" r ON r.name=p.role_name AND r."deletedAt" IS NULL
 JOIN public."UserRole" ur ON ur."roleId"=r.id AND ur."userId"=uid AND ur."deletedAt" IS NULL
 JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp."deletedAt" IS NULL
 JOIN public."Permission" g ON g.id=rp."permissionId" AND g."deletedAt" IS NULL AND g.name=p.permission_name
 WHERE p.action=op AND r.name=ANY(s.roles) AND g.name=ANY(s.permissions)
 AND p.area=ANY(customer_private.service_access(sid,uid,proof)) AND customer_write.enabled());
$$;
CREATE FUNCTION customer_write.legal_access(sid text,uid text,proof text,op text,resource text,prior text)
RETURNS int LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE rid text:=coalesce(resource,prior);
BEGIN
 IF NOT customer_write.authorized(sid,uid,proof,op) THEN RETURN 403; END IF;
 IF (op IN ('revise','submit'))<>(resource IS NOT NULL) THEN RETURN 400; END IF;
 IF rid IS NULL THEN RETURN 0; END IF;
 IF NOT EXISTS(SELECT FROM customer_write.intake i JOIN customer_write.policy p ON i.code=p.code
  WHERE i.request_id=rid AND i.owner=uid AND p.action=op) THEN RETURN 404; END IF;
 IF op IN ('draft','revise','submit') THEN
  PERFORM id FROM public."LegalOpinionRequest" WHERE id=rid AND "subscriberId"=uid AND "deletedAt" IS NULL FOR UPDATE;
 ELSIF op='litigation' THEN PERFORM id FROM public."LitigationCase" WHERE id=rid AND "subscriberId"=uid AND "deletedAt" IS NULL;
 ELSIF op='consult' THEN PERFORM id FROM public."ConsultationRequest" WHERE id=rid AND "subscriberId"=uid AND "deletedAt" IS NULL;
 ELSE PERFORM id FROM public."CallRequest" WHERE id=rid AND "subscriberId"=uid AND "deletedAt" IS NULL;
 END IF;
 RETURN CASE WHEN FOUND THEN 0 ELSE 404 END;
END $$;

-- Match the immutable purchase snapshot, service catalog and one current, non-refunded window.
-- No rows means unavailable. A NULL remaining balance denotes a verified unlimited allowance.
CREATE FUNCTION customer_write.capacity(uid text,svc text)
RETURNS TABLE(mid text,wid text,service text,starts timestamp,ends timestamp,remaining bigint,reserved bigint)
LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
 WITH clock AS (SELECT statement_timestamp() AT TIME ZONE 'UTC' AS ts),
 active AS (
 SELECT m.id,m."startDate",p.terms,t.id period_id,t."startsAt",t."endsAt",ts
 FROM public."Membership" m CROSS JOIN clock
 JOIN public."MembershipPeriod" t ON t."membershipId"=m.id
 JOIN public."MembershipEntitlement" e ON e.id=t."entitlementId"
 JOIN public."MembershipPurchase" p ON p.id=e."purchaseId" AND p."membershipId"=m.id AND p."userId"=uid AND p."tierId"=m."tierId"
 WHERE m."userId"=uid AND m.lifecycle='active' AND m."isActive" AND m."startDate"<=ts AND m."endDate">ts
 AND t."startsAt"<=ts AND t."endsAt">ts AND t."startsAt">=m."startDate" AND t."endsAt"<=m."endDate"
 AND t."refundedAt" IS NULL AND p."refundedAt" IS NULL AND e."revokedAt" IS NULL AND p.state='applied'
 ), terms AS (
 SELECT j.v FROM active a CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(a.terms)='array' THEN a.terms ELSE '[]' END) j(v)
 ), candidate AS (
 SELECT a.id mid,w.*,a.ts,
 a."startDate"+make_interval(years=>extract(year from a.ts)::int-extract(year from a."startDate")::int) anniversary,
 a."startDate" origin
 FROM active a
 JOIN public."MembershipQuotaWindow" w ON w."periodId"=a.period_id
 JOIN public."Service" s ON s.id=w."serviceId" AND s.code=w.code AND s."isActive"
 WHERE (SELECT count(*) FROM active)=1 AND w.code=svc AND w.used>=0
 AND w."startsAt"<=a.ts AND w."endsAt">a.ts AND w."startsAt">=a."startsAt" AND w."endsAt"<=a."endsAt"
 AND (SELECT count(*) FROM public."MembershipQuotaWindow" q WHERE q."periodId"=a.period_id
   AND (q.code=svc OR q."serviceId"=w."serviceId") AND q."startsAt"<=a.ts AND q."endsAt">a.ts)=1
 AND (SELECT count(*)=count(DISTINCT v->>'code') AND count(*)=count(DISTINCT v->>'serviceId') FROM terms)
 AND NOT EXISTS(SELECT FROM terms WHERE jsonb_typeof(v->'code') IS DISTINCT FROM 'string'
   OR jsonb_typeof(v->'serviceId') IS DISTINCT FROM 'string' OR v->>'code'='' OR v->>'serviceId'=''
   OR NOT (v ?& ARRAY['monthly','annual'])
   OR (v->'monthly'<>'null' AND (jsonb_typeof(v->'monthly')<>'number' OR v->>'monthly' !~ '^[0-9]+$'))
   OR (v->'annual'<>'null' AND (jsonb_typeof(v->'annual')<>'number' OR v->>'annual' !~ '^[0-9]+$')))
 AND EXISTS(SELECT FROM terms WHERE v @> jsonb_build_object('code',svc,'serviceId',w."serviceId",'monthly',w.monthly,'annual',w.annual))
 ), totals AS (
 SELECT c.*,coalesce((SELECT sum(h.units) FROM customer_write.held h WHERE h.window_id=c.id),0) held,
 (SELECT coalesce(sum(q.used::bigint+coalesce(h.units,0)),0)::bigint FROM public."MembershipQuotaWindow" q
   JOIN public."MembershipPeriod" t ON t.id=q."periodId"
   LEFT JOIN (SELECT window_id,sum(units) units FROM customer_write.held GROUP BY window_id) h ON h.window_id=q.id
   WHERE t."membershipId"=c.mid AND q."serviceId"=c."serviceId" AND q."startsAt"<=c.ts
     AND q."startsAt">=CASE WHEN c.anniversary<=c.ts THEN c.anniversary ELSE
      c.origin+make_interval(years=>extract(year from c.ts)::int-extract(year from c.origin)::int-1) END) yearly
 FROM candidate c)
 SELECT t.mid,t.id,t."serviceId",t."startsAt",t."endsAt",
 CASE WHEN t.monthly IS NULL AND t.annual IS NULL THEN NULL::bigint
 ELSE greatest(0::bigint,least(t.monthly::bigint-t.used-t.held,t.annual::bigint-t.yearly)) END,t.held FROM totals t;
$$;

CREATE FUNCTION customer_write.eligibility(sid text,uid text,proof text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_agg(jsonb_build_object('action',p.action,'allowed',customer_write.authorized(sid,uid,proof,p.action)
 AND c.wid IS NOT NULL AND (p.action IN ('draft','revise') OR c.remaining IS DISTINCT FROM 0),
 'remaining',c.remaining,'covered',c.wid IS NOT NULL,'reserved',coalesce(c.reserved,0)) ORDER BY p.action)
 FROM customer_write.policy p LEFT JOIN LATERAL customer_write.capacity(uid,p.code) c ON true
 WHERE EXISTS(SELECT FROM customer_private.self_read(sid,uid,proof,'access'));
$$;
CREATE FUNCTION customer_write.quota_snapshot(sid text,uid text,proof text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH snapshot AS (SELECT customer_private.benefits(sid,uid,proof) b)
 SELECT jsonb_set(b,'{windows}',coalesce((SELECT jsonb_agg(v||jsonb_build_object('reserved',CASE WHEN (v->>'current')::boolean THEN coalesce(c.reserved,0) ELSE 0 END))
 FROM jsonb_array_elements(b->'windows') v LEFT JOIN LATERAL customer_write.capacity(uid,v->>'code') c ON true
 WHERE (v->>'current')::boolean=false OR c.wid IS NOT NULL),'[]')) FROM snapshot;
$$;
CREATE FUNCTION customer_write.draft(sid text,uid text,proof text,rid text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT jsonb_build_object('version',i.revision::text,'subject',o.subject,'legalQuestion',o.description,
 'opinionType',o."caseDetails"->>'opinionType','country',o."caseDetails"#>>'{jurisdiction,country}',
 'backgroundContext',o."caseDetails"->>'backgroundContext','relevantFacts',o."caseDetails"->>'relevantFacts')
 FROM public."LegalOpinionRequest" o JOIN customer_write.intake i ON i.request_id=o.id AND i.owner=uid
 WHERE o.id=rid AND o."subscriberId"=uid AND o."deletedAt" IS NULL AND o."workflowStatus"='draft'
 AND 'opinions'=ANY(customer_private.service_access(sid,uid,proof));
$$;

-- Read the workflow label and optional editable snapshot with the history in one statement.
CREATE FUNCTION customer_write.opinions(sid text,uid text,proof text,rid text,page_no int)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH items AS (SELECT customer_private.matters(sid,uid,proof,'opinions',rid,page_no) rows)
 SELECT CASE WHEN rows IS NULL THEN NULL ELSE coalesce((
   SELECT jsonb_agg(CASE WHEN o."workflowStatus"='draft' AND i.owner=uid
     THEN v||jsonb_build_object('status','draft','draft',CASE WHEN rid IS NOT NULL THEN customer_write.draft(sid,uid,proof,rid) END)
     ELSE v END ORDER BY n)
   FROM jsonb_array_elements(rows) WITH ORDINALITY j(v,n)
   JOIN public."LegalOpinionRequest" o ON o.id=v->>'id' AND o."subscriberId"=uid AND o."deletedAt" IS NULL
   LEFT JOIN customer_write.intake i ON i.request_id=o.id
 ),'[]'::jsonb) END FROM items;
$$;

-- Lock ordering is shared by submissions, reservations and call completion.
CREATE FUNCTION customer_write.lock_coverage(uid text,svc text) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE plan text;
BEGIN
 SELECT id INTO plan FROM public."Membership" WHERE "userId"=uid FOR UPDATE;
 PERFORM w.id FROM public."MembershipPeriod" t JOIN public."MembershipEntitlement" e ON e.id=t."entitlementId"
 JOIN public."MembershipPurchase" p ON p.id=e."purchaseId" JOIN public."MembershipQuotaWindow" w ON w."periodId"=t.id
 JOIN public."Service" s ON s.id=w."serviceId" WHERE t."membershipId"=plan AND w.code=svc
 ORDER BY w.id FOR SHARE OF p,t,e,s FOR UPDATE OF w;
END $$;
CREATE FUNCTION customer_write.check_legal(uid text,op text,rid text,b jsonb)
RETURNS int LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE svc text; cap record;
BEGIN
 SELECT code INTO svc FROM customer_write.policy WHERE action=op;
 IF op IN ('revise','submit') AND NOT EXISTS(
  SELECT FROM public."LegalOpinionRequest" o JOIN customer_write.intake i ON i.request_id=o.id
  WHERE o.id=rid AND o."subscriberId"=uid AND o."deletedAt" IS NULL AND o."assignedProviderId" IS NULL
    AND o."workflowStatus"='draft' AND i.revision::text=b->>'version') THEN RETURN 409; END IF;
 PERFORM customer_write.lock_coverage(uid,svc);
 SELECT * INTO cap FROM customer_write.capacity(uid,svc);
 IF NOT FOUND OR cap.ends<=clock_timestamp() AT TIME ZONE 'UTC' THEN RETURN 403; END IF;
 IF op NOT IN ('draft','revise') AND cap.remaining=0 THEN RETURN 409; END IF;
 RETURN 0;
END $$;

CREATE FUNCTION customer_write.consume(rid text,k uuid,svc text,units_used int,cap jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
DECLARE usage_id uuid:=gen_random_uuid();
BEGIN
 IF units_used<=0 OR (cap->>'remaining')::bigint<units_used THEN RAISE EXCEPTION 'Insufficient allowance'; END IF;
 UPDATE public."MembershipQuotaWindow" SET used=used+units_used WHERE id=cap->>'wid'
 AND code=svc AND "serviceId"=cap->>'service' AND "endsAt">clock_timestamp() AT TIME ZONE 'UTC';
 IF NOT FOUND THEN RAISE EXCEPTION 'Coverage changed'; END IF;
 INSERT INTO customer_write.usage_event(id,request_id,operation_id,window_id,service_id,kind,units)
 VALUES(usage_id,rid,k,cap->>'wid',cap->>'service','consume',units_used);
 INSERT INTO public."ServiceUsage"(id,"membershipId","serviceId","periodStart","periodEnd",
  "consultationId","legalOpinionId","litigationCaseId","callRequestId","chargedAmount","chargedAmountMinor",currency)
 VALUES(usage_id,cap->>'mid',cap->>'service',(cap->>'starts')::timestamp,(cap->>'ends')::timestamp,
  CASE WHEN svc='CONSULTATION' THEN rid END,CASE WHEN svc='LEGAL_OPINION' THEN rid END,
  CASE WHEN svc='LITIGATION' THEN rid END,CASE WHEN svc='CALL_REQUEST' THEN rid END,0,0,'EGP');
END $$;
-- Use a sequence suffix that never wraps back to a previous reference.
CREATE SEQUENCE customer_write.reference_seq;
CREATE FUNCTION customer_write.legal_save(uid text,k uuid,op text,resource text,b jsonb)
RETURNS text LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
DECLARE rid text:=coalesce(resource,gen_random_uuid()::text); svc text; cap jsonb;
 ts timestamp:=clock_timestamp() AT TIME ZONE 'UTC'; ref text; info jsonb;
BEGIN
 SELECT code INTO STRICT svc FROM customer_write.policy WHERE action=op;
 SELECT to_jsonb(c) INTO STRICT cap FROM customer_write.capacity(uid,svc) c;
 IF resource IS NULL THEN
  INSERT INTO customer_write.intake(request_id,owner,code,operation_id) VALUES(rid,uid,svc,k);
  ref:=to_char(ts,'YYYYMMDD')||'-'||to_char(nextval('customer_write.reference_seq'),'FM9999999999999990000');
 END IF;
 IF op IN ('draft','revise') THEN
  info:=jsonb_build_object('opinionType',b->>'opinionType','backgroundContext',b->>'backgroundContext',
   'relevantFacts',b->>'relevantFacts','jurisdiction',jsonb_build_object('country',b->>'country'),
   'priority','standard','deliveryFormat','pdf','confidentialityLevel','standard',
   'includeExecutiveSummary',true,'includeCitations',true,'includeRecommendations',true);
 END IF;
 CASE op
 WHEN 'consult' THEN
  INSERT INTO public."ConsultationRequest"(id,"subscriberId","requestNumber","consultationType",subject,description,"updatedAt")
   VALUES(rid,uid,'CR-'||ref,b->>'consultationType',b->>'subject',b->>'description',ts);
 WHEN 'draft' THEN
  INSERT INTO public."LegalOpinionRequest"(id,"subscriberId","requestNumber",subject,description,"caseDetails","workflowStatus","updatedAt")
   VALUES(rid,uid,'OP-'||ref,b->>'subject',b->>'legalQuestion',info,'draft',ts);
 WHEN 'revise' THEN
  UPDATE public."LegalOpinionRequest" SET subject=b->>'subject',description=b->>'legalQuestion',"caseDetails"=info,"updatedAt"=ts
   WHERE id=rid AND "subscriberId"=uid AND "workflowStatus"='draft';
  UPDATE customer_write.intake SET revision=revision+1 WHERE request_id=rid;
 WHEN 'submit' THEN
  UPDATE public."LegalOpinionRequest" SET "workflowStatus"='submitted',"submittedAt"=ts,"updatedAt"=ts
    WHERE id=rid AND "subscriberId"=uid AND "workflowStatus"='draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'Draft changed'; END IF;
 WHEN 'litigation' THEN
  INSERT INTO public."LitigationCase"(id,"subscriberId","caseNumber","caseType",title,description,"updatedAt")
   VALUES(rid,uid,'LIT-'||ref,b->>'caseType',b->>'title',b->>'description',ts);
 WHEN 'call' THEN
  INSERT INTO public."CallRequest"(id,"subscriberId","requestNumber",purpose,"updatedAt")
   VALUES(rid,uid,'CALL-'||ref,b->>'purpose',ts);
 END CASE;
 IF op IN ('consult','submit','litigation') THEN
   PERFORM customer_write.consume(rid,k,svc,1,cap);
 END IF;
 INSERT INTO public."RequestStatusHistory"(id,"consultationId","legalOpinionId","litigationCaseId","callRequestId","fromStatus","toStatus","changedBy")
 VALUES(gen_random_uuid(),CASE WHEN svc='CONSULTATION' THEN rid END,CASE WHEN svc='LEGAL_OPINION' THEN rid END,
  CASE WHEN svc='LITIGATION' THEN rid END,CASE WHEN svc='CALL_REQUEST' THEN rid END,
  CASE WHEN op IN ('revise','submit') THEN 'draft' END,
  CASE WHEN op IN ('draft','revise') THEN 'draft' WHEN op='submit' THEN 'submitted' ELSE 'pending' END,uid);
 IF op NOT IN ('draft','revise') THEN
   INSERT INTO customer_write.outbox(operation_id,request_id,topic) VALUES(k,rid,'route'),(k,rid,'notify');
 END IF;
 RETURN rid;
END $$;

-- Provider-side scheduling is a database lifecycle hook. The customer has no schedule or duration input.
CREATE FUNCTION customer_write.meter() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp SET timezone='UTC' AS $$
DECLARE held customer_write.held%ROWTYPE; cap record; k uuid; minutes int; uid text:=OLD."subscriberId";
BEGIN
 SELECT operation_id INTO k FROM customer_write.intake WHERE request_id=OLD.id AND code='CALL_REQUEST' AND owner=uid;
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF NEW."subscriberId"<>uid OR NEW.id<>OLD.id THEN RAISE EXCEPTION 'Call owner changed'; END IF;
 IF OLD.status='completed' THEN
  IF (NEW.status,NEW."actualDuration",NEW."callStartedAt",NEW."callEndedAt") IS DISTINCT FROM
     (OLD.status,OLD."actualDuration",OLD."callStartedAt",OLD."callEndedAt") THEN RAISE EXCEPTION 'Call already metered'; END IF;
  RETURN NEW;
 END IF;
 PERFORM customer_write.lock_coverage(uid,'CALL_REQUEST');
 SELECT * INTO held FROM customer_write.held WHERE request_id=NEW.id FOR UPDATE;
 IF NEW.status IN ('cancelled','no_show') OR NEW."deletedAt" IS NOT NULL THEN
  IF OLD."callStartedAt" IS NOT NULL THEN RAISE EXCEPTION 'Started call requires settlement'; END IF;
  IF held.units IS NOT NULL THEN
    INSERT INTO customer_write.usage_event(request_id,operation_id,window_id,service_id,kind,units)
    SELECT NEW.id,k,held.window_id,"serviceId",'release',held.units FROM public."MembershipQuotaWindow" WHERE id=held.window_id;
    DELETE FROM customer_write.held WHERE request_id=NEW.id;
  END IF;
  RETURN NEW;
 END IF;
 IF NEW.status NOT IN ('scheduled','rescheduled','in_progress','completed') THEN
   IF held.units IS NOT NULL THEN RAISE EXCEPTION 'Reservation requires explicit release'; END IF;
   RETURN NEW;
 END IF;
 SELECT * INTO cap FROM customer_write.capacity(uid,'CALL_REQUEST');
 IF NOT FOUND OR held.window_id<>cap.wid THEN RAISE EXCEPTION 'Call coverage changed'; END IF;
 IF NEW.status IN ('scheduled','rescheduled') THEN
   IF OLD."callStartedAt" IS NOT NULL OR NEW."scheduledAt" IS NULL OR NEW."scheduledAt"<cap.starts OR
      NEW."scheduledDuration" IS NULL OR NEW."scheduledDuration" NOT BETWEEN 1 AND 120
      OR NEW."scheduledAt"+NEW."scheduledDuration"*interval '1 minute'>cap.ends
      OR NEW."scheduledDuration">cap.remaining+coalesce(held.units,0) THEN RAISE EXCEPTION 'Unavailable call minutes'; END IF;
   IF held.units IS NOT DISTINCT FROM NEW."scheduledDuration" THEN RETURN NEW; END IF;
   IF held.units IS NOT NULL THEN
     INSERT INTO customer_write.usage_event(request_id,operation_id,window_id,service_id,kind,units)
      VALUES(NEW.id,k,cap.wid,cap.service,'release',held.units);
   END IF;
   INSERT INTO customer_write.held VALUES(NEW.id,cap.wid,NEW."scheduledDuration")
    ON CONFLICT(request_id) DO UPDATE SET units=excluded.units;
   INSERT INTO customer_write.usage_event(request_id,operation_id,window_id,service_id,kind,units)
    VALUES(NEW.id,k,cap.wid,cap.service,'reserve',NEW."scheduledDuration");
 ELSIF NEW.status='in_progress' THEN
   IF OLD.status NOT IN ('scheduled','rescheduled','in_progress') OR held.units IS NULL OR NEW."callStartedAt" IS NULL
      OR NEW."callStartedAt"<cap.starts OR NEW."callStartedAt">clock_timestamp()
      OR (OLD."callStartedAt" IS NOT NULL AND NEW."callStartedAt" IS DISTINCT FROM OLD."callStartedAt") THEN RAISE EXCEPTION 'Unreserved call'; END IF;
 ELSE
   IF OLD.status<>'in_progress' OR held.units IS NULL OR OLD."callStartedAt" IS NULL OR NEW."callStartedAt" IS DISTINCT FROM OLD."callStartedAt"
     OR NEW."callEndedAt" IS NULL OR NEW."callEndedAt"<=OLD."callStartedAt" OR NEW."callEndedAt">clock_timestamp()
   THEN RAISE EXCEPTION 'Invalid server call timing'; END IF;
   minutes:=ceil(extract(epoch FROM NEW."callEndedAt"-OLD."callStartedAt")/60)::int;
   IF minutes>held.units THEN RAISE EXCEPTION 'Call overrun requires reconciliation'; END IF;
   DELETE FROM customer_write.held WHERE request_id=NEW.id;
   IF minutes<held.units THEN
     INSERT INTO customer_write.usage_event(request_id,operation_id,window_id,service_id,kind,units)
     VALUES(NEW.id,k,cap.wid,cap.service,'release',held.units-minutes);
   END IF;
   NEW."actualDuration":=minutes;
   SELECT * INTO STRICT cap FROM customer_write.capacity(uid,'CALL_REQUEST');
   PERFORM customer_write.consume(NEW.id,k,'CALL_REQUEST',minutes,to_jsonb(cap));
   INSERT INTO customer_write.outbox(operation_id,request_id,topic) VALUES(k,NEW.id,'call_completed');
 END IF;
 RETURN NEW;
END $$;

CREATE FUNCTION customer_write.enforce_intake() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF current_user<>'customer_writer' THEN RAISE EXCEPTION 'Customer intake required'; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION customer_write.submissions_ready() RETURNS boolean LANGUAGE sql SET search_path=pg_catalog,pg_temp AS $$
 SELECT customer_write.ready()
 AND NOT EXISTS (SELECT FROM unnest(ARRAY['intake','usage_event','held','outbox','policy']) t
   WHERE has_any_column_privilege(current_user,'customer_write.'||t,'SELECT,INSERT,UPDATE')
     OR has_table_privilege(current_user,'customer_write.'||t,'DELETE,TRUNCATE'))
 AND NOT EXISTS (SELECT FROM unnest(ARRAY['MembershipQuotaWindow','ConsultationRequest','LegalOpinionRequest','LitigationCase','CallRequest','ServiceUsage','RequestStatusHistory']) t
   WHERE has_any_column_privilege(current_user,format('public.%I',t),'INSERT,UPDATE')
     OR has_table_privilege(current_user,format('public.%I',t),'DELETE,TRUNCATE'))
 AND NOT has_function_privilege(current_user,'customer_write.legal_save(text,uuid,text,text,jsonb)','EXECUTE')
 AND (SELECT count(*)=6 FROM pg_trigger WHERE tgname IN ('require_intake','meter_call','protect_draft') AND tgenabled='O');
$$;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA customer_write FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_write.eligibility(text,text,text),customer_write.quota_snapshot(text,text,text),
 customer_write.opinions(text,text,text,text,int),customer_write.submissions_ready() TO session_runtime;
RESET ROLE;
ALTER TABLE customer_write.usage_event ADD FOREIGN KEY(window_id) REFERENCES "MembershipQuotaWindow",
 ADD FOREIGN KEY(service_id) REFERENCES "Service";
ALTER TABLE customer_write.held ADD FOREIGN KEY(window_id) REFERENCES "MembershipQuotaWindow";
CREATE UNIQUE INDEX one_consultation ON "ServiceUsage"("consultationId") WHERE "consultationId" IS NOT NULL;
CREATE UNIQUE INDEX one_opinion ON "ServiceUsage"("legalOpinionId") WHERE "legalOpinionId" IS NOT NULL;
CREATE UNIQUE INDEX one_case ON "ServiceUsage"("litigationCaseId") WHERE "litigationCaseId" IS NOT NULL;
CREATE UNIQUE INDEX one_call ON "ServiceUsage"("callRequestId") WHERE "callRequestId" IS NOT NULL;
CREATE TRIGGER require_intake BEFORE INSERT ON "ConsultationRequest" FOR EACH ROW EXECUTE FUNCTION customer_write.enforce_intake();
CREATE TRIGGER require_intake BEFORE INSERT ON "LegalOpinionRequest" FOR EACH ROW EXECUTE FUNCTION customer_write.enforce_intake();
CREATE TRIGGER protect_draft BEFORE UPDATE ON "LegalOpinionRequest" FOR EACH ROW WHEN (OLD."workflowStatus"='draft' OR NEW."workflowStatus"='draft') EXECUTE FUNCTION customer_write.enforce_intake();
CREATE TRIGGER require_intake BEFORE INSERT ON "LitigationCase" FOR EACH ROW EXECUTE FUNCTION customer_write.enforce_intake();
CREATE TRIGGER require_intake BEFORE INSERT ON "CallRequest" FOR EACH ROW EXECUTE FUNCTION customer_write.enforce_intake();
CREATE TRIGGER meter_call BEFORE UPDATE ON "CallRequest" FOR EACH ROW EXECUTE FUNCTION customer_write.meter();
\endif
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF customer_write.submissions_ready() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Invalid submission privileges'; END IF;
END $$;
RESET ROLE;
COMMIT;
