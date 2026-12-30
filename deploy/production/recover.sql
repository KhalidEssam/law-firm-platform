-- Quarantined restore only. The caller provides a transaction and an independently
-- recorded source generation. Never expose the restore before rotating credentials.
DO $$ BEGIN
 IF current_database()<>'target_production' OR current_user<>'production_owner'
 OR (SELECT rolcanlogin FROM pg_roles WHERE rolname='production_health') IS DISTINCT FROM false
 OR EXISTS(SELECT FROM pg_stat_activity WHERE datname=current_database() AND usename='production_health')
 OR EXISTS(SELECT FROM pg_namespace WHERE nspname IN ('enrollment','customer_write'))
 THEN RAISE EXCEPTION 'Unsafe restore target or unsupported credential schemas'; END IF;
 UPDATE deployment.boundary SET generation=gen_random_uuid()
 WHERE generation=current_setting('recovery.source_generation')::uuid AND revision=1;
 IF NOT FOUND THEN RAISE EXCEPTION 'Restore generation mismatch'; END IF;
WITH revoked AS (
 UPDATE public."ApplicationSession" SET "revokedAt"=now(), "revocationReason"='restore'
 WHERE "revokedAt" IS NULL RETURNING id
) INSERT INTO public."SessionEvent" ("sessionId",kind) SELECT id,'restore' FROM revoked;
DELETE FROM public."SessionCredential";
DELETE FROM public."LoginTransaction";
DELETE FROM public."Session";
UPDATE public."IdentityChallenge" SET status='cancelled' WHERE status IN ('pending','verifying','verified');
UPDATE public."UserPhoneNumber" SET "otpCode"=NULL,"otpExpiry"=NULL
 WHERE "otpCode" IS NOT NULL OR "otpExpiry" IS NOT NULL;
INSERT INTO public."SessionEpoch"(key,version,"changedAt")
 SELECT 'account:'||id,1,now() FROM public."User"
 ON CONFLICT(key) DO UPDATE SET version="SessionEpoch".version+1,"changedAt"=now();
END $$;
