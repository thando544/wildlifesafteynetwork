import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

const surfaces = {
  lab_public: ["SELECT * FROM api.lab_warnings"],
  lab_community: ["SELECT api.lab_submit()"],
  lab_staff: ["SELECT api.lab_verify()", "SELECT api.lab_ranger()", "SELECT api.lab_withdraw()"],
  lab_release: ["SELECT api.lab_publish()"],
  lab_iam: ["SELECT api.lab_check(NULL)"],
  lab_location: ["SELECT api.lab_location()"],
  lab_audit: ["SELECT api.lab_audit_count()"],
};
export const candidates = Object.keys(surfaces);
const read = file => readFileSync(new URL(`../database/${file}.sql`, import.meta.url), "utf8");

function isolatedCopy(file) {
  const original = read(file);
  assert.match(original, /^BEGIN\b[\s\S]*COMMIT;\s*$/);
  assert.match(original, /pg_catalog\.current_database\(\) (?:<>|=) 'wsn_dev'/);
  assert.equal(original.split("'wsn_dev'").length, 2);
  const copy = original.replace("'wsn_dev'", "'wsn_iam_test'");
  assert.equal(copy.replace("'wsn_iam_test'", "'wsn_dev'"), original);
  return `SET ROLE wsn_owner;\n${copy}`;
}

