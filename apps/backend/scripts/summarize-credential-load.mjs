import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [manifest, ...runs] = readFileSync(process.argv[2], "utf8").trim().split("\n").map(line => JSON.parse(line));
assert.equal(runs.length, 11, "Expected all 11 completed cases");
assert.deepEqual(runs.map(r => [r.engine, r.profile, r.mode]), manifest.cases, "Incomplete evaluation");
const sum = values => values.reduce((a, b) => a + b, 0);
const span = values => `${Math.min(...values)}–${Math.max(...values)}`;
const total = { operations: 0, requests: 0, missedTicks: 0, rejected: 0, deadlines: 0 };

console.log("engine/profile/mode  RSS MiB: pre/first/serial/warm/peak/rest  cgroup peak  HTTP stop/drain ms  recovery ms");
for (const run of runs) {
  assert.equal(run.node, runs[0].node);
  assert.equal(run.memoryLimit, 768);
  assert.equal(run.cpuLimit, "200000 100000");
  assert.equal(run.shutdown.active + run.shutdown.queued, 0);
  assert.equal(run.shutdown.completed, run.limits.concurrency + 2);
  assert.equal(run.burst.overflow, 4);
  assert.equal(run.burst.completed, run.limits.concurrency + 2);
  const key = `${run.engine}/${run.profile}/${run.mode}`;
  console.log(key, run.beforeKdf.rss, run.first.rss, run.serial.rss, run.warm.rss, run.rssHwm, run.rest.rss,
    run.containerHwm, run.shutdown.httpMs, run.shutdown.drainedMs, run.burst.recoveryMs);
  const work = run.phases.slice(1);
  const expected = run.mode === "soak" ? [20, 20, 20, 20, 20, 20]
    : ["matrix", "allocator"].includes(run.mode) ? [6, 6, 5, 5] : [10];
  assert.deepEqual(work.map(p => p.seconds), expected);
  const count = sum(work.map(p => p.latency.n));
  console.log("  n, weighted ops/s:", count, (count * 1000 / sum(work.map(p => p.ms))).toFixed(2));
  total.operations += count;
  for (const phase of run.phases) {
    const routes = Object.values(phase.http.routes);
    assert.equal(routes.length, 3);
    assert.ok(routes.every(r => r.n === phase.http.lag.n));
    total.requests += sum(routes.map(r => r.n));
    total.missedTicks += phase.http.missed;
    total.rejected += phase.overflow;
    total.deadlines += phase.deadline;
    assert.ok(phase.peakActive <= run.limits.concurrency && phase.peakQueued <= run.limits.queueSize);
    const t = phase.latency;
    console.log(" ", phase.name, t ? [t.n, t.median, t.p95, t.p99 ?? "-", phase.ops, phase.meanWait,
      phase.cpuCores, phase.peakRss, phase.after.rss].join(" ") : "",
    "loop99, HTTP95 live/discovery/ready:", phase.loopP99, ...routes.map(r => r.p95));
  }
  if (run.mode === "soak") {
    for (const event of [run.maxQueue, run.shortDeadline]) {
      assert.equal(event.queueSize, 32);
      assert.equal(event.attempts, event.completed + event.overflow + event.deadline);
      assert.equal(event.overflow, 4);
    }
    console.log("  soak phase peak RSS range:", span(work.map(p => p.peakRss)));
    console.log("  saturation (excluded from timed totals):", run.maxQueue, run.shortDeadline);
  }
}
const normal = runs.map(r => r.burst);
console.log("Standard bursts: attempts, overflows, deadlines, recovery ms range:",
  sum(normal.map(b => b.attempts)), sum(normal.map(b => b.overflow)), sum(normal.map(b => b.deadline)),
  span(normal.map(b => b.recoveryMs)));
console.log("HTTP-only baseline RSS MiB:", span(runs.map(r => r.beforeKdf.rss)));
console.log("Timed phase peak CPU and lag, cores/ms:", Math.max(...runs.flatMap(r => r.phases.map(p => p.cpuCores))),
  Math.max(...runs.flatMap(r => r.phases.map(p => p.http.lag.max))));
console.log("Timed windows including HTTP baselines:", total);
