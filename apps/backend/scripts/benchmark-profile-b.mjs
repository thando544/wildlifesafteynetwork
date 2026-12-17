// Inside the isolated Bookworm evaluation container only. Never read backend settings.
import { createHash, randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { phase } from "./credential-load.mjs";
import { startServer } from "../dist/server.js";
import { createLogger } from "../dist/core/logger/index.js";
import { createCredentialCandidate } from "../dist/modules/identity/passwords.js";
import { candidateLimits } from "../dist/modules/identity/password-workload.js";

async function benchmark() {
  // Synthetic membership and time; not a real corpus, freshness policy or trust anchor.
  const candidate = createCredentialCandidate({ now: () => 10, maxAgeMs: 2 });
  const entries = new Set(Array.from({ length: 4096 }, (_, i) =>
    createHash("sha256").update(`synthetic-index-${i}`).digest("hex")));
  let lookups = 0;
  const installed = await candidate.updates.install({
    revision: 1, publishedAtMs: 9,
    verifyIntegrity: async () => entries.size === 4096,
    async contains(digest) {
      lookups++;
      return entries.has(digest.toString("hex"));
    },
  });
  if (installed !== "activated") throw new Error("Invalid fixture");
  const { passwords, snapshot } = candidate;
  const input = randomBytes(32).toString("base64url");
  const logger = createLogger({ write() {} });
  const runtime = await startServer({ host: "127.0.0.1", port: 0, mode: "test" }, { logger });
  try {
    const origin = `http://127.0.0.1:${runtime.server.address().port}`;
    const { encoded } = await passwords.generate(input);
    const operation = async (_, hash) => {
      const ok = hash ? (await passwords.generate(input)).status === "accepted"
        : (await passwords.verify(input, encoded)).verified;
      if (!ok) throw new Error("Credential check failed");
    };
    const measure = (name, seconds) => phase(origin, name, seconds, operation, candidateLimits, () => candidate);
    await measure("mixed", 2);
    const measurements = [];
    for (const [name, seconds] of [["hash", 10], ["verify", 10], ["mixed", 60]]) {
      const before = lookups;
      const result = await measure(name, seconds);
      const expected = name === "hash" ? result.latency.n : name === "mixed" ? Math.ceil(result.latency.n / 2) : 0;
      if (lookups - before !== expected) throw new Error("Unexpected screening count");
      measurements.push({ ...result, lookups: expected });
    }
    await delay(1000);
    const restingRssMiB = process.memoryUsage.rss() / 2 ** 20;
    const burst = await Promise.allSettled(Array.from({ length: 8 }, () => operation(null, false)));
    const rejected = burst.filter(r => r.status === "rejected" && r.reason.reason === "overflow").length;
    if (rejected !== 4 || burst.filter(r => r.status === "fulfilled").length !== 4) throw new Error("Burst failed");
    await operation(null, false);
    const stats = snapshot();
    if (stats.active || stats.queued || stats.deadline || stats.unavailable) throw new Error("Recovery failed");
    console.log(JSON.stringify({ node: process.version, arch: process.arch, limits: candidateLimits,
      measurements, restingRssMiB, peakRssMiB: process.resourceUsage().maxRSS / 1024, rejected, stats }));
  } finally {
    await runtime.shutdown();
  }
}

benchmark().catch(() => {
  console.error("Profile B evaluation failed");
  process.exitCode = 1;
});
