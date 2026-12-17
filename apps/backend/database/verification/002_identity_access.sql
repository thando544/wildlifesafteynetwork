BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SET LOCAL search_path = pg_catalog, pg_temp;

DO $verify$
DECLARE
    expected record;
    relation_id oid;
    columns_found text;
    foreign_keys_found text;
    index_found record;
    routine_id oid;
    owner_id CONSTANT oid := 'wsn_owner'::regrole;
    schemas CONSTANT oid[] := ARRAY['identity'::regnamespace::oid, 'audit'::regnamespace::oid];
BEGIN
    IF pg_catalog.current_database() <> 'wsn_dev' OR CURRENT_USER <> 'wsn_owner' THEN
        RAISE EXCEPTION 'Verification 002 requires wsn_dev and effective role wsn_owner';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_database
        WHERE datname = pg_catalog.current_database() AND datdba = owner_id
    ) OR (SELECT count(*) FROM pg_catalog.pg_namespace
        WHERE oid = ANY(schemas) AND nspowner = owner_id) <> 2
       OR NOT EXISTS (
           SELECT 1 FROM pg_catalog.pg_roles
           WHERE rolname = 'wsn_app' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
             AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication
       ) OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = 'wsn_app'::regrole)
         OR pg_catalog.has_schema_privilege('wsn_app', 'identity', 'USAGE, CREATE')
         OR pg_catalog.has_schema_privilege('wsn_app', 'audit', 'USAGE, CREATE') THEN
        RAISE EXCEPTION 'Unexpected ownership, runtime attributes, memberships or schema access';
    END IF;

    FOR expected IN
        SELECT * FROM (VALUES
            ('identity.users', 5, 1, '',
             'id:uuid= email:text username:text status:text= credential_version:int8= email_verified_at:timestamptz? last_login_at:timestamptz? created_at:timestamptz= updated_at:timestamptz='),
            ('identity.user_profiles', 5, 0, 'user_id:users',
             'user_id:uuid display_name:text phone:text? bio:text? locality:text? account_kind:text= updated_at:timestamptz='),
            ('identity.password_credentials', 1, 0, 'user_id:users',
             'user_id:uuid password_hash:text changed_at:timestamptz='),
            ('identity.auth_sessions', 5, 0, 'user_id:users',
             'id:uuid= user_id:uuid credential_version:int8 created_at:timestamptz= idle_expires_at:timestamptz absolute_expires_at:timestamptz revoked_at:timestamptz? revocation_reason:text?'),
            ('identity.session_tokens', 6, 2, 'session_id:auth_sessions',
             'id:uuid= session_id:uuid kind:text generation:int4 token_hash:bytea issued_at:timestamptz= expires_at:timestamptz consumed_at:timestamptz? revoked_at:timestamptz?'),
            ('identity.account_tokens', 5, 1, 'user_id:users',
             'id:uuid= user_id:uuid purpose:text credential_version:int8 token_hash:bytea issued_at:timestamptz= expires_at:timestamptz consumed_at:timestamptz?'),
            ('identity.roles', 2, 1, '',
             'id:uuid= code:text label:text enabled:bool='),
            ('identity.permissions', 2, 1, '',
             'id:uuid= code:text description:text'),
            ('identity.role_permissions', 4, 0, 'role_id:roles permission_id:permissions granted_by:users revoked_by:users',
             'id:uuid= role_id:uuid permission_id:uuid granted_by:uuid granted_at:timestamptz= grant_reason:text revoked_by:uuid? revoked_at:timestamptz? revocation_reason:text?'),
            ('identity.user_roles', 5, 0, 'user_id:users role_id:roles granted_by:users revoked_by:users',
             'id:uuid= user_id:uuid role_id:uuid granted_by:uuid granted_at:timestamptz= grant_reason:text revoked_by:uuid? revoked_at:timestamptz? revocation_reason:text?'),
            ('audit.events', 6, 0, 'actor_user_id:users',
             'id:uuid= occurred_at:timestamptz= request_id:uuid? actor_user_id:uuid? service_code:text? operation:text target_ref:uuid? reason_code:text outcome:text')
        ) AS manifest(table_name, checks, uniques, foreign_keys, columns_spec)
    LOOP
        relation_id := pg_catalog.to_regclass(expected.table_name);
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_class
            WHERE oid = relation_id AND relkind = 'r' AND relowner = owner_id AND relpersistence = 'p'
        ) THEN
            RAISE EXCEPTION 'Missing table or wrong owner/kind: %', expected.table_name;
        END IF;
        SELECT string_agg(attribute.attname::text || ':' ||
                          CASE WHEN datatype.typnamespace = 'pg_catalog'::regnamespace
                               THEN datatype.typname::text ELSE 'unexpected_type' END ||
                          CASE WHEN attribute.attnotnull THEN '' ELSE '?' END ||
                          CASE WHEN attribute.atthasdef THEN '=' ELSE '' END,
                          ' ' ORDER BY attribute.attnum)
        INTO columns_found
        FROM pg_catalog.pg_attribute AS attribute
        JOIN pg_catalog.pg_type AS datatype ON datatype.oid = attribute.atttypid
        WHERE attribute.attrelid = relation_id AND attribute.attnum > 0 AND NOT attribute.attisdropped;

        IF columns_found IS DISTINCT FROM expected.columns_spec THEN
            RAISE EXCEPTION 'Unexpected columns on %: %', expected.table_name, columns_found;
        END IF;

        SELECT COALESCE(string_agg(source.attname::text || ':' || target.relname::text, ' ' ORDER BY source.attnum), '')
        INTO foreign_keys_found
        FROM pg_catalog.pg_constraint AS fk
        JOIN pg_catalog.pg_attribute AS source
          ON source.attrelid = fk.conrelid AND source.attnum = fk.conkey[1]
        JOIN pg_catalog.pg_class AS target ON target.oid = fk.confrelid
        WHERE fk.conrelid = relation_id AND fk.contype = 'f'
          AND target.relnamespace = 'identity'::regnamespace
          AND cardinality(fk.conkey) = 1 AND fk.confkey = ARRAY[1]::smallint[]
          AND fk.confdeltype = 'r' AND fk.confupdtype = 'a' AND NOT fk.condeferrable;

        IF foreign_keys_found <> expected.foreign_keys OR NOT (
            SELECT count(*) FILTER (WHERE contype = 'p' AND conkey = ARRAY[1]::smallint[]) = 1
               AND count(*) FILTER (WHERE contype = 'c') = expected.checks
               AND count(*) FILTER (WHERE contype = 'u') = expected.uniques
               AND count(*) FILTER (WHERE contype = 'f') = cardinality(string_to_array(expected.foreign_keys, ' '))
               AND bool_and(convalidated)
            FROM pg_catalog.pg_constraint WHERE conrelid = relation_id
        ) THEN
            RAISE EXCEPTION 'Unexpected constraints or FK targets: %', expected.table_name;
        END IF;

        IF pg_catalog.has_table_privilege('wsn_app', relation_id,
               'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
           OR pg_catalog.has_any_column_privilege('wsn_app', relation_id, 'SELECT, INSERT, UPDATE, REFERENCES') THEN
            RAISE EXCEPTION 'Runtime has direct access: %', expected.table_name;
        END IF;
    END LOOP;

    -- Check the columns bound by each guard. The rollback fixtures exercise the expressions.
    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'identity.password_credentials'::regclass AND contype = 'c'
          AND conname = 'password_hash_phc_shape' AND conkey = ARRAY[2]::smallint[]
    ) OR NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'audit.events'::regclass AND contype = 'c'
          AND conname = 'events_request_context' AND conkey @> ARRAY[3, 5]::smallint[]
          AND cardinality(conkey) = 2
    ) THEN
        RAISE EXCEPTION 'Missing or misbound credential shape or audit request constraint';
    END IF;

    IF (SELECT count(*) FROM pg_catalog.pg_class WHERE relnamespace = ANY(schemas) AND relkind = 'r') <> 11
       OR EXISTS (
           SELECT 1 FROM pg_catalog.pg_class AS relation
           WHERE relation.relnamespace = ANY(schemas)
             AND (relation.relkind NOT IN ('r', 'i') OR relation.relowner <> owner_id
                  OR EXISTS (SELECT 1 FROM pg_catalog.aclexplode(relation.relacl) AS rights
                             WHERE rights.grantee <> owner_id))
       ) OR EXISTS (
           SELECT 1 FROM pg_catalog.pg_index AS idx
           JOIN pg_catalog.pg_class AS relation ON relation.oid = idx.indexrelid
           WHERE relation.relnamespace = ANY(schemas) AND NOT (idx.indisvalid AND idx.indisready AND idx.indislive)
       ) THEN
        RAISE EXCEPTION 'Unexpected IAM relations, grants or invalid indexes';
    END IF;

    FOR expected IN
        SELECT * FROM (VALUES
            ('users_email_unique', 'users', 'lower(email)', ''),
            ('users_username_key', 'users', 'username', ''),
            ('roles_code_key', 'roles', 'code', ''),
            ('permissions_code_key', 'permissions', 'code', ''),
            ('session_tokens_token_hash_key', 'session_tokens', 'token_hash', ''),
            ('session_tokens_session_id_kind_generation_key', 'session_tokens', 'session_id,kind,generation', ''),
            ('account_tokens_token_hash_key', 'account_tokens', 'token_hash', ''),
            ('session_tokens_live_refresh', 'session_tokens', 'session_id',
             'kind=''refresh''ANDconsumed_atISNULLANDrevoked_atISNULL'),
            ('user_roles_active', 'user_roles', 'user_id,role_id', 'revoked_atISNULL'),
            ('role_permissions_active', 'role_permissions', 'role_id,permission_id', 'revoked_atISNULL')
        ) AS manifest(index_name, table_name, keys, predicate)
    LOOP
        SELECT (SELECT string_agg(pg_catalog.pg_get_indexdef(idx.indexrelid, position_number, true),
                                  ',' ORDER BY position_number)
                FROM pg_catalog.generate_series(1, idx.indnkeyatts) AS positions(position_number)) AS keys,
               regexp_replace(COALESCE(pg_catalog.pg_get_expr(idx.indpred, idx.indrelid), ''),
                              '::text|[()[:space:]]', '', 'g') AS predicate
        INTO index_found
        FROM pg_catalog.pg_index AS idx
        WHERE idx.indexrelid = pg_catalog.to_regclass('identity.' || expected.index_name)
          AND idx.indrelid = pg_catalog.to_regclass('identity.' || expected.table_name)
          AND idx.indisunique;
        IF NOT FOUND OR index_found.keys <> expected.keys OR index_found.predicate <> expected.predicate THEN
            RAISE EXCEPTION 'Unexpected unique index: %', expected.index_name;
        END IF;
    END LOOP;

    FOR expected IN
        SELECT * FROM (VALUES
            ('identity.auth_sessions_user', 'identity.auth_sessions', 'user_id,absolute_expires_at'),
            ('identity.session_tokens_expiry', 'identity.session_tokens', 'expires_at'),
            ('identity.account_tokens_user', 'identity.account_tokens', 'user_id,purpose'),
            ('identity.account_tokens_expiry', 'identity.account_tokens', 'expires_at'),
            ('identity.role_permissions_role', 'identity.role_permissions', 'role_id,granted_at'),
            ('identity.role_permissions_permission', 'identity.role_permissions', 'permission_id'),
            ('identity.role_permissions_grantor', 'identity.role_permissions', 'granted_by'),
            ('identity.role_permissions_revoker', 'identity.role_permissions', 'revoked_by'),
            ('identity.user_roles_user', 'identity.user_roles', 'user_id,granted_at'),
            ('identity.user_roles_role', 'identity.user_roles', 'role_id'),
            ('identity.user_roles_grantor', 'identity.user_roles', 'granted_by'),
            ('identity.user_roles_revoker', 'identity.user_roles', 'revoked_by'),
            ('audit.events_request', 'audit.events', 'request_id'),
            ('audit.events_actor', 'audit.events', 'actor_user_id,occurred_at'),
            ('audit.events_target', 'audit.events', 'target_ref,occurred_at'),
            ('audit.events_time', 'audit.events', 'occurred_at,id')
        ) AS manifest(index_name, table_name, keys)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_index AS idx
            WHERE idx.indexrelid = pg_catalog.to_regclass(expected.index_name)
              AND idx.indrelid = pg_catalog.to_regclass(expected.table_name)
              AND NOT idx.indisunique AND idx.indpred IS NULL
              AND expected.keys = (
                  SELECT string_agg(pg_catalog.pg_get_indexdef(idx.indexrelid, key_number, true),
                                    ',' ORDER BY key_number)
                  FROM pg_catalog.generate_series(1, idx.indnkeyatts) AS keys(key_number)
              )
        ) THEN
            RAISE EXCEPTION 'Missing or incorrect supporting index: %', expected.index_name;
        END IF;
    END LOOP;

    IF (SELECT count(*) FROM pg_catalog.pg_proc WHERE pronamespace = ANY(schemas)) <> 8 THEN
        RAISE EXCEPTION 'Unexpected number of IAM functions';
    END IF;
    FOR expected IN
        SELECT * FROM (VALUES
            ('identity.has_permission(bytea,text)'), ('identity.guard_session_change()'),
            ('identity.guard_token_change()'), ('identity.guard_account_version()'),
            ('identity.invalidate_credentials()'), ('audit.record_grant_change()'),
            ('audit.reject_mutation()'), ('audit.record_identity_change()')
        ) AS manifest(signature)
    LOOP
        routine_id := pg_catalog.to_regprocedure(expected.signature);
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_proc AS routine
            WHERE routine.oid = routine_id AND routine.proowner = owner_id AND NOT routine.prosecdef
              AND routine.prokind = 'f' AND NOT routine.proretset
              AND routine.prorettype = CASE WHEN expected.signature = 'identity.has_permission(bytea,text)'
                  THEN 'pg_catalog.bool'::regtype ELSE 'pg_catalog.trigger'::regtype END
              AND routine.proconfig = ARRAY['search_path=pg_catalog, pg_temp']
              AND NOT pg_catalog.has_function_privilege('wsn_app', routine.oid, 'EXECUTE')
              AND NOT EXISTS (
                  SELECT 1 FROM pg_catalog.aclexplode(
                      COALESCE(routine.proacl, pg_catalog.acldefault('f', routine.proowner))
                  ) AS rights WHERE rights.grantee <> owner_id
              )
        ) THEN
            RAISE EXCEPTION 'Missing or unsafe IAM function: %', expected.signature;
        END IF;
    END LOOP;

    -- PostgreSQL 17 tgtype bits: ROW 1, BEFORE 2, INSERT 4, DELETE 8, UPDATE 16, TRUNCATE 32.
    IF (SELECT count(*) FROM pg_catalog.pg_trigger AS binding
        JOIN pg_catalog.pg_class AS relation ON relation.oid = binding.tgrelid
        WHERE relation.relnamespace = ANY(schemas) AND NOT binding.tgisinternal) <> 16 THEN
        RAISE EXCEPTION 'Unexpected number of IAM triggers';
    END IF;
    FOR expected IN
        SELECT * FROM (VALUES
            ('audit.events', 'events_append_only', 'audit.reject_mutation()', 58),
            ('identity.user_roles', 'user_roles_keep_history', 'audit.reject_mutation()', 42),
            ('identity.role_permissions', 'role_permissions_keep_history', 'audit.reject_mutation()', 42),
            ('identity.user_roles', 'user_roles_audit', 'audit.record_grant_change()', 21),
            ('identity.role_permissions', 'role_permissions_audit', 'audit.record_grant_change()', 21),
            ('identity.users', 'users_guard_version', 'identity.guard_account_version()', 19),
            ('identity.password_credentials', 'credentials_invalidate', 'identity.invalidate_credentials()', 29),
            ('identity.auth_sessions', 'session_changes', 'identity.guard_session_change()', 19),
            ('identity.session_tokens', 'session_token_changes', 'identity.guard_token_change()', 19),
            ('identity.account_tokens', 'account_token_changes', 'identity.guard_token_change()', 19),
            ('identity.users', 'users_created', 'audit.record_identity_change()', 5),
            ('identity.users', 'users_security_changed', 'audit.record_identity_change()', 17),
            ('identity.roles', 'roles_changed', 'audit.record_identity_change()', 21),
            ('identity.permissions', 'permissions_changed', 'audit.record_identity_change()', 21),
            ('identity.auth_sessions', 'sessions_opened', 'audit.record_identity_change()', 5),
            ('identity.auth_sessions', 'sessions_revoked', 'audit.record_identity_change()', 17)
        ) AS manifest(table_name, trigger_name, signature, trigger_bits)
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_catalog.pg_trigger
            WHERE tgrelid = pg_catalog.to_regclass(expected.table_name)
              AND tgname = expected.trigger_name AND tgenabled IN ('O', 'A')
              AND NOT tgisinternal AND tgtype = expected.trigger_bits
              AND tgfoid = pg_catalog.to_regprocedure(expected.signature)
        ) THEN
            RAISE EXCEPTION 'Missing, disabled or misconfigured trigger: %', expected.trigger_name;
        END IF;
    END LOOP;
    RAISE NOTICE 'Migration 002: IAM catalog and privilege checks passed';
END;
$verify$;
COMMIT;
