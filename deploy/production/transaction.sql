-- A synthetic transaction, no identity provider or session issuance.
\set account random(1,1000)
BEGIN;
SET LOCAL ROLE benchmark_writer;
SELECT u.id FROM public."User" u JOIN public."UserIdentity" i ON u.id=i."userId"
 WHERE i.issuer='https://issuer.invalid/' AND i."providerUserId"=:account::text AND u."profileStatus"='active';
INSERT INTO public."LoginTransaction"("stateHash","browserHash",issuer,"clientId","expiresAt")
 VALUES(txid_current()::text,'fixture','https://issuer.invalid/','fixture',now()+interval '1 minute');
UPDATE public."LoginTransaction" SET "consumedAt"=now() WHERE "stateHash"=txid_current()::text AND "consumedAt" IS NULL;
COMMIT;
