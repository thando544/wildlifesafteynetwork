BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

DO $tests$
DECLARE
    actor uuid;
    subject uuid;
    first_role uuid;
    second_role uuid;
    read_permission uuid;
    review_permission uuid;
    grant_episode uuid;
    permission_episode uuid;
    -- Synthetic encoding only. Version and costs from RFC 9106 §5.3, not WSN settings.
    phc_sample CONSTANT text := '$argon2id$v=19$m=32,t=3,p=4$AAECAwQFBgcICQoLDA0ODw$AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8';
    malformed text;
    fixture_request CONSTANT uuid := '00000000-0000-4000-8000-000000000002';
    family uuid;
    proof bytea := pg_catalog.sha256(pg_catalog.uuid_send(pg_catalog.gen_random_uuid()));
    expired_proof bytea := pg_catalog.sha256(pg_catalog.uuid_send(pg_catalog.gen_random_uuid()));
    issued timestamptz := statement_timestamp();
BEGIN
    IF pg_catalog.current_database() <> 'wsn_iam_test' OR CURRENT_USER <> 'wsn_owner'
       OR SESSION_USER <> 'wsn_owner' OR current_setting('wsn.test_suite', true) IS DISTINCT FROM 'iam_002' THEN
        RAISE EXCEPTION 'Requires isolated IAM test database, test sentinel and owner login';
    END IF;

    INSERT INTO identity.users (email, username, status)
    VALUES ('reviewer@example.invalid', 'reviewer', 'active') RETURNING id INTO actor;
    INSERT INTO identity.users (email, username)
    VALUES ('sample@example.invalid', 'sample') RETURNING id INTO subject;
    IF NOT EXISTS (SELECT 1 FROM identity.users WHERE id = subject AND status = 'pending') THEN
        RAISE EXCEPTION 'Account did not start pending';
    END IF;
    BEGIN
        INSERT INTO identity.users (email, username) VALUES ('SAMPLE@example.invalid', 'other');
        RAISE EXCEPTION 'Duplicate email accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO identity.users (email, username) VALUES ('other@example.invalid', 'sample');
        RAISE EXCEPTION 'Duplicate username accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    BEGIN
        UPDATE identity.users SET status = 'other' WHERE id = subject;
        RAISE EXCEPTION 'Unknown lifecycle state accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO identity.user_profiles (user_id, display_name) VALUES (gen_random_uuid(), 'Orphan');
        RAISE EXCEPTION 'Orphan profile accepted';
    EXCEPTION WHEN foreign_key_violation THEN NULL;
    END;
    INSERT INTO identity.user_profiles (user_id, display_name) VALUES (subject, 'Sample');
    FOREACH malformed IN ARRAY ARRAY[
        'not_encoded', '$fixture$not$a-verifier', phc_sample || '$extra',
        replace(phc_sample, split_part(phc_sample, '$', 5), ''),
        replace(phc_sample, split_part(phc_sample, '$', 6), ''),
        replace(phc_sample, 'v=19', 'v=invalid'), phc_sample || ' '
    ] LOOP
        BEGIN
            INSERT INTO identity.password_credentials (user_id, password_hash) VALUES (subject, malformed);
            RAISE EXCEPTION 'Malformed credential encoding accepted';
        EXCEPTION WHEN check_violation THEN NULL;
        END;
    END LOOP;
    UPDATE identity.users SET status = 'active' WHERE id = subject;
    INSERT INTO identity.auth_sessions (user_id, credential_version, idle_expires_at, absolute_expires_at)
    SELECT id, credential_version, issued + interval '1 hour', issued + interval '2 hours'
    FROM identity.users WHERE id = subject RETURNING id INTO family;
    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, expires_at)
    VALUES (family, 'access', 0, sha256(proof), issued + interval '10 minutes');

    IF identity.has_permission(proof, 'test.read') OR identity.has_permission(NULL, 'test.read') THEN
        RAISE EXCEPTION 'Expected default denial';
    END IF;
    INSERT INTO identity.roles (code, label, enabled) VALUES ('super_admin', 'Test only', true)
    RETURNING id INTO first_role;
    INSERT INTO identity.roles (code, label) VALUES ('reviewer', 'Test only') RETURNING id INTO second_role;
    INSERT INTO identity.permissions (code, description) VALUES ('test.read', 'Test only')
    RETURNING id INTO read_permission;
    INSERT INTO identity.permissions (code, description) VALUES ('test.review', 'Test only')
    RETURNING id INTO review_permission;
    INSERT INTO identity.permissions (code, description) VALUES ('report.read_sensitive_location', 'Test only');
    INSERT INTO identity.role_permissions (role_id, permission_id, granted_by, grant_reason)
    VALUES (first_role, read_permission, actor, 'fixture'), (second_role, review_permission, actor, 'fixture');
    BEGIN
        INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
        VALUES (subject, first_role, subject, 'fixture');
        RAISE EXCEPTION 'Self-grant accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
    VALUES (subject, first_role, actor, 'fixture') RETURNING id INTO grant_episode;
    INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
    VALUES (subject, second_role, actor, 'fixture');
    BEGIN
        INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
        VALUES (subject, first_role, actor, 'fixture');
        RAISE EXCEPTION 'Duplicate live grant accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    IF NOT identity.has_permission(proof, 'test.read') OR identity.has_permission(proof, 'test.review')
       OR identity.has_permission(proof, 'report.read_sensitive_location') THEN
        RAISE EXCEPTION 'Disabled role, missing permission, or implicit administrator privilege';
    END IF;
    UPDATE identity.roles SET enabled = true WHERE id = second_role;
    IF NOT identity.has_permission(proof, 'test.read') OR NOT identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Multiple active roles did not combine';
    END IF;

    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, issued_at, expires_at)
    VALUES (family, 'access', 1, sha256(expired_proof), issued - interval '1 minute', issued);
    IF identity.has_permission(expired_proof, 'test.read') OR identity.has_permission(sha256(proof), 'test.read') THEN
        RAISE EXCEPTION 'Expired proof or stored digest accepted';
    END IF;
    UPDATE identity.user_roles SET revoked_at = issued, revoked_by = actor, revocation_reason = 'fixture'
    WHERE id = grant_episode;
    IF identity.has_permission(proof, 'test.read') OR NOT identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Revocation did not isolate the affected permission';
    END IF;
    BEGIN
        UPDATE identity.user_roles SET revoked_at = NULL, revoked_by = NULL, revocation_reason = NULL
        WHERE id = grant_episode;
        RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Grant history rewritten';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;
    INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
    VALUES (subject, first_role, actor, 'regrant');
    IF (SELECT count(*) FROM identity.user_roles WHERE user_id = subject AND role_id = first_role) <> 2
       OR NOT identity.has_permission(proof, 'test.read') THEN
        RAISE EXCEPTION 'Regrant lost history';
    END IF;
    UPDATE identity.role_permissions SET revoked_at = issued, revoked_by = actor, revocation_reason = 'fixture_revoked'
    WHERE role_id = first_role RETURNING id INTO permission_episode;
    IF identity.has_permission(proof, 'test.read') THEN
        RAISE EXCEPTION 'Revoked bundle permission still effective';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM identity.user_roles
                   WHERE id = grant_episode AND granted_by = actor AND revoked_by = actor)
       OR NOT EXISTS (SELECT 1 FROM identity.role_permissions
                      WHERE id = permission_episode AND granted_by = actor AND revoked_by = actor) THEN
        RAISE EXCEPTION 'Grant episode lost row attribution';
    END IF;
    IF (SELECT count(*) FROM audit.events WHERE target_ref IN (grant_episode, permission_episode)) <> 4
       OR EXISTS (
           SELECT * FROM (VALUES
               (grant_episode, 'user_roles.granted', 'fixture'),
               (grant_episode, 'user_roles.revoked', 'fixture'),
               (permission_episode, 'role_permissions.granted', 'fixture'),
               (permission_episode, 'role_permissions.revoked', 'fixture_revoked')
           ) AS expected(target_ref, operation, reason_code)
           EXCEPT
           SELECT target_ref, operation, reason_code FROM audit.events
           WHERE service_code = 'identity_storage' AND actor_user_id IS NULL
             AND request_id IS NULL AND outcome = 'allowed'
       ) THEN
        RAISE EXCEPTION 'Missing, duplicate or misattributed grant transition';
    END IF;
    BEGIN
        INSERT INTO audit.events (request_id, operation, reason_code, outcome)
        VALUES (fixture_request, 'test.invalid', 'fixture', 'denied');
        RAISE EXCEPTION 'Unattributed event accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO audit.events (service_code, actor_user_id, operation, reason_code, outcome)
        VALUES ('identity_storage', actor, 'test.invalid', 'fixture', 'allowed');
        RAISE EXCEPTION 'Storage event claimed a human actor';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO audit.events (service_code, request_id, operation, reason_code, outcome)
        VALUES ('identity_storage', fixture_request, 'test.invalid', 'fixture', 'allowed');
        RAISE EXCEPTION 'Storage event claimed request context';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO audit.events (actor_user_id, operation, reason_code, outcome)
        VALUES (actor, 'test.invalid', 'fixture', 'denied');
        RAISE EXCEPTION 'Human event accepted without request correlation';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
        INSERT INTO audit.events (service_code, operation, reason_code, outcome)
        VALUES ('test_service', 'test.invalid', 'fixture', 'failed');
        RAISE EXCEPTION 'Non-storage service event accepted without request correlation';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    -- Exercise the storage contract only; there is no authentication or request writer here.
    INSERT INTO audit.events (request_id, actor_user_id, service_code, operation, reason_code, outcome)
    VALUES (fixture_request, actor, NULL, 'test.decision', 'fixture', 'denied'),
           (fixture_request, NULL, 'test_service', 'test.operation', 'fixture', 'failed');
    IF (SELECT count(DISTINCT id) FROM audit.events WHERE request_id = fixture_request) <> 2 THEN
        RAISE EXCEPTION 'Separate events could not share one request identifier';
    END IF;
    BEGIN
        UPDATE audit.events SET reason_code = 'other' WHERE target_ref = grant_episode;
        RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Audit mutation allowed';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;
    UPDATE identity.auth_sessions SET revoked_at = issued, revocation_reason = 'fixture' WHERE id = family;
    IF identity.has_permission(proof, 'test.review')
       OR NOT EXISTS (SELECT 1 FROM audit.events
                      WHERE target_ref = family AND reason_code = 'session_revoked'
                        AND service_code = 'identity_storage' AND actor_user_id IS NULL AND request_id IS NULL) THEN
        RAISE EXCEPTION 'Session revocation or audit failed';
    END IF;
    BEGIN
        UPDATE identity.auth_sessions SET revoked_at = NULL, revocation_reason = NULL WHERE id = family;
        RAISE EXCEPTION USING ERRCODE = 'P0004', MESSAGE = 'Revoked session reactivated';
    EXCEPTION WHEN raise_exception THEN NULL;
    END;

    INSERT INTO identity.auth_sessions (user_id, credential_version, idle_expires_at, absolute_expires_at)
    SELECT id, credential_version, issued + interval '1 hour', issued + interval '2 hours'
    FROM identity.users WHERE id = subject RETURNING id INTO family;
    proof := sha256(uuid_send(gen_random_uuid()));
    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, expires_at)
    VALUES (family, 'access', 0, sha256(proof), issued + interval '10 minutes');
    IF NOT identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Missing positive session control';
    END IF;
    UPDATE identity.users SET status = 'suspended' WHERE id = subject;
    UPDATE identity.users SET status = 'active' WHERE id = subject;
    IF identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Reactivation restored a stale session';
    END IF;

    INSERT INTO identity.auth_sessions (user_id, credential_version, created_at, idle_expires_at, absolute_expires_at)
    SELECT id, credential_version, issued - interval '1 hour', issued, issued + interval '1 hour'
    FROM identity.users WHERE id = subject RETURNING id INTO family;
    proof := sha256(uuid_send(gen_random_uuid()));
    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, issued_at, expires_at)
    VALUES (family, 'access', 0, sha256(proof), issued - interval '1 minute', issued + interval '10 minutes');
    IF identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Idle-expired family accepted';
    END IF;

    INSERT INTO identity.auth_sessions (user_id, credential_version, idle_expires_at, absolute_expires_at)
    SELECT id, credential_version, issued + interval '1 hour', issued + interval '2 hours'
    FROM identity.users WHERE id = subject RETURNING id INTO family;
    proof := sha256(uuid_send(gen_random_uuid()));
    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, expires_at)
    VALUES (family, 'refresh', 0, sha256(proof), issued + interval '1 hour');
    IF identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Refresh token treated as access proof';
    END IF;
    BEGIN
        INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, expires_at)
        VALUES (family, 'refresh', 1, sha256(uuid_send(gen_random_uuid())), issued + interval '1 hour');
        RAISE EXCEPTION 'Second live refresh slot accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
    proof := sha256(uuid_send(gen_random_uuid()));
    INSERT INTO identity.session_tokens (session_id, kind, generation, token_hash, expires_at)
    VALUES (family, 'access', 0, sha256(proof), issued + interval '10 minutes');
    IF NOT identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Credential invalidation control was not live';
    END IF;
    INSERT INTO identity.password_credentials (user_id, password_hash) VALUES (subject, phc_sample);
    IF identity.has_permission(proof, 'test.review') THEN
        RAISE EXCEPTION 'Credential change left a session current';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM audit.events
                   WHERE target_ref = subject AND reason_code = 'security_version_changed')
       OR EXISTS (SELECT 1 FROM audit.events
                  WHERE target_ref IN (subject, actor, first_role, second_role, read_permission,
                                       review_permission, family, grant_episode, permission_episode)
                    AND (service_code IS DISTINCT FROM 'identity_storage'
                         OR actor_user_id IS NOT NULL OR request_id IS NOT NULL)) THEN
        RAISE EXCEPTION 'Storage transition missing or confused with request-level evidence';
    END IF;
    RAISE NOTICE 'IAM owner behavior checks passed; rolling back fixtures';
END;
$tests$;
ROLLBACK;
