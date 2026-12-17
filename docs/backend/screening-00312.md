# 003.12 · Local password screening qualification

17 December 2026 · **Engineering targets met in isolation. Do not activate this corpus for production.** Only 48 of 19,640 entries can match a password meeting WSN's length rules. The provider is useful; the coverage is insufficient. [ADR 002](../database/decisions/002-authentication-boundary.md) remains Proposed.

## Dataset decision

Selected for local evaluation: the common-password validator resource in the [Django 5.2.12 release](https://pypi.org/project/Django/5.2.12/), not Django as an application dependency. The release is published under [BSD-3-Clause](https://github.com/django/django/blob/5.2.12/LICENSE). It permits local use, modification and redistribution with the copyright, conditions and disclaimer retained as required; no endorsement. Preserve the notice below with any authorized derivative. This is release-level evidence, not independent legal clearance of every upstream record. No data is distributed in this repository.

The [validator source](https://github.com/django/django/blob/5.2.12/django/contrib/auth/password_validation.py) credits Royce Williams for an unhexed, lowercased, deduplicated top-20,000 list. [Django's update history](https://code.djangoproject.com/ticket/34056) describes the historical Pwned Passwords source. No assured update schedule, current compromise coverage or trustworthy recent corpus publication date. Do **not** use the wheel upload, conversion or signing time to refresh old data. WSN does not perform Django's case or whitespace transformations. Exact membership misses variants. The actual resource was 80,228 compressed bytes, 162,384 decompressed bytes and 19,640 unique lines; 48 met both WSN length constraints (0.24% of entries, **not** a user detection rate).

Selected over unaudited mirrors for traceability, documented release terms and bounded size. [HIBP's terms](https://haveibeenpwned.com/TermsOfUse) and [API documentation](https://haveibeenpwned.com/API/v3) support lawful offline screening subject to applicable terms, but the large SHA-1/NTLM corpus is not convertible to this SHA-256 index by hashing the supplied digests. A managed offline export could supply compatible, fresher coverage; obtain contractual rights, source attribution, update SLA, revocation process, cost and representative size before selection. No remote lookup or runtime downloader.

The [preparer](../../apps/backend/scripts/prepare-screening.py) retrieves only the pinned wheel from the PyPI release, checks SHA-256 pins on both wheel and resource, extracts in memory without executing the package, and writes only sorted digest rows to a new private file. No runtime dependency or candidate material. These pins detect changes; they are not a publisher signature. Operators must independently validate the source and its rights before authorizing any signing. During preliminary licensing research a search tool cached two results containing public plaintext entries; both tool files were deleted. The evaluation-only digest file was removed after testing. No application passwords were supplied to a provider.

## Trust, activation and recovery

Use [openSignedCredentials](../../apps/backend/src/modules/identity/signed-screening.ts) only in trusted composition. No backend startup wiring or defaults. Pass `passwords` alone to the credential service. Keep `activate(path)`, `status()`, aggregate `snapshot()` and digest-only `blocklist` inside the private operator/test boundary. `status().revision` records authenticated history, **not** current eligibility; an expired head may still set the floor. The generic in-memory test adapter's rollback is not exposed.

1. Provision independently authenticated Ed25519 **public** keys (`Map` of key ID to Node `KeyObject`), expected source ID, positive minimum revision, trusted clock and maximum age. Pin the minimum outside the snapshot directory and advance it with successful releases. Never import trust from a bundle. Use one publisher and one process per private local POSIX directory, owner-only access, trusted parent components, no untrusted writers. Require hard links, atomic namespace operations and directory fsync. No shared-volume or distributed writer guarantee.
2. On the release workstation, establish rights and verify upstream origin, true dataset publication time, transform and aggregate counts. After compiling to `dist`, run `node scripts/screening-manifest.mjs ROWS HEADER SOURCE KEY_ID REVISION PUBLISHED_AT_MS`. Use exact canonical JSON plus LF, in order: `format` (`wsn-screening-sha256-v1`), `source`, `keyId`, `revision`, `publishedAtMs`, `count`, `sha256` of all rows. The separate offline signer signs the **exact header including LF** using pure Ed25519. Assemble `header || 64 raw signature bytes || rows` with no other framing. Recheck the approved manifest and rows before signing. Transfer only the signed release via controlled media. No private key is needed at runtime.
3. Pass a trusted local file path to `activate`. A single update runs at a time (`busy` on overlap). The provider bounds the file before allocation, refuses nonregular files and final symlinks, requires canonical bytes, verifies the signature against the independent key and recomputes the content digest. Header ≤512 bytes; 1–1,000,000 strictly increasing, unique, 32-byte binary SHA-256 entries; exact lengths only. Revisions must increase, meet the independent floor and never backdate publication. Age must be nonnegative and strictly below the configured limit at activation and before/after lookup.
4. Write an exclusive 0600 staging file, sync and compare its contents with the verified bytes. Check the current head, recheck freshness/integrity, then hard-link to `snapshot.REVISION` without overwriting and switch the private in-memory view synchronously. Sync the directory before reporting `activated`. Retain the immediately preceding committed release; cleanup of older and staging files is best effort. Precommit errors return `rejected` and preserve the existing snapshot. A directory-sync error **after** publication returns `durability_uncertain`, freezes writes and requires operator reconciliation; never assume a failed acknowledgement means no commit.
5. On restart, ignore staging debris, authenticate the highest numbered snapshot and require its signed revision to match the filename. Never select an older snapshot automatically on corruption. With the writer stopped, inspect the independent floor and release log; remove orphan staging files only after reconciliation. Restore a damaged head from an authenticated copy of that exact release or rebuild a clean store from a higher authorized release with an independently raised floor. For a content correction, issue a higher signed revision with truthful, still-valid provenance, not a rollback flag. Loss or restoration of the whole directory **cannot** be detected solely from local files. Protect the external floor and audit history independently.
6. For routine key rotation, independently provision both keys, reopen, publish a higher revision under the new key, confirm restart and raise the floor before retiring the old key. A compromised signer requires stopping activation, revoking trust out of band, auditing affected revisions and bootstrapping a clean store from independently revalidated data. Never trust a replacement key delivered in-band. The tests use ephemeral signing keys only; production key custody, revocation and rollback-resistant provisioning have **not** been demonstrated.

Lookups use binary search over a private verified buffer. No file or network access per request, candidate digest cache, plaintext transmission or new normalization. Missing, ambiguous, stale or failed screening denies creation. Existing credential verification never consults the index. Source tampering after activation does not mutate the private copy; disk integrity is rechecked on reopen, not polled continuously. The index is sensitive and not a password verifier. Protect files, backups, crash dumps and release equipment. Reject datasets above the cap; do not silently truncate.

## Measurements

Apple M4, 16 GiB, macOS 27.2.1, host Node 24.22.1. All timings below are Linux ARM64 Node 24.24.0 in the pinned Bookworm image, two CPU equivalents, four libuv threads, no external network, read-only mounts, temporary memory-backed staging. One run per condition. The synthetic clock and ephemeral signed revisions exercise mechanics, **not** actual freshness. Cold means first open in a new evaluator process, excluding Node boot, not an evicted filesystem cache. Warm means another open in the same process. Replacement used identical data with a higher signed revision. Disk latency and power loss were not simulated.

**Index choice.** Separate fresh processes, same real rows, 2,000 warmups then 20,000 alternating digest hits/misses. Load ms / RSS increase at load MiB / lookup p50–p95–p99 µs:

- Packed binary search: 0.78 / 1.00 / 0.79–1.75–2.46.
- Hex-key JavaScript Set: 14.67 / 14.63 / 0.21–0.71–1.33.
- Built-in in-memory SQLite BLOB primary key: 13.96 / 12.86 / 0.58–0.92–1.75.

These are raw membership tests including input loading, not signature timings. The set won on speed but saved less than 2 µs at p99. The packed representation needs no secondary index, runtime database or rebuild. It fits the measured memory target even at the imposed cap.

**Signed provider.** 2,000 validation warmups; each following series measured 20,000 calls. Hit keys rotate through the first 1,024 stored digests; misses use one random synthetic input. `validate` includes policy, UTF-8 SHA-256, queue, freshness and lookup, excluding Argon2. Nearest-rank p50 / p95 / p99 in **microseconds**, followed by total process CPU ms. Repeated hot keys are not a random production distribution.

- Real, 128 MiB limit: hit 0.834 / 2.250 / 4.917 (41.66); miss 0.791 / 2.125 / 3.584 (25.29); validation 2.417 / 3.917 / 19.125 (105.03); four concurrent validators 8.625 / 12.250 / 100.042 (72.58).
- Synthetic million evenly spaced prefixes, 320 MiB limit: hit 1.125 / 1.375 / 2.625 (35.59); miss 1.042 / 1.333 / 2.875 (33.44); validation 3.000 / 5.500 / 17.750 (127.68); four concurrent validators 10.000 / 29.334 / 113.709 (91.53).

Both met 1 / 5 / 10 **ms** and ≤64 MiB normal incremental RSS. These are not worst-case guarantees. Normal delta includes evaluator allocations, samples and JIT; it is process high-water before replacement minus pre-open RSS.

- Real: 628,480 packed bytes, 628,745 signed. Cold / warm / first hit 14.44 / 1.94 / 0.154 ms. Cold CPU 20.48 ms. RSS before / loaded / normal peak 51.88 / 60.22 / 72.17 MiB (**+20.29**). Replacement 5.46 ms wall, 11.55 ms CPU, cumulative peak 72.17 MiB. One second after reopen 71.18 MiB; cgroup peak 46.03 MiB.
- Million: 32,000,000 packed bytes, 32,000,271 signed. Cold / warm / first 80.57 / 90.85 / 0.077 ms. Cold CPU 93.56 ms. RSS 51.89 / 90.48 / 102.45 MiB (**+50.56**). Replacement 102.79 ms wall, 116.02 ms CPU, cumulative peak 133.40 MiB. One second after reopen 162.43 MiB; cgroup peak 258.68 MiB. Reopen creates another service and may retain multiple buffers before GC. The 64 MiB target is **not** an update or restart ceiling. Cgroup accounting includes fixture preparation, tmpfs and different shared-page charges; do not add it to RSS.

**Native Profile B plus real index.** 768 MiB, 2 s mixed warmup, four closed-loop clients, two active + two waiting, 1,000 ms total. Native v19, 32 MiB, three passes, one lane, 16-byte salt, 32-byte output unchanged. Throughput includes drain. Latencies include queueing. All phases used 2.00 CPU cores.

- Generation with screening, 10 s: 486 completed, 48.24/s, 81.27 / 91.08 / 116.74 ms, mean wait 41.24 ms, loop p99 4.09 ms, sampled peak RSS 211.54 MiB.
- Verification without screening, 10 s: 490, 48.66/s, 81.21 / 90.17 / 99.49 ms, wait 40.85 ms, loop p99 3.02 ms, peak 212.16 MiB.
- Alternating, 60 s: 2,878, 47.91/s, 81.27 / 94.45 / 125.95 ms, wait 41.65 ms, loop p99 3.17 ms, peak 214.09 MiB.

3,854 timed operations, zero ordinary overflows or deadlines. Eight simultaneous generations yielded four immediate overflows and four completions, then a successful generation and empty queue. Maximum wait 171.19 ms across the run. Peak process RSS 214.21 MiB; resting 150.20 MiB after one second. Cgroup peak 187.09 MiB. Same-process probes every 50 ms returned 4,800 expected responses with no missed ticks. Mixed liveness p95 / p99 / max 1.63 / 11.46 / 71.45 ms; discovery p95 1.57 ms; disabled readiness p95 1.65 ms (503). No live database, concurrent large import under hashing load, multi-hour soak, filesystem fault injection beyond staging interruption or production traffic.

## Recommendation and verification

Keep 768 MiB as an **evaluation** envelope for the small dataset (about 581 MiB above observed cgroup peak). Keep two active and two queued, never raise for throughput. Both CPUs saturated: qualify three CPU equivalents for two slots or evaluate one slot if sharing two CPUs. Reserve at least 8 MiB for the current release store plus inbound file; at the cap plan 256 MiB for current, predecessor, staging, inbound and debris, with backups separate. Monitor age, active revision, disk usage, rejected updates, latency and CPU. Requalify the chosen larger source on durable storage with simultaneous updates, HTTP traffic, long runs and real operator drills.

Full backend **121 discovered, 118 passed, 0 failed, 3 skipped, 0 cancelled**: 103 prior passes plus [15 new cases](../../apps/backend/tests/signed-screening.test.mjs). Only the existing live PostgreSQL tests skipped. Strict TypeScript, module boundaries, isolated production build, Oxlint, manifest CLI, saturation/recovery and shutdown passed. Compiled probes: live/discovery 200, disabled readiness 503, users and both auth paths 404. SIGINT and SIGTERM each stopped with exit 0. No PostgreSQL connections, migrations, role/grant, credential, production, Docker volume or deployment changes. No credential persistence, sessions, endpoints or production activation.

**003.13 proposal:** approve coverage and rights for a current longer-password corpus, freshness policy, independent key and floor custody, recovery ownership and target-host budget. Demonstrate those controls before considering production activation. Authentication workflows and storage remain separate decisions.

## Reproduce

From `apps/backend`, use a fresh private directory outside Git. The first step requires release-network access and prior pin/license review. Remove the evaluation index after use. Benchmark stdout is aggregate JSON. No image or runtime change to the application.

```sh
work=$(mktemp -d)
python3 scripts/prepare-screening.py "$work/index"
out="dist/verification-00312-$(uuidgen)"
npm_config_ignore_scripts=true npm run build -- --outDir "$out"
trial() {
  docker run --rm --read-only --network none --user node --cpus 2 \
    --memory "$1" --memory-swap "$1" --tmpfs /tmp:rw,noexec,nosuid,size=112m \
    -e UV_THREADPOOL_SIZE=4 \
    --mount "type=bind,source=$work/index,target=/index,readonly" \
    --mount "type=bind,source=$PWD/$out,target=/app/dist,readonly" \
    --mount "type=bind,source=$PWD/package.json,target=/app/package.json,readonly" \
    --mount "type=bind,source=$PWD/node_modules,target=/app/node_modules,readonly" \
    --mount "type=bind,source=$PWD/scripts,target=/app/scripts,readonly" \
    node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 \
    node "/app/scripts/$2.mjs" "$3" ${4:+"$4"}
}
for mode in packed set sqlite; do trial 768m compare-screening "$mode" /index; done
trial 128m benchmark-screening real
trial 320m benchmark-screening million
trial 768m benchmark-screening combined
```

## Django distribution notice

```text
Copyright (c) Django Software Foundation and individual contributors.
All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

    1. Redistributions of source code must retain the above copyright notice,
       this list of conditions and the following disclaimer.

    2. Redistributions in binary form must reproduce the above copyright
       notice, this list of conditions and the following disclaimer in the
       documentation and/or other materials provided with the distribution.

    3. Neither the name of Django nor the names of its contributors may be used
       to endorse or promote products derived from this software without
       specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
