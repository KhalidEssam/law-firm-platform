-- First install only. Run as production_owner after Prisma and catalog reconciliation.
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'target_production' OR current_user <> 'production_owner'
 OR EXISTS(SELECT FROM public."User") OR EXISTS(SELECT FROM public."UserRole")
 OR NOT EXISTS(SELECT FROM public."Role" WHERE name='user')
 OR EXISTS(SELECT FROM public._prisma_migrations WHERE finished_at IS NULL)
 THEN RAISE EXCEPTION 'Production bootstrap preconditions failed'; END IF;
END $$;
CREATE SCHEMA deployment;
REVOKE ALL ON SCHEMA deployment FROM PUBLIC;
CREATE TABLE deployment.boundary (
 singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
 generation uuid NOT NULL DEFAULT gen_random_uuid(),
 revision int NOT NULL DEFAULT 1 CHECK(revision=1)
);
INSERT INTO deployment.boundary DEFAULT VALUES;
GRANT USAGE ON SCHEMA deployment TO production_health;
GRANT SELECT ON deployment.boundary TO production_health;
COMMIT;
