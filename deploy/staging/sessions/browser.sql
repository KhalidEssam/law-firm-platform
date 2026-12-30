-- Only executed by the isolated rehearsal after seed.sql.
BEGIN;
DO $$ BEGIN
  IF current_database() <> 'target_staging' OR (SELECT count(*) FROM "User") <> 2
    OR NOT EXISTS (SELECT FROM "User" WHERE username='pilot' AND email='pilot@example.invalid')
    THEN RAISE EXCEPTION 'Requires fresh session simulator'; END IF;
END $$;
INSERT INTO "User"(id,email,username,"profileStatus","updatedAt")
SELECT gen_random_uuid()::text, name||'@example.invalid',name,
 (CASE WHEN name IN ('pending','suspended') THEN name ELSE 'active' END)::"ProfileStatus",now()
FROM unnest(ARRAY['linked','pending','suspended','revoked']) AS name;
INSERT INTO "UserRole" ("userId","roleId")
SELECT u.id,r.id FROM "User" u CROSS JOIN "Role" r WHERE r.name='user' AND u.username<>'pilot';
INSERT INTO "UserIdentity"(id,"userId",provider,issuer,"providerUserId","isPrimary","updatedAt","linkedAt","deletedAt")
SELECT gen_random_uuid()::text,id,'auth0','https://target-firm-staging.eu.auth0.com/','auth0|'||username,username<>'revoked',now(),
  CASE WHEN username='linked' THEN now()-interval '1 day' END,
  CASE WHEN username='revoked' THEN now()-interval '1 day' END
FROM "User" WHERE username<>'pilot';
COMMIT;
