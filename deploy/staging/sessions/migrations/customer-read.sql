-- Optional local pilot only. No writes to account or business tables.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
DO $$ BEGIN
 IF current_database()<>'target_staging' OR NOT EXISTS (SELECT FROM enrollment.version WHERE revision=2)
 THEN RAISE EXCEPTION 'Requires isolated onboarding schema'; END IF;
END $$;
SELECT to_regnamespace('customer_private') IS NULL AS install_customer \gset
\if :install_customer
CREATE ROLE customer_reader NOLOGIN NOINHERIT;
CREATE SCHEMA customer_private AUTHORIZATION customer_reader;
REVOKE ALL ON SCHEMA customer_private FROM PUBLIC;
GRANT USAGE ON SCHEMA public,enrollment TO customer_reader;
GRANT SELECT(stopped) ON enrollment.control TO customer_reader;
GRANT SELECT(id,"profileStatus","deletedAt","fullName",city,profession,"emailVerified","mobileVerified")
 ON "User" TO customer_reader;
GRANT SELECT(id,"userId",issuer,"providerUserId","reviewState","deletedAt") ON "UserIdentity" TO customer_reader;
GRANT SELECT(id,"userId","identityId",issuer,subject,roles,"revokedAt","idleExpiresAt","absoluteExpiresAt")
 ON "ApplicationSession" TO customer_reader;
GRANT SELECT("sessionId",digest,"consumedAt") ON "SessionCredential" TO customer_reader;
GRANT SELECT("userId","roleId","deletedAt") ON "UserRole" TO customer_reader;
GRANT SELECT(id,name,"deletedAt") ON "Role" TO customer_reader;
SET LOCAL ROLE customer_reader;
CREATE FUNCTION customer_private.self_read(sid text,uid text,credential text,section text)
RETURNS TABLE("fullName" text,city text,profession text,"emailVerified" boolean,"mobileVerified" boolean,"activeSessions" int)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT CASE WHEN section<>'access' THEN u."fullName" END,
        CASE WHEN section='profile' THEN u.city END,
        CASE WHEN section='profile' THEN u.profession END,
        CASE WHEN section<>'access' THEN u."emailVerified" END,
        CASE WHEN section<>'access' THEN u."mobileVerified" END,
        CASE WHEN section='dashboard' THEN (
          SELECT count(*)::int FROM public."ApplicationSession" d
          WHERE d."userId"=u.id AND d."revokedAt" IS NULL AND d.issuer=s.issuer
          AND least(d."idleExpiresAt",d."absoluteExpiresAt")>statement_timestamp() AT TIME ZONE 'UTC'
        ) END
 FROM public."ApplicationSession" s
 JOIN public."SessionCredential" c ON c."sessionId"=s.id AND c.digest=credential AND c."consumedAt" IS NULL
 JOIN public."User" u ON s."userId"=u.id AND u.id=uid
 JOIN public."UserIdentity" i ON s."identityId"=i.id AND i."userId"=u.id
 WHERE section IN ('access','dashboard','profile') AND s.id=sid
 AND s.issuer='https://target-firm-staging.eu.auth0.com/' AND s.subject=i."providerUserId" AND i.issuer=s.issuer
 AND i."reviewState" IN ('current','reviewed') AND i."deletedAt" IS NULL
 AND u."profileStatus"='active' AND u."deletedAt" IS NULL AND s."revokedAt" IS NULL
 AND least(s."idleExpiresAt",s."absoluteExpiresAt")>statement_timestamp() AT TIME ZONE 'UTC'
 AND s.roles @> ARRAY['user'] AND s.roles <@ ARRAY['user','client','subscriber']
 AND (SELECT bool_or(r.name='user') AND bool_and(r.name IN ('user','client','subscriber'))
      FROM public."UserRole" ur JOIN public."Role" r ON r.id=ur."roleId"
      WHERE ur."userId"=u.id AND ur."deletedAt" IS NULL AND r."deletedAt" IS NULL)
 AND (SELECT stopped=false FROM enrollment.control);
$$;
CREATE FUNCTION customer_private.ready() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,pg_temp AS $$
 SELECT current_user='session_runtime'
 AND NOT pg_has_role(current_user,'customer_reader','MEMBER')
 AND NOT has_schema_privilege('customer_private','CREATE')
 AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname='customer_reader' AND
    (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls))
 AND NOT has_column_privilege('customer_reader','public."User"','email','SELECT')
 AND NOT has_any_column_privilege('customer_reader','public."User"','INSERT,UPDATE')
 AND has_function_privilege('customer_private.self_read(text,text,text,text)','EXECUTE')
 AND NOT has_function_privilege('preview','customer_private.self_read(text,text,text,text)','EXECUTE');
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA customer_private FROM PUBLIC;
GRANT USAGE ON SCHEMA customer_private TO session_runtime;
GRANT EXECUTE ON FUNCTION customer_private.ready(),customer_private.self_read(text,text,text,text) TO session_runtime;
RESET ROLE;
\endif
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF (session_guard.ready() AND customer_private.ready()) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Invalid customer privileges'; END IF;
END $$;
COMMIT;
