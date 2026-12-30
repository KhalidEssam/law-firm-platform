-- Local validation only. Ingress and the session process must already be stopped.
BEGIN;
INSERT INTO enrollment.bucket VALUES('old',now()-interval '1 day',1);
INSERT INTO enrollment.flow(issuer,subject,email,client,cred,deadline,started,phase)
 VALUES('https://target-firm-staging.eu.auth0.com/','auth0|abandoned','expired@example.invalid','fixture','expired',
 now()-interval '2 days', now()-interval '2 days','registration_required');
INSERT INTO "LoginTransaction"("stateHash","browserHash",issuer,"clientId","expiresAt")
 VALUES('pending','test','test','test',now()+interval '2 minutes');
UPDATE enrollment.flow SET cred='still-open',deadline=now()+interval '1 minute' WHERE subject='auth0|pending';
-- Create an active fixture with no real credentials for the incident drill.
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'incident',"userId",id,issuer,"providerUserId",'test',ARRAY['user'],ARRAY[]::text[],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('active','incident');
SET LOCAL ROLE enrollment_operator;
SELECT enrollment.cleanup();
RESET ROLE;
DO $$ BEGIN
 ASSERT NOT EXISTS(SELECT FROM enrollment.bucket WHERE key='old');
 ASSERT NOT EXISTS(SELECT FROM enrollment.flow WHERE subject='auth0|abandoned');
 ASSERT EXISTS(SELECT FROM "SessionCredential" WHERE digest='active');
 ASSERT EXISTS(SELECT FROM "LoginTransaction" WHERE "stateHash"='pending');
 ASSERT EXISTS(SELECT FROM enrollment.flow WHERE cred='still-open');
END $$;
SET LOCAL ROLE enrollment_operator;
SELECT enrollment.emergency_stop();
SELECT enrollment.cleanup();
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT stopped FROM enrollment.health);
 ASSERT NOT EXISTS(SELECT FROM enrollment.flow WHERE cred IS NOT NULL OR proof IS NOT NULL);
 ASSERT NOT EXISTS(SELECT FROM "LoginTransaction");
 ASSERT NOT EXISTS(SELECT FROM "ApplicationSession" WHERE "revokedAt" IS NULL);
 ASSERT NOT EXISTS(SELECT FROM "SessionCredential");
 ASSERT (SELECT count(*) FROM enrollment.decision)=2;
 ASSERT EXISTS(SELECT FROM "SessionEvent" WHERE kind='emergency');
 ASSERT NOT enrollment.traffic('start',repeat('a',64));
 BEGIN
   DELETE FROM enrollment.decision;
   RAISE EXCEPTION 'Expected immutable history';
 EXCEPTION WHEN raise_exception THEN
   ASSERT SQLERRM='Review history is append-only';
 END;
END $$;
COMMIT;
