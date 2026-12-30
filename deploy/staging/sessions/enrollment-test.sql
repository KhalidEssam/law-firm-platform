-- Exercise the restricted API in a rolled-back transaction. Never use customer data.
BEGIN;
INSERT INTO "LegacyIdentityReservation"(issuer,subject,"userId")
 VALUES ('','auth0|reserved','11111111-1111-4111-8111-111111111111');
GRANT SELECT ON enrollment.decision TO session_runtime;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN ASSERT NOT enrollment.ready(); END $$;
RESET ROLE;
REVOKE SELECT ON enrollment.decision FROM session_runtime;
SET LOCAL ROLE session_runtime;
DO $$
DECLARE
 app text := 'local-client';
 iss text := 'https://target-firm-staging.eu.auth0.com/';
 sub text := 'auth0|contract';
 mail text := 'contract@example.invalid';
 a text := repeat('a',64); b text := repeat('b',64); c text := repeat('c',64);
 code jsonb := jsonb_build_object('phone','+201100000021','proof',a);
BEGIN
 ASSERT enrollment.ready();
 FOR i IN 1..35 LOOP
   ASSERT enrollment.traffic('start',a);
 END LOOP;
 ASSERT NOT enrollment.traffic('start',a);
 ASSERT enrollment.traffic('start',b);
 ASSERT NOT enrollment.begin_flow(iss,'auth0|reserved',mail,app,a,now()+interval '10 minutes',now());
 ASSERT NOT enrollment.begin_flow(iss,sub,'pilot@example.invalid',app,a,now()+interval '10 minutes',now());
 ASSERT enrollment.begin_flow(iss,sub,mail,app,a,now()+interval '10 minutes',now());
 ASSERT (SELECT state FROM enrollment.act(a,b,app,c,'submit','{"confirm":true}'))='conflict';
 ASSERT (SELECT state FROM enrollment.act(a,b,'other',c,'current','{}'))='expired';
 ASSERT (SELECT state FROM enrollment.act(a,b,app,c,'register','{"confirm":true}'))='profile_required';
 ASSERT (SELECT state FROM enrollment.act(a,b,app,c,'register','{"confirm":true}'))='expired';
 ASSERT (SELECT state FROM enrollment.act(b,a,app,c,'profile','{"fullName":"Test User","language":"en"}'))='conflict';
 ASSERT (SELECT state FROM enrollment.act(b,c,app,c,'profile',
   '{"fullName":"Test User","language":"en","terms":"terms-local-v1","privacy":"privacy-local-v1"}'))='mobile_verification_required';
 ASSERT (SELECT state FROM enrollment.act(c,b,app,c,'send',code))='mobile_verification_required';
 ASSERT NOT enrollment.failed_delivery(c);
 ASSERT (SELECT state FROM enrollment.act(b,c,app,c,'send',code))='limited';
 FOR i IN 1..5 LOOP
   ASSERT (SELECT state FROM enrollment.act(b,c,app,c,'verify',jsonb_build_object('proof',b)))='invalid';
 END LOOP;
 ASSERT (SELECT state FROM enrollment.act(b,c,app,c,'verify',code))='invalid';
END $$;
RESET ROLE;
UPDATE enrollment.flow SET sent=now()-interval '2 minutes' WHERE subject='auth0|contract';
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 ASSERT (SELECT state FROM enrollment.act(repeat('b',64),repeat('a',64),'local-client','client','send',
 jsonb_build_object('phone','+201100000022','proof',repeat('c',64))))='mobile_verification_required';
 ASSERT (SELECT state FROM enrollment.act(repeat('a',64),repeat('b',64),'local-client','client','verify',
 jsonb_build_object('proof',repeat('a',64))))='invalid';
END $$;
RESET ROLE;
UPDATE enrollment.flow SET sent=now()-interval '6 minutes' WHERE subject='auth0|contract';
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 ASSERT (SELECT state FROM enrollment.act(repeat('a',64),repeat('b',64),'local-client','client','verify',
 jsonb_build_object('proof',repeat('c',64))))='invalid';
END $$;
RESET ROLE;
UPDATE enrollment.flow SET deadline=now()-interval '1 minute' WHERE subject='auth0|contract';
DO $$ BEGIN
 ASSERT (SELECT state FROM enrollment.act(repeat('a',64),repeat('b',64),'local-client','client','current','{}'))='expired';
 ASSERT NOT enrollment.review('auth0|contract',true,'verified','invalid');
END $$;
UPDATE enrollment.flow SET deadline=now()+interval '1 minute' WHERE subject='auth0|contract';
SAVEPOINT delivery;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 ASSERT enrollment.failed_delivery(repeat('a',64));
 ASSERT NOT enrollment.failed_delivery(repeat('a',64));
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT cred IS NULL AND proof IS NULL FROM enrollment.flow WHERE subject='auth0|contract');
 ASSERT (SELECT delivery_errors=1 AND throttled=1 FROM enrollment.health);
END $$;
ROLLBACK TO delivery;
UPDATE "UserIdentity" SET "isPrimary"=false,"deletedAt"=now() WHERE "providerUserId"='auth0|contract';
DO $$ BEGIN
 ASSERT (SELECT state FROM enrollment.act(repeat('a',64),repeat('b',64),'local-client','client','current','{}'))='blocked';
END $$;
ROLLBACK;
