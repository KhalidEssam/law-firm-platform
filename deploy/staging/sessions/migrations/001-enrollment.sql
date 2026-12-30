CREATE ROLE enrollment_owner NOLOGIN NOINHERIT;
CREATE ROLE enrollment_reviewer NOLOGIN NOINHERIT;
CREATE ROLE enrollment_reconciler NOLOGIN NOINHERIT;
CREATE ROLE enrollment_operator NOLOGIN NOINHERIT;
CREATE SCHEMA enrollment AUTHORIZATION enrollment_owner;
REVOKE ALL ON SCHEMA enrollment FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO enrollment_owner;
GRANT USAGE ON SCHEMA session_guard TO enrollment_owner;
GRANT EXECUTE ON FUNCTION session_guard.lock_owner(text,text) TO enrollment_owner;
GRANT REFERENCES(id) ON "User","UserIdentity" TO enrollment_owner;
GRANT SELECT ON "User","UserIdentity","UserRole","Role","UserPhoneNumber",
 "LegacyIdentityReservation","SessionEpoch" TO enrollment_owner;
GRANT INSERT ON "User","UserIdentity","UserRole","UserPhoneNumber","AuditLog" TO enrollment_owner;
GRANT UPDATE ("profileStatus","fullName",city,profession,"mobileVerified","emailVerified","updatedAt")
 ON "User" TO enrollment_owner;
-- Existing security-change trigger always invalidates sessions on approval/rejection.
GRANT INSERT,UPDATE(version,"changedAt") ON "SessionEpoch" TO enrollment_owner;
GRANT SELECT(id,"userId","identityId","revokedAt"),UPDATE("revokedAt","revocationReason")
 ON "ApplicationSession" TO enrollment_owner;
GRANT INSERT ON "SessionEvent" TO enrollment_owner;

GRANT SELECT (digest,"sessionId","consumedAt"), DELETE ON "SessionCredential" TO enrollment_owner;
GRANT SELECT ("expiresAt"), DELETE ON "LoginTransaction" TO enrollment_owner;
GRANT SELECT (subject,issuer,roles,"mfaAt","authenticatedAt","clientId","idleExpiresAt","absoluteExpiresAt")
 ON "ApplicationSession" TO enrollment_owner;
SET LOCAL ROLE enrollment_owner;
CREATE TABLE enrollment.version (revision int PRIMARY KEY);
INSERT INTO enrollment.version VALUES(1);
CREATE TABLE enrollment.control (singleton boolean PRIMARY KEY CHECK(singleton),stopped boolean NOT NULL DEFAULT false);
INSERT INTO enrollment.control(singleton) VALUES(true);
CREATE TABLE enrollment.flow (
 issuer text NOT NULL CHECK(issuer='https://target-firm-staging.eu.auth0.com/'),
 subject text PRIMARY KEY, email text NOT NULL, client text NOT NULL,
 cred text UNIQUE, deadline timestamptz NOT NULL, started timestamptz NOT NULL,
 uid text UNIQUE REFERENCES "User"(id), iid text UNIQUE REFERENCES "UserIdentity"(id),
 phase text NOT NULL CHECK(phase IN ('registration_required','profile_required',
 'mobile_verification_required','ready_to_submit','pending_approval','active','blocked')),
 language text, terms text, privacy text, accepted timestamptz, submitted timestamptz,
 mobile text, proof text, sent timestamptz, attempts int NOT NULL DEFAULT 0, reviewed timestamptz
);
CREATE TABLE enrollment.bucket (key text PRIMARY KEY, since timestamptz NOT NULL, hits int NOT NULL);
CREATE FUNCTION enrollment.allow_hit(k text,lim int) RETURNS boolean LANGUAGE sql AS $$
 INSERT INTO enrollment.bucket AS b VALUES(k,clock_timestamp(),1)
 ON CONFLICT(key) DO UPDATE SET
 hits=CASE WHEN b.since < now()-interval '10 minutes' THEN 1 ELSE b.hits+1 END,
 since=CASE WHEN b.since < now()-interval '10 minutes' THEN now() ELSE b.since END
 RETURNING hits <= lim;
