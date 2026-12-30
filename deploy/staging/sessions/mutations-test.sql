-- Disposable test only. All business effects roll back, including history and receipts.
BEGIN;
DO $$ BEGIN
 ASSERT current_database()='target_staging' AND customer_write.enabled();
 ASSERT EXISTS(SELECT FROM "User" WHERE username='pilot' AND email='pilot@example.invalid');
END $$;
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'write-test',"userId",id,issuer,"providerUserId",'test',ARRAY['user'],
 ARRAY['read:support-tickets','update:support-tickets','create:support-tickets'],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('write-proof','write-test');
UPDATE "SupportTicket" SET status='closed' WHERE "ticketNumber"='pilot-101';
SELECT set_config('test.own',(SELECT id FROM "SupportTicket" WHERE "ticketNumber"='pilot-101'),true);
SELECT set_config('test.other',(SELECT id FROM "SupportTicket" WHERE "ticketNumber"='second-101'),true);
SELECT set_config('test.notice',(SELECT id FROM "Notification" WHERE "userId" LIKE '1111%' LIMIT 1),true);
SET LOCAL ROLE session_runtime;
DO $$ DECLARE
 a text:='11111111-1111-4111-8111-111111111111'; sid text:='write-test'; proof text:='write-proof';
 k uuid:=gen_random_uuid(); rc uuid:=gen_random_uuid(); ver text; result jsonb;
 t text:=current_setting('test.own'); n text:=current_setting('test.notice');
 b jsonb:=jsonb_build_object('fp',repeat('a',64));
 body jsonb:=b||'{"subject":"Status update","description":"Please check the status today.","category":"general"}';
BEGIN
 ASSERT customer_write.ready();
 ASSERT (customer_write.run(sid,a,'wrong','commit',k,'create',null,body)->>'error')='403';
 ASSERT (customer_write.run(sid,a,proof,'commit',k,'edit',current_setting('test.other'),body)->>'error')='404';
 ASSERT (customer_write.run(sid,a,proof,'commit',k,'edit',t,body||'{"version":"0"}')->>'error')='409';
 result:=customer_write.run(sid,a,proof,'commit',k,'create',null,body);
 ASSERT result->>'state'='done',result;
 ASSERT customer_write.run(sid,a,proof,'commit',k,'create',null,body)=result;
 ASSERT customer_write.run(sid,a,proof,'status',k,'',null,'{}')=result;
 ASSERT (customer_write.run(sid,a,proof,'commit',k,'create',null,body||jsonb_build_object('fp',repeat('b',64)))->>'error')='409';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'edit',result->>'id',body||'{"version":"0","subject":"Edited ticket"}')->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'edit',result->>'id',body||'{"version":"0"}')->>'error')='409';
 SELECT version INTO ver FROM customer_write.profile(sid,a,proof);
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'profile',null,b||jsonb_build_object('version',ver,'city','Cairo'))->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'profile',null,b||jsonb_build_object('version',ver,'city','Tanta'))->>'error')='409';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'read',n,b)->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'unread',n,b)->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'readAll',null,b)->>'state')='done';
 b:=b||'{"binding":"test","sealed":"encrypted","version":"0"}';
 ASSERT (customer_write.run(sid,a,proof,'commit',rc,'reopen',t,b)->>'error')='403';
 ASSERT (customer_write.run(sid,a,proof,'begin',rc,'reopen',t,b)->>'state')='pending';
 ASSERT (customer_write.run(sid,a,proof,'claim',rc,'',null,'{"binding":"other"}')->>'error')='403';
 ASSERT (customer_write.run(sid,a,proof,'claim',rc,'',null,'{"binding":"test","exchange":"fresh"}')->>'action')='reopen';
 ASSERT (customer_write.run(sid,a,proof,'claim',rc,'',null,'{"binding":"test"}')->>'error')='403';
 ASSERT (customer_write.run(sid,a,proof,'approve',rc,'',null,'{"exchange":"fresh"}')->>'state')='approved';
 ASSERT (customer_write.run(sid,a,proof,'commit',rc,'reopen',t,b)->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'commit',rc,'reopen',t,b)->>'state')='done';
 ASSERT (customer_write.run(sid,a,proof,'approve',rc,'',null,'{"exchange":"fresh"}')->>'error')='409';
END $$;
RESET ROLE;
DO $$ BEGIN
 ASSERT (SELECT count(*) FROM "SupportTicketHistory")=3;
 ASSERT (SELECT count(*) FROM "AuditLog" WHERE action LIKE 'support_ticket.%')=3;
 ASSERT EXISTS(SELECT FROM "SupportTicketHistory" WHERE "previousSubject"='Status update');
 ASSERT NOT EXISTS(SELECT FROM customer_write.challenge);
 ASSERT NOT EXISTS(SELECT FROM "Notification" WHERE "userId" LIKE '1111%' AND NOT "isRead");
 ASSERT NOT EXISTS(SELECT FROM "Notification" WHERE "userId" LIKE '2222%' AND "isRead");
END $$;
-- Changing the permission after step-up has begun cancels the pending draft.
DO $$ DECLARE
 a text:='11111111-1111-4111-8111-111111111111'; sid text:='write-test'; proof text:='write-proof';
 k uuid:=gen_random_uuid(); t text:=current_setting('test.own'); b jsonb:=jsonb_build_object('fp',repeat('c',64),'version','1','binding','test','sealed','encrypted');
BEGIN
 UPDATE "SupportTicket" SET status='resolved' WHERE id=t;
 ASSERT customer_write.run(sid,a,proof,'begin',k,'reopen',t,b)->>'state'='pending';
 UPDATE "RolePermission" SET "deletedAt"=now() WHERE "roleId"=(SELECT id FROM "Role" WHERE name='user')
 AND "permissionId"=(SELECT id FROM "Permission" WHERE name='update:support-tickets');
 ASSERT customer_write.run(sid,a,proof,'claim',k,'',NULL,'{"binding":"test"}')->>'error'='403';
 ASSERT NOT EXISTS(SELECT FROM customer_write.challenge WHERE key=k);
 ASSERT (SELECT state FROM customer_write.operation WHERE key=k)='cancelled';
 UPDATE "SessionCredential" SET "consumedAt"=now() WHERE digest=proof;
 ASSERT customer_write.run(sid,a,proof,'commit',gen_random_uuid(),'readAll',NULL,b)->>'error'='403';
END $$;
UPDATE "SessionCredential" SET "consumedAt"=NULL WHERE digest='write-proof';
-- A failed audit insert must also roll back the change and receipt.
REVOKE INSERT(id,"userId",action,"entityId",details) ON "AuditLog" FROM customer_writer;
DO $$ DECLARE k uuid:=gen_random_uuid(); BEGIN
 BEGIN
  PERFORM customer_write.run('write-test','11111111-1111-4111-8111-111111111111','write-proof','commit',k,'unread',current_setting('test.notice'),jsonb_build_object('fp',repeat('a',64)));
  RAISE EXCEPTION 'Expected audit denial';
 EXCEPTION WHEN insufficient_privilege THEN
  IF SQLERRM NOT LIKE '%AuditLog%' THEN RAISE; END IF;
 END;
 ASSERT NOT EXISTS(SELECT FROM customer_write.operation WHERE key=k);
 ASSERT (SELECT "isRead" FROM "Notification" WHERE id=current_setting('test.notice'));
END $$;
ROLLBACK;
