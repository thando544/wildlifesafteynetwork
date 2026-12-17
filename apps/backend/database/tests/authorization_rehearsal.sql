BEGIN;
SET LOCAL search_path = pg_catalog, pg_temp;
DO $guard$
BEGIN
    IF current_database() <> 'wsn_iam_test' OR current_setting('port') = '5432'
       OR current_setting('wsn.lab_cluster', true) IS DISTINCT FROM
          (SELECT system_identifier::text FROM pg_control_system())
       OR EXISTS (SELECT FROM pg_database WHERE datname = 'wsn_dev')
       OR EXISTS (SELECT FROM identity.users)
    THEN RAISE EXCEPTION 'Fresh isolated cluster required'; END IF;
END
$guard$;

CREATE ROLE lab_projector NOLOGIN;
CREATE ROLE lab_checker NOLOGIN;
CREATE ROLE lab_counter NOLOGIN;

SET LOCAL ROLE wsn_owner;

INSERT INTO identity.users (email, username, status)
VALUES ('actor@example.invalid', 'lab_actor', 'active'), ('subject@example.invalid', 'lab_subject', 'active');
INSERT INTO identity.roles (code, label, enabled) VALUES ('lab_bundle', 'Fixture', true);
INSERT INTO identity.permissions (code, description) VALUES ('lab.review', 'Fixture');
INSERT INTO identity.user_roles (user_id, role_id, granted_by, grant_reason)
SELECT subject.id, bundle.id, actor.id, 'fixture'
FROM identity.users subject, identity.users actor, identity.roles bundle
WHERE subject.username = 'lab_subject' AND actor.username = 'lab_actor';
INSERT INTO identity.role_permissions (role_id, permission_id, granted_by, grant_reason)
SELECT bundle.id, permission.id, actor.id, 'fixture'
FROM identity.roles bundle, identity.permissions permission, identity.users actor
WHERE actor.username = 'lab_actor';
INSERT INTO identity.auth_sessions (user_id, credential_version, idle_expires_at, absolute_expires_at)
SELECT id, credential_version, statement_timestamp() + interval '10 minutes', statement_timestamp() + interval '20 minutes'
FROM identity.users WHERE username = 'lab_subject';


CREATE TABLE sensitive.lab_points (sample text PRIMARY KEY, exact_point point NOT NULL);
WITH cases(sample, available, human_zone, suppressed, ranger, staff, permitted, purpose) AS (VALUES
    ('inside',           true,  true,  false, false, false, false, false),
    ('outside',          true,  false, false, false, false, false, false),
    ('overlap_boundary', true,  true,  true,  false, false, false, false),
    ('missing_policy',   false, true,  false, false, false, false, false),
    ('unknown_veto',     true,  true,  NULL,  false, false, false, false),
    ('no_staff',         true,  false, false, true,  false, true,  true),
    ('no_permission',    true,  false, false, true,  true,  false, true),
    ('no_purpose',       true,  false, false, true,  true,  true,  false),
    ('not_exceptional',  true,  true,  false, true,  true,  true,  true),
    ('unavailable',      false, false, false, true,  true,  true,  true),
    ('restricted',       true,  true,  true,  true,  true,  true,  true)
), accepted AS (
    INSERT INTO sensitive.lab_points
    SELECT sample, point(0, 0) FROM cases
    WHERE available AND suppressed IS NOT NULL AND human_zone IS NOT NULL
      AND ((NOT ranger AND human_zone AND NOT suppressed)
        OR (ranger AND staff AND permitted AND purpose AND (NOT human_zone OR suppressed)))
    RETURNING sample
)
INSERT INTO audit.events (actor_user_id, request_id, operation, reason_code, outcome)
SELECT id, gen_random_uuid(), 'lab.exception', 'fixture', 'allowed'
FROM accepted, identity.users WHERE sample = 'restricted' AND username = 'lab_subject';
DO $check$
BEGIN

    BEGIN
        INSERT INTO sensitive.lab_points VALUES ('audit_failure', point(0, 0));
        INSERT INTO audit.events (request_id, operation, reason_code, outcome)
        VALUES (gen_random_uuid(), 'lab.exception', 'fixture', 'allowed');
        RAISE EXCEPTION 'Unattributed audit accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    IF (SELECT array_agg(sample ORDER BY sample) FROM sensitive.lab_points)
       IS DISTINCT FROM ARRAY['inside','restricted']
       OR (SELECT count(*) FROM audit.events WHERE operation='lab.exception'
           AND actor_user_id IS NOT NULL AND request_id IS NOT NULL) <> 1
    THEN RAISE EXCEPTION 'Unexpected admission or audit result'; END IF;
END
$check$;

