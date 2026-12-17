BEGIN;

DO $guard$
BEGIN
    IF pg_catalog.current_database() <> 'wsn_dev' THEN
        RAISE EXCEPTION 'Migration 001 requires database wsn_dev, got %', pg_catalog.current_database();
    END IF;

    IF CURRENT_USER <> 'wsn_owner' THEN
        RAISE EXCEPTION 'Migration 001 requires role wsn_owner, got %', CURRENT_USER;
    END IF;
END;
$guard$;

CREATE SCHEMA identity  AUTHORIZATION wsn_owner;
CREATE SCHEMA ref       AUTHORIZATION wsn_owner;
CREATE SCHEMA reporting AUTHORIZATION wsn_owner;
CREATE SCHEMA sensitive AUTHORIZATION wsn_owner;
CREATE SCHEMA alerting  AUTHORIZATION wsn_owner;
CREATE SCHEMA audit     AUTHORIZATION wsn_owner;
CREATE SCHEMA api       AUTHORIZATION wsn_owner;

COMMIT;
