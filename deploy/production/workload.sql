-- Local Docker scratch database only. No application grants.
BEGIN;
CREATE ROLE benchmark_writer NOLOGIN;
GRANT USAGE ON SCHEMA public TO benchmark_writer;
GRANT SELECT ON "User","UserIdentity" TO benchmark_writer;
GRANT SELECT,INSERT,UPDATE ON "LoginTransaction" TO benchmark_writer;
INSERT INTO "User"(id,email,username,"profileStatus","updatedAt")
 SELECT n::text,'bench'||n||'@example.invalid','fixture'||n,'active',now() FROM generate_series(1,1000) n;
INSERT INTO "UserIdentity"(id,"userId",provider,issuer,"providerUserId","updatedAt")
 SELECT id,id,'auth0','https://issuer.invalid/',id,now() FROM "User";
COMMIT;
