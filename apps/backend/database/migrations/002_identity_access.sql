BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;

DO $guard$
BEGIN
    IF pg_catalog.current_database() <> 'wsn_dev' OR CURRENT_USER <> 'wsn_owner' THEN
        RAISE EXCEPTION 'Migration 002 requires wsn_dev and effective role wsn_owner';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_database
        WHERE datname = pg_catalog.current_database() AND datdba = 'wsn_owner'::regrole
    ) OR (SELECT count(*) FROM pg_catalog.pg_namespace
        WHERE nspname IN ('identity', 'ref', 'reporting', 'sensitive', 'alerting', 'audit', 'api')
          AND nspowner = 'wsn_owner'::regrole) <> 7
       OR EXISTS (
           SELECT 1 FROM pg_catalog.pg_depend AS dependency
           WHERE dependency.refclassid = 'pg_catalog.pg_namespace'::regclass
             AND dependency.refobjid IN ('identity'::regnamespace, 'audit'::regnamespace)
       ) THEN
        RAISE EXCEPTION 'Expected Migration 001 ownership and empty identity/audit schemas';
    END IF;


    IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_roles
        WHERE rolname = 'wsn_app' AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls
          AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication
    ) OR EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members WHERE member = 'wsn_app'::regrole)
      OR pg_catalog.has_schema_privilege('wsn_app', 'identity', 'USAGE, CREATE')
      OR pg_catalog.has_schema_privilege('wsn_app', 'audit', 'USAGE, CREATE') THEN
        RAISE EXCEPTION 'Review wsn_app privileges before Migration 002';
    END IF;
END;
$guard$;

CREATE TABLE identity.users (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    email text NOT NULL CHECK (length(email) <= 254 AND email ~ '^[^[:space:]@]+@[^[:space:]@]+$'),
    username text NOT NULL UNIQUE CHECK (username COLLATE "C" ~ '^[a-z0-9_]{3,30}$'),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'active', 'suspended', 'deactivated')),
    credential_version bigint NOT NULL DEFAULT 1 CHECK (credential_version > 0),
    email_verified_at timestamptz,
    last_login_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    CHECK (updated_at >= created_at)
);
CREATE UNIQUE INDEX users_email_unique ON identity.users (lower(email));

CREATE TABLE identity.user_profiles (
    user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE RESTRICT,
    display_name text NOT NULL CHECK (length(display_name) <= 100 AND display_name ~ '[^[:space:]]'),
    phone text CHECK (phone ~ '^[+][1-9][0-9]{1,14}$'),
    bio text CHECK (length(bio) BETWEEN 1 AND 1000),
    locality text CHECK (locality ~ '[^[:space:]]'),
    account_kind text NOT NULL DEFAULT 'individual' CHECK (account_kind IN ('individual', 'organization')),
    updated_at timestamptz NOT NULL DEFAULT statement_timestamp()
);


CREATE TABLE identity.password_credentials (
    user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE RESTRICT,
    password_hash text NOT NULL,
    changed_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    -- PHC envelope only: algorithm, optional version, parameters, salt and digest.
    CONSTRAINT password_hash_phc_shape CHECK (
        password_hash COLLATE "C" ~ '^[$][a-z0-9-]+[$](v=[0-9]+[$])?[a-z0-9-]+=[A-Za-z0-9+./-]+(,[a-z0-9-]+=[A-Za-z0-9+./-]+)*[$][A-Za-z0-9+/]+[$][A-Za-z0-9+/]+$'
    )
);

CREATE TABLE identity.auth_sessions (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
    credential_version bigint NOT NULL CHECK (credential_version > 0),
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    idle_expires_at timestamptz NOT NULL,
    absolute_expires_at timestamptz NOT NULL,
    revoked_at timestamptz,
    revocation_reason text,
    CHECK (created_at < idle_expires_at AND idle_expires_at <= absolute_expires_at AND isfinite(absolute_expires_at)),
    CHECK ((revoked_at IS NULL) = (revocation_reason IS NULL)),
    CHECK (revoked_at >= created_at AND isfinite(revoked_at)),
    CHECK (revocation_reason ~ '^[a-z][a-z0-9_]{0,63}$')
);
CREATE INDEX auth_sessions_user ON identity.auth_sessions (user_id, absolute_expires_at);

