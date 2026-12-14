import { createHmac } from "node:crypto";
export type Policy = { limit: number; windowMs: number };
export const policies = {
  loginFailure: { limit: 5, windowMs: 900000 },
  loginBurst: { limit: 3, windowMs: 10000 },
  otp: { limit: 5, windowMs: 600000 },
  passwordReset: { limit: 3, windowMs: 3600000 },
  tokenRefresh: { limit: 20, windowMs: 3600000 },
} satisfies Record<string, Policy>;
export type Counter = { count: number; resetAt: number };
// Implement increment + initial expiry atomically in shared storage (e.g. Redis Lua).
// Never implement this with separate GET/SET or INCR/EXPIRE operations.
export interface CounterStore {
  readonly scope: "process" | "shared";
  increment(key: string, windowMs: number): Promise<Counter>;
}
export function rateLimitKey(
  secret: string,
  operation: string,
  parts: readonly string[],
) {
  return createHmac("sha256", secret)
    .update(JSON.stringify([operation, ...parts]))
    .digest("hex");
}
export const normalizeAccount = (account: string) =>
  account.trim().toLowerCase();
export function createLimiter(store: CounterStore, production = false) {
  if (production && store.scope !== "shared")
    throw new Error("Production rate limiting requires shared atomic storage");
  return async (key: string, policy: Policy) => {
    if (
      !Number.isInteger(policy.limit) ||
      policy.limit < 1 ||
      policy.windowMs < 1
    )
      throw new Error("Invalid rate-limit policy");
    const counter = await store.increment(key, policy.windowMs); // Errors fail closed: callers must not continue authentication.
    return {
      allowed: counter.count <= policy.limit,
      remaining: Math.max(0, policy.limit - counter.count),
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((counter.resetAt - Date.now()) / 1000),
      ),
    };
  };
}
// Development/test only. Synchronous mutation before Promise resolution is atomic within one process.
export class MemoryCounterStore implements CounterStore {
  readonly scope = "process" as const;
  private readonly counters = new Map<string, Counter>();
  constructor(
    private readonly now = Date.now,
    private readonly capacity = 10000,
  ) {}
  async increment(key: string, windowMs: number): Promise<Counter> {
    const now = this.now();
    for (const [k, v] of this.counters)
      if (v.resetAt <= now) this.counters.delete(k);
    let entry = this.counters.get(key);
    if (!entry) {
      if (this.counters.size >= this.capacity)
        throw new Error("Rate-limit capacity exceeded");
      entry = { count: 0, resetAt: now + windowMs };
      this.counters.set(key, entry);
    }
    entry.count++;
    return { ...entry };
  }
}
