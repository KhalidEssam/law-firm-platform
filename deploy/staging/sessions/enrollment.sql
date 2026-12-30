-- Local fixture entry point only. The migration has no dependency on seed.sql.
\getenv enabled ENABLE_ENROLLMENT
\if :enabled
DO $$ BEGIN
 IF NOT EXISTS (SELECT FROM "User" WHERE username='pilot' AND email='pilot@example.invalid')
 THEN RAISE EXCEPTION 'Requires local simulator'; END IF;
END $$;
\ir migrations/apply.sql
-- Exercise repeat installation before opening ingress.
\ir migrations/apply.sql
\getenv workspace ENABLE_CUSTOMER
\if :workspace
\ir migrations/customer-read.sql
\ir migrations/customer-read.sql
\ir migrations/customer-services.sql
\ir migrations/customer-services.sql
\ir migrations/customer-records.sql
\ir migrations/customer-records.sql
\getenv mutations ENABLE_MUTATIONS
\if :mutations
\ir migrations/customer-write.sql
\ir migrations/customer-write.sql
\getenv submissions ENABLE_SUBMISSIONS
\if :submissions
-- Seed the read-only historical fixtures before installing the new write constraints.
\ir services-test.sql
\ir migrations/customer-submissions.sql
\ir migrations/customer-submissions.sql
\endif
\endif
\endif
\endif
