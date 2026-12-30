-- All privileged entry points have a fixed search path and explicit EXECUTE grants.
SET LOCAL ROLE enrollment_owner;
INSERT INTO enrollment.version VALUES(2);
CREATE TABLE enrollment.reviewer (
 uid text PRIMARY KEY REFERENCES "User"(id), enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE enrollment.decision (
 subject text PRIMARY KEY REFERENCES enrollment.flow(subject),
 reviewer_id text NOT NULL, account_id text NOT NULL, approved boolean NOT NULL,
 reason text NOT NULL, decided timestamptz NOT NULL DEFAULT clock_timestamp(),
 CHECK(reviewer_id<>account_id)
);
CREATE TABLE enrollment.grant_request (
 subject text PRIMARY KEY REFERENCES enrollment.decision(subject), failures int NOT NULL DEFAULT 0,
 completed timestamptz
);
CREATE TABLE enrollment.event (
 kind text NOT NULL, occurred timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX event_age ON enrollment.event(occurred);
CREATE FUNCTION enrollment.immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Review history is append-only'; END $$;
CREATE TRIGGER immutable_decision BEFORE UPDATE OR DELETE OR TRUNCATE ON enrollment.decision
 FOR EACH STATEMENT EXECUTE FUNCTION enrollment.immutable();

-- Only a separate reviewer connection can call the queue or decision functions.
-- It must also prove possession of a fresh active MFA session of an enrolled administrator.
CREATE FUNCTION enrollment.actor(proof text) RETURNS text
LANGUAGE sql AS $$
 SELECT s."userId" FROM "SessionCredential" c JOIN "ApplicationSession" s ON s.id=c."sessionId"
 JOIN enrollment.reviewer a ON a.uid=s."userId" AND a.enabled
 JOIN "User" u ON u.id=a.uid AND u."profileStatus"='active' AND u."deletedAt" IS NULL
 JOIN "UserIdentity" i ON i.id=s."identityId" AND i."userId"=u.id AND i."deletedAt" IS NULL
 JOIN "UserRole" ur ON ur."userId"=u.id AND ur."deletedAt" IS NULL
 JOIN "Role" r ON r.id=ur."roleId" AND r.name='admin' AND r."deletedAt" IS NULL
 WHERE c.digest=proof AND c."consumedAt" IS NULL AND s."revokedAt" IS NULL
 AND s.issuer='https://target-firm-staging.eu.auth0.com/' AND i.issuer=s.issuer
 AND i."providerUserId"=s.subject AND i."reviewState"='current' AND i."isPrimary"
 AND 'admin'=ANY(s.roles) AND s."idleExpiresAt">clock_timestamp() AND s."absoluteExpiresAt">clock_timestamp()
 AND s."mfaAt" BETWEEN greatest(s."authenticatedAt",clock_timestamp()-interval '5 minutes') AND clock_timestamp()
 AND NOT (SELECT stopped FROM enrollment.control)
 FOR UPDATE OF s,a
$$;
CREATE FUNCTION enrollment.review_queue(proof text)
RETURNS TABLE(subject text,full_name text,city text,profession text,language text,ending text,submitted timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE who text:=enrollment.actor(proof);
BEGIN
 IF who IS NULL THEN RAISE EXCEPTION 'Review unavailable' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT f.subject,u."fullName",u.city,u.profession,f.language,right(f.mobile,4),f.submitted
 FROM enrollment.flow f JOIN "User" u ON u.id=f.uid
 WHERE f.phase='pending_approval' AND f.reviewed IS NULL AND f.uid<>who
 AND NOT EXISTS(SELECT FROM "User" WHERE id=who AND lower(email)=f.email)
 AND enrollment.eligible(f) AND enrollment.complete(f) ORDER BY f.submitted LIMIT 50;
END $$;
CREATE FUNCTION enrollment.review(sub text, approve boolean, reason_code text, proof text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f enrollment.flow; who text;
BEGIN
 SELECT * INTO f FROM enrollment.flow WHERE subject=sub FOR UPDATE;
 IF NOT FOUND OR f.phase<>'pending_approval' OR f.submitted IS NULL OR approve IS NULL OR f.reviewed IS NOT NULL
 OR reason_code IS NULL OR (approve AND reason_code<>'verified')
 OR (NOT approve AND reason_code NOT IN ('identity_mismatch','incomplete','policy')) THEN RETURN false; END IF;
 PERFORM session_guard.lock_owner(f.uid,f.iid);
 who:=enrollment.actor(proof);
 IF who IS NULL OR who=f.uid OR EXISTS(SELECT FROM "User" WHERE id=who AND lower(email)=f.email)
    OR NOT enrollment.eligible(f) OR NOT enrollment.complete(f) THEN RETURN false; END IF;
 INSERT INTO enrollment.decision(subject,reviewer_id,account_id,approved,reason) VALUES(sub,who,f.uid,approve,reason_code);
 UPDATE enrollment.flow SET reviewed=clock_timestamp(),cred=NULL,proof=NULL,
   phase=CASE WHEN approve THEN 'pending_approval' ELSE 'blocked' END WHERE subject=sub;
 IF approve THEN
   INSERT INTO enrollment.grant_request(subject) VALUES(sub);
 ELSE
   UPDATE "User" SET "profileStatus"='deactivated',"updatedAt"=clock_timestamp() WHERE id=f.uid;
 END IF;
 PERFORM enrollment.audit(f.uid,CASE WHEN approve THEN 'approve' ELSE 'reject' END);
 RETURN true;
END $$;

-- A distinct reconciler reports read-back of the provider's grants. No role writes in this runtime.
CREATE VIEW enrollment.outstanding AS
 SELECT subject,failures FROM enrollment.grant_request WHERE completed IS NULL;
CREATE FUNCTION enrollment.confirm_grants(sub text, iss text, observed text[]) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f enrollment.flow;
BEGIN
 SELECT * INTO f FROM enrollment.flow WHERE subject=sub FOR UPDATE;
 IF NOT FOUND OR f.phase<>'pending_approval' OR f.reviewed IS NULL OR f.issuer IS DISTINCT FROM iss
 OR (SELECT stopped FROM enrollment.control)
 OR NOT EXISTS(SELECT FROM enrollment.grant_request g JOIN enrollment.decision d USING(subject)
   WHERE g.subject=sub AND g.completed IS NULL AND d.approved AND d.account_id=f.uid) THEN RETURN false; END IF;
 PERFORM session_guard.lock_owner(f.uid,f.iid);
 IF observed IS DISTINCT FROM ARRAY['user'] OR NOT enrollment.eligible(f) OR NOT enrollment.complete(f) THEN
   UPDATE enrollment.grant_request SET failures=failures+1 WHERE subject=sub;
   PERFORM enrollment.audit(f.uid,'grant_mismatch');
   INSERT INTO enrollment.event(kind) VALUES('grant_mismatch');
   RETURN false;
 END IF;
 UPDATE "User" SET "profileStatus"='active',"updatedAt"=clock_timestamp() WHERE id=f.uid AND "profileStatus"='pending';
 IF NOT FOUND THEN RETURN false; END IF;
 UPDATE enrollment.flow SET phase='active' WHERE subject=sub;
 UPDATE enrollment.grant_request SET completed=clock_timestamp() WHERE subject=sub;
 PERFORM enrollment.audit(f.uid,'reconciled');
 RETURN true;
END $$;

-- Shared per-minute limit in addition to the process limiter and OTP buckets.
CREATE FUNCTION enrollment.traffic(op text,client text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE total int; cap int:=CASE op WHEN 'start' THEN 35 WHEN 'callback' THEN 45 ELSE 90 END;
BEGIN
 IF op IS NULL OR op !~ '^[A-Za-z:]{1,64}$' OR client IS NULL OR client !~ '^[a-f0-9]{64}$'
    OR (SELECT stopped FROM enrollment.control) THEN RETURN false; END IF;
 INSERT INTO enrollment.bucket AS b VALUES('request:'||op||':'||client,clock_timestamp(),1)
 ON CONFLICT(key) DO UPDATE SET
 hits=CASE WHEN b.since < now()-interval '1 minute' THEN 1 ELSE least(b.hits+1,cap+2) END,
 since=CASE WHEN b.since < now()-interval '1 minute' THEN now() ELSE b.since END
 RETURNING hits INTO total;
 IF total=cap+1 THEN INSERT INTO enrollment.event(kind) VALUES('limited'); END IF;
 RETURN total<=cap;
END $$;

CREATE FUNCTION enrollment.failed_delivery(token text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 UPDATE enrollment.flow SET cred=NULL,proof=NULL WHERE cred=token AND phase='mobile_verification_required';
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO enrollment.event(kind) VALUES('delivery_failure');
 RETURN true;
END $$;

CREATE FUNCTION enrollment.cleanup() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 DELETE FROM "LoginTransaction" WHERE "expiresAt"<=clock_timestamp() AT TIME ZONE 'UTC';
 -- Keep replay markers for the lifetime of a session, even after credential rotation.
 DELETE FROM "SessionCredential" c USING "ApplicationSession" s WHERE s.id=c."sessionId"
   AND (s."revokedAt" IS NOT NULL OR s."absoluteExpiresAt"<=clock_timestamp() AT TIME ZONE 'UTC'
        OR s."idleExpiresAt"<=clock_timestamp() AT TIME ZONE 'UTC');
 UPDATE enrollment.flow SET proof=NULL WHERE proof IS NOT NULL AND sent<=now()-interval '5 minutes';
 UPDATE enrollment.flow SET cred=NULL,proof=NULL WHERE cred IS NOT NULL AND deadline<=now();
 DELETE FROM enrollment.flow WHERE uid IS NULL AND deadline<now()-interval '24 hours';
 -- Preserve registered accounts, consent and review history. Remove stale unverified numbers.
 UPDATE enrollment.flow SET mobile=NULL,proof=NULL WHERE phase='mobile_verification_required'
    AND deadline<now()-interval '24 hours' AND mobile IS NOT NULL;
 DELETE FROM enrollment.bucket WHERE since<now()-interval '10 minutes';
 DELETE FROM enrollment.event WHERE occurred<now()-interval '30 days';
END $$;

CREATE FUNCTION enrollment.emergency_stop() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 UPDATE enrollment.control SET stopped=true;
 UPDATE enrollment.flow SET cred=NULL,proof=NULL;
 DELETE FROM "LoginTransaction";
 WITH ended AS (UPDATE "ApplicationSession" SET "revokedAt"=clock_timestamp() AT TIME ZONE 'UTC',
   "revocationReason"='emergency' WHERE "revokedAt" IS NULL RETURNING id)
 INSERT INTO "SessionEvent"("sessionId",kind) SELECT id,'emergency' FROM ended;
 INSERT INTO enrollment.event(kind) VALUES('emergency');
END $$;

CREATE VIEW enrollment.health AS
 SELECT stopped,
 (SELECT count(*) FROM enrollment.outstanding) AS awaiting_grants,
 (SELECT count(*) FROM enrollment.event WHERE kind='grant_mismatch' AND occurred>now()-interval '1 hour') AS mismatches,
 (SELECT count(*) FROM enrollment.event WHERE kind='limited' AND occurred>now()-interval '1 hour') AS throttled,
 (SELECT count(*) FROM enrollment.event WHERE kind='delivery_failure' AND occurred>now()-interval '1 hour') AS delivery_errors,
 (SELECT count(*) FROM enrollment.flow WHERE deadline<=now() AND cred IS NOT NULL) AS expired
 FROM enrollment.control;
CREATE FUNCTION enrollment.ready() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT current_user='session_runtime'
 AND NOT has_schema_privilege('enrollment','CREATE')
 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=current_user::regrole)
 AND NOT EXISTS(SELECT FROM pg_class WHERE relnamespace='enrollment'::regnamespace AND relkind IN ('r','v')
   AND (has_any_column_privilege(oid,'SELECT,INSERT,UPDATE,REFERENCES') OR has_table_privilege(oid,'DELETE,TRUNCATE,TRIGGER')))
 AND (SELECT array_agg(proname::text ORDER BY proname) FROM pg_proc
      WHERE pronamespace='enrollment'::regnamespace AND has_function_privilege(oid,'EXECUTE'))
   = ARRAY['act','begin_flow','failed_delivery','ready','traffic'];
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA enrollment FROM PUBLIC;
GRANT USAGE ON SCHEMA enrollment TO session_runtime,enrollment_reviewer,enrollment_reconciler,enrollment_operator;
GRANT EXECUTE ON FUNCTION enrollment.ready(),enrollment.act(text,text,text,text,text,jsonb),
 enrollment.failed_delivery(text),enrollment.traffic(text,text),
 enrollment.begin_flow(text,text,text,text,text,timestamptz,timestamptz) TO session_runtime;
GRANT EXECUTE ON FUNCTION enrollment.review_queue(text),enrollment.review(text,boolean,text,text) TO enrollment_reviewer;
GRANT SELECT ON enrollment.outstanding TO enrollment_reconciler;
GRANT EXECUTE ON FUNCTION enrollment.confirm_grants(text,text,text[]) TO enrollment_reconciler;
GRANT SELECT ON enrollment.health TO enrollment_operator;
GRANT EXECUTE ON FUNCTION enrollment.cleanup(),enrollment.emergency_stop() TO enrollment_operator;
RESET ROLE;
