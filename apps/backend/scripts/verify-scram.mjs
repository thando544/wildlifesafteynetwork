// Standalone verification only. No existing PGDATA, service, .env or database URL is used.
import { randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const env = { PATH: process.env.PATH, LC_ALL: "C", PGPASSFILE: "/dev/null/no-password", PGCONNECT_TIMEOUT: "4" };
const operator = userInfo().username;
const target = "wsn_iam_test";
const host = "127.0.0.1";
const authorization = process.argv.includes("--authorization")
  ? await import("./authorization-rehearsal.mjs") : undefined;
const logins = ["wsn_app", ...(authorization?.candidates ?? [])].join(",");

function check(ok, description) {
  if (!ok) throw new Error(`SCRAM verification failed: ${description}`);
}

function command(binary, args, options = {}) {
  const result = spawnSync(binary, args, { cwd, env, encoding: "utf8", timeout: 45_000, ...options });

  check(result.status === 0, `${binary.split("/").at(-1)} ${args[0]} (exit ${result.status})`);
  return result.stdout.trim();
}

async function unusedPort() {
  const listener = createServer().listen(0, host);
  await once(listener, "listening");
  const { port } = listener.address();
  listener.close();
  await once(listener, "close");
  check(port !== 5432, "refusing shared port");
  return String(port);
}

check(process.platform !== "win32" && process.getuid() !== 0 && /^[a-z_][a-z0-9_-]*$/i.test(operator)
  && !["wsn_owner", "wsn_app", "wsn_denied"].includes(operator), "requires a non-root local operator");
const bin = command("pg_config", ["--bindir"]);
const tool = name => join(bin, name);
check(/PostgreSQL\) 17\./.test(command(tool("initdb"), ["--version"])), "PostgreSQL 17 required");
const port = await unusedPort();
const root = realpathSync(mkdtempSync("/tmp/wsn-scram-"));
const data = join(root, "data");
const base = ["-XwqAt", "-v", "ON_ERROR_STOP=1", "-p", port];
const admin = [...base, "-h", root, "-U", operator, "-d", "postgres"];
const runtime = [...base, "-h", host, "-U", "wsn_app", "-d", target];
const sql = input => command(tool("psql"), admin, { input });
const password = () => randomBytes(32).toString("hex");

// psql encrypts the value before sending it. No password in SQL, argv or a file.
async function provision(login, secret) {
  const child = spawn(tool("psql"), [...admin, "-c", `\\password ${login}`], {
    cwd, env, detached: true, stdio: ["pipe", "ignore", "ignore"],
  });
  const done = once(child, "close");
  const timer = setTimeout(() => child.kill("SIGKILL"), 10_000);
  child.stdin.on("error", () => {}); // An early exit is checked below.
  child.stdin.end(`${secret}\n${secret}\n`);
  try {
    check((await done)[0] === 0, "test-only login provisioning");
  } finally {
    clearTimeout(timer);
  }
}

function expectRefusal(login, secret, reason, label) {
  const result = spawnSync(tool("psql"), [...base, "-h", host, "-U", login, "-d", target, "-c", "SELECT 1"], {
    env: { ...env, PGSSLMODE: "disable", ...(secret ? { PGPASSWORD: secret } : {}) },
    encoding: "utf8", timeout: 8_000,
  });
  check(result.status === 2 && reason.test(result.stderr), label);
  console.log(`PASS ${label}`);
}

console.log(`Isolated PostgreSQL: ${data}, ${host}:${port}`);
command(tool("initdb"), [
  "-D", data, "-U", operator, "--no-locale", "-E", "UTF8",
  "--auth-local=peer", "--auth-host=scram-sha-256",
  "-c", `port=${port}`, "-c", `listen_addresses=${host}`, "-c", `unix_socket_directories=${root}`,
  "-c", "password_encryption=scram-sha-256", "-c", "log_statement=none",
  "-c", "log_min_error_statement=panic",
]);
const hba = join(data, "pg_hba.conf");
writeFileSync(hba, [
  `local all "${operator}" peer`,
  "local all all reject",
  `host ${target} ${logins} ${host}/32 scram-sha-256`,
  `host all all ${host}/32 reject`,
  "",
].join("\n"), { mode: 0o600 });

