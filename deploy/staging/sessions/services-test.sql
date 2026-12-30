-- Disposable local workspace only. All values are synthetic.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR (SELECT count(*) FROM "User")<>2
 OR NOT EXISTS (SELECT FROM "User" WHERE username='pilot' AND email='pilot@example.invalid')
 THEN RAISE EXCEPTION 'Requires fresh simulator'; END IF;
END $$;
INSERT INTO "UserRole" ("userId","roleId") SELECT u.id,r.id FROM "User" u CROSS JOIN "Role" r
 WHERE r.name='subscriber' OR (r.name='client' AND u.username='pilot');
INSERT INTO "ConsultationRequest"(id,"subscriberId","requestNumber","consultationType",subject,description,"updatedAt","submittedAt")
 SELECT gen_random_uuid(),id,username||'-CONS-'||i,'general','PRIVATE-SUBJECT','PRIVATE-BODY',now(),now()-i*interval '1 minute'
 FROM "User" CROSS JOIN generate_series(1,11) i;
INSERT INTO "LegalOpinionRequest"(id,"subscriberId","requestNumber",subject,description,"updatedAt")
 SELECT gen_random_uuid(),id,username||'-OPN','PRIVATE-SUBJECT','PRIVATE-BODY',now() FROM "User";
INSERT INTO "LitigationCase"(id,"subscriberId","caseNumber","caseType",title,description,"updatedAt")
 SELECT gen_random_uuid(),id,username||'-CASE','general','PRIVATE-SUBJECT','PRIVATE-BODY',now() FROM "User";
INSERT INTO "CallRequest"(id,"subscriberId","requestNumber",purpose,"updatedAt","scheduledAt","recordingUrl")
 SELECT gen_random_uuid(),id,username||'-CALL','PRIVATE-BODY',now(),now()+interval '1 day','PRIVATE-BODY' FROM "User";
INSERT INTO "Membership"(id,"userId","tierId",lifecycle,"startDate","endDate","updatedAt")
 SELECT 'plan',id,7001,'active',now()-interval '1 day',now()+interval '29 days',now() FROM "User" WHERE username='pilot';
\if :{?submissions}
\set pilot_terms '[{"serviceId":"consultation","code":"CONSULTATION","monthly":2,"annual":24},{"serviceId":"call","code":"CALL_REQUEST","monthly":60,"annual":120},{"serviceId":"opinion","code":"LEGAL_OPINION","monthly":2,"annual":2},{"serviceId":"case","code":"LITIGATION","monthly":null,"annual":null}]'
\set minute_limit 60
\set annual_limit 120
\else
\set pilot_terms '[{"serviceId":"consultation","code":"CONSULTATION","monthly":2,"annual":24},{"serviceId":"call","code":"CALL_REQUEST","monthly":null,"annual":null}]'
\set minute_limit null
\set annual_limit null
\endif
INSERT INTO "MembershipPurchase"(id,"membershipId","userId","requestKey",operation,source,state,"tierId","tierName","billingCycle",currency,"amountMinor",terms,revision,"expiresAt","updatedAt")
 SELECT 'purchase',id,"userId",'test','activate','free','applied',7001,'Pilot plan','monthly','EGP',0,
 :'pilot_terms',0,now(),now()
 FROM "Membership" WHERE id='plan';
INSERT INTO "MembershipEntitlement"(id,"purchaseId",source) VALUES('grant','purchase','free');
INSERT INTO "MembershipPeriod"(id,"membershipId","entitlementId","startsAt","endsAt","anchorDay")
 SELECT 'period',id,'grant',"startDate","endDate",1 FROM "Membership" WHERE id='plan';
INSERT INTO "MembershipQuotaWindow"(id,"periodId","serviceId",code,"startsAt","endsAt",monthly,annual,used)
 SELECT 'finite',id,'consultation','CONSULTATION',"startsAt","endsAt",2,24,1 FROM "MembershipPeriod"
 UNION ALL SELECT 'minutes',id,'call','CALL_REQUEST',"startsAt","endsAt",:minute_limit,:annual_limit,10 FROM "MembershipPeriod";
COMMIT;

BEGIN;
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'proof',"userId",id,issuer,"providerUserId",'test',ARRAY['user','client','subscriber'],
 ARRAY['consultation:read','opinion:read','case:read','call:read'],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('test-proof','proof');
UPDATE "CallRequest" SET "deletedAt"=now() WHERE "requestNumber"='pilot-CALL';
SET LOCAL ROLE session_runtime;
DO $$
DECLARE a text:='11111111-1111-4111-8111-111111111111'; b text:='22222222-2222-4222-8222-222222222222'; area text;
BEGIN
 ASSERT customer_private.services_ready();
 ASSERT customer_private.benefits('proof',b,'test-proof') IS NULL;
 ASSERT customer_private.benefits('proof',a,'wrong') IS NULL;
 ASSERT customer_private.benefits('proof',a,'test-proof')->'grants'->0->>'tierName'='Pilot plan';
 FOREACH area IN ARRAY ARRAY['consultations','opinions','cases','calls'] LOOP
   ASSERT customer_private.matters('proof',b,'test-proof',area,null,1) IS NULL;
   ASSERT customer_private.matters('proof',a,'wrong',area,null,1) IS NULL;
   ASSERT customer_private.matters('proof',a,'test-proof',area,null,1)::text NOT LIKE '%second-%';
 END LOOP;
 ASSERT customer_private.matters('proof',a,'test-proof','calls',null,1)='[]'::jsonb;
END $$;
RESET ROLE;
UPDATE "MembershipPeriod" SET "refundedAt"=now();
UPDATE "MembershipEntitlement" SET "revokedAt"=now();
UPDATE "ApplicationSession" SET permissions=ARRAY[]::text[] WHERE id='proof';
SET LOCAL ROLE session_runtime;
DO $$ DECLARE a text:='11111111-1111-4111-8111-111111111111'; BEGIN
 ASSERT customer_private.benefits('proof',a,'test-proof')->'grants'='[]'::jsonb;
 ASSERT customer_private.matters('proof',a,'test-proof','cases',null,1) IS NULL;
END $$;
ROLLBACK;
