-- Local simulator only. Keep the synthetic purchase for the browser journey.
BEGIN;
DO $$ BEGIN
 ASSERT current_database()='target_staging' AND EXISTS(SELECT FROM "User" WHERE email='pilot@example.invalid');
END $$;
INSERT INTO "MembershipQuotaWindow"(id,"periodId","serviceId",code,"startsAt","endsAt",monthly,annual)
 SELECT 'opinion',id,'opinion','LEGAL_OPINION',"startsAt","endsAt",2,2 FROM "MembershipPeriod"
 UNION ALL SELECT 'case',id,'case','LITIGATION',"startsAt","endsAt",null,null FROM "MembershipPeriod";
INSERT INTO "Service"(id,code,name,"nameAr",category,"updatedAt") SELECT "serviceId",code,code,code,'legal',now() FROM "MembershipQuotaWindow" WHERE id<>'finite';
COMMIT;
BEGIN;
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'proof',"userId",id,issuer,"providerUserId",'test',ARRAY['user','client','subscriber'],
 ARRAY['consultation:read','opinion:read','case:read','call:read','consultation:create','opinion:create','opinion:update','case:create','call:create'],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('test-proof','proof');

SET LOCAL ROLE session_runtime;
DO $$
DECLARE a text:='11111111-1111-4111-8111-111111111111'; k uuid:=gen_random_uuid(); result jsonb;
 b jsonb:=jsonb_build_object('fp',repeat('a',64),'consultationType','general','subject','Pilot question','description',repeat('testing ',10),'confirm','yes');
BEGIN
 ASSERT customer_write.submissions_ready();
 result:=customer_write.eligibility('proof',a,'test-proof');
 ASSERT jsonb_array_length(result)=6 AND NOT EXISTS(SELECT FROM jsonb_array_elements(result) j WHERE NOT (j->>'allowed')::boolean),result;
 result:=customer_write.run('proof',a,'test-proof','commit',k,'consult',null,b);
 ASSERT result->>'state'='done',result;
 ASSERT customer_write.run('proof',a,'test-proof','commit',k,'consult',null,b)=result;
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'consult',null,b)->>'error'='409';
END $$;
RESET ROLE;
DO $$
DECLARE a text:='11111111-1111-4111-8111-111111111111'; k uuid:=gen_random_uuid(); result jsonb; rid text; other_id text;
 b jsonb:=jsonb_build_object('fp',repeat('a',64),'purpose','Synthetic test call');
BEGIN
 ASSERT (SELECT used=2 FROM "MembershipQuotaWindow" WHERE id='finite');
 ASSERT (SELECT count(*)=1 FROM "ServiceUsage" WHERE "chargedAmountMinor"=0 AND currency='EGP');
 result:=customer_write.run('proof',a,'test-proof','commit',k,'call',null,b);
 ASSERT result->>'state'='done',result;
 rid:=result->>'id';
 ASSERT (SELECT used=10 FROM "MembershipQuotaWindow" WHERE id='minutes');
 UPDATE "CallRequest" SET status='scheduled',"scheduledAt"=now()-interval '20 minutes',"scheduledDuration"=30 WHERE id=rid;
 ASSERT (SELECT reserved=30 AND remaining=20 FROM customer_write.capacity(a,'CALL_REQUEST'));
 ASSERT EXISTS(SELECT FROM jsonb_array_elements(customer_write.quota_snapshot('proof',a,'test-proof')->'windows') w
  WHERE w->>'code'='CALL_REQUEST' AND w->>'reserved'='30');
 BEGIN
  UPDATE "CallRequest" SET "scheduledDuration"=51 WHERE id=rid;
  ASSERT false,'Oversubscribed call scheduled';
 EXCEPTION WHEN raise_exception THEN ASSERT SQLERRM='Unavailable call minutes'; END;
 ASSERT (SELECT reserved=30 FROM customer_write.capacity(a,'CALL_REQUEST'));
 UPDATE "CallRequest" SET status='in_progress',"callStartedAt"=now()-interval '16 minutes 15 seconds' WHERE id=rid;
 UPDATE "CallRequest" SET status='completed',"callEndedAt"=now() WHERE id=rid;
 UPDATE "CallRequest" SET status='completed' WHERE id=rid;
 ASSERT (SELECT used=27 FROM "MembershipQuotaWindow" WHERE id='minutes');
 ASSERT (SELECT units=13 FROM customer_write.usage_event WHERE kind='release' AND request_id=rid);
 ASSERT (SELECT count(*)=1 FROM "ServiceUsage" WHERE "callRequestId"=rid);
 other_id:=customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'call',null,b)->>'id';
 UPDATE "CallRequest" SET status='scheduled',"scheduledAt"=now(),"scheduledDuration"=30 WHERE id=other_id;
 UPDATE "CallRequest" SET status='rescheduled',"scheduledDuration"=32 WHERE id=other_id;
 ASSERT (SELECT reserved=32 AND remaining=1 FROM customer_write.capacity(a,'CALL_REQUEST'));
 UPDATE "CallRequest" SET status='cancelled' WHERE id=other_id;
 ASSERT NOT EXISTS(SELECT FROM customer_write.held);
 ASSERT (SELECT used=27 FROM "MembershipQuotaWindow" WHERE id='minutes');
