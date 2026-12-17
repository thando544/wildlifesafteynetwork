BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY;

SELECT
    pg_catalog.current_database() AS database_name,
    CURRENT_USER AS effective_role,
    pg_catalog.current_database() = 'wsn_dev' AS database_ok,
    CURRENT_USER = 'wsn_owner' AS role_ok;


WITH expected (schema_name) AS (
    VALUES
        ('identity'), ('ref'), ('reporting'), ('sensitive'),
        ('alerting'), ('audit'), ('api'), ('public')
),
actual AS (
    SELECT
        namespace.oid AS schema_id,
        namespace.nspname::text AS schema_name,
        pg_catalog.pg_get_userbyid(namespace.nspowner) AS owner_name
    FROM pg_catalog.pg_namespace AS namespace
    WHERE namespace.nspname !~ '^pg_'
      AND namespace.nspname <> 'information_schema'
)
SELECT
    COALESCE(expected.schema_name, actual.schema_name) AS schema_name,
    actual.owner_name,
    CASE
        WHEN actual.schema_id IS NULL THEN 'missing schema'
        WHEN expected.schema_name IS NULL THEN 'unexpected schema'
        WHEN expected.schema_name <> 'public'
             AND actual.owner_name <> 'wsn_owner' THEN 'wrong owner'
        WHEN EXISTS (
            SELECT 1
            FROM pg_catalog.pg_depend AS dependency
            WHERE dependency.refclassid = 'pg_catalog.pg_namespace'::pg_catalog.regclass
              AND dependency.refobjid = actual.schema_id
        ) THEN 'unexpected objects'
        ELSE 'ok'
    END AS verification_status
FROM expected
FULL JOIN actual ON actual.schema_name = expected.schema_name
ORDER BY schema_name;

COMMIT;
