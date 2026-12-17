// Isolated Linux evaluation only. No runtime configuration, DB initialization or credential output.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { open } from "node:fs/promises";
import { arch, cpus, release, totalmem } from "node:os";
import { resolve } from "node:path";
import { monitorEventLoopDelay } from "node:perf_hooks";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";

const image = "node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8";
const round = n => Math.round(n * 100) / 100;
const mib = bytes => round(Number(bytes) / 1048576);
const clock = () => performance.now();
const cgroup = name => readFileSync(`/sys/fs/cgroup/${name}`, "utf8").trim();
const routes = [["/health/live", 200], ["/api/v1", 200], ["/api/v1/health", 503]];

function distribution(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  if (!n) throw new Error("No samples");
  const percentile = p => round(sorted[Math.ceil(n * p) - 1]);
  return { n, median: round((sorted[(n - 1) >> 1] + sorted[n >> 1]) / 2),
    p95: percentile(.95), p99: n >= 100 ? percentile(.99) : null, max: round(sorted[n - 1]) };
}

function memory() {
  const { rss, heapUsed, external } = process.memoryUsage();
  const anon = /^RssAnon:\s+(\d+)/m.exec(readFileSync("/proc/self/status", "utf8"));
  return { rss: mib(rss), anonymous: mib(Number(anon[1]) * 1024), heap: mib(heapUsed),
    external: mib(external), container: mib(cgroup("memory.current")) };
}

async function probe(origin, [path, expected]) {
  const start = clock();
  const response = await fetch(origin + path, { signal: AbortSignal.timeout(2000) });
  await response.arrayBuffer();
  if (response.status !== expected) throw new Error("Unexpected HTTP status");
  return clock() - start;
}

// One bounded group per tick. Record missed ticks instead of building an HTTP backlog.
async function traffic(origin, end) {
  const samples = routes.map(() => []);
  const lag = [];
  let missed = 0;
  for (let tick = clock(); tick < end; tick += 50) {
    if (tick > clock()) await delay(tick - clock());
    if (clock() - tick >= 50) { missed++; continue; }
    lag.push(Math.max(0, clock() - tick));
    const times = await Promise.all(routes.map(route => probe(origin, route)));
    times.forEach((value, i) => samples[i].push(value));
  }
  return { missed, lag: distribution(lag),
    routes: Object.fromEntries(routes.map(([path], i) => [path, distribution(samples[i])])) };
}

export async function phase(origin, name, seconds, operation, limits, createWorkload) {
  const pool = createWorkload(limits);
  const initial = pool.snapshot();
  const samples = [];
  const loop = monitorEventLoopDelay({ resolution: 2 });
  const before = memory();
  let peakRss = before.rss;
  let peakContainer = before.container;
  const sampler = setInterval(() => {
    peakRss = Math.max(peakRss, mib(process.memoryUsage.rss()));
    peakContainer = Math.max(peakContainer, mib(cgroup("memory.current")));
  }, 10);
  const start = clock();
  const end = start + seconds * 1000;
  const cpu = process.cpuUsage();
  let issued = 0;
  async function client() {
    while (clock() < end) {
      const hash = name === "hash" || (name === "mixed" && issued % 2 === 0);
      issued++;
      const since = clock();
      await operation(pool, hash);
      samples.push(clock() - since);
    }
  }
  loop.enable();
  let http;
  try {
    [http] = await Promise.all([traffic(origin, end),
      ...Array.from({ length: name === "idle" ? 0 : limits.concurrency + 2 }, client)]);
  } finally {
    clearInterval(sampler);
    loop.disable();
  }
  const ms = clock() - start;
  const used = process.cpuUsage(cpu);
  const stats = pool.snapshot();
  if (stats.completed - initial.completed !== issued || stats.active || stats.queued) throw new Error("Workload mismatch");
  return { name, seconds, ms: round(ms), cpuCores: round((used.user + used.system) / (ms * 1000)),
    ops: round(issued * 1000 / ms), latency: issued ? distribution(samples) : null,
    meanWait: issued ? round((stats.totalWaitMs - initial.totalWaitMs) / issued) : 0,
    overflow: stats.overflow - initial.overflow, deadline: stats.deadline - initial.deadline,
    // High-water metrics span the controller lifetime when a process shares it across phases.
    maxWait: round(stats.maxWaitMs), peakActive: stats.peakActive, peakQueued: stats.peakQueued,
    loopP95: round(loop.percentile(95) / 1e6), loopP99: round(loop.percentile(99) / 1e6),
    before, peakRss, peakContainer, after: memory(), http };
}