END $$;
-- Fail closed when the plan, catalog, authority or window changes after a form was rendered.
DO $$
DECLARE a text:='11111111-1111-4111-8111-111111111111'; k uuid:=gen_random_uuid(); rid text; result jsonb;
 b jsonb:=jsonb_build_object('fp',repeat('b',64),'opinionType','legal_analysis','subject','Synthetic opinion',
 'country','Egypt','backgroundContext',repeat('test ',22),'relevantFacts',repeat('test ',22),'legalQuestion',repeat('question ',8));
BEGIN
 UPDATE "Membership" SET "isActive"=false WHERE id='plan';
 ASSERT customer_write.run('proof',a,'test-proof','commit',k,'draft',null,b)->>'error'='403';
 UPDATE "Membership" SET "isActive"=true WHERE id='plan';
 UPDATE "Service" SET "isActive"=false WHERE id='opinion';
 ASSERT customer_write.run('proof',a,'test-proof','commit',k,'draft',null,b)->>'error'='403';
 UPDATE "Service" SET "isActive"=true WHERE id='opinion';
 ASSERT customer_write.run('proof',a,'test-proof','commit',k,'revise',gen_random_uuid()::text,b)->>'error'='404';
 result:=customer_write.run('proof',a,'test-proof','commit',k,'draft',null,b);
 ASSERT result->>'state'='done', result;
 rid:=result->>'id';
 ASSERT customer_write.draft('proof',a,'wrong',rid) IS NULL;
 ASSERT customer_write.draft('proof',a,'test-proof',rid)->>'version'='1';
 ASSERT customer_write.opinions('proof',a,'test-proof',rid,1)#>>'{0,draft,version}'='1';
 ASSERT customer_write.opinions('proof',a,'test-proof',null,1)::text NOT LIKE '%Synthetic opinion%';
 ASSERT customer_write.opinions('proof','22222222-2222-4222-8222-222222222222','test-proof',rid,1) IS NULL;
 b:=b||'{"version":"1"}';
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'submit',rid,b)->>'error'='403';
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'revise',rid,b)->>'state'='done';
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'revise',rid,b)->>'error'='409';
 ASSERT customer_write.run('proof',a,'test-proof','begin',gen_random_uuid(),'submit',rid,b)->>'error'='409';
 ASSERT (SELECT used=0 FROM "MembershipQuotaWindow" WHERE id='opinion');
 ASSERT NOT EXISTS(SELECT FROM customer_write.outbox WHERE request_id=rid);
 UPDATE "ApplicationSession" SET permissions=array_remove(permissions,'opinion:update') WHERE id='proof';
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'revise',rid,b)->>'error'='403';
 ASSERT customer_write.run('proof',a,'test-proof','commit',gen_random_uuid(),'litigation',null,b)->>'error'='403';
END $$;
REVOKE INSERT ON customer_write.outbox FROM customer_writer;
DO $$ DECLARE a text:='11111111-1111-4111-8111-111111111111'; k uuid:=gen_random_uuid();
BEGIN
 UPDATE "MembershipQuotaWindow" SET used=0 WHERE id='finite';
 BEGIN
 PERFORM customer_write.run('proof',a,'test-proof','commit',k,'consult',null,
 jsonb_build_object('fp',repeat('a',64),'consultationType','general','subject','Outbox rollback','description',repeat('test ',12),'confirm','yes'));
 ASSERT false,'Should require outbox';
 EXCEPTION WHEN insufficient_privilege THEN ASSERT SQLERRM LIKE '%outbox%'; END;
 ASSERT (SELECT used=0 FROM "MembershipQuotaWindow" WHERE id='finite');
 ASSERT NOT EXISTS(SELECT FROM "ConsultationRequest" WHERE subject='Outbox rollback');
 ASSERT NOT EXISTS(SELECT FROM customer_write.operation WHERE key=k);
 UPDATE "MembershipQuotaWindow" SET "startsAt"=now()-interval '12 hours' WHERE id='opinion';
 INSERT INTO "MembershipQuotaWindow"(id,"periodId","serviceId",code,"startsAt","endsAt",monthly,annual,used)
 SELECT 'previous',id,'opinion','LEGAL_OPINION',"startsAt",now()-interval '12 hours',2,2,2 FROM "MembershipPeriod";
 ASSERT (SELECT remaining=0 FROM customer_write.capacity(a,'LEGAL_OPINION'));
 UPDATE "MembershipQuotaWindow" SET monthly=4 WHERE id='opinion';
 ASSERT NOT EXISTS(SELECT FROM customer_write.capacity(a,'LEGAL_OPINION'));
 UPDATE "MembershipQuotaWindow" SET monthly=2 WHERE id='opinion';
 INSERT INTO "MembershipQuotaWindow"(id,"periodId","serviceId",code,"startsAt","endsAt",monthly,annual)
 SELECT 'overlap',id,'opinion','LEGAL_OPINION',now()-interval '6 hours',"endsAt",2,2 FROM "MembershipPeriod";
 ASSERT NOT EXISTS(SELECT FROM customer_write.capacity(a,'LEGAL_OPINION'));
 UPDATE "MembershipEntitlement" SET "revokedAt"=now() WHERE id='grant';
 ASSERT NOT EXISTS(SELECT FROM customer_write.capacity(a,'CONSULTATION'));
END $$;
GRANT UPDATE(used) ON "MembershipQuotaWindow" TO session_runtime;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN ASSERT NOT customer_write.submissions_ready(); END $$;
RESET ROLE;
ROLLBACK;
