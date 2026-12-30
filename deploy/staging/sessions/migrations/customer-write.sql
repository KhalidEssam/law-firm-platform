-- Disposable local workspace only. The runtime can call the gated functions, never write the tables.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR customer_private.records_ready() IS DISTINCT FROM true
 THEN RAISE EXCEPTION 'Requires isolated customer workspace'; END IF;
END $$;
RESET ROLE;
SELECT to_regnamespace('customer_write') IS NULL AS install_mutations \gset
\if :install_mutations
CREATE ROLE customer_writer NOLOGIN NOINHERIT;
CREATE SCHEMA customer_write AUTHORIZATION customer_writer;
REVOKE ALL ON SCHEMA customer_write FROM PUBLIC;
GRANT USAGE ON SCHEMA customer_write TO session_runtime;
GRANT USAGE ON SCHEMA public,customer_private,session_guard TO customer_writer;
GRANT EXECUTE ON FUNCTION customer_private.self_read(text,text,text,text),session_guard.lock_owner(text,text) TO customer_writer;
GRANT SELECT(id,"identityId",permissions,"securityVersion","identityVersion","mfaAt","absoluteExpiresAt","idleExpiresAt")
 ON "ApplicationSession" TO customer_writer;
GRANT SELECT(key,version) ON "SessionEpoch" TO customer_writer;
GRANT SELECT(id,"linkedAt") ON "UserIdentity" TO customer_writer;
GRANT SELECT(id,"updatedAt"),UPDATE("fullName",city,profession,"updatedAt") ON "User" TO customer_writer;
GRANT SELECT(id,name,"deletedAt") ON "Permission","Role" TO customer_writer;
GRANT SELECT("roleId","permissionId","deletedAt") ON "RolePermission" TO customer_writer;
GRANT SELECT("roleId","userId","deletedAt") ON "UserRole" TO customer_writer;
GRANT SELECT(id,"userId","isRead"), UPDATE("isRead","readAt") ON "Notification" TO customer_writer;
GRANT SELECT(id,"subscriberId",status,version,subject,description,"assignedTo",priority,"deletedAt"),
 INSERT(id,"ticketNumber","subscriberId",subject,description,category,"updatedAt"),
 UPDATE(subject,description,version,status,"resolvedAt","updatedAt") ON "SupportTicket" TO customer_writer;
GRANT INSERT(id,"ticketId","actorId",action,version,"previousStatus",status,"previousAgentId","assignedTo",
 "previousPriority",priority,"previousSubject","previousDescription") ON "SupportTicketHistory" TO customer_writer;
GRANT INSERT(id,"userId",action,"entityId",details) ON "AuditLog" TO customer_writer;
SET LOCAL ROLE customer_writer;
CREATE TABLE customer_write.control (singleton boolean PRIMARY KEY CHECK(singleton),enabled boolean NOT NULL);
INSERT INTO customer_write.control VALUES(true,true);
CREATE TABLE customer_write.operation (
 key uuid PRIMARY KEY, owner text NOT NULL, action text NOT NULL, target text, fingerprint text NOT NULL,
 state text NOT NULL CHECK(state IN ('pending','checking','approved','cancelled','done')),
 result text, created timestamptz NOT NULL DEFAULT clock_timestamp(), expires timestamptz NOT NULL
);
CREATE INDEX operation_expiry ON customer_write.operation(expires);
-- Only encrypted temporary drafts live here. The permanent replay marker has no draft or tokens.
CREATE TABLE customer_write.challenge (
 key uuid PRIMARY KEY REFERENCES customer_write.operation ON DELETE CASCADE,
 sid text NOT NULL, binding text, exchange text, sealed text NOT NULL
);
CREATE TABLE customer_write.bucket (owner text,action text,started timestamptz,hits int,PRIMARY KEY(owner,action));
CREATE FUNCTION customer_write.enabled() RETURNS boolean LANGUAGE sql SECURITY DEFINER
SET search_path=pg_catalog,pg_temp AS $$ SELECT enabled FROM customer_write.control $$;

