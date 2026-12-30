-- Disposable fixtures for the signed local workspace journey. No external dispatch or settlement.
BEGIN;
DO $$ BEGIN
 IF current_database()<>'target_staging' OR (SELECT count(*) FROM "User")<>2
 OR NOT EXISTS(SELECT FROM "User" WHERE username='pilot' AND email='pilot@example.invalid')
 OR NOT EXISTS(SELECT FROM "Membership" WHERE id='plan') THEN RAISE EXCEPTION 'Requires simulator'; END IF;
END $$;
UPDATE "SupportTicket" SET subject='Access question',description='Please check my plan.';
UPDATE "LegalOpinionRequest" SET "workflowStatus"='submitted';
INSERT INTO "Document"(id,"uploadedBy","fileName","fileType","fileSize","deliveryState")
 SELECT gen_random_uuid(),id,username||'-file.pdf','application/pdf',320,'private' FROM "User";
INSERT INTO "Document"(id,"uploadedBy","fileName","fileType","fileSize","deliveryState","supportTicketId","ticketAudience")
 SELECT gen_random_uuid(),"subscriberId",name,'text/plain',200,'private',id,audience::"TicketAudience"
 FROM "SupportTicket" CROSS JOIN (VALUES('released.txt','released'),('PRIVATE-BODY','internal')) x(name,audience)
 WHERE "ticketNumber"='pilot-101';
INSERT INTO "Document"(id,"uploadedBy","fileName","fileType","fileSize","deliveryState","legalOpinionId","opinionAudience")
 SELECT gen_random_uuid(),"subscriberId",name,'text/plain',100,'private',id,audience::"OpinionAudience"
 FROM "LegalOpinionRequest" CROSS JOIN (VALUES('evidence.txt','evidence'),('PRIVATE-BODY','delivered')) x(name,audience)
 WHERE "requestNumber"='pilot-OPN';
INSERT INTO "Document"(id,"uploadedBy","fileName","fileType","fileSize","deliveryState","litigationCaseId","litigationAudience")
 SELECT gen_random_uuid(),"subscriberId",'PRIVATE-BODY','text/plain',100,'private',id,'filing' FROM "LitigationCase";
INSERT INTO "Document"(id,"uploadedBy","fileName","fileType","fileSize","deliveryState","deletedAt")
 SELECT gen_random_uuid(),id,'PRIVATE-BODY','text/plain',100,'private',now() FROM "User";
INSERT INTO "MembershipInvoice"(id,"membershipId","invoiceNumber",amount,"amountMinor",currency,"dueDate","updatedAt")
 VALUES(gen_random_uuid(),'plan','INV-PT-01',1250.75,125075,'EGP',now()+interval '1 week',now()),
 (gen_random_uuid(),'plan','INV-PT-02',10,1000,'SAR',now()+interval '1 week',now());
INSERT INTO "Notification"(id,"userId",type,title,message,"relatedEntityType","relatedEntityId")
 SELECT gen_random_uuid(),"subscriberId",'update','PRIVATE-SUBJECT','PRIVATE-BODY','litigation',id FROM "LitigationCase";
INSERT INTO "Notification"(id,"userId",type,title,message,"relatedEntityType","relatedEntityId")
 SELECT gen_random_uuid(),u.id,'update','PRIVATE-SUBJECT','PRIVATE-BODY','litigation',t.id
 FROM "LitigationCase" t JOIN "User" u ON u.id<>t."subscriberId";
INSERT INTO "Dispute"(id,"userId","consultationId",reason,description,"updatedAt")
 SELECT gen_random_uuid(),"subscriberId",id,'PRIVATE-BODY','PRIVATE-BODY',now() FROM "ConsultationRequest" WHERE "requestNumber" LIKE '%-CONS-1';
WITH notice AS (
 INSERT INTO "Notification"(id,"userId",type,title,message)
 SELECT gen_random_uuid(),"subscriberId",'update','PRIVATE-SUBJECT','PRIVATE-BODY' FROM "SupportTicket" WHERE "ticketNumber"='pilot-101'
 RETURNING id,"userId"
)
INSERT INTO customer_private.notice_release("notificationId","recipientId","ticketId",en,ar)
 SELECT n.id,n."userId",t.id,'Your support request is open.','طلب الدعم مفتوح.'
 FROM notice n JOIN "SupportTicket" t ON t."subscriberId"=n."userId";
