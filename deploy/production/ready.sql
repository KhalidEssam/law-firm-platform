-- Evaluated as the actual health connection, with search_path limited to pg_catalog.
SELECT current_database()='target_production' AND current_user='production_health'
 AND session_user=current_user AND current_setting('server_version_num')::int/10000=16
 AND (SELECT generation=$1::uuid AND revision=1 FROM deployment.boundary WHERE singleton)
 AND NOT has_database_privilege(current_database(),'CREATE,TEMP')
 AND NOT EXISTS(SELECT FROM pg_roles WHERE rolname=current_user AND
    (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls OR rolinherit))
 AND NOT EXISTS(SELECT FROM pg_auth_members WHERE member=current_user::regrole)
 AND NOT EXISTS(SELECT FROM pg_namespace WHERE has_schema_privilege(oid,'CREATE')
    OR (nspname NOT IN ('deployment','pg_catalog','information_schema') AND has_schema_privilege(oid,'USAGE')))
 AND NOT EXISTS(SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND c.relkind IN ('r','p','v','m','f')
    AND (has_table_privilege(c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(c.oid,'INSERT,UPDATE,REFERENCES')
      OR (c.oid<>'deployment.boundary'::regclass AND has_any_column_privilege(c.oid,'SELECT'))))
 AND NOT EXISTS(SELECT FROM pg_class c WHERE CASE WHEN c.relkind='S'
    THEN has_sequence_privilege(c.oid,'SELECT,UPDATE,USAGE') ELSE false END)
 AND NOT EXISTS(SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname IN ('public','deployment') AND has_function_privilege(p.oid,'EXECUTE'))
 AS ready
