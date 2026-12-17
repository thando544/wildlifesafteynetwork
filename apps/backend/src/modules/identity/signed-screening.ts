import { createHash, KeyObject, randomUUID, verify } from "node:crypto";
import { constants, linkSync } from "node:fs";
import { open, readdir, unlink, type FileHandle } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import type {
  LocalPasswordIndex,
  ScreeningPolicy,
} from "./password-blocklist.js";
import { createCredentialCandidate } from "./passwords.js";

const format = "wsn-screening-sha256-v1";
const width = 32;
const maxRows = 1_000_000;
const headerLimit = 512;
const signatureSize = 64;
const identifier = /^[a-z0-9][a-z0-9._-]{0,79}$/;
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;

interface Metadata {
  source: string;
  keyId: string;
  revision: number;
  publishedAtMs: number;
}

export interface ScreeningStore extends ScreeningPolicy {
  readonly directory: string;
  readonly source: string;
  readonly minimumRevision: number;
  readonly anchors: ReadonlyMap<string, KeyObject>;
}

function requireValid(condition: boolean): asserts condition {
  if (!condition) throw new Error("Invalid screening release");
}

export function screeningManifest(
  { source, keyId, revision, publishedAtMs }: Metadata,
  rows: Buffer,
) {
  const count = rows.length / width;
  requireValid(
    typeof source === "string" &&
      identifier.test(source) &&
      typeof keyId === "string" &&
      identifier.test(keyId) &&
      positive(revision) &&
      positive(publishedAtMs) &&
      positive(count) &&
      count <= maxRows,
  );
  const sha256 = createHash("sha256").update(rows).digest("hex");
  return Buffer.from(
    JSON.stringify({
      format,
      source,
      keyId,
      revision,
      publishedAtMs,
      count,
      sha256,
    }) + "\n",
  );
}

async function readRelease(path: string) {
  const file = await open(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = await file.stat();
    requireValid(
      stat.isFile() &&
        stat.size > signatureSize + width &&
        stat.size <= headerLimit + signatureSize + maxRows * width,
    );
    const bytes = Buffer.allocUnsafeSlow(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await file.read(
        bytes,
        offset,
        bytes.length - offset,
        offset,
      );
      requireValid(bytesRead > 0);
      offset += bytesRead;
    }
    requireValid((await file.stat()).size === stat.size);
    return bytes;
  } finally {
    await file.close();
  }
}

async function writeStage(file: FileHandle, bytes: Buffer) {
  await file.writeFile(bytes);
  await file.sync();
  const chunk = Buffer.allocUnsafe(Math.min(bytes.length, 256 * 1024));
  let offset = 0;
  while (offset < bytes.length) {
    const { bytesRead } = await file.read(
      chunk,
      0,
      Math.min(chunk.length, bytes.length - offset),
      offset,
    );
    requireValid(
      bytesRead > 0 &&
        bytes.compare(chunk, 0, bytesRead, offset, offset + bytesRead) === 0,
    );
    offset += bytesRead;
  }
  requireValid((await file.stat()).size === bytes.length);
}

function member(rows: Buffer, digest: Buffer) {
  requireValid(digest.length === width);
  let lo = 0,
    hi = rows.length / width;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    const order = rows.compare(
      digest,
      0,
      width,
      mid * width,
      (mid + 1) * width,
    );
    if (!order) return true;
    if (order < 0) lo = mid + 1;
    else hi = mid;
  }
  return false;
}

async function authenticate(
  bytes: Buffer,
  source: string,
  anchors: ReadonlyMap<string, KeyObject>,
) {
  const end = bytes.subarray(0, headerLimit).indexOf(10) + 1;
  requireValid(end > 0 && bytes.length >= end + signatureSize + width);
  const header = bytes.subarray(0, end);
  const metadata: Metadata = JSON.parse(header.toString("utf8"));
  const key = anchors.get(metadata.keyId);
  const rows = bytes.subarray(end + signatureSize);
  requireValid(
    metadata.source === source &&
      !!key &&
      verify(null, header, key, bytes.subarray(end, end + signatureSize)) &&
      header.equals(screeningManifest(metadata, rows)),
  );
  for (let offset = width; offset < rows.length; offset += width) {
    if (offset % (8192 * width) === 0) await setImmediate();
    requireValid(
      rows.compare(rows, offset, offset + width, offset - width, offset) < 0,
    );
  }
  const index: LocalPasswordIndex = {
    revision: metadata.revision,
    publishedAtMs: metadata.publishedAtMs,
    verifyIntegrity: async () =>
      header.equals(screeningManifest(metadata, rows)),
    contains: async (digest) => member(rows, digest),
  };
  return index;
}

type Result = "activated" | "busy" | "rejected" | "durability_uncertain";

export async function openSignedCredentials(options: ScreeningStore) {
  const { directory, source, minimumRevision } = options;
  const anchors = new Map(options.anchors);
  requireValid(
    positive(minimumRevision) && identifier.test(source) && anchors.size > 0,
  );
  for (const [name, key] of anchors) {
    requireValid(
      identifier.test(name) &&
        key instanceof KeyObject &&
        key.type === "public" &&
        key.asymmetricKeyType === "ed25519",
    );
  }
  const { passwords, blocklist, updates, snapshot } =
    createCredentialCandidate(options);
  const path = (n: number) => join(directory, `snapshot.${n}`);
  let revision = 0;
  let published = 0;
  let busy = false;
  let writable = false;
  async function history() {
    const revisions: number[] = [];
    for (const name of await readdir(directory)) {
      if (!name.startsWith("snapshot.")) continue;
      const n = Number(name.slice("snapshot.".length));
      requireValid(positive(n) && name === `snapshot.${n}`);
      revisions.push(n);
    }
    return revisions.sort((a, b) => b - a);
  }
  try {
    const [latest] = await history();
    if (latest) {
      const head = await authenticate(
        await readRelease(path(latest)),
        source,
        anchors,
      );
      requireValid(head.revision === latest);
      revision = head.revision;
      published = head.publishedAtMs;
      if (revision >= minimumRevision) await updates.install(head);
    }
    writable = true;
  } catch {
    writable = false;
  }

  async function activate(release: string): Promise<Result> {
    if (busy) return "busy";
    if (!writable) return "rejected";
    busy = true;
    const stage = join(directory, `.staging-${randomUUID()}`);
    let staged = false;
    let committed = false;
    try {
      const bytes = await readRelease(release);
      const index = await authenticate(bytes, source, anchors);
      requireValid(
        index.revision >= minimumRevision &&
          index.revision > revision &&
          index.publishedAtMs >= published,
      );
      const file = await open(stage, "wx+", 0o600);
      staged = true;
      try {
        await writeStage(file, bytes);
      } finally {
        await file.close();
      }
      const [current = 0, ...obsolete] = await history();
      requireValid(current === revision);
      const result = await updates.install(index, () => {
        linkSync(stage, path(index.revision));
        committed = true;
      });
      if (result !== "activated") return "rejected";
      revision = index.revision;
      published = index.publishedAtMs;
      const parent = await open(
        directory,
        constants.O_RDONLY | constants.O_DIRECTORY,
      );
      try {
        await parent.sync();
      } finally {
        await parent.close();
      }
      for (const old of obsolete) await unlink(path(old)).catch(() => {});
      return "activated";
    } catch {
      if (!committed) return "rejected";
      writable = false;
      return "durability_uncertain";
    } finally {
      if (staged) await unlink(stage).catch(() => {});
      busy = false;
    }
  }

  return {
    passwords,
    blocklist,
    snapshot,
    activate,
    status: () => ({ revision, writable }),
  };
}