const control = (action, ...args) => command(tool("pg_ctl"), [action, "-D", data, "-w", "-t", "25", ...args]);
control("start", "-l", join(root, "server.log"));
try {
  const identity = sql(`SELECT current_setting('data_directory'), current_setting('hba_file'),
    current_setting('port'), current_setting('password_encryption'), system_identifier FROM pg_control_system();`);
  const [directory, rules, actualPort, encryption, cluster] = identity.split("|");
  check(directory === data && rules === hba && actualPort === port && encryption === "scram-sha-256"
    && /^\d+$/.test(cluster), "isolated server identity and password encryption");
  console.log(`PASS ${command(tool("postgres"), ["--version"])} cluster ${cluster}, password_encryption=${encryption}`);
  const methods = sql(`SELECT rule_number, type, database[1], array_to_string(user_name, ','), coalesce(address, '-'), auth_method
    FROM pg_hba_file_rules ORDER BY rule_number;`);
  check(methods === [
    `1|local|all|${operator}|-|peer`, "2|local|all|all|-|reject",
    `3|host|${target}|${logins}|${host}|scram-sha-256`, `4|host|all|all|${host}|reject`,
  ].join("\n"), "unexpected HBA rules");
  console.log(`PASS HBA: ${methods.replaceAll("\n", "; ")}`);
  sql(`
    CREATE ROLE wsn_owner NOLOGIN;
    CREATE ROLE wsn_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE ROLE wsn_denied LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
    CREATE DATABASE wsn_iam_test OWNER wsn_owner TEMPLATE template0;
  `);
  const correct = password();
  const denied = password();
  await provision("wsn_app", correct);
  await provision("wsn_denied", denied);
  const client = { ...env, PGPASSWORD: correct, PGSSLMODE: "disable", PGREQUIREAUTH: "scram-sha-256" };
  const observed = command(tool("psql"), runtime, { env: client, input: `
    SELECT current_database(), session_user, current_user, system_user, inet_server_port();
    SELECT NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
      AND NOT pg_has_role(current_user, 'wsn_owner', 'SET')
      AND NOT EXISTS (SELECT FROM pg_auth_members WHERE member = r.oid)
      AND NOT EXISTS (SELECT FROM pg_database WHERE datdba = r.oid)
      AND NOT has_database_privilege(current_database(), 'CREATE')
      AND NOT has_schema_privilege('public', 'CREATE')
    FROM pg_roles AS r WHERE rolname = current_user;
  ` });
  check(observed === `${target}|wsn_app|wsn_app|scram-sha-256:wsn_app|${port}\nt`,
    "correct login, SYSTEM_USER and restricted privileges");
  console.log("PASS correct credential: scram-sha-256:wsn_app; restricted session and effective role wsn_app");
  expectRefusal("wsn_app", password(), /password authentication failed/, "incorrect password rejected");
  expectRefusal("wsn_app", undefined, /no password supplied/, "missing password rejected");
  expectRefusal("wsn_denied", denied, /pg_hba.conf rejects connection/, "unapproved test login rejected by HBA");

  if (authorization) {
    // Only this freshly initialized instance. Never accept targets or logins from the environment.
    const isolated = [...base, "-d", target, "-v", "VERBOSITY=sqlstate", "-f", "-"];
    await authorization.rehearse({
      cluster,
      setup: input => command(tool("psql"), ["-h", root, "-U", operator, ...isolated], { input }),
      login: async role => {
        check(role === "wsn_app" || authorization.candidates.includes(role), "unknown lab identity");
        const secret = role === "wsn_app" ? correct : password();
        if (role !== "wsn_app") await provision(role, secret);
        return (input, denied = false) => {
          const result = spawnSync(tool("psql"), ["-h", host, "-U", role, ...isolated], {
            input, encoding: "utf8", timeout: 8_000, env: { ...client, PGPASSWORD: secret },
          });
          const status = result.stderr?.match(/ERROR:\s+([0-9A-Z]{5})\b/)?.[1];
          check(denied ? result.status === 3 && status === "42501" : result.status === 0,
            `${role} expected ${denied ? "42501" : "success"}, got ${status ?? result.status}`);
          return result.stdout.trim();
        };
      },
    });
  }

  const url = new URL(`postgresql://wsn_app@${host}:${port}/${target}?sslmode=disable`);
  url.password = correct;
  const suite = spawnSync("npm", ["test"], {
    cwd, encoding: "utf8", timeout: 90_000,
    env: { ...env, HOME: root, NODE_ENV: "test", WSN_TEST_DATABASE_URL: url.href },
  });
  const output = suite.stdout ?? "";
  check(!output.includes(correct) && !output.includes(denied), "unexpected secret in test output");
  console.log(output.split("\n").filter(line => /^(✔|✖|﹣|ℹ)/.test(line)).join("\n"));
  check(suite.status === 0 && /skipped 0\b/.test(output)
    && output.includes("isolated PostgreSQL: real readiness"), "full suite with live tests required");
  check(sql(`SELECT count(*) FROM pg_stat_activity WHERE datname = '${target}'`) === "0", "leaked connections");
  console.log("PASS no remaining test database connections");
} finally {
  control("stop", "-m", "fast");
  console.log("Stopped only the isolated cluster; retained its private data directory.");
}
