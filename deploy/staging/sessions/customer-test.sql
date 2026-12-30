-- Disposable pilot fixtures, outside the schema installer.
UPDATE "User" SET "fullName"=CASE WHEN username='pilot' THEN 'Pilot Reader' ELSE 'Second Reader' END,
 city=CASE WHEN username='pilot' THEN 'Alexandria' ELSE 'Mansoura' END,
 profession=CASE WHEN username='pilot' THEN 'Engineer' ELSE 'Journalist' END,
 biography='PRIVATE-BODY' WHERE username IN ('pilot','second');
BEGIN;
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'fixture',"userId",id,issuer,"providerUserId",'test',ARRAY['user'],ARRAY[]::text[],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('fixture-proof','fixture');
SET LOCAL ROLE session_runtime;
DO $$
DECLARE a text:='11111111-1111-4111-8111-111111111111'; b text:='22222222-2222-4222-8222-222222222222';
BEGIN
 ASSERT customer_private.ready();
 ASSERT (SELECT "fullName"='Pilot Reader' AND "activeSessions" IS NULL FROM customer_private.self_read('fixture',a,'fixture-proof','profile'));
 ASSERT (SELECT "activeSessions"=1 AND city IS NULL FROM customer_private.self_read('fixture',a,'fixture-proof','dashboard'));
 ASSERT (SELECT "fullName" IS NULL AND city IS NULL AND "emailVerified" IS NULL FROM customer_private.self_read('fixture',a,'fixture-proof','access'));
 ASSERT NOT EXISTS(SELECT FROM customer_private.self_read('fixture',b,'fixture-proof','profile'));
 ASSERT NOT EXISTS(SELECT FROM customer_private.self_read('fixture',a,'wrong','profile'));
 ASSERT NOT EXISTS(SELECT FROM customer_private.self_read('wrong',a,'fixture-proof','dashboard'));
 ASSERT NOT EXISTS(SELECT FROM customer_private.self_read('fixture',a,'fixture-proof','billing'));
END $$;
RESET ROLE;
UPDATE "SessionCredential" SET "consumedAt"=now() WHERE digest='fixture-proof';
GRANT SELECT (email) ON "User" TO customer_reader;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 ASSERT NOT customer_private.ready();
 ASSERT NOT EXISTS(SELECT FROM customer_private.self_read('fixture','11111111-1111-4111-8111-111111111111','fixture-proof','profile'));
END $$;
ROLLBACK;