DO $$ DECLARE
 owner_id text:=(SELECT id FROM "User" WHERE username='pilot');
 original text:=gen_random_uuid(); credit text:=gen_random_uuid(); obligation text:=(SELECT id FROM "LitigationCase" WHERE "caseNumber"='pilot-CASE');
BEGIN
 INSERT INTO "TransactionLog"(id,"userId",type,amount,"amountMinor",currency,status,reference) VALUES
 (original,owner_id,'service_payment',100,10000,'EGP','partially_refunded',obligation),
 (credit,owner_id,'refund',25,2500,'EGP','paid','PRIVATE-BODY');
 INSERT INTO "PaymentIntent"(id,"userId","sourceType","sourceId","obligationId","sourceRevision","amountMinor",currency,state,"updatedAt")
 VALUES('pilot-intent',owner_id,'litigation',obligation,obligation,'1',10000,'EGP','settled',now());
 INSERT INTO "PaymentAttempt"(id,"intentId","userId","requestKey",provider,environment,merchant,"integrationId",state,"updatedAt")
 VALUES('pilot-attempt','pilot-intent',owner_id,'attempt','paymob','test','fixture','fixture','settled',now());
 INSERT INTO "PaymentSettlement"(id,"intentId","attemptId","sourceType","obligationId",provider,environment,merchant,"transactionId","amountMinor",currency,"userId","ledgerId","verifiedAt")
 VALUES('pilot-settlement','pilot-intent','pilot-attempt','litigation',obligation,'paymob','test','fixture','fixture',10000,'EGP',owner_id,original,now());
 INSERT INTO "Refund"(id,"userId","transactionLogId","settlementId","requestKey","ledgerId",amount,"amountMinor",currency,status,stage,reason,"reviewNotes","processedAt","updatedAt","reviewedBy","processorId","providerKey","refundReference")
 VALUES(gen_random_uuid(),owner_id,original,'pilot-settlement',gen_random_uuid(),credit,25,2500,'EGP','processed','confirmed','PRIVATE-BODY','PRIVATE-BODY',now(),now(),'reviewer','processor','test-key','test-ref');
END $$;
COMMIT;
BEGIN;
INSERT INTO "ApplicationSession"(id,"userId","identityId",issuer,subject,"clientId",roles,permissions,
 "identityVersion","securityVersion","authenticatedAt","idleExpiresAt","absoluteExpiresAt")
 SELECT 'records-test',"userId",id,issuer,"providerUserId",'test',ARRAY['user','client','subscriber'],
 ARRAY['consultation:read','opinion:read','case:read','call:read','read:support-tickets'],0,0,now(),
 now()+interval '1 minute',now()+interval '2 minutes' FROM "UserIdentity" WHERE "providerUserId"='auth0|pilot';
INSERT INTO "SessionCredential"(digest,"sessionId") VALUES('records-proof','records-test');
SET LOCAL ROLE session_runtime;
DO $$ DECLARE a text:='11111111-1111-4111-8111-111111111111'; b text:='22222222-2222-4222-8222-222222222222';
 section text; page jsonb; item jsonb; detail jsonb;
