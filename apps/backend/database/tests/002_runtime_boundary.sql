BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

DO $tests$
BEGIN
    IF pg_catalog.current_database() <> 'wsn_iam_test' OR CURRENT_USER <> 'wsn_app'
       OR SESSION_USER <> 'wsn_app' OR current_setting('wsn.test_suite', true) IS DISTINCT FROM 'iam_002' THEN
        RAISE EXCEPTION 'Requires isolated IAM test database, test sentinel and runtime login';
    END IF;
    IF pg_catalog.has_database_privilege(CURRENT_USER, current_database(), 'CREATE')
       OR pg_catalog.pg_has_role(CURRENT_USER, 'wsn_owner', 'SET')
       OR EXISTS (
           SELECT 1 FROM pg_catalog.pg_namespace
           WHERE nspname IN ('public', 'identity', 'ref', 'reporting', 'sensitive', 'alerting', 'audit', 'api')
             AND pg_catalog.has_schema_privilege(CURRENT_USER, oid, 'CREATE')
       ) THEN
        RAISE EXCEPTION 'Runtime has schema creation or owner capabilities';
    END IF;
    BEGIN
        CREATE SCHEMA iam_runtime_denial_fixture;
        RAISE EXCEPTION 'Runtime could create a persistent schema';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM password_hash FROM identity.password_credentials WHERE false;
        RAISE EXCEPTION 'Runtime could read credential columns';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM token_hash FROM identity.session_tokens WHERE false;
        RAISE EXCEPTION 'Runtime could read session verifiers';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM phone FROM identity.user_profiles WHERE false;
        RAISE EXCEPTION 'Runtime could read private profiles';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM identity.has_permission(NULL, 'test.read');
        RAISE EXCEPTION 'Runtime could invoke a private helper';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
        SELECT NULL::uuid, NULL::uuid, NULL::uuid, 'fixture' WHERE false;
        RAISE EXCEPTION 'Runtime could write grants';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        UPDATE identity.role_permissions
        SET revoked_by = NULL, revoked_at = NULL, revocation_reason = NULL WHERE false;
        RAISE EXCEPTION 'Runtime could write permission revocation metadata';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        PERFORM actor_user_id, service_code, request_id FROM audit.events WHERE false;
        RAISE EXCEPTION 'Runtime could read private audit attribution';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    BEGIN
        INSERT INTO audit.events (request_id, actor_user_id, service_code, operation, reason_code, outcome)
        SELECT NULL::uuid, NULL::uuid, 'identity_storage', 'test.invalid', 'fixture', 'allowed' WHERE false;
        RAISE EXCEPTION 'Runtime could write audit attribution';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS routine
        JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = routine.pronamespace
        WHERE namespace.nspname IN ('identity', 'audit')
          AND pg_catalog.has_function_privilege(CURRENT_USER, routine.oid, 'EXECUTE')
    ) THEN
        RAISE EXCEPTION 'Runtime has direct IAM routine privileges';
    END IF;
    RAISE NOTICE 'IAM restricted login checks passed';
END;
$tests$;
ROLLBACK;