$$;

-- No email fallback, no resurrection and no adoption of merged or historical identities.
CREATE FUNCTION enrollment.eligible(f enrollment.flow) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT NOT EXISTS(SELECT FROM "LegacyIdentityReservation" WHERE subject=f.subject OR "userId"=f.uid)
 AND NOT EXISTS(SELECT FROM "UserIdentity" WHERE ("providerUserId"=f.subject OR "userId"=f.uid
     OR lower(email)=f.email) AND id IS DISTINCT FROM f.iid)
 AND NOT EXISTS(SELECT FROM "User" WHERE (lower(email)=f.email OR "auth0Id"=f.subject)
     AND id IS DISTINCT FROM f.uid)
 AND (f.uid IS NULL OR (
   EXISTS(SELECT FROM "User" u JOIN "UserIdentity" i ON i."userId"=u.id
     WHERE u.id=f.uid AND i.id=f.iid AND u."profileStatus"='pending' AND u."deletedAt" IS NULL
     AND u."auth0Id" IS NULL AND lower(u.email)=f.email AND (i.email IS NULL OR lower(i.email)=f.email)
     AND i.issuer=f.issuer AND i."providerUserId"=f.subject AND i."isPrimary"
     AND i.provider::text=CASE WHEN f.subject LIKE 'auth0|%' THEN 'auth0' ELSE 'google_oauth2' END
     AND i."deletedAt" IS NULL AND i."reviewState"='current' AND i."linkedAt" IS NULL AND i."restoredAt" IS NULL
     AND u."mobileVerified"=(f.phase IN ('ready_to_submit','pending_approval')))
   AND NOT EXISTS (SELECT FROM "SessionEpoch" WHERE key IN ('account:'||f.uid,'identity:'||f.iid)
     AND "changedAt" >= f.started AT TIME ZONE 'UTC')
   AND (SELECT count(*)=1 AND bool_and(r.name='user' AND r."deletedAt" IS NULL AND ur."deletedAt" IS NULL)
     FROM "UserRole" ur JOIN "Role" r ON r.id=ur."roleId" WHERE ur."userId"=f.uid)
   AND NOT EXISTS (SELECT FROM "UserPhoneNumber" WHERE "userId"=f.uid AND "deletedAt" IS NULL
     AND (phone IS DISTINCT FROM f.mobile OR NOT "isPrimary" OR NOT "isVerified"))
 ));
$$;

CREATE FUNCTION enrollment.begin_flow(iss text, sub text, mail text, app text, token text,
 expires timestamptz, login_start timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f enrollment.flow;
BEGIN
 IF (SELECT stopped FROM enrollment.control) OR iss<>'https://target-firm-staging.eu.auth0.com/' OR sub !~ '^(auth0|google-oauth2)\|[^|[:space:]]+$'
    OR expires<=clock_timestamp() OR login_start<now()-interval '5 minutes'
    OR login_start>clock_timestamp() OR token !~ '^[0-9a-f]{64}$' THEN RETURN false; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(sub, 731));
 SELECT * INTO f FROM enrollment.flow WHERE subject=sub FOR UPDATE;
 IF FOUND THEN
   IF f.reviewed IS NOT NULL OR f.phase IN ('active','blocked') OR f.email<>mail OR f.client<>app OR f.started>=login_start THEN RETURN false; END IF;
 ELSE
   f.issuer:=iss; f.subject:=sub; f.client:=app; f.email:=mail;
   SELECT "userId",id INTO f.uid,f.iid FROM "UserIdentity" WHERE issuer=iss AND "providerUserId"=sub;
   f.phase:=CASE WHEN f.uid IS NULL THEN 'registration_required' ELSE 'profile_required' END;
 END IF;
 f.started:=login_start;
 IF NOT enrollment.eligible(f) THEN RETURN false; END IF;
 INSERT INTO enrollment.flow AS existing (issuer,subject,email,client,cred,deadline,started,uid,iid,phase)
 VALUES(iss,sub,mail,app,token,least(expires,clock_timestamp()+interval '10 minutes'),login_start,f.uid,f.iid,f.phase)
 ON CONFLICT(subject) DO UPDATE SET cred=token,deadline=excluded.deadline,started=login_start,proof=NULL;
 RETURN true;
