-- One-time bootstrap in a fresh, dedicated cluster after the schema migrations.
-- Never reuse an existing role, schema, or live database. Neither role has a password here.
BEGIN;
CREATE ROLE session_runtime NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE ROLE session_locker NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
CREATE SCHEMA session_guard;
REVOKE ALL ON SCHEMA session_guard FROM PUBLIC;
GRANT USAGE ON SCHEMA public, session_guard TO session_runtime, session_locker;
GRANT SELECT (id), UPDATE (id) ON "User" TO session_locker;
GRANT SELECT (id, "userId"), UPDATE (id) ON "UserIdentity" TO session_locker;

-- FOR UPDATE requires an update privilege. Only this non-login function owner holds it.
GRANT CREATE ON SCHEMA session_guard TO session_locker;
CREATE FUNCTION session_guard.lock_owner(account_id text, identity_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM id FROM public."User" WHERE id = account_id FOR UPDATE;
  IF identity_id IS NOT NULL THEN
    PERFORM id FROM public."UserIdentity" WHERE id = identity_id AND "userId" = account_id FOR UPDATE;
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION session_guard.lock_owner(text,text) FROM PUBLIC;
ALTER FUNCTION session_guard.lock_owner(text,text) OWNER TO session_locker;
REVOKE CREATE ON SCHEMA session_guard FROM session_locker;
GRANT EXECUTE ON FUNCTION session_guard.lock_owner(text,text) TO session_runtime;

GRANT SELECT (id, "profileStatus", "deletedAt") ON "User" TO session_runtime;
GRANT SELECT (id, "userId", issuer, "providerUserId", "reviewState", "linkedAt", "restoredAt", "deletedAt")
  ON "UserIdentity" TO session_runtime;
GRANT SELECT ON "UserRole", "Role", "RolePermission", "Permission" TO session_runtime;
GRANT SELECT (id, "subscriberId", "ticketNumber", status, "createdAt", "deletedAt")
  ON "SupportTicket" TO session_runtime;
GRANT SELECT, INSERT, DELETE, UPDATE ("consumedAt") ON "LoginTransaction" TO session_runtime;
GRANT SELECT, INSERT, UPDATE ("lastActivityAt","idleExpiresAt","revokedAt","revocationReason")
  ON "ApplicationSession" TO session_runtime;
GRANT SELECT, INSERT, UPDATE ("consumedAt") ON "SessionCredential" TO session_runtime;
GRANT SELECT, INSERT, UPDATE (version,"changedAt") ON "SessionEpoch" TO session_runtime;
GRANT INSERT, SELECT (id) ON "SessionEvent" TO session_runtime;

CREATE FUNCTION session_guard.ready() RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog, pg_temp AS $$
  SELECT current_user = 'session_runtime'
    AND NOT EXISTS (SELECT FROM pg_roles WHERE rolname=current_user AND
      (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls))
    AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=current_user::regrole)
    AND NOT has_schema_privilege('public','CREATE')
    AND has_function_privilege('session_guard.lock_owner(text,text)','EXECUTE')
    AND NOT has_schema_privilege('session_guard','CREATE')
    -- Check effective privileges, including PUBLIC grants. Catch missing relations,
    -- missing columns, extra writes to credentials and reads of unrelated tables.
    AND NOT EXISTS (
      WITH required(t, p, cols) AS (VALUES
        ('User','SELECT',ARRAY['id','profileStatus','deletedAt']),
        ('UserIdentity','SELECT',ARRAY['id','userId','issuer','providerUserId','reviewState','linkedAt','restoredAt','deletedAt']),
        ('SupportTicket','SELECT',ARRAY['id','subscriberId','ticketNumber','status','createdAt','deletedAt']),
        ('SessionEvent','SELECT',ARRAY['id']),
        ('LoginTransaction','UPDATE',ARRAY['consumedAt']),
        ('ApplicationSession','UPDATE',ARRAY['lastActivityAt','idleExpiresAt','revokedAt','revocationReason']),
        ('SessionCredential','UPDATE',ARRAY['consumedAt']),
        ('SessionEpoch','UPDATE',ARRAY['version','changedAt'])
      ), whole(t, p) AS (
        SELECT unnest(ARRAY['UserRole','Role','RolePermission','Permission','LoginTransaction',
          'ApplicationSession','SessionCredential','SessionEpoch']), 'SELECT'
        UNION ALL
        SELECT unnest(ARRAY['SessionEvent','LoginTransaction','ApplicationSession','SessionCredential','SessionEpoch']), 'INSERT'
        UNION ALL SELECT 'LoginTransaction','DELETE'
      ), relations AS (
        SELECT c.oid, c.relname::text t
        FROM pg_class c JOIN pg_namespace n ON c.relnamespace=n.oid
        WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
      ), actual AS (
        SELECT t, p, NULL::text col
        FROM relations CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
        WHERE has_table_privilege(oid,p)
        UNION ALL
        SELECT r.t, p, a.attname::text
        FROM relations r JOIN pg_attribute a ON a.attrelid=r.oid
        CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
        WHERE a.attnum>0 AND NOT a.attisdropped AND NOT has_table_privilege(r.oid,p)
          AND has_column_privilege(r.oid,a.attnum,p)
      ), expected AS (
        SELECT t,p,unnest(cols) col FROM required
        UNION ALL SELECT t,p,NULL::text FROM whole
      )
      (TABLE actual EXCEPT TABLE expected)
      UNION ALL
      (TABLE expected EXCEPT TABLE actual)
    );
$$;
REVOKE ALL ON FUNCTION session_guard.ready() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION session_guard.ready() TO session_runtime;
COMMIT;