CREATE TABLE identity.session_tokens (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    session_id uuid NOT NULL REFERENCES identity.auth_sessions(id) ON DELETE RESTRICT,
    kind text NOT NULL CHECK (kind IN ('access', 'refresh')),
    generation integer NOT NULL CHECK (generation >= 0),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    issued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    revoked_at timestamptz,
    UNIQUE (session_id, kind, generation),
    CHECK (issued_at < expires_at AND isfinite(expires_at)),
    CHECK (consumed_at IS NULL OR (kind = 'refresh' AND consumed_at >= issued_at AND consumed_at < expires_at)),
    CHECK (revoked_at >= issued_at AND isfinite(revoked_at))
);
CREATE UNIQUE INDEX session_tokens_live_refresh ON identity.session_tokens (session_id)
    WHERE kind = 'refresh' AND consumed_at IS NULL AND revoked_at IS NULL;
CREATE INDEX session_tokens_expiry ON identity.session_tokens (expires_at);

CREATE TABLE identity.account_tokens (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
    purpose text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
    credential_version bigint NOT NULL CHECK (credential_version > 0),
    token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
    issued_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    expires_at timestamptz NOT NULL,
    consumed_at timestamptz,
    CHECK (issued_at < expires_at AND isfinite(expires_at)),
    CHECK (consumed_at >= issued_at AND consumed_at < expires_at)
);
CREATE INDEX account_tokens_user ON identity.account_tokens (user_id, purpose);
CREATE INDEX account_tokens_expiry ON identity.account_tokens (expires_at);

CREATE TABLE identity.roles (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    code text COLLATE "C" NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]{0,63}$'),
    label text NOT NULL CHECK (label ~ '[^[:space:]]'),
    enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE identity.permissions (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    code text COLLATE "C" NOT NULL UNIQUE CHECK (code ~ '^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)+$'),
    description text NOT NULL CHECK (description ~ '[^[:space:]]')
);


CREATE TABLE identity.role_permissions (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    role_id uuid NOT NULL REFERENCES identity.roles(id) ON DELETE RESTRICT,
    permission_id uuid NOT NULL REFERENCES identity.permissions(id) ON DELETE RESTRICT,
    granted_by uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
    granted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    grant_reason text NOT NULL CHECK (grant_reason ~ '^[a-z][a-z0-9_]{0,63}$'),
    revoked_by uuid REFERENCES identity.users(id) ON DELETE RESTRICT,
    revoked_at timestamptz,
    revocation_reason text CHECK (revocation_reason ~ '^[a-z][a-z0-9_]{0,63}$'),
    CHECK (num_nonnulls(revoked_by, revoked_at, revocation_reason) IN (0, 3)),
    CHECK (revoked_at >= granted_at AND isfinite(revoked_at))
);
CREATE UNIQUE INDEX role_permissions_active ON identity.role_permissions (role_id, permission_id)
    WHERE revoked_at IS NULL;
CREATE INDEX role_permissions_role ON identity.role_permissions (role_id, granted_at);
CREATE INDEX role_permissions_permission ON identity.role_permissions (permission_id);
CREATE INDEX role_permissions_grantor ON identity.role_permissions (granted_by);
CREATE INDEX role_permissions_revoker ON identity.role_permissions (revoked_by);

