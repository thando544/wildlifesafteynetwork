import * as crypto from "node:crypto";

export type Profile = "A" | "B" | "C";
export const approvedProfile = "B" as const;

/** This backend supports stable Node 24 releases with the native async API. */
export function assertCredentialRuntime(
  runtime: { version: string; argon2: unknown } = { version: process.versions.node, argon2: crypto.argon2 },
) {
  const match = /^24\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(runtime.version);
  if (!match || Number(match[1]) < 7 || typeof runtime.argon2 !== "function") {
    throw new Error("Password credentials require Node.js >=24.7.0 <25 with native crypto.argon2");
  }
}

// A and C are comparison fixtures only. Node's Argon2id implements v19.
const profiles = Object.freeze({
  A: Object.freeze({ memory: 19456, passes: 2, parallelism: 1, tagLength: 32 }),
  B: Object.freeze({ memory: 32768, passes: 3, parallelism: 1, tagLength: 32 }),
  C: Object.freeze({ memory: 65536, passes: 3, parallelism: 1, tagLength: 32 }),
});

export function parameters(profile: Profile) {
  if (profile !== "A" && profile !== "B" && profile !== "C") throw new RangeError("Unsupported profile");
  return profiles[profile];
}

export type Argon2id = (
  message: Buffer, nonce: Buffer, cost: ReturnType<typeof parameters>,
) => Promise<Buffer>;
export const nodeArgon2id: Argon2id = (message, nonce, cost) =>
  new Promise((resolve, reject) => {
    crypto.argon2("argon2id", { message, nonce, ...cost }, (error, bytes) => {
      if (error) reject(error);
      else resolve(bytes);
    });
  });

const base64 = (bytes: Buffer) => bytes.toString("base64").replace(/=+$/, "");

export function encodeVerifier(profile: Profile, salt: Buffer, tag: Buffer): string {
  const { memory, passes, parallelism, tagLength } = parameters(profile);
  if (salt.length !== 16 || tag.length !== tagLength) throw new Error("Invalid Argon2id output");
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${base64(salt)}$${base64(tag)}`;
}
export function parseVerifier(value: unknown) {
  if (typeof value !== "string" || value.length > 128) return null;
  const match = /^\$argon2id\$v=19\$m=(\d{5}),t=([23]),p=1\$([A-Za-z0-9+/]{22})\$([A-Za-z0-9+/]{43})$/.exec(value);
  if (!match) return null;
  const profile = (["A", "B", "C"] as const).find(key =>
    profiles[key].memory === Number(match[1]) && profiles[key].passes === Number(match[2]));
  if (!profile) return null;
  const salt = Buffer.from(match[3]!, "base64");
  const tag = Buffer.from(match[4]!, "base64");
  if (encodeVerifier(profile, salt, tag) !== value) return null;
  return { profile, salt, tag };
}

export function parseApprovedVerifier(value: unknown) {
  const parsed = parseVerifier(value);
  return parsed?.profile === approvedProfile ? parsed : null;
}

export function needsUpgrade(source: Profile, target: Profile) {
  const policy = parameters(target);
  const stored = parameters(source);
  return stored.memory < policy.memory || stored.passes < policy.passes;
}

export function rehashStatus(value: unknown, target: Profile) {
  const parsed = parseVerifier(value);
  if (!parsed) return "unsupported";
  return needsUpgrade(parsed.profile, target) ? "upgrade" : "current";
}
