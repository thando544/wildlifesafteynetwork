import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  approvedProfile, assertCredentialRuntime, encodeVerifier, needsUpgrade, nodeArgon2id,
  parameters, parseApprovedVerifier, parseVerifier, type Argon2id, type Profile,
} from "./argon2id.js";
import {
  candidateLimits, createPasswordWorkload, PasswordWorkError, type PasswordWorkload, type WorkOptions,
} from "./password-workload.js";
import { createLocalScreening, type ScreeningPolicy } from "./password-blocklist.js";
import type { CredentialVerifier } from "./authentication.js";
import type { Account } from "./lifecycle.js";

export interface PasswordBlocklist {
  contains(sha256: Buffer, signal?: AbortSignal): Promise<boolean>;
}

export type PasswordPolicy = "accepted" | "invalid" | "blocked" | "screening_unavailable";
export type Verification = { verified: false } | { verified: true; needsRehash: boolean };
function validInput(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 256 || !value.isWellFormed()
      || Buffer.byteLength(value, "utf8") > 512) return false;
  const count = [...value].length;
  return count >= 15 && count <= 128;
}

async function screen(value: string, list: PasswordBlocklist | undefined, signal?: AbortSignal): Promise<PasswordPolicy> {
  if (!list) return "screening_unavailable";
  const lookup = createHash("sha256").update(value, "utf8").digest();
  try {
    const blocked = await list.contains(lookup, signal);
    if (blocked === false) return "accepted";
    return blocked === true ? "blocked" : "screening_unavailable";
  } catch {
    return "screening_unavailable";
  } finally {
    lookup.fill(0);
  }
}

type PasswordConfig = {
  profile: Profile; derive: Argon2id; workload: PasswordWorkload; blocklist?: PasswordBlocklist;
};

// One bounded process-local controller for all candidate operations, including screening.
const candidateWorkload = createPasswordWorkload(candidateLimits);

/** Assemble once in the trusted composition root. No HTTP wiring or default dataset. */
export function createCredentialCandidate(policy: ScreeningPolicy) {
  assertCredentialRuntime();
  const { blocklist, updates } = createLocalScreening(policy);
  const passwords = buildPasswords({
    profile: approvedProfile, derive: nodeArgon2id, workload: candidateWorkload, blocklist,
  }, parseApprovedVerifier);
  return { passwords, blocklist: Object.freeze(blocklist), updates, snapshot: candidateWorkload.snapshot };
}

/** Isolated evaluation and dependency tests only. Never use for application credentials. */
export function createPasswords(config: PasswordConfig) {
  return buildPasswords(config, parseVerifier);
}

function buildPasswords(config: PasswordConfig, parse: typeof parseVerifier) {
  const { profile, derive, workload, blocklist } = config;
  parameters(profile);

  async function compute(value: string, salt: Buffer, selected: Profile) {
    const message = Buffer.from(value, "utf8");
    try {
      const cost = parameters(selected);
      const tag = await derive(message, salt, cost);
      if (!Buffer.isBuffer(tag) || tag.length !== cost.tagLength) throw new PasswordWorkError("unavailable");
      return tag;
    } finally {
      message.fill(0);
    }
  }

  async function validate(value: unknown, options?: WorkOptions): Promise<PasswordPolicy> {
    if (!validInput(value)) return "invalid";
    return workload.run(signal => screen(value, blocklist, signal), options);
  }

  async function generate(value: unknown, options?: WorkOptions) {
    if (!validInput(value)) return { status: "invalid" } as const;
    return workload.run(async (signal, check) => {
      const status = await screen(value, blocklist, signal);
      if (status !== "accepted") return { status } as const;
      check();
      const salt = randomBytes(16);
      const tag = await compute(value, salt, profile);
      try {
        return { status, encoded: encodeVerifier(profile, salt, tag) } as const;
      } finally {
        tag.fill(0);
      }
    }, options);
  }

  async function verify(value: unknown, stored: unknown, options?: WorkOptions): Promise<Verification> {
    if (!validInput(value)) return { verified: false };
    const parsed = parse(stored);
    // Invalid trusted storage is not an ordinary password mismatch.
    if (!parsed) throw new PasswordWorkError("unavailable");
    return workload.run(async () => {
      const tag = await compute(value, parsed.salt, parsed.profile);
      try {
        return timingSafeEqual(tag, parsed.tag)
          ? { verified: true, needsRehash: needsUpgrade(parsed.profile, profile) }
          : { verified: false };
      } finally {
        tag.fill(0);
        parsed.tag.fill(0);
      }
    }, options);
  }

  /** Trusted account snapshot and verifier must come from the same private lookup, never HTTP. */
  function forAccount(
    value: unknown, record: { account: Account; encoded: string }, options?: WorkOptions,
  ): CredentialVerifier {
    const { id, status, credentialVersion } = record.account;
    const { encoded } = record;
    return async () => (await verify(value, encoded, options)).verified
      ? { id, status, credentialVersion } : null;
  }

  return { validate, generate, verify, forAccount };
}