-- F02 independent negative controls. No proposed TTL, real alert data or publication workflow.
CREATE TABLE alerting.lab_candidates (
    area text, admitted boolean, suppressed boolean, safe boolean, fields_ok boolean, abuse_ok boolean,
    media_supplied boolean, media_ok boolean, decision boolean, published boolean, expired boolean,
    policy_approved boolean, expires_at timestamptz, reported text, assessed text, verified boolean
);
INSERT INTO alerting.lab_candidates
SELECT sample, sample <> 'restricted', sample = 'suppressed', sample <> 'unsafe', sample <> 'invalid',
    sample <> 'abuse', sample = 'unchecked_media', false, sample <> 'undecided', sample <> 'withdrawn',
    sample = 'expired', sample <> 'no_policy',
    CASE WHEN sample = 'deadline_passed' THEN statement_timestamp()
         WHEN sample <> 'no_deadline' THEN statement_timestamp() + interval '10 minutes' END,
    'claimed', CASE WHEN sample = 'assessed_only' THEN 'professional' END, sample = 'assessed_only'
FROM unnest(ARRAY['safe-area','restricted','suppressed','unsafe','invalid','abuse','unchecked_media',
     'undecided','withdrawn','expired','no_policy','deadline_passed','no_deadline','assessed_only']) AS sample;
UPDATE alerting.lab_candidates SET decision = false WHERE area = 'assessed_only';

CREATE VIEW api.lab_warnings WITH (security_barrier=true) AS
SELECT area, CASE WHEN verified THEN 'verified' ELSE 'provisional' END AS assessment, reported, assessed
FROM alerting.lab_candidates
WHERE admitted AND NOT suppressed AND safe AND fields_ok AND abuse_ok AND (NOT media_supplied OR media_ok)
  AND decision AND published AND NOT expired AND policy_approved AND isfinite(expires_at)
  AND expires_at > statement_timestamp() AND verified = (assessed IS NOT NULL);
GRANT USAGE ON SCHEMA alerting TO lab_projector;
GRANT SELECT ON alerting.lab_candidates TO lab_projector;

-- Narrow owner only for the real invoker helper's join columns, not its underlying table rows in the API.
GRANT USAGE ON SCHEMA identity TO lab_checker;
GRANT SELECT (session_id, token_hash, kind, revoked_at, issued_at, expires_at) ON identity.session_tokens TO lab_checker;
GRANT SELECT (id, user_id, credential_version, revoked_at, created_at, idle_expires_at, absolute_expires_at)
    ON identity.auth_sessions TO lab_checker;
GRANT SELECT (id, status, credential_version) ON identity.users TO lab_checker;
GRANT SELECT (user_id, role_id, revoked_at, granted_at) ON identity.user_roles TO lab_checker;
GRANT SELECT (id, enabled) ON identity.roles TO lab_checker;
GRANT SELECT (role_id, permission_id, revoked_at, granted_at) ON identity.role_permissions TO lab_checker;
GRANT SELECT (id, code) ON identity.permissions TO lab_checker;
GRANT EXECUTE ON FUNCTION identity.has_permission(bytea,text) TO lab_checker;
CREATE FUNCTION api.lab_check(bytea) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
RETURN session_user = 'lab_iam' AND identity.has_permission($1, 'lab.review');

GRANT USAGE ON SCHEMA audit TO lab_counter;
GRANT SELECT (operation) ON audit.events TO lab_counter;
CREATE FUNCTION api.lab_audit_count() RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
RETURN (SELECT count(operation) FROM audit.events WHERE operation = 'lab.exception' AND session_user = 'lab_audit');

-- Signature markers prove EXECUTE separation only. They neither write reports nor release any point.
CREATE FUNCTION api.lab_submit() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_community';
CREATE FUNCTION api.lab_verify() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_staff';
CREATE FUNCTION api.lab_ranger() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_staff';
CREATE FUNCTION api.lab_withdraw() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_staff';
CREATE FUNCTION api.lab_publish() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_release';
CREATE FUNCTION api.lab_location() RETURNS boolean LANGUAGE sql SECURITY INVOKER
SET search_path = pg_catalog, pg_temp RETURN session_user = 'lab_location';

REVOKE ALL ON FUNCTION api.lab_submit(), api.lab_verify(), api.lab_ranger(), api.lab_withdraw(),
    api.lab_publish(), api.lab_location(), api.lab_check(bytea), api.lab_audit_count() FROM PUBLIC;
GRANT USAGE ON SCHEMA api TO lab_public, lab_community, lab_staff, lab_release, lab_iam, lab_location, lab_audit;
GRANT SELECT ON api.lab_warnings TO lab_public;
GRANT EXECUTE ON FUNCTION api.lab_submit() TO lab_community;
GRANT EXECUTE ON FUNCTION api.lab_verify(), api.lab_ranger(), api.lab_withdraw() TO lab_staff;
GRANT EXECUTE ON FUNCTION api.lab_publish() TO lab_release;
GRANT EXECUTE ON FUNCTION api.lab_location() TO lab_location;
GRANT EXECUTE ON FUNCTION api.lab_check(bytea) TO lab_iam;
GRANT EXECUTE ON FUNCTION api.lab_audit_count() TO lab_audit;
RESET ROLE;
ALTER VIEW api.lab_warnings OWNER TO lab_projector;
ALTER FUNCTION api.lab_check(bytea) OWNER TO lab_checker;
ALTER FUNCTION api.lab_audit_count() OWNER TO lab_counter;
COMMIT;
