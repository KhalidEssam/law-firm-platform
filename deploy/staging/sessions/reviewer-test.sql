-- Synthetic administrator, isolated browser test only.
BEGIN;
INSERT INTO "User"(id,email,username,"profileStatus","updatedAt") VALUES
 ('44444444-4444-4444-8444-444444444444','staff@example.invalid','staff','active',now());
INSERT INTO "UserRole"("userId","roleId") SELECT id, (SELECT id FROM "Role" WHERE name='admin')
 FROM "User" WHERE username='staff';
INSERT INTO "UserIdentity"(id,"userId",provider,issuer,"providerUserId","isPrimary","updatedAt")
 SELECT gen_random_uuid()::text,id,'auth0','https://target-firm-staging.eu.auth0.com/','auth0|staff',true,now()
 FROM "User" WHERE username='staff';
INSERT INTO enrollment.reviewer(uid) SELECT id FROM "User" WHERE username='staff';
COMMIT;