EXCEPTION WHEN unique_violation THEN RETURN false;
END $$;

CREATE FUNCTION enrollment.audit(account text, event text) RETURNS void LANGUAGE sql AS $$
 INSERT INTO "AuditLog"(id,"userId",action,"entityId",details)
 VALUES(gen_random_uuid()::text,account,'onboarding.'||event,account,jsonb_build_object('actor',session_user));
$$;

CREATE FUNCTION enrollment.complete(f enrollment.flow) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT f.accepted IS NOT NULL AND f.terms='terms-local-v1' AND f.privacy='privacy-local-v1'
 AND EXISTS(SELECT FROM "User" u JOIN "UserPhoneNumber" p ON p."userId"=u.id
   WHERE u.id=f.uid AND u."emailVerified" AND u."mobileVerified" AND u."fullName" IS NOT NULL
   AND p.phone=f.mobile AND p."isPrimary" AND p."isVerified" AND p."deletedAt" IS NULL);
$$;

CREATE FUNCTION enrollment.act(token text, replacement text, app text, fingerprint text, op text, data jsonb)
RETURNS TABLE(state text,"expiresAt" timestamptz,ending text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE f enrollment.flow; baseline int; number text; stamp timestamptz;
BEGIN
 SELECT * INTO f FROM enrollment.flow WHERE cred=token AND client=app FOR UPDATE;
 stamp:=clock_timestamp();
 IF NOT FOUND OR (SELECT stopped FROM enrollment.control) OR f.reviewed IS NOT NULL OR f.deadline<=stamp OR replacement !~ '^[0-9a-f]{64}$' OR replacement=token THEN
   state:='expired'; RETURN NEXT; RETURN;
 END IF;
 "expiresAt":=f.deadline;
 IF op='cancel' THEN
   UPDATE enrollment.flow SET cred=NULL,proof=NULL WHERE subject=f.subject;
   state:='cancelled'; RETURN NEXT; RETURN;
 END IF;
 IF NOT enrollment.eligible(f) OR f.phase IN ('active','blocked') THEN
   UPDATE enrollment.flow SET cred=NULL,proof=NULL WHERE subject=f.subject;
   state:='blocked'; RETURN NEXT; RETURN;
 END IF;
 IF op='current' THEN
   state:=f.phase;
 ELSIF op='register' AND f.phase='registration_required' AND data->'confirm'='true'::jsonb THEN
   SELECT id INTO STRICT baseline FROM "Role" WHERE name='user' AND "deletedAt" IS NULL;
   f.uid:=gen_random_uuid()::text; f.iid:=gen_random_uuid()::text;
   INSERT INTO "User"(id,email,username,"emailVerified","profileStatus","updatedAt")
     VALUES(f.uid,f.email,f.email,true,'pending',stamp);
   INSERT INTO "UserIdentity"(id,"userId",issuer,"providerUserId",provider,email,"isPrimary","updatedAt")
     VALUES(f.iid,f.uid,f.issuer,f.subject,
       (CASE WHEN f.subject LIKE 'auth0|%' THEN 'auth0' ELSE 'google_oauth2' END)::"AuthProvider",f.email,true,stamp);
   INSERT INTO "UserRole"("userId","roleId") VALUES(f.uid,baseline);
   UPDATE enrollment.flow SET uid=f.uid,iid=f.iid WHERE subject=f.subject;
   state:='profile_required';
 ELSIF op='profile' AND f.phase='profile_required' AND data->>'terms'='terms-local-v1'
   AND data->>'privacy'='privacy-local-v1' AND data->>'language' IN ('ar','en')
   AND length(data->>'fullName') BETWEEN 2 AND 120 THEN
   UPDATE "User" SET "fullName"=data->>'fullName',city=data->>'city',profession=data->>'profession',
     "emailVerified"=true,"updatedAt"=stamp WHERE id=f.uid;
   UPDATE enrollment.flow SET language=data->>'language',terms=data->>'terms',privacy=data->>'privacy',
     accepted=stamp WHERE subject=f.subject;
   state:='mobile_verification_required';
 ELSIF op IN ('send','verify') AND f.phase='mobile_verification_required'
   AND data->>'proof' ~ '^[0-9a-f]{64}$' THEN
   number:=CASE WHEN op='send' THEN data->>'phone' ELSE f.mobile END;
   IF number IS NULL OR number !~ '^\+[1-9][0-9]{7,14}$' THEN state:='invalid'; RETURN NEXT; RETURN; END IF;
   IF (op='send' AND f.sent>stamp-interval '60 seconds')
     OR NOT enrollment.allow_hit(op||':user:'||f.uid,CASE WHEN op='send' THEN 3 ELSE 10 END)
     OR NOT enrollment.allow_hit(op||':phone:'||encode(sha256(convert_to(number,'UTF8')),'hex'),CASE WHEN op='send' THEN 4 ELSE 10 END)
     OR NOT enrollment.allow_hit(op||':client:'||fingerprint,CASE WHEN op='send' THEN 12 ELSE 30 END)
     THEN state:='limited'; RETURN NEXT; RETURN; END IF;
   IF op='send' THEN
     IF EXISTS(SELECT FROM "UserPhoneNumber" WHERE phone=number) THEN state:='conflict'; RETURN NEXT; RETURN; END IF;
     UPDATE enrollment.flow SET mobile=number,proof=data->>'proof',attempts=0,sent=stamp WHERE subject=f.subject;
     f.mobile:=number; f.proof:=data->>'proof'; f.sent:=stamp;
     state:=f.phase;
   ELSE
     IF f.proof IS NULL OR f.attempts>=5 OR f.sent<=stamp-interval '5 minutes' OR f.proof<>data->>'proof' THEN
       UPDATE enrollment.flow SET attempts=attempts+1,
         proof=CASE WHEN attempts>=4 OR sent<=stamp-interval '5 minutes' THEN NULL ELSE proof END
         WHERE subject=f.subject;
       state:='invalid'; RETURN NEXT; RETURN;
     END IF;
     INSERT INTO "UserPhoneNumber"(id,"userId",phone,"isVerified","isPrimary")
       VALUES(gen_random_uuid()::text,f.uid,f.mobile,true,true);
     UPDATE "User" SET "mobileVerified"=true,"updatedAt"=stamp WHERE id=f.uid;
     UPDATE enrollment.flow SET proof=NULL WHERE subject=f.subject;
     state:='ready_to_submit';
   END IF;
 ELSIF op='submit' AND f.phase='ready_to_submit' AND data->'confirm'='true'::jsonb
   AND enrollment.complete(f) THEN
   UPDATE enrollment.flow SET submitted=stamp WHERE subject=f.subject;
   state:='pending_approval';
 ELSE state:='conflict'; RETURN NEXT; RETURN;
 END IF;
 IF op<>'current' THEN
   UPDATE enrollment.flow SET phase=state,cred=replacement WHERE subject=f.subject;
   PERFORM enrollment.audit(f.uid,op);
 END IF;
 IF state='mobile_verification_required' AND f.proof IS NOT NULL AND f.sent>stamp-interval '5 minutes' THEN
   ending:=right(f.mobile,4);
 END IF;
 RETURN NEXT;
EXCEPTION WHEN unique_violation OR no_data_found THEN state:='conflict'; RETURN NEXT;
END $$;
