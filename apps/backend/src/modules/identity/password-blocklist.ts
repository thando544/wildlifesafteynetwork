import type { PasswordBlocklist } from "./passwords.js";

/** Trusted local adapter: bind metadata and membership to the same immutable index.
 * Verify the index and authenticated manifest against independently provisioned trust.
 * Never transmit or retain the lookup digest. No provider is installed here.
 */
export interface LocalPasswordIndex extends PasswordBlocklist {
  readonly revision: number;
  readonly publishedAtMs: number;
  verifyIntegrity(): Promise<boolean>;
}

export interface ScreeningPolicy {
  readonly maxAgeMs: number;
  readonly now?: () => number;
}

export type IndexUpdate = "activated" | "rolled_back" | "rejected" | "busy";

/** Separate control plane from the lookup capability passed to password handling. */
export function createLocalScreening({ maxAgeMs, now = Date.now }: ScreeningPolicy) {
  if (!Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0) throw new RangeError("Invalid screening age limit");
  let active: LocalPasswordIndex | undefined;
  let previous: LocalPasswordIndex | undefined;
  let highWater = 0;
  let updating = false;

  function fresh(index: LocalPasswordIndex) {
    const instant = now();
    const age = instant - index.publishedAtMs;
    return Number.isSafeInteger(instant) && Number.isSafeInteger(index.publishedAtMs)
      && index.publishedAtMs >= 0 && age >= 0 && age < maxAgeMs;
  }

  async function change(source: LocalPasswordIndex | undefined, rollback: boolean,
    commit?: () => void): Promise<IndexUpdate> {
    if (updating) return "busy";
    updating = true;
    try {
      if (!source) return "rejected";
      const { revision, publishedAtMs } = source;
      if (!Number.isSafeInteger(revision) || revision <= 0 || (!rollback && revision <= highWater)) {
        return "rejected";
      }
      const candidate = Object.freeze({
        revision, publishedAtMs,
        verifyIntegrity: source.verifyIntegrity.bind(source),
        contains: source.contains.bind(source),
      });
      if (!fresh(candidate) || await candidate.verifyIntegrity() !== true || !fresh(candidate)
          || source.revision !== revision || source.publishedAtMs !== publishedAtMs) return "rejected";
      // Synchronous commit or throw. A durable store never exposes rollback.
      commit?.();
      previous = rollback || commit ? undefined : active;
      active = candidate;
      if (!rollback) highWater = revision;
      return rollback ? "rolled_back" : "activated";
    } catch {
      return "rejected";
    } finally {
      updating = false;
    }
  }

  const blocklist: PasswordBlocklist = {
    async contains(digest, signal) {
      const index = active;
      try {
        if (index && !signal?.aborted && fresh(index)) {
          const blocked = await index.contains(digest, signal);
          if (index === active && !signal?.aborted && fresh(index) && typeof blocked === "boolean") {
            return blocked;
          }
        }
      } catch {
        // Never propagate provider diagnostics, including paths or lookup material.
      }
      throw new Error("Password screening unavailable");
    },
  };
  return {
    blocklist,
    updates: Object.freeze({
      install: (source: LocalPasswordIndex, commit?: () => void) => change(source, false, commit),
      rollback: () => change(previous, true),
    }),
  };
}
