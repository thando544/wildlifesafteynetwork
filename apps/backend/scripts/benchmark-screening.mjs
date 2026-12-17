
import { spawnSync } from "node:child_process";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { openSignedCredentials, screeningManifest } from "../dist/modules/identity/signed-screening.js";

const mode = process.argv[2];
const large = mode === "million";
const source = large ? "synthetic-million" : "django-5.2.12";
const publishedAtMs = 1000;
const clock = () => performance.now();
const rss = () => process.memoryUsage.rss() / 2 ** 20;
const peak = () => process.resourceUsage().maxRSS / 1024;
const usage = cpu => {
  const { user, system } = process.cpuUsage(cpu);
  return (user + system) / 1000;
};
function requireOk(ok) {
  if (!ok) throw Error("Screening qualification failed");
}

function prepare() {
  requireOk(["real", "million", "combined"].includes(mode));
  const root = mkdtempSync("/tmp/qualification-");
  try {
    mkdirSync(`${root}/store`);
    const rows = large ? Buffer.alloc(32_000_000) : readFileSync("/index");
    if (large) {
      // Strictly increasing, evenly spaced synthetic keys across the 32-bit prefix range.
      for (let i = 0; i < 1_000_000; i++) rows.writeUInt32BE(Math.floor(i * 2 ** 32 / 1_000_000), i * 32);
    } else requireOk(rows.length === 628480);
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    for (const revision of [1, 2]) {
      const header = screeningManifest({ source, keyId: "test", revision, publishedAtMs }, rows);
      const path = revision === 1 ? `${root}/store/snapshot.1` : `${root}/next`;
      writeFileSync(path, header);
      writeFileSync(path, sign(null, header, privateKey), { flag: "a" });
      writeFileSync(path, rows, { flag: "a" });
    }
    writeFileSync(`${root}/anchor`, publicKey.export({ type: "spki", format: "pem" }));
    writeFileSync(`${root}/hits`, rows.subarray(0, 32 * 1024));
    const child = spawnSync(process.execPath, [process.argv[1], mode, root], { stdio: "inherit" });
    requireOk(child.status === 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

async function sample(n, concurrency, action) {
  const times = [];
  const cpu = process.cpuUsage();
  const start = clock();
  await Promise.all(Array.from({ length: concurrency }, async (_, offset) => {
    for (let i = offset; i < n; i += concurrency) {
      const begin = clock();
      await action(i);
      times.push((clock() - begin) * 1000);
    }
  }));
  const cpuMs = usage(cpu);
  const ms = clock() - start;
  times.sort((a, b) => a - b);
  return { n, concurrency, cpuMs, ms, us: [.5, .95, .99].map(p => times[Math.ceil(p * n) - 1]) };
}

async function evaluate(root) {
  const anchors = new Map([["test", createPublicKey(readFileSync(`${root}/anchor`))]]);
  const data = readFileSync(`${root}/hits`);
  const hit = i => data.subarray(i % 1024 * 32, (i % 1024 + 1) * 32);
  const options = { anchors, source, minimumRevision: 1, directory: `${root}/store`,
    now: () => 1001, maxAgeMs: 2 };
  const before = rss();
  const cpu = process.cpuUsage();
  const start = clock();
  const service = await openSignedCredentials(options);
  const coldMs = clock() - start;
  const coldCpuMs = usage(cpu);
  const loaded = rss();
  const first = clock();
  requireOk(await service.blocklist.contains(hit(0)));
  const firstMs = clock() - first;
  const input = randomBytes(32).toString("base64url");
  const report = { mode, node: process.version, arch: process.arch, bytes: statSync(`${root}/next`).size,
    before, loaded, coldMs, coldCpuMs, firstMs };
  if (mode === "combined") {
    await combined(service, input, report);
  } else {
    const missing = createHash("sha256").update(input).digest();
    const positive = async i => requireOk(await service.blocklist.contains(hit(i)));
    const negative = async () => requireOk(!await service.blocklist.contains(missing));
    const validate = async () => requireOk(await service.passwords.validate(input) === "accepted");
    await sample(2000, 1, validate);
    report.hit = await sample(20000, 1, positive);
    report.miss = await sample(20000, 1, negative);
    report.validate = await sample(20000, 1, validate);
    report.concurrent = await sample(20000, 4, validate);
    report.normalPeak = peak();
    report.normalDelta = report.normalPeak - before;
    const updateCpu = process.cpuUsage();
    const update = clock();
    requireOk(await service.activate(`${root}/next`) === "activated");
    report.replaceMs = clock() - update;
    report.replaceCpuMs = usage(updateCpu);
    report.updatePeak = peak();
    await positive(0);
    const reopen = clock();
    const again = await openSignedCredentials(options);
    report.warmMs = clock() - reopen;
    requireOk(again.status().revision === 2 && await again.blocklist.contains(hit(0)));
    await delay(1000);
    report.resting = rss();
  }
  report.cgroupPeak = Number(readFileSync("/sys/fs/cgroup/memory.peak", "utf8")) / 2 ** 20;
  console.log(JSON.stringify(report));
}

async function combined(service, input, report) {
  const { startServer } = await import("../dist/server.js");
  const { createLogger } = await import("../dist/core/logger/index.js");
  const { candidateLimits } = await import("../dist/modules/identity/password-workload.js");
  const { phase } = await import("./credential-load.mjs");
  const runtime = await startServer({ host: "127.0.0.1", port: 0, mode: "test" },
    { logger: createLogger({ write() {} }) });
  try {
    const origin = `http://127.0.0.1:${runtime.server.address().port}`;
    const { passwords } = service;
    const { encoded } = await passwords.generate(input);
    const operation = async (_, hash) => requireOk(hash
      ? (await passwords.generate(input)).status === "accepted"
      : (await passwords.verify(input, encoded)).verified);
    const run = (name, seconds) => phase(origin, name, seconds, operation, candidateLimits, () => service);
    await run("mixed", 2);
    report.phases = [await run("hash", 10), await run("verify", 10), await run("mixed", 60)];
    await delay(1000);
    report.resting = rss();
    const burst = await Promise.allSettled(Array.from({ length: 8 }, () => operation(null, true)));
    requireOk(burst.filter(r => r.status === "rejected" && r.reason.reason === "overflow").length === 4
      && burst.filter(r => r.status === "fulfilled").length === 4);
    await operation(null, true);
    report.stats = service.snapshot();
    requireOk(!report.stats.active && !report.stats.queued && !report.stats.deadline);
    report.peak = peak();
  } finally {
    await runtime.shutdown();
  }
}

try {
  if (process.argv[3]) await evaluate(process.argv[3]);
  else prepare();
} catch {
  console.error("Screening qualification failed");
  process.exitCode = 1;
}
