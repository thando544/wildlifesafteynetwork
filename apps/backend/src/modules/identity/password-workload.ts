export interface WorkOptions {
  readonly signal?: AbortSignal;
  /** Remaining request budget, including queue time. May only shorten the controller limit. */
  readonly timeoutMs?: number;
}

type Failure = "overflow" | "deadline" | "cancelled" | "unavailable";

export class PasswordWorkError extends Error {
  readonly reason: Failure;

  constructor(reason: Failure) {
    super("Password operation unavailable");
    this.name = "PasswordWorkError";
    this.reason = reason;
  }
}

/** Share one instance across all credential operations in a process, never one per request. */
export function createPasswordWorkload(limits: {
  concurrency: number; queueSize: number; timeoutMs: number;
}) {
  const { concurrency, queueSize, timeoutMs } = limits;
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 4
      || !Number.isInteger(queueSize) || queueSize < 0 || queueSize > 32
      || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000) {
    throw new RangeError("Invalid password workload limits");
  }
  const queue = new Set<() => void>();
  let active = 0;
  const metrics = {
    started: 0, completed: 0, overflow: 0, deadline: 0, cancelled: 0, unavailable: 0,
    totalWaitMs: 0, maxWaitMs: 0, peakActive: 0, peakQueued: 0,
  };

  function run<T>(task: (signal: AbortSignal, check: () => void) => Promise<T>, options: WorkOptions = {}): Promise<T> {
    const { signal } = options;
    const since = performance.now();
    const budget = Math.min(options.timeoutMs ?? timeoutMs, timeoutMs);
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const abort = () => fail("cancelled");
      function check() {
        if (signal?.aborted) fail("cancelled");
        if (performance.now() - since >= budget) fail("deadline");
        controller.signal.throwIfAborted();
      }
      function finish() {
        settled = true;
        queue.delete(start);
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      }
      function fail(reason: Failure) {
        if (settled) return;
        finish();
        metrics[reason]++;
        if (reason === "deadline" || reason === "cancelled") controller.abort();
        reject(new PasswordWorkError(reason));
      }
      async function start() {
        queue.delete(start);
        active++;
        try {
          check();
          const wait = performance.now() - since;
          metrics.started++;
          metrics.totalWaitMs += wait;
          metrics.maxWaitMs = Math.max(metrics.maxWaitMs, wait);
          metrics.peakActive = Math.max(metrics.peakActive, active);
          const value = await task(controller.signal, check);
          check();
          finish();
          metrics.completed++;
          resolve(value);
        } catch {
          fail("unavailable");
        } finally {
          // A caller may have left while native work was in flight. Only settlement frees a slot.
          active--;
          const next = queue.values().next().value;
          if (next) next();
        }
      }
      if (signal?.aborted) return fail("cancelled");
      if (!Number.isFinite(budget) || budget <= 0) return fail("deadline");
      if (active >= concurrency && queue.size >= queueSize) return fail("overflow");
      signal?.addEventListener("abort", abort, { once: true });
      timer = setTimeout(() => fail("deadline"), Math.ceil(budget));
      if (active < concurrency) void start();
      else {
        queue.add(start);
        metrics.peakQueued = Math.max(metrics.peakQueued, queue.size);
      }
    });
  }
  return { run, snapshot: () => ({ ...metrics, active, queued: queue.size }) };
}

export type PasswordWorkload = ReturnType<typeof createPasswordWorkload>;

/** 003.10 deployment candidate, not an approved production capacity setting. */
export const candidateLimits = Object.freeze({ concurrency: 2, queueSize: 2, timeoutMs: 1000 });