export async function rehearse({ setup, login, cluster }) {
  assert.equal(setup(`SELECT system_identifier, current_database(), current_setting('port') <> '5432',
    (SELECT datdba::regrole FROM pg_database WHERE datname = current_database()),
    NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wsn_dev'),
    NOT EXISTS (SELECT FROM pg_namespace WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema'))
    FROM pg_control_system();`), `${cluster}|wsn_iam_test|t|wsn_owner|t|t`);

  for (const name of ["001_database_foundation", "002_identity_access"]) {
    setup(isolatedCopy(`migrations/${name}`));
    const result = setup(isolatedCopy(`verification/${name}`));
    if (name.startsWith("001")) {
      const [header, ...rows] = result.split("\n");
      assert.equal(header, "wsn_iam_test|wsn_owner|t|t");
      assert.equal(rows.length, 8);
      assert.ok(rows.every(row => row.endsWith("|ok")));
    }
    console.log(`PASS ${name} migration and verifier before candidate grants`);
  }
  assert.equal(setup(`SELECT count(*), count(*) FILTER (WHERE relrowsecurity OR relforcerowsecurity)
    FROM pg_class WHERE relkind='r' AND relnamespace IN ('identity'::regnamespace,'audit'::regnamespace);`), "11|0");

  const fixture = read("tests/authorization_rehearsal");
  const proof = randomBytes(32);
  const digest = createHash("sha256").update(proof).digest("hex");
  setup(`SET wsn.lab_cluster = '${cluster}';
    ${candidates.map(role => `CREATE ROLE ${role} LOGIN NOINHERIT;`).join("\n")}
    ${fixture}
    SET ROLE wsn_owner;
    INSERT INTO identity.session_tokens(session_id, kind, generation, token_hash, expires_at)
      SELECT id, 'access', 0, decode('${digest}','hex'), idle_expires_at FROM identity.auth_sessions;`);
  console.log("PASS synthetic F01 admission, suppression, ranger restrictions and audit checks");
  assert.equal(setup(`SELECT count(*) FROM pg_proc p
    WHERE p.pronamespace='api'::regnamespace AND p.prosecdef
      AND p.proowner IN ('lab_checker'::regrole, 'lab_counter'::regrole)
      AND p.proconfig=ARRAY['search_path=pg_catalog, pg_temp'];
    SELECT count(*) FROM pg_class WHERE oid='api.lab_warnings'::regclass
      AND relowner='lab_projector'::regrole AND 'security_barrier=true'=ANY(reloptions);
    SELECT string_agg(attname, ',' ORDER BY attnum) FROM pg_attribute
      WHERE attrelid='api.lab_warnings'::regclass AND attnum>0 AND NOT attisdropped;`),
    "2\n1\narea,assessment,reported,assessed");

  const forbidden = [
    "SELECT id FROM identity.users", "SELECT identity.has_permission(NULL,'lab.review')",
    "SELECT exact_point FROM sensitive.lab_points", "SELECT * FROM alerting.lab_candidates",
    "UPDATE alerting.lab_candidates SET verified = true", "UPDATE alerting.lab_candidates SET published = false",
    "INSERT INTO audit.events DEFAULT VALUES", "UPDATE audit.events SET outcome = 'failed'",
    "DELETE FROM audit.events", "TRUNCATE audit.events",
    "CREATE SCHEMA lab_unavailable", "CREATE ROLE lab_unavailable", "ALTER SCHEMA identity OWNER TO CURRENT_USER",
    "ALTER TABLE identity.users ADD COLUMN lab_unavailable integer", "SET ROLE wsn_owner",
    "SET ROLE lab_checker", "SET ROLE lab_projector", "SET ROLE lab_counter",
  ];
  const calls = Object.values(surfaces).flat();
  let denials = 0;
  for (const role of [...candidates, "wsn_app"]) {
    const run = await login(role);
    assert.equal(run(`SELECT current_database(), session_user, current_user, system_user,
      NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member=r.oid)
      AND NOT EXISTS (SELECT FROM pg_database WHERE datdba=r.oid)
      AND NOT has_database_privilege(current_database(),'CREATE')
      AND NOT EXISTS (SELECT FROM pg_namespace WHERE nspname IN
        ('public','api','identity','ref','reporting','sensitive','alerting','audit')
        AND has_schema_privilege(oid,'CREATE'))
      AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace IN
        ('identity'::regnamespace,'audit'::regnamespace,'sensitive'::regnamespace,'alerting'::regnamespace)
        AND relkind='r' AND (has_table_privilege(oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
        OR has_any_column_privilege(oid,'SELECT,INSERT,UPDATE,REFERENCES')))
      FROM pg_roles r WHERE rolname=current_user;`),
    `wsn_iam_test|${role}|${role}|scram-sha-256:${role}|t`);

    const allowed = surfaces[role] ?? [];
    for (const statement of allowed) {
      const expected = {
        lab_public: "safe-area|provisional|claimed|",
        lab_iam: "f",
        lab_audit: "1",
      }[role] ?? "t";
      assert.ok(run(`${statement};`) === expected, `Unexpected result from ${role}`);
    }
    if (role === "lab_iam") {
      const check = `SELECT api.lab_check(decode('${proof.toString("hex")}','hex'));`;
      assert.ok(run(check) === "t", "explicit permission expected");
      setup(`SET ROLE wsn_owner; UPDATE identity.auth_sessions
        SET revoked_at=clock_timestamp(), revocation_reason='fixture';`);
      assert.ok(run(check) === "f", "revoked session must fail");
    }
    if (role === "wsn_app") {
      run(`SET wsn.test_suite = 'iam_002';\n${read("tests/002_runtime_boundary")}`);
    }
    const blocked = [
      ...forbidden, ...calls.filter(call => !allowed.includes(call)),
      ...[...candidates, "wsn_app"].filter(other => other !== role).map(other => `SET ROLE ${other}`),
    ];
    for (const statement of blocked) {
      run(`BEGIN;\n${statement};\nROLLBACK;`, true);
    }
    denials += blocked.length;
    console.log(`PASS ${role}: SCRAM, catalog, ${allowed.length} allowed surfaces, ${blocked.length} denied (42501)`);
  }
  assert.equal(setup(`SELECT count(*) FROM audit.events WHERE operation='lab.exception';
    SELECT count(*) FROM sensitive.lab_points;
    SELECT count(*) FROM pg_roles WHERE rolname='lab_unavailable';`), "1\n2\n0");
  console.log(`PASS ${calls.length} allowed surfaces; ${denials} permission denials; IAM allow/revoke; audit intact`);
}
