-- Disposable simulator only. Run as migration owner after preview.sql.
\set ON_ERROR_STOP on
\getenv password SESSION_PASSWORD
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'target_staging' OR EXISTS (SELECT FROM "User")
    THEN RAISE EXCEPTION 'Requires empty staging fixture'; END IF;
END $$;
ALTER ROLE session_runtime LOGIN PASSWORD :'password';
INSERT INTO "User"(id,email,username,"profileStatus","updatedAt") VALUES
('11111111-1111-4111-8111-111111111111','pilot@example.invalid','pilot','active',now()),
('22222222-2222-4222-8222-222222222222','second@example.invalid','second','active',now());
INSERT INTO "UserRole" ("userId","roleId")
SELECT '11111111-1111-4111-8111-111111111111',id FROM "Role" WHERE name='user';
INSERT INTO "UserIdentity"(id,"userId",provider,issuer,"providerUserId","isPrimary","updatedAt") VALUES
('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111','auth0',
'https://target-firm-staging.eu.auth0.com/','auth0|pilot',true,now());
INSERT INTO "SupportTicket"(id,"subscriberId","ticketNumber",subject,description,category,"updatedAt")
SELECT gen_random_uuid()::text,id,username||'-101','PRIVATE-SUBJECT','PRIVATE-BODY','general',now() FROM "User";
COMMIT;
