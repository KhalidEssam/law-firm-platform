-- Run once on a dedicated empty database, before migrations. No passwords or active logins.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'target_production' OR current_setting('server_version_num')::int/10000 <> 16
   OR EXISTS (SELECT FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p','v'))
 THEN RAISE EXCEPTION 'Requires empty dedicated production PostgreSQL 16'; END IF;
END $$;
CREATE ROLE production_owner NOLOGIN;
CREATE ROLE production_migrator NOLOGIN NOINHERIT;
CREATE ROLE production_health NOLOGIN NOINHERIT CONNECTION LIMIT 20;
CREATE ROLE session_runtime NOLOGIN NOINHERIT;
CREATE ROLE customer_reader NOLOGIN NOINHERIT;
CREATE ROLE enrollment_reviewer NOLOGIN NOINHERIT;
CREATE ROLE enrollment_operator NOLOGIN NOINHERIT;
CREATE ROLE catalog_reader NOLOGIN NOINHERIT;
CREATE ROLE audit_reader NOLOGIN NOINHERIT;
GRANT production_owner TO production_migrator;
REVOKE ALL ON DATABASE target_production FROM PUBLIC;
REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT CONNECT ON DATABASE target_production TO production_migrator, production_health;
GRANT CREATE ON DATABASE target_production TO production_owner;
GRANT USAGE,CREATE ON SCHEMA public TO production_owner;
ALTER ROLE production_migrator IN DATABASE target_production SET role TO production_owner;
ALTER DEFAULT PRIVILEGES FOR ROLE production_owner REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
COMMIT;
