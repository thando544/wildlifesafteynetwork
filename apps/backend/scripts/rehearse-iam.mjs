import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const [mode, oid] = process.argv.slice(2);
assert.ok(["fresh", "verify"].includes(mode) && /^[1-9]\d{0,9}$/.test(oid ?? ""),
  "Expected fresh|verify and the independently verified wsn_iam_test database OID");

const files = ["001_database_foundation", "002_identity_access"];
const read = path => readFileSync(new URL(`../database/${path}.sql`, import.meta.url), "utf8");

function render(path) {
  const source = read(path);
  assert.equal(source.split("'wsn_dev'").length, 2);
  assert.match(source, /pg_catalog\.current_database\(\) (?:<>|=) 'wsn_dev'/);
  const sql = source.replace("'wsn_dev'", "'wsn_iam_test'");
  assert.equal(sql.replace("'wsn_iam_test'", "'wsn_dev'"), source);
  assert.match(sql, /^BEGIN\b[\s\S]+COMMIT;\s*$/);
  return sql;
}

function run(sql, { role = "wsn_owner", failure } = {}) {
  const guard = `
    DO $preflight$
    BEGIN
      IF current_database() <> 'wsn_iam_test' OR current_user <> '${role}' OR session_user <> current_user
         OR current_setting('server_version_num')::integer / 10000 <> 17
         OR NOT EXISTS (SELECT FROM pg_catalog.pg_database WHERE oid = ${oid}
                        AND datname = current_database() AND datdba = 'wsn_owner'::regrole)
         OR EXISTS (SELECT FROM pg_catalog.pg_stat_activity
                    WHERE datid = ${oid} AND pid <> pg_backend_pid() AND backend_type = 'client backend')
      THEN RAISE EXCEPTION 'Unexpected test environment or active client'; END IF;
    END $preflight$;`;
  const result = spawnSync("psql", [
    "-XwqAt", "-h", "/tmp", "-p", "5432", "-d", "wsn_iam_test", "-U", role,
    "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose", "-c", guard, "-f", "-",
  ], {
    input: sql, encoding: "utf8", timeout: 30_000,
    env: {
      PATH: process.env.PATH, PGPASSFILE: "/dev/null/no-password", PGCONNECT_TIMEOUT: "3",
      PGOPTIONS: "-c statement_timeout=15000 -c lock_timeout=2000 -c wsn.test_suite=iam_002",
    },
  });
  if (failure && result.status === 3 && result.stderr.includes(`ERROR:  ${failure}:`)) {
    console.log(`Expected ${result.stderr.split("\n").find(line => line.includes("ERROR:"))}`);
    return;
  }
  if (result.status !== 0) throw new Error(result.stderr || "Test psql failed");
  assert.ok(!failure, `Expected SQLSTATE ${failure}`);
  if (result.stderr) console.log(result.stderr.trim());
  return result.stdout.trim();
}

function verify(index) {
  const result = run(render(`verification/${files[index]}`));
  if (index === 0) {
    const [identity, ...schemas] = result.split("\n");
    assert.equal(identity, "wsn_iam_test|wsn_owner|t|t");
    assert.equal(schemas.length, 8);
    assert.ok(schemas.every(row => row.endsWith("|ok")), result);
    console.log(result);
  }
}

if (mode === "fresh") {
  assert.equal(run(`
    SELECT count(*) FROM pg_namespace
    WHERE nspname !~ '^pg_' AND nspname NOT IN ('public','information_schema');
    SELECT count(*) FROM pg_depend
    WHERE refclassid = 'pg_namespace'::regclass AND refobjid = 'public'::regnamespace;
  `), "0\n0", "Fresh rehearsal requires an empty database; never reset an existing one");
  for (const [index, name] of files.entries()) {
    const migration = render(`migrations/${name}`);
    console.log(`${name}: deliberate rollback immediately before COMMIT`);
    run(migration.replace(/COMMIT;\s*$/, "SELECT 1 / 0;\nCOMMIT;"), { failure: "22012" });
    if (index === 0) {
      assert.equal(run(`SELECT count(*) FROM pg_namespace WHERE nspname !~ '^pg_'
                        AND nspname NOT IN ('public','information_schema')`), "0");
    } else {
      verify(0);
    }
    console.log(`${name}: apply, verify, check duplicate rejection`);
    run(migration);
    verify(index);
    run(migration, { failure: index === 0 ? "42P06" : "P0001" });
    verify(index);
  }
} else {
  verify(1);
}

for (const [name, role] of [["002_identity_access", "wsn_owner"], ["002_runtime_boundary", "wsn_app"]]) {
  const fixture = read(`tests/${name}`);
  assert.match(fixture, /^BEGIN;[\s\S]+ROLLBACK;\s*$/);
  assert.doesNotMatch(fixture, /^\s*COMMIT\b/im);
  console.log(`Rollback-only fixture: ${role}`);
  run(fixture, { role });
}
console.log("IAM rehearsal checks passed on wsn_iam_test");