CREATE TABLE identity.user_roles (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
    role_id uuid NOT NULL REFERENCES identity.roles(id) ON DELETE RESTRICT,
    granted_by uuid NOT NULL REFERENCES identity.users(id) ON DELETE RESTRICT,
    granted_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    grant_reason text NOT NULL CHECK (grant_reason ~ '^[a-z][a-z0-9_]{0,63}$'),
    revoked_by uuid REFERENCES identity.users(id) ON DELETE RESTRICT,
    revoked_at timestamptz,
    revocation_reason text CHECK (revocation_reason ~ '^[a-z][a-z0-9_]{0,63}$'),
    CHECK (granted_by <> user_id),
    CHECK (num_nonnulls(revoked_by, revoked_at, revocation_reason) IN (0, 3)),
    CHECK (revoked_at >= granted_at AND isfinite(revoked_at))
);
CREATE UNIQUE INDEX user_roles_active ON identity.user_roles (user_id, role_id)
    WHERE revoked_at IS NULL;
CREATE INDEX user_roles_user ON identity.user_roles (user_id, granted_at);
CREATE INDEX user_roles_role ON identity.user_roles (role_id);
CREATE INDEX user_roles_grantor ON identity.user_roles (granted_by);
CREATE INDEX user_roles_revoker ON identity.user_roles (revoked_by);

-- No free-form payload, credential, email, phone, or wildlife coordinates.
CREATE TABLE audit.events (
    id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
    occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Only a trusted request writer can supply correlation. Storage has no request context.
    request_id uuid,
    actor_user_id uuid REFERENCES identity.users(id) ON DELETE RESTRICT,
    service_code text CHECK (service_code ~ '^[a-z][a-z0-9_]{0,63}$'),
    operation text NOT NULL CHECK (operation ~ '^[a-z][a-z0-9_]*[.][a-z][a-z0-9_]*$'),
    target_ref uuid,
    reason_code text NOT NULL CHECK (reason_code ~ '^[a-z][a-z0-9_]{0,63}$'),
    outcome text NOT NULL CHECK (outcome IN ('allowed', 'denied', 'failed')),
    CHECK (num_nonnulls(actor_user_id, service_code) = 1),
    CONSTRAINT events_request_context CHECK (
        (service_code IS NOT DISTINCT FROM 'identity_storage') = (request_id IS NULL)
    )
);
CREATE INDEX events_request ON audit.events (request_id);
CREATE INDEX events_actor ON audit.events (actor_user_id, occurred_at);
CREATE INDEX events_target ON audit.events (target_ref, occurred_at);
CREATE INDEX events_time ON audit.events (occurred_at, id);