BEGIN
 ASSERT customer_private.records_ready();
 FOREACH section IN ARRAY ARRAY['tickets','documents','transactions','invoices','refunds','disputes','notifications'] LOOP
   ASSERT customer_private.records('records-test',b,'records-proof',section,null,1) IS NULL;
   ASSERT customer_private.records('records-test',a,'wrong',section,null,1) IS NULL;
   page:=customer_private.records('records-test',a,'records-proof',section,null,1);
   ASSERT jsonb_array_length(page->'items')>0,section;
   ASSERT page::text !~ 'PRIVATE-|second-|objectKey|reviewNotes|metadata|assignedTo|userId',section;
   FOR item IN SELECT jsonb_array_elements(page->'items') LOOP
     detail:=customer_private.records('records-test',a,'records-proof',section,item->>'id',1);
     ASSERT detail->'items'->0->>'id'=item->>'id',section;
     ASSERT detail::text !~ 'PRIVATE-|second-|objectKey|metadata|userId',section;
   END LOOP;
   IF section='documents' THEN ASSERT jsonb_array_length(page->'items')=3; END IF;
   IF section='notifications' THEN
    ASSERT page->>'unread'='3';
    ASSERT page::text NOT LIKE '%Your support request%';
    ASSERT (SELECT count(*) FROM jsonb_array_elements(page->'items') x WHERE x->>'target' IS NOT NULL)=2;
   END IF;
   IF section='invoices' THEN ASSERT jsonb_array_length(page->'totals')=2; END IF;
   IF section='refunds' THEN ASSERT page->'totals'->0->>'amountMinor'='2500'; END IF;
   IF section='transactions' THEN ASSERT page->'totals'->0->>'amountMinor'='10000'; END IF;
 END LOOP;
END $$;
RESET ROLE;
-- New invoices cannot simulate unresolved legacy precision. Assert the FIN-05 guard remains active.
DO $test$ BEGIN
 BEGIN
  INSERT INTO "MembershipInvoice"(id,"membershipId","invoiceNumber",amount,currency,"dueDate","updatedAt")
   VALUES(gen_random_uuid(),'plan','INV-OLD',1.005,'EGP',now(),now());
  RAISE EXCEPTION 'Accepted excess precision';
 EXCEPTION WHEN raise_exception THEN
  IF SQLERRM <> 'Invalid precision in MembershipInvoice.amount' THEN RAISE; END IF;
 END;
END $test$;
UPDATE "SupportTicket" SET "deletedAt"=now() WHERE "ticketNumber"='pilot-101';
SET LOCAL ROLE session_runtime;
DO $test$ DECLARE a text:='11111111-1111-4111-8111-111111111111'; amounts jsonb; BEGIN
 amounts:=customer_private.records('records-test',a,'records-proof','invoices',null,1)->'totals';
 ASSERT amounts @> '[{"currency":"EGP","amountMinor":"125075"},{"currency":"SAR","amountMinor":"1000"}]'::jsonb;
 ASSERT customer_private.records('records-test',a,'records-proof','tickets',null,1)->'items'='[]'::jsonb;
 ASSERT customer_private.records('records-test',a,'records-proof','documents',null,1)::text NOT LIKE '%released.txt%';
 ASSERT customer_private.records('records-test',a,'records-proof','notifications',null,1)::text NOT LIKE '%"section": "tickets"%';
END $test$;
RESET ROLE;
UPDATE "SupportTicket" SET "deletedAt"=NULL WHERE "ticketNumber"='pilot-101';
UPDATE "ApplicationSession" SET permissions=ARRAY[]::text[] WHERE id='records-test';
INSERT INTO "Refund"(id,"userId","transactionLogId","settlementId","requestKey",amount,"amountMinor",currency,stage,reason,"updatedAt")
 SELECT gen_random_uuid(),"userId",gen_random_uuid(),'pilot-settlement',gen_random_uuid(),1,100,'EGP','requested','mismatch',now() FROM "Refund";
SET LOCAL ROLE session_runtime;
DO $$ DECLARE a text:='11111111-1111-4111-8111-111111111111'; BEGIN
 ASSERT customer_private.records('records-test',a,'records-proof','tickets',null,1) IS NULL;
 ASSERT jsonb_array_length(customer_private.records('records-test',a,'records-proof','documents',null,1)->'items')=1;
 ASSERT jsonb_array_length(customer_private.records('records-test',a,'records-proof','refunds',null,1)->'items')=1;
 ASSERT customer_private.records('records-test',a,'records-proof','notifications',null,1)::text NOT LIKE '%"section": "cases"%';
 ASSERT customer_private.records('records-test',a,'records-proof','notifications',null,1)::text NOT LIKE '%"section": "tickets"%';
END $$;
ROLLBACK;
