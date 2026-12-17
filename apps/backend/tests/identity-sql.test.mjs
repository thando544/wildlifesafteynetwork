// Static drift checks only. SQL is read as text, never dispatched to a client.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const load = directory => readFileSync(
  new URL(`../database/${directory}/002_identity_access.sql`, import.meta.url), "utf8",
).replace(/--[^\n]*/g, "").trim();
const migration = load("migrations");
const verification = load("verification");
const fixtures = load("tests");
const tables = new Map([...migration.matchAll(/CREATE TABLE ([\w.]+) \(\n([\s\S]+?)\n\);/g)]
  .map(([, name, definition]) => [name, definition]));

test("SQL package: guarded transaction, no seeds, role changes or extension setup", () => {
  for (const sql of [migration, verification]) {
    assert.match(sql, /^BEGIN[\s\S]+COMMIT;$/);
    assert.match(sql, /current_database\(\) <> 'wsn_dev' OR CURRENT_USER <> 'wsn_owner' THEN\s+RAISE EXCEPTION/);
    assert.doesNotMatch(sql, /\b(?:DROP|CREATE ROLE|ALTER ROLE|CREATE EXTENSION|SECURITY DEFINER)\b/i);
  }
  assert.ok(migration.indexOf("$guard$;") < migration.indexOf("CREATE TABLE"));
  assert.doesNotMatch(migration, /INSERT INTO identity\.|GRANT\s+.*\s+TO\s+/i);
  assert.match(verification, /REPEATABLE READ, READ ONLY;/);
  assert.doesNotMatch(verification, /^\s*(?:INSERT|UPDATE|DELETE|CREATE|ALTER|REVOKE|GRANT)\s/im);
});

test("SQL package: every declared column, key target, check count and unique count matches verification", () => {
  assert.equal(tables.size, 11);
  const pgTypes = { integer: "int4", bigint: "int8", boolean: "bool" };
  for (const [name, body] of tables) {
    const columns = [];
    const references = [];
    for (const line of body.split("\n")) {
      const match = line.match(/^    ([a-z_]+) ([a-z]+)\b(.*)$/);
      if (!match) continue;
      const [, column, type, modifiers] = match;
      const nullable = /PRIMARY KEY|NOT NULL/.test(modifiers) ? "" : "?";
      const defaulted = modifiers.includes("DEFAULT ") ? "=" : "";
      columns.push(`${column}:${pgTypes[type] ?? type}${nullable}${defaulted}`);
      const fk = modifiers.match(/REFERENCES identity\.(\w+)\(id\) ON DELETE RESTRICT/);
      if (fk) references.push(`${column}:${fk[1]}`);
    }
    const checks = body.match(/\bCHECK \(/g)?.length ?? 0;
    const uniques = body.match(/\bUNIQUE\b/g)?.length ?? 0;
    const manifest = `('${name}', ${checks}, ${uniques}, '${references.join(" ")}', '${columns.join(" ")}')`;
    assert.ok(verification.replace(/\s+/g, " ").includes(manifest), name);
    assert.match(body, /uuid PRIMARY KEY/);
  }
});

test("SQL package: explicit indexes and triggers are represented in verification", () => {
  for (const [, name] of migration.matchAll(/^CREATE (?:UNIQUE INDEX|INDEX|TRIGGER) (\w+)/gm)) {
    assert.ok(verification.includes(`${name}'`), name);
  }
});

test("SQL package: private verifiers stay in dedicated stores and have no public projection", () => {
  const stores = [...tables].filter(([, body]) => /password_hash|token_hash/.test(body));
  assert.deepEqual(stores.map(([name]) => name), [
    "identity.password_credentials", "identity.session_tokens", "identity.account_tokens",
  ]);
  assert.doesNotMatch(migration, /CREATE (?:VIEW|FUNCTION api\.)|is_(?:super_admin|admin|ranger)\b/i);
  assert.match(tables.get("identity.user_profiles"), /phone text/);
  assert.doesNotMatch(tables.get("identity.users"), /phone|password_hash/);
  assert.match(migration, /UNIQUE INDEX users_email_unique ON identity.users \(lower\(email\)\)/);
});

test("PHC envelope: the ASCII pattern accepts the Argon2id fixture and rejects broken fields", () => {
  const credentials = tables.get("identity.password_credentials");
  const [, pattern] = credentials.match(/password_hash COLLATE "C" ~ '([^']+)'/);
  const [, sample] = fixtures.match(/phc_sample CONSTANT text := '(\$argon2id\$[^']+)'/);
  // Exercise the shared ASCII regex subset in JS, not the PostgreSQL regex engine.
  const envelope = new RegExp(pattern);
  assert.match(sample, envelope);
  assert.match(sample.replace(/\$v=\d+/, ""), envelope);
  const [, , , , salt, digest] = sample.split("$");
  for (const invalid of [
    "not_encoded", "$fixture$not$a-verifier", sample + "$extra", sample + " ",
    sample.replace(salt, ""), sample.replace(digest, ""),
    sample.replace(/v=\d+/, "v=invalid"), sample.replace(/,t=\d+/, ",t="),
  ]) assert.doesNotMatch(invalid, envelope);
  assert.match(verification, /conname = 'password_hash_phc_shape'/);
});