CREATE FUNCTION identity.has_permission(access_proof bytea, requested_code text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, pg_temp
BEGIN ATOMIC
    SELECT EXISTS (
        SELECT 1
        FROM identity.session_tokens AS token
        JOIN identity.auth_sessions AS session ON session.id = token.session_id
        JOIN identity.users AS account ON account.id = session.user_id
        JOIN identity.user_roles AS assignment ON assignment.user_id = account.id
        JOIN identity.roles AS bundle ON bundle.id = assignment.role_id
        JOIN identity.role_permissions AS membership ON membership.role_id = bundle.id
        JOIN identity.permissions AS permission ON permission.id = membership.permission_id
        WHERE octet_length(access_proof) = 32
          AND token.token_hash = pg_catalog.sha256(access_proof)
          AND token.kind = 'access' AND token.revoked_at IS NULL
          AND token.issued_at <= statement_timestamp() AND token.expires_at > statement_timestamp()
          AND session.revoked_at IS NULL AND session.created_at <= statement_timestamp()
          AND session.idle_expires_at > statement_timestamp()
          AND session.absolute_expires_at > statement_timestamp()
          AND account.status = 'active' AND account.credential_version = session.credential_version
          AND assignment.revoked_at IS NULL AND assignment.granted_at <= statement_timestamp()
          AND bundle.enabled
          AND membership.revoked_at IS NULL AND membership.granted_at <= statement_timestamp()
          AND permission.code = requested_code
    );
END;


CREATE FUNCTION identity.guard_session_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    IF OLD.revoked_at IS NOT NULL OR
       (NEW.id, NEW.user_id, NEW.credential_version, NEW.created_at, NEW.absolute_expires_at)
       IS DISTINCT FROM
       (OLD.id, OLD.user_id, OLD.credential_version, OLD.created_at, OLD.absolute_expires_at)
       OR (OLD.idle_expires_at <= statement_timestamp() AND NEW.idle_expires_at > OLD.idle_expires_at) THEN
        RAISE EXCEPTION 'Invalid session change';
    END IF;
    RETURN NEW;
END;
$body$;

CREATE TRIGGER session_changes BEFORE UPDATE ON identity.auth_sessions
    FOR EACH ROW EXECUTE FUNCTION identity.guard_session_change();

CREATE FUNCTION identity.guard_token_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    IF OLD.consumed_at IS NOT NULL
       OR (to_jsonb(OLD) - 'consumed_at' - 'revoked_at') IS DISTINCT FROM
          (to_jsonb(NEW) - 'consumed_at' - 'revoked_at') THEN
        RAISE EXCEPTION 'Only token consumption or revocation is allowed';
    END IF;
    IF TG_TABLE_NAME = 'session_tokens' THEN
        IF OLD.revoked_at IS NOT NULL THEN
            RAISE EXCEPTION 'Revoked token cannot change';
        END IF;
    END IF;
    RETURN NEW;
END;
$body$;

CREATE TRIGGER session_token_changes BEFORE UPDATE ON identity.session_tokens
    FOR EACH ROW EXECUTE FUNCTION identity.guard_token_change();
CREATE TRIGGER account_token_changes BEFORE UPDATE ON identity.account_tokens
    FOR EACH ROW EXECUTE FUNCTION identity.guard_token_change();

CREATE FUNCTION audit.reject_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    RAISE EXCEPTION 'Historical records cannot be rewritten or removed';
END;
$body$;

CREATE TRIGGER events_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.events
    FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_mutation();
CREATE TRIGGER user_roles_keep_history BEFORE DELETE OR TRUNCATE ON identity.user_roles
    FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_mutation();
CREATE TRIGGER role_permissions_keep_history BEFORE DELETE OR TRUNCATE ON identity.role_permissions
    FOR EACH STATEMENT EXECUTE FUNCTION audit.reject_mutation();

CREATE FUNCTION audit.record_grant_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
DECLARE
    revocation_fields CONSTANT text[] := ARRAY['revoked_by', 'revoked_at', 'revocation_reason'];
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.revoked_at IS NOT NULL THEN
            RAISE EXCEPTION 'A new grant must be active';
        END IF;
    ELSIF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
       OR (to_jsonb(NEW) - revocation_fields) <> (to_jsonb(OLD) - revocation_fields) THEN
        RAISE EXCEPTION 'Only a single revocation is allowed';
    END IF;

    -- target_ref identifies the grant episode. Its granted_by/revoked_by fields
    -- are row attribution, not independently authenticated human identities.
    INSERT INTO audit.events (service_code, operation, target_ref, reason_code, outcome)
    VALUES ('identity_storage',
            TG_TABLE_NAME || CASE WHEN TG_OP = 'INSERT' THEN '.granted' ELSE '.revoked' END,
            NEW.id, COALESCE(NEW.revocation_reason, NEW.grant_reason), 'allowed');
    RETURN NEW;
END;
$body$;

CREATE TRIGGER user_roles_audit AFTER INSERT OR UPDATE ON identity.user_roles
    FOR EACH ROW EXECUTE FUNCTION audit.record_grant_change();
CREATE TRIGGER role_permissions_audit AFTER INSERT OR UPDATE ON identity.role_permissions
    FOR EACH ROW EXECUTE FUNCTION audit.record_grant_change();

CREATE FUNCTION identity.guard_account_version() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    IF NEW.credential_version < OLD.credential_version THEN
        RAISE EXCEPTION 'Credential version cannot decrease';
    END IF;
    IF NEW.status <> OLD.status OR NEW.email <> OLD.email THEN
        NEW.credential_version := OLD.credential_version + 1;
    END IF;
    IF NEW.email <> OLD.email THEN
        NEW.email_verified_at := NULL;
    END IF;
    NEW.updated_at := clock_timestamp();
    RETURN NEW;
END;
$body$;

CREATE TRIGGER users_guard_version BEFORE UPDATE ON identity.users
    FOR EACH ROW EXECUTE FUNCTION identity.guard_account_version();

CREATE FUNCTION identity.invalidate_credentials() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.user_id <> OLD.user_id THEN
        RAISE EXCEPTION 'Cannot transfer credentials';
    END IF;
    UPDATE identity.users SET credential_version = credential_version + 1
    WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.user_id ELSE NEW.user_id END;
    RETURN NULL;
END;
$body$;

CREATE TRIGGER credentials_invalidate AFTER INSERT OR UPDATE OR DELETE ON identity.password_credentials
    FOR EACH ROW EXECUTE FUNCTION identity.invalidate_credentials();

CREATE FUNCTION audit.record_identity_change() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog, pg_temp AS $body$
BEGIN
    INSERT INTO audit.events (service_code, operation, target_ref, reason_code, outcome)
    VALUES ('identity_storage', TG_TABLE_NAME || '.' || lower(TG_OP),
            NEW.id, TG_ARGV[0], 'allowed');
    RETURN NULL;
END;
$body$;

CREATE TRIGGER users_created AFTER INSERT ON identity.users
    FOR EACH ROW EXECUTE FUNCTION audit.record_identity_change('account_created');
CREATE TRIGGER users_security_changed AFTER UPDATE ON identity.users
    FOR EACH ROW WHEN (OLD.credential_version <> NEW.credential_version)
    EXECUTE FUNCTION audit.record_identity_change('security_version_changed');
CREATE TRIGGER roles_changed AFTER INSERT OR UPDATE ON identity.roles
    FOR EACH ROW EXECUTE FUNCTION audit.record_identity_change('role_changed');
CREATE TRIGGER permissions_changed AFTER INSERT OR UPDATE ON identity.permissions
    FOR EACH ROW EXECUTE FUNCTION audit.record_identity_change('permission_changed');
CREATE TRIGGER sessions_opened AFTER INSERT ON identity.auth_sessions
    FOR EACH ROW EXECUTE FUNCTION audit.record_identity_change('session_opened');
CREATE TRIGGER sessions_revoked AFTER UPDATE OF revoked_at ON identity.auth_sessions
    FOR EACH ROW WHEN (OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL)
    EXECUTE FUNCTION audit.record_identity_change('session_revoked');

REVOKE ALL ON TABLE identity.users, identity.user_profiles, identity.password_credentials,
    identity.auth_sessions, identity.session_tokens, identity.account_tokens,
    identity.roles, identity.permissions, identity.role_permissions, identity.user_roles,
    audit.events FROM PUBLIC, wsn_app;

REVOKE ALL ON FUNCTION identity.has_permission(bytea, text), audit.reject_mutation(),
    audit.record_grant_change(), identity.guard_account_version(), identity.invalidate_credentials(),
    identity.guard_session_change(), identity.guard_token_change(),
    audit.record_identity_change() FROM PUBLIC, wsn_app;

DO $acl$
BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_catalog.pg_class AS relation
        CROSS JOIN LATERAL pg_catalog.aclexplode(relation.relacl) AS privilege
        WHERE relation.relnamespace IN ('identity'::regnamespace, 'audit'::regnamespace)
          AND privilege.grantee <> relation.relowner
    ) OR EXISTS (
        SELECT 1 FROM pg_catalog.pg_proc AS routine
        CROSS JOIN LATERAL pg_catalog.aclexplode(
            COALESCE(routine.proacl, pg_catalog.acldefault('f', routine.proowner))
        ) AS privilege
        WHERE routine.pronamespace IN ('identity'::regnamespace, 'audit'::regnamespace)
          AND privilege.grantee <> routine.proowner
    ) THEN
        RAISE EXCEPTION 'Unexpected IAM privileges: review creator defaults';
    END IF;
END;
$acl$;
COMMIT;
