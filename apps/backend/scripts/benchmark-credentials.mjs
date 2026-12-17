// Run against compiled modules. Optional second path: isolated npm prefix, not a backend dependency.
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { availableParallelism, arch, platform, release, totalmem } from "node:os";
import { resolve } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";

const [, , dist = "dist", prefix, engine, profile] = process.argv;
const modules = pathToFileURL(resolve(dist, "modules/identity") + "/");
const { createPasswords } = await import(new URL("passwords.js", modules));
const { nodeArgon2id } = await import(new URL("argon2id.js", modules));
const { createPasswordWorkload } = await import(new URL("password-workload.js", modules));
const blocklist = { contains: async () => false }; // synthetic fixtures only
const password = randomBytes(32).toString("base64url");
const round = n => Math.round(n * 10) / 10;

function external() {
  const require = createRequire(resolve(prefix, "package.json"));
  const argon = require("argon2");
  const version = require("argon2/package.json").version;
  if (version !== "0.45.3") throw new Error("Unexpected evaluation package");
  const derive = (message, salt, cost) => argon.hash(message, {
    raw: true, type: argon.argon2id, version: 19, salt, hashLength: cost.tagLength,
    memoryCost: cost.memory, timeCost: cost.passes, parallelism: cost.parallelism,
  });
  return { argon, version, derive };
}

async function interop() {
  const { argon, version } = external();
  const workload = createPasswordWorkload({ concurrency: 1, queueSize: 0, timeoutMs: 10000 });
  const api = createPasswords({ derive: nodeArgon2id, profile: "A", workload, blocklist });
  const first = await api.generate(password);
  const second = await argon.hash(password, {
    type: argon.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1, hashLength: 32, version: 19,
  });
  if (!await argon.verify(first.encoded, password) || !(await api.verify(password, second)).verified) {
    throw new Error("PHC interoperability failed");
  }
  console.log(`argon2 ${version}: bidirectional PHC check passed`);
}

async function measure(derive, stored, op, concurrency) {
  const workload = createPasswordWorkload({ concurrency, queueSize: 2, timeoutMs: 10000 });
  const api = createPasswords({ profile, derive, workload, blocklist });
  const latencies = [];
  const loop = monitorEventLoopDelay({ resolution: 2 });
  let peak = process.memoryUsage.rss();
  const sample = setInterval(() => { peak = Math.max(peak, process.memoryUsage.rss()); }, 2);
  async function attempt() {
    const start = performance.now();
    const ok = op === "hash" ? (await api.generate(password)).status === "accepted"
      : (await api.verify(password, stored)).verified;
    if (!ok) throw new Error("Unexpected credential decision");
    latencies.push(performance.now() - start);
  }
  loop.enable();
  const started = performance.now();
  try {
    const batch = concurrency === 1 ? 1 : 4;
    for (let i = 0; i < 24; i += batch) await Promise.all(Array.from({ length: batch }, attempt));
  } finally {
    loop.disable();
    clearInterval(sample);
  }
  const ms = performance.now() - started;
  const stats = workload.snapshot();
  if (stats.completed !== 24 || stats.peakActive !== concurrency) throw new Error("Unexpected workload");
  latencies.sort((a, b) => a - b);
  return [round((latencies[11] + latencies[12]) / 2), round(latencies[22]), round(24000 / ms),
    round(stats.totalWaitMs / 24), round(peak / 2 ** 20), round(loop.percentile(95) / 1e6), round(ms)];
}

async function run() {
  if (engine === "--sustained") {
    const { evaluate } = await import("./credential-load.mjs");
    return evaluate(dist, prefix, profile);
  }
  if (process.argv[6] === "--worker") {
    const { exercise } = await import("./credential-load.mjs");
    const { startServer } = await import(pathToFileURL(resolve(dist, "server.js")));
    const { createLogger } = await import(pathToFileURL(resolve(dist, "core/logger/index.js")));
    const derive = engine === "node" ? nodeArgon2id : external().derive;
    const service = workload => createPasswords({ profile, derive, workload, blocklist });
    const result = await exercise({
      service, createPasswordWorkload, password, startServer, logger: createLogger({ write() {} }),
    }, process.argv[7]);
    console.log(JSON.stringify(result));
    return;
  }
  if (!engine) {
    console.log(process.version, platform(), release(), arch(), availableParallelism(), totalmem());
    if (prefix) await interop();
    console.log("engine profile operation concurrency medianMs p95Ms ops/s meanQueueMs peakRssMiB loopP95Ms durationMs");
    for (const cost of ["A", "B", "C"]) {
      for (const name of prefix ? ["node", "addon"] : ["node"]) {
        const { stdout } = await promisify(execFile)(process.execPath,
          [fileURLToPath(import.meta.url), dist, prefix ?? "", name, cost]);
        process.stdout.write(stdout);
      }
    }
    return;
  }
  const derive = engine === "node" ? nodeArgon2id : external().derive;
  const workload = createPasswordWorkload({ concurrency: 2, queueSize: 2, timeoutMs: 10000 });
  const api = createPasswords({ profile, derive, workload, blocklist });
  const { encoded } = await api.generate(password);
  if (!(await api.verify(password, encoded)).verified) throw new Error("Warmup failed");
  for (const concurrency of [1, 2]) {
    for (const op of ["hash", "verify"]) {
      console.log(engine, profile, op, concurrency, ...await measure(derive, encoded, op, concurrency));
    }
  }
  const burst = await Promise.allSettled(Array.from({ length: 8 }, () => api.verify(password, encoded)));
  if (workload.snapshot().overflow !== 4 || burst.filter(r =>
    r.status === "fulfilled" && r.value.verified).length !== 4) throw new Error("Saturation check failed");
  console.log(engine, profile, "saturation: 4 verified, 4 rejected at capacity");
}

run().catch(() => {
  console.error("Credential benchmark failed; check runtime, compiled modules and optional candidate prefix");
  process.exitCode = 1;
});