export async function exercise({ service, createPasswordWorkload, password, startServer, logger }, mode) {
  const limits = { concurrency: mode === "single" ? 1 : mode === "four" ? 4 : 2,
    queueSize: 2, timeoutMs: 1000 };
  const runtime = await startServer({ host: "127.0.0.1", port: 0, mode: "test" }, { logger });
  const origin = `http://127.0.0.1:${runtime.server.address().port}`;
  const result = { node: process.version, arch: arch(), kernel: release(), glibc: process.report.getReport().header.glibcVersionRuntime,
    memoryLimit: mib(cgroup("memory.max")), cpuLimit: cgroup("cpu.max"), limits, phases: [] };
  const services = new WeakMap();
  let encoded;
  async function operation(pool, hash = false, options) {
    if (!services.has(pool)) services.set(pool, service(pool));
    const api = services.get(pool);
    const ok = hash ? (await api.generate(password, options)).status === "accepted"
      : (await api.verify(password, encoded, options)).verified;
    if (!ok) throw new Error("Unexpected decision");
  }
  const measure = (name, seconds) => phase(origin, name, seconds, operation, limits, createPasswordWorkload);
  try {
    await Promise.all(routes.map(route => probe(origin, route)));
    result.phases.push(await measure("idle", 3));
    result.beforeKdf = memory();
    const warm = createPasswordWorkload(limits);
    ({ encoded } = await service(warm).generate(password));
    result.first = memory();
    for (let i = 0; i < 12; i++) await operation(warm);
    result.serial = memory();
    await measure("mixed", 1);
    result.warm = memory();
    const stages = mode === "matrix" || mode === "allocator"
      ? [["hash", 6], ["verify", 6], ["mixed", 5], ["mixed", 5]]
      : mode === "soak" ? Array.from({ length: 6 }, () => ["mixed", 20]) : [["mixed", 10]];
    for (const [name, seconds] of stages) result.phases.push(await measure(name, seconds));
    await delay(1000);
    result.rest = memory();
    const burst = async (queueSize, timeoutMs) => {
      const pool = createPasswordWorkload({ ...limits, queueSize });
      const attempts = limits.concurrency + queueSize + 4;
      const started = clock();
      const outcomes = await Promise.allSettled(Array.from({ length: attempts }, () => operation(pool, false, { timeoutMs })));
      const stats = pool.snapshot();
      if (stats.overflow !== 4 || stats.unavailable || stats.peakQueued !== queueSize ||
          outcomes.filter(x => x.status === "rejected").length !== stats.overflow + stats.deadline) {
        throw new Error("Unexpected saturation");
      }
      while (pool.snapshot().active && clock() - started < 5000) await delay(5);
      if (pool.snapshot().active || pool.snapshot().queued) throw new Error("Drain failed");
      const recovered = clock();
      await operation(pool);
      return { attempts, queueSize, timeoutMs, completed: stats.completed, overflow: stats.overflow,
        deadline: stats.deadline, drainMs: round(recovered - started), recoveryMs: round(clock() - recovered) };
    };
    result.burst = await burst(2, 1000);
    if (mode === "soak") {
      result.maxQueue = await burst(32, 1000);
      result.shortDeadline = await burst(32, 25);
    }
    const pool = createPasswordWorkload(limits);
    const pending = Array.from({ length: limits.concurrency + 2 }, () => operation(pool));
    const started = clock();
    const draining = Promise.all(pending);
    await runtime.shutdown();
    const httpMs = round(clock() - started);
    await draining;
    result.shutdown = { httpMs, drainedMs: round(clock() - started), ...pool.snapshot() };
    result.final = memory();
    result.rssHwm = mib(process.resourceUsage().maxRSS * 1024);
    result.containerHwm = mib(cgroup("memory.peak"));
    return result;
  } finally {
    await runtime.shutdown();
  }
}

/** One fresh process and cgroup per case. Host writes only aggregate JSONL, exclusively. */
export async function evaluate(dist, prefix, output) {
  const run = promisify(execFile);
  const cases = ["A", "B", "C"].flatMap(profile =>
    ["node", "addon"].map(engine => [engine, profile, "matrix"]));
  cases.push(["node", "A", "allocator"], ["addon", "A", "allocator"],
    ["node", "B", "single"], ["node", "B", "four"], ["node", "B", "soak"]);
  const mount = (source, target) => ["--mount", `type=bind,source=${resolve(source)},target=${target},readonly`];
  const file = await open(output, "wx");
  try {
    const host = { cpu: cpus()[0].model, arch: arch(), kernel: release(), memory: mib(totalmem()) };
    await file.writeFile(JSON.stringify({ host, image, addon: "0.45.3", uvThreads: 4, cases }) + "\n");
    for (const [engine, profile, mode] of cases) {
      const args = ["run", "--rm", "--read-only", "--network", "none", "--user", "node",
        "--cpus", "2", "--memory", "768m", "--memory-swap", "768m", "-e", "UV_THREADPOOL_SIZE=4",
        ...mount(dist, "/app/dist"), ...mount("node_modules", "/app/node_modules"),
        ...mount("package.json", "/app/package.json"), ...mount(prefix, "/candidate"),
        ...mount("scripts/benchmark-credentials.mjs", "/bench.mjs"),
        ...mount("scripts/credential-load.mjs", "/credential-load.mjs")];
      if (mode === "allocator") args.push("-e", "MALLOC_MMAP_THRESHOLD_=131072");
      const { stdout } = await run("docker", [...args, image, "node", "/bench.mjs", "/app/dist",
        "/candidate", engine, profile, "--worker", mode], { timeout: 180000 });
      const data = JSON.parse(stdout);
      await file.writeFile(JSON.stringify({ engine, profile, mode, ...data }) + "\n");
      console.log(engine, profile, mode, "peak MiB RSS/cgroup", data.rssHwm, data.containerHwm,
        "rest RSS", data.rest.rss, "ops/s", data.phases.slice(1).map(p => p.ops).join(", "));
    }
  } finally {
    await file.close();
  }
}
