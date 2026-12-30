-- Optional, isolated staging only. Requires session permissions, never installs fixtures.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(73680001);
DO $$ BEGIN
 IF current_database()<>'target_staging' OR current_setting('server_version_num')::int<160000
 OR to_regprocedure('session_guard.lock_owner(text,text)') IS NULL
 OR to_regclass('public."SessionEpoch"') IS NULL
 OR NOT EXISTS (SELECT FROM public."Role" WHERE name='user' AND "deletedAt" IS NULL)
 THEN RAISE EXCEPTION 'Incompatible isolated database'; END IF;
END $$;
SELECT to_regnamespace('enrollment') IS NULL AS fresh \gset
\if :fresh
\ir 001-enrollment.sql
\ir 002-operations.sql
\endif
RESET ROLE;
DO $$ BEGIN
 IF (SELECT array_agg(revision ORDER BY revision) FROM enrollment.version) IS DISTINCT FROM ARRAY[1,2]
 OR EXISTS(SELECT FROM pg_roles WHERE rolname IN ('enrollment_owner','enrollment_reviewer','enrollment_operator','enrollment_reconciler')
           AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb))
 THEN RAISE EXCEPTION 'Unexpected version or role properties'; END IF;
END $$;
SET LOCAL ROLE session_runtime;
DO $$ BEGIN
 IF NOT session_guard.ready() OR NOT enrollment.ready() THEN RAISE EXCEPTION 'Invalid grants'; END IF;
END $$;
COMMIT;