test("storage audit uses service attribution and never manufactures request or actor evidence", () => {
  const events = tables.get("audit.events");
  assert.match(events, /id uuid PRIMARY KEY DEFAULT pg_catalog\.gen_random_uuid\(\)/);
  assert.match(events, /request_id uuid,/);
  assert.match(events, /num_nonnulls\(actor_user_id, service_code\) = 1/);
  assert.match(events, /\(service_code IS NOT DISTINCT FROM 'identity_storage'\) = \(request_id IS NULL\)/);
  assert.match(verification, /conname = 'events_request_context'/);
  const writers = [...migration.matchAll(/CREATE FUNCTION audit\.record_(\w+)_change\(\)([\s\S]*?)\$body\$;/g)];
  assert.equal(writers.length, 2);
  for (const [, , body] of writers) {
    assert.match(body, /INSERT INTO audit\.events \(service_code, operation, target_ref, reason_code, outcome\)\s+VALUES \('identity_storage',/);
    assert.doesNotMatch(body, /request_id|actor_user_id|gen_random_uuid|current_setting|NEW\.(granted_by|revoked_by)/i);
  }
});

test("verification matches each trigger's PG17 timing, events, granularity and routine", () => {
  const triggers = [...migration.matchAll(/CREATE TRIGGER (\w+) (BEFORE|AFTER) (.+?) ON ([\w.]+)\s+FOR EACH (ROW|STATEMENT)[^;]*?EXECUTE FUNCTION ([\w.]+)\(/g)];
  assert.equal(triggers.length, 16);
  const bits = { INSERT: 4, DELETE: 8, UPDATE: 16, TRUNCATE: 32 };
  for (const [, name, timing, events, table, level, routine] of triggers) {
    let mask = (level === "ROW" ? 1 : 0) | (timing === "BEFORE" ? 2 : 0);
    for (const event of events.split(" OR ")) mask |= bits[event.split(" ")[0]];
    assert.ok(verification.includes(`('${table}', '${name}', '${routine}()', ${mask})`), name);
  }
  assert.match(verification, /tgtype = expected\.trigger_bits/);
});

test("SQL package: owner-only relation and function ACL coverage is explicit", () => {
  const revoked = migration.match(/REVOKE ALL ON TABLE ([\s\S]+?) FROM PUBLIC, wsn_app;/)[1];
  assert.deepEqual(new Set(revoked.split(/,\s*/)), new Set(tables.keys()));
  const functions = [...migration.matchAll(/CREATE FUNCTION ([\w.]+)\(/g)];
  const routineRevokes = migration.match(/REVOKE ALL ON FUNCTION ([\s\S]+?) FROM PUBLIC, wsn_app;/)[1];
  assert.equal(functions.length, 8);
  for (const [, name] of functions) {
    assert.ok(routineRevokes.includes(`${name}(`), name);
    assert.ok(verification.includes(`${name}(`), name);
  }
  assert.equal(migration.match(/SECURITY INVOKER/g).length, functions.length);
  assert.equal(migration.match(/SET search_path = pg_catalog, pg_temp/g).length, functions.length);
  assert.match(verification, /routine\.proconfig = ARRAY\['search_path=pg_catalog, pg_temp'\]/);
  assert.match(verification, /has_any_column_privilege/);
  assert.match(verification, /has_function_privilege/);
});

test("SQL fixtures require a separate named test target, sentinel, real login and rollback", () => {
  for (const [file, role] of [
    ["002_identity_access.sql", "wsn_owner"],
    ["002_runtime_boundary.sql", "wsn_app"],
  ]) {
    const script = readFileSync(new URL(`../database/tests/${file}`, import.meta.url), "utf8");
    assert.match(script, /current_database\(\) <> 'wsn_iam_test'/);
    assert.match(script, /current_setting\('wsn.test_suite', true\) IS DISTINCT FROM 'iam_002'/);
    assert.ok(script.includes(`SESSION_USER <> '${role}'`));
    assert.ok(script.includes(`CURRENT_USER <> '${role}'`));
    assert.doesNotMatch(script, /wsn_dev|^\s*COMMIT;|^\s*SET ROLE/im);
    assert.match(script.trim(), /ROLLBACK;$/);
  }
});
