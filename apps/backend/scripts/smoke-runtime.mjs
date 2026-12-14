// Read-only smoke test against the configured database; launches a separate HTTP process.
import { spawn } from "node:child_process";
import { once } from "node:events";
import assert from "node:assert/strict";
for (const signal of ["SIGTERM", "SIGINT"]) {
  const child = spawn(process.execPath, ["dist/server.js"], {
    env: { ...process.env, HOST: "127.0.0.1", PORT: "13091" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on("data", () => {});
  const exit = once(child, "exit");
  const timeout = setTimeout(() => child.kill("SIGKILL"), 15000);
  try {
    for (let attempt = 0; !output.includes("server.started"); attempt++) {
      if (child.exitCode !== null || attempt > 100)
        throw new Error("Runtime startup failed");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const health = await fetch("http://127.0.0.1:13091/api/v1/health");
    assert.equal(health.status, 200);
    child.kill(signal);
    assert.equal((await exit)[0], 0);
    assert.ok(output.includes("server.stopped"));
    console.log(
      `Compiled runtime: database health and ${signal} shutdown passed`,
    );
  } finally {
    clearTimeout(timeout);
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}