CREATE FUNCTION customer_write.profile(sid text,uid text,proof text)
RETURNS TABLE("fullName" text,city text,profession text,"emailVerified" boolean,"mobileVerified" boolean,version text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT p."fullName",p.city,p.profession,p."emailVerified",p."mobileVerified",
        (extract(epoch FROM u."updatedAt")*1000)::bigint::text
 FROM customer_private.self_read(sid,uid,proof,'profile') p JOIN public."User" u ON u.id=uid;
$$;

CREATE FUNCTION customer_write.run(sid text,uid text,proof text,phase text,k uuid,op text,resource text,b jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE
 o customer_write.operation%ROWTYPE; c customer_write.challenge%ROWTYPE;
 iid text; delegated text[]; needs_mfa boolean; count_hits int; resource_id text;
 legal boolean; rejected int; ver text; current_status public."TicketStatus"; before_row record; after_row record;
 now_utc timestamp; has_op boolean; needed text; result_id text;
 denied constant jsonb:='{"error":403}'; missing constant jsonb:='{"error":404}';
 conflict constant jsonb:='{"error":409}'; invalid constant jsonb:='{"error":400}';
BEGIN
 IF phase IS NULL OR phase NOT IN ('begin','claim','approve','cancel','status','commit') OR k IS NULL THEN RETURN invalid; END IF;
 IF (SELECT enabled FROM customer_write.control FOR SHARE) IS DISTINCT FROM true THEN RETURN denied; END IF;
 SELECT "identityId" INTO iid FROM public."ApplicationSession" WHERE id=sid;
 IF iid IS NULL THEN RETURN denied; END IF;
 PERFORM session_guard.lock_owner(uid,iid);
 PERFORM pg_advisory_xact_lock(hashtextextended(k::text,807));
 now_utc:=clock_timestamp() AT TIME ZONE 'UTC';
 SELECT s.permissions, (i."linkedAt" IS NOT NULL OR s."mfaAt" IS NOT NULL)
 INTO delegated,needs_mfa
 FROM public."ApplicationSession" s JOIN public."UserIdentity" i ON i.id=s."identityId"
 WHERE s.id=sid AND i.id=iid AND least(s."idleExpiresAt",s."absoluteExpiresAt")>now_utc
 AND s."securityVersion"=coalesce((SELECT version FROM public."SessionEpoch" WHERE key='account:'||uid),0)
 AND s."identityVersion"=coalesce((SELECT version FROM public."SessionEpoch" WHERE key='identity:'||iid),0)
 AND EXISTS(SELECT FROM customer_private.self_read(sid,uid,proof,'access'));
 IF NOT FOUND THEN RETURN denied; END IF;
 SELECT * INTO o FROM customer_write.operation WHERE key=k FOR UPDATE;
 has_op:=FOUND;
 IF has_op AND o.owner<>uid THEN RETURN missing; END IF;
 IF phase NOT IN ('begin','commit') THEN
   IF NOT has_op THEN RETURN missing; END IF;
   op:=o.action; resource:=o.target;
 END IF;
 legal:=op IN ('consult','draft','revise','submit','litigation','call');
 IF legal THEN
   IF to_regclass('customer_write.intake') IS NULL THEN RETURN missing; END IF;
   rejected:=customer_write.legal_access(sid,uid,proof,op,resource,o.result);
   IF rejected<>0 THEN
     DELETE FROM customer_write.challenge WHERE key=k AND customer_write.challenge.sid=$1;
     RETURN jsonb_build_object('error',rejected);
   END IF;
 ELSIF op IS NULL OR op NOT IN ('profile','name','read','unread','readAll','create','edit','reopen')
 OR ((op IN ('read','unread','edit','reopen'))<>(resource IS NOT NULL)) THEN RETURN invalid; END IF;
 IF op IN ('create','edit','reopen') THEN
   needed:=CASE WHEN op='create' THEN 'create:support-tickets' ELSE 'update:support-tickets' END;
   IF NOT (delegated @> ARRAY['read:support-tickets',needed] AND
     (SELECT count(DISTINCT g.name)=2 FROM public."UserRole" ur
      JOIN public."Role" r ON r.id=ur."roleId" AND r.name='user' AND r."deletedAt" IS NULL
      JOIN public."RolePermission" rp ON rp."roleId"=r.id AND rp."deletedAt" IS NULL
      JOIN public."Permission" g ON g.id=rp."permissionId" AND g."deletedAt" IS NULL
      WHERE ur."userId"=uid AND ur."deletedAt" IS NULL AND g.name IN ('read:support-tickets',needed))) THEN
     DELETE FROM customer_write.challenge WHERE key=k AND customer_write.challenge.sid=$1;
     IF FOUND THEN UPDATE customer_write.operation SET state='cancelled' WHERE key=k; END IF;
     RETURN denied;
   END IF;
   resource_id:=coalesce(resource,o.result);
   IF resource_id IS NOT NULL THEN
     SELECT id,version,status,priority,"assignedTo",subject,description INTO before_row FROM public."SupportTicket"
      WHERE id=resource_id AND "subscriberId"=uid AND "deletedAt" IS NULL FOR UPDATE;
     IF NOT FOUND THEN RETURN missing; END IF;
   END IF;
 ELSIF op IN ('read','unread') THEN
   PERFORM id FROM public."Notification" WHERE id=resource AND "userId"=uid FOR UPDATE;
   IF NOT FOUND THEN RETURN missing; END IF;
 END IF;
 IF phase IN ('begin','commit') AND
    (coalesce(b->>'fp','') !~ '^[a-f0-9]{64}$' OR (has_op AND
     (o.action<>op OR o.target IS DISTINCT FROM resource OR o.fingerprint<>b->>'fp'))) THEN RETURN conflict; END IF;
 IF o.state='done' THEN
   IF o.expires<=clock_timestamp() OR phase NOT IN ('status','commit') THEN RETURN conflict; END IF;
   RETURN jsonb_build_object('state','done','action',op,'id',o.result);
 END IF;
 -- All processes share one owner/operation limit.
 IF phase<>'status' THEN
   INSERT INTO customer_write.bucket AS t VALUES(uid,op,clock_timestamp(),1)
    ON CONFLICT(owner,action) DO UPDATE SET
     hits=CASE WHEN t.started<clock_timestamp()-interval '1 minute' THEN 1 ELSE least(t.hits+1,31) END,
     started=CASE WHEN t.started<clock_timestamp()-interval '1 minute' THEN clock_timestamp() ELSE t.started END
    RETURNING hits INTO count_hits;
   IF count_hits>30 THEN RETURN '{"error":429}'; END IF;
 END IF;
 IF has_op THEN
   SELECT * INTO c FROM customer_write.challenge WHERE key=k;
   IF FOUND AND c.sid<>sid THEN RETURN denied; END IF;
   IF o.expires<=clock_timestamp() OR NOT FOUND OR phase='cancel' THEN
      DELETE FROM customer_write.challenge WHERE key=k;
      UPDATE customer_write.operation SET state='cancelled' WHERE key=k;
      RETURN jsonb_build_object('state','cancelled','action',op);
   END IF;

 END IF;
 IF phase='status' THEN
   RETURN jsonb_build_object('state',o.state,'action',op,'id',resource,
     'sealed',CASE WHEN o.state='approved' THEN c.sealed END);
 ELSIF phase='claim' THEN
   IF o.state IS DISTINCT FROM 'pending' OR c.binding IS DISTINCT FROM b->>'binding' OR c.binding IS NULL THEN RETURN denied; END IF;
   UPDATE customer_write.challenge SET binding=NULL,exchange=b->>'exchange' WHERE key=k;
   UPDATE customer_write.operation SET state='checking' WHERE key=k;
   RETURN jsonb_build_object('started',o.created,'action',op,'mfa',needs_mfa);
 ELSIF phase='approve' THEN
   IF o.state IS DISTINCT FROM 'checking' OR c.exchange IS NULL OR c.exchange IS DISTINCT FROM b->>'exchange' THEN RETURN denied; END IF;
   UPDATE customer_write.challenge SET exchange=NULL WHERE key=k;
   UPDATE customer_write.operation SET state='approved' WHERE key=k;
   RETURN jsonb_build_object('state','approved','action',op);
 END IF;
 IF legal THEN
   rejected:=customer_write.check_legal(uid,op,resource,b);
   IF rejected<>0 THEN RETURN jsonb_build_object('error',rejected); END IF;
 ELSIF op IN ('profile','name') THEN
   SELECT (extract(epoch FROM "updatedAt")*1000)::bigint::text INTO ver FROM public."User" WHERE id=uid;
   IF b->>'version' IS DISTINCT FROM ver THEN RETURN conflict; END IF;
 ELSIF op IN ('edit','reopen') THEN
   IF b->>'version' IS DISTINCT FROM before_row.version::text OR
    (op='edit' AND before_row.status<>'open') OR
    (op='reopen' AND before_row.status NOT IN ('resolved','closed')) THEN RETURN conflict; END IF;
 END IF;
 IF phase='begin' THEN
   IF has_op OR op NOT IN ('name','reopen','litigation','submit') THEN RETURN conflict; END IF;
   -- Drop expired encrypted drafts even when the browser never returns.
   DELETE FROM customer_write.challenge c2 USING customer_write.operation o2
     WHERE c2.key=o2.key AND o2.expires<=clock_timestamp();
   INSERT INTO customer_write.operation(key,owner,action,target,fingerprint,state,expires)
    VALUES(k,uid,op,resource,b->>'fp','pending',clock_timestamp()+interval '5 minutes');
   INSERT INTO customer_write.challenge VALUES(k,sid,b->>'binding',NULL,b->>'sealed');
   RETURN jsonb_build_object('state','pending','action',op);
 END IF;
 IF op IN ('name','reopen','litigation','submit') AND o.state IS DISTINCT FROM 'approved' THEN RETURN denied; END IF;
 result_id:=resource;
 CASE
 WHEN legal THEN result_id:=customer_write.legal_save(uid,k,op,resource,b);
 WHEN op IN ('profile','name') THEN
   IF (op='name' AND coalesce(length(btrim(b->>'fullName')),0) NOT BETWEEN 2 AND 120)
   OR (op='profile' AND (NOT (b ?| ARRAY['city','profession']) OR EXISTS(
     SELECT FROM jsonb_each_text(b) x WHERE x.key IN ('city','profession') AND coalesce(length(btrim(x.value)),0) NOT BETWEEN 2 AND 80)))
   THEN RETURN invalid; END IF;
   UPDATE public."User" SET
     city=CASE WHEN op='profile' AND b?'city' THEN b->>'city' ELSE city END,
     profession=CASE WHEN op='profile' AND b?'profession' THEN b->>'profession' ELSE profession END,
     "fullName"=CASE WHEN op='name' THEN b->>'fullName' ELSE "fullName" END,
     "updatedAt"=greatest("updatedAt"+interval '1 millisecond',now_utc) WHERE id=uid;
 WHEN op IN ('read','unread','readAll') THEN
   UPDATE public."Notification" SET "isRead"=(op<>'unread'),
    "readAt"=CASE WHEN op<>'unread' THEN now_utc END
    WHERE "userId"=uid AND (op='readAll' OR id=resource) AND "isRead"<>(op<>'unread');
 ELSE
   IF op<>'reopen' AND (coalesce(length(btrim(b->>'subject')),0) NOT BETWEEN 5 AND 200
     OR coalesce(length(btrim(b->>'description')),0) NOT BETWEEN 20 AND 10000) THEN RETURN invalid; END IF;
   IF op='create' THEN
     result_id:=gen_random_uuid()::text;
     INSERT INTO public."SupportTicket"(id,"ticketNumber","subscriberId",subject,description,category,"updatedAt")
      VALUES(result_id,'TKT-'||upper(substr(replace(result_id,'-',''),1,12))||'-'||upper(right(result_id,4)),uid,
      b->>'subject',b->>'description',(b->>'category')::public."TicketCategory",now_utc)
      RETURNING version,status,priority,"assignedTo" INTO after_row;
     INSERT INTO public."SupportTicketHistory"(id,"ticketId","actorId",action,version,status,priority)
      VALUES(gen_random_uuid(),result_id,uid,op,after_row.version,after_row.status,after_row.priority);
   ELSE
     UPDATE public."SupportTicket" SET
       subject=CASE WHEN op='edit' THEN b->>'subject' ELSE subject END,
       description=CASE WHEN op='edit' THEN b->>'description' ELSE description END,
       status='open',"resolvedAt"=NULL,"updatedAt"=now_utc,version=version+1
       WHERE id=resource AND "subscriberId"=uid AND version=before_row.version AND "deletedAt" IS NULL
       RETURNING version,status,priority,"assignedTo" INTO after_row;
     IF NOT FOUND THEN RETURN conflict; END IF;
     INSERT INTO public."SupportTicketHistory"(id,"ticketId","actorId",action,version,"previousStatus",status,
       "previousAgentId","assignedTo","previousPriority",priority,"previousSubject","previousDescription")
     VALUES(gen_random_uuid(),resource,uid,op,after_row.version,before_row.status,after_row.status,
       before_row."assignedTo",after_row."assignedTo",before_row.priority,after_row.priority,
       CASE WHEN op='edit' THEN before_row.subject END,CASE WHEN op='edit' THEN before_row.description END);
   END IF;
   ver:=after_row.version::text; current_status:=after_row.status;
 END CASE;
 INSERT INTO public."AuditLog"(id,"userId",action,"entityId",details)
 VALUES(gen_random_uuid(),uid,CASE WHEN current_status IS NULL THEN 'customer.' ELSE 'support_ticket.' END||op,result_id,
  jsonb_strip_nulls(jsonb_build_object('version',ver::bigint,'status',current_status)));
 DELETE FROM customer_write.challenge WHERE key=k;
 INSERT INTO customer_write.operation(key,owner,action,target,fingerprint,state,result,expires)
  VALUES(k,uid,op,resource,b->>'fp','done',result_id,clock_timestamp()+interval '24 hours')
 ON CONFLICT(key) DO UPDATE SET state='done',result=excluded.result,expires=excluded.expires;
 RETURN jsonb_build_object('state','done','action',op,'id',result_id);
END $$;
CREATE FUNCTION customer_write.cleanup() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 DELETE FROM customer_write.challenge c USING customer_write.operation o WHERE c.key=o.key AND o.expires<=clock_timestamp();
 DELETE FROM customer_write.bucket WHERE started<clock_timestamp()-interval '1 hour';
 UPDATE customer_write.operation SET state='cancelled' WHERE state NOT IN ('done','cancelled') AND expires<=clock_timestamp();
$$;
CREATE FUNCTION customer_write.ready() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT session_guard.ready() AND customer_private.records_ready()
 AND NOT pg_has_role(current_user,'customer_writer','MEMBER')
 AND NOT has_any_column_privilege('customer_write.operation','SELECT,INSERT,UPDATE')
 AND NOT has_any_column_privilege('customer_write.challenge','SELECT,INSERT,UPDATE')
 AND NOT has_schema_privilege('customer_write','CREATE')
 AND NOT has_table_privilege('customer_write.operation','SELECT,INSERT,UPDATE,DELETE')
 AND NOT has_table_privilege('customer_write.challenge','SELECT,INSERT,UPDATE,DELETE')
 AND NOT has_schema_privilege('preview','customer_write','USAGE')
 AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname='customer_writer' AND (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
 AND NOT has_column_privilege('customer_writer','public."User"','email','UPDATE')
 AND NOT has_column_privilege('customer_writer','public."SupportTicket"','assignedTo','UPDATE')
 AND NOT has_table_privilege('customer_writer','public."Notification"','DELETE');
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA customer_write FROM PUBLIC;
GRANT EXECUTE ON FUNCTION customer_write.enabled(),customer_write.ready(),customer_write.profile(text,text,text),
 customer_write.run(text,text,text,text,uuid,text,text,jsonb) TO session_runtime;
GRANT USAGE ON SCHEMA customer_write TO enrollment_operator;
GRANT EXECUTE ON FUNCTION customer_write.cleanup() TO enrollment_operator;
RESET ROLE;
GRANT SELECT(city,profession,"fullName") ON "User" TO customer_writer;
\endif
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF customer_write.ready() IS DISTINCT FROM true THEN RAISE EXCEPTION 'Invalid mutation privileges'; END IF;
END $$;
COMMIT;
