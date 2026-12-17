# Password screening · founder decision, 003.11

**003.12 update:** Local screening, authenticated offline updates, no plaintext transmission and fail-closed creation are approved. See [signed provider, measured results and operating procedure](screening-00312.md). The evaluated historical validator data is insufficient by itself. The following describes the earlier decision point and synthetic fixture, not the current signed store.

17 December 2026 · **Provider and operating policy undecided.** [ADR 002](../database/decisions/002-authentication-boundary.md) remains Proposed. The founder approved native Argon2id profile B and PHC encoding, not a dataset, production budget, registration workflow or deployment.

**Recommendation:** qualify an exact local index with authenticated offline updates. Keep provider traffic out of the request path and fail generation closed without a verified, sufficiently current snapshot. Do not require a working blocklist to verify an existing password. The [implemented boundary](../database/002-identity-access.md#approved-hashing-boundary--00311) ships empty.

## Provider options

No contractual rights, release cadence, coverage or resource footprint have been established. The following are questions and trade-offs, not vendor guarantees.

| Approach | Rights and update frequency to establish | Memory and availability | Integrity and operating responsibility |
| --- | --- | --- | --- |
| Periodic local full snapshot | Confirm commercial use, transformation, local copies, backups and deletion obligations. Negotiate a publication interval; schedule imports against actual releases. | Entire index or mapped working set; budget for concurrent old and new snapshots during swaps. No per-request network. | Security validates provenance and signed manifests; operations stages full replacements, checks freshness and rehearses rollback. |
| Local base plus authenticated deltas | Require permission to derive indexes, retain a predecessor and apply updates. Establish delta cadence, gap detection and full resync schedule. | Similar serving footprint, plus staging and rebuild space. Lower routine transfer, more update complexity. | Verify base, continuity, final index digest and signed metadata. Named operator monitors feed lag and repairs missed versions. |
| Managed offline export | Contract for local lookup rights, format, export schedule, support, incident notifications and termination rights. | Local working set still required; paid supplier support may reduce internal curation. | Supplier curates; WSN independently checks origin, expiry, format and service continuity. |
| Remote partial-digest lookup | Review API terms, query quotas, retention, jurisdiction, update policy and outage SLA. | Smaller local index, network latency and external availability on every check. Prefix and timing metadata can correlate requests. | Not supported by the local-only boundary. Requires independent privacy and security approval. No plaintext or full lookup digest may be sent. |

For sizing only, a packed SHA-256 index needs **32 × entry count bytes** before metadata, search structures, allocator overhead or a second copy. Ten million entries would be about 305 MiB for the digest bytes alone; a JavaScript set can cost much more. Measure peak RSS and cgroup charges during lookup, staging, activation and rollback. The earlier 768 MiB evaluation envelope does **not** include a production corpus. Require exact local confirmation of probabilistic matches. A feed containing only another digest algorithm is not convertible to SHA-256 by rehashing the supplied digest. Require a compatible representation and explicit rights; do not collect plaintext to work around a format mismatch.

## Decisions and controls before procurement or activation

1. **Coverage and rights:** approve a specific source, common-password and breach coverage, format, permitted transformations, retention, distribution and cost after legal review.
2. **Freshness:** agree a trustworthy publication timestamp, maximum acceptable age, import schedule, alert threshold, outage procedure and on-call owner. No default age exists. Age must be nonnegative and strictly less than the injected limit at activation and during lookup. Use a trustworthy clock. No indefinite last-known-good exception.
3. **Integrity:** require an independently trusted signer/key policy, an authenticated manifest covering revision, publication time, format and content, and verification of the complete staged index. Provision key rotation and incident recovery. The interface delegates this work to `verifyIntegrity()` on a trusted immutable local adapter. A positive callback is not an implementation of a signature verifier. Do not accept a caller-provided provider, path, release or self-asserted trust flag.
4. **Updates and rollback:** restrict operator access and audit revisions, not password lookups. Validate offline, stage completely and publish atomically. Serialize writers; reject replay. Reverify a still-fresh predecessor on explicit rollback, never silently downgrade. A failed replacement does not invalidate a separately verified active snapshot. Before multiple replicas or restart, design durable high-water tracking, revocation, consistent rollout, resource disposal and rollback authorization. Current control is in-process only; a restart begins unavailable.
5. **Deployment:** qualify the real provider under load, including denial, expiry, failed update, corruption, clock faults and recovery. Budget CPU and index memory separately. Require bounded provider execution, restricted network egress, shared rate limits and non-enumerating public outcomes before any endpoint. Provider code sees sensitive transient lookup bytes, never plaintext; it must not retain or log them. An injected adapter is a trust boundary, not a sandbox.

## Native B repeat measurements

**Test fixture only.** A deterministic 4,096-entry synthetic digest set, fixed test clock and cardinality check exercised the local membership and publication interfaces. No provider, real corpus, signature processing, storage or network lookup. The set is not evidence of coverage or production screening cost.

Apple M4 ARM64, macOS 27.2.1 host (Node 24.22.1); [003.10 Bookworm image](credential-readiness-00310.md#measurement-design) with Node 24.24.0 Linux ARM64, two CPU equivalents, 768 MiB, four libuv threads, read-only mounts and no external network. One shared controller, two active, two FIFO waiting, 1 s total. Synthetic random password, initial generation and 2 s mixed warmup, then four closed-loop clients alongside the same loopback HTTP probe trio every 50 ms. Mixed alternates generation and verification. Median, nearest-rank p95 and p99 include queueing; throughput includes drain. Event-loop resolution 2 ms, sampled RSS every 10 ms, process high-water measured independently.

| Timed workload | Completed / local checks | Ops/s | Median / p95 / p99 ms | Mean queue ms | CPU cores | Loop p95 / p99 ms | Sampled peak RSS MiB |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Generate, 10 s | 495 / 495 | 49.25 | 79.49 / 90.16 / 124.05 | 40.40 | 2.00 | 2.71 / 3.38 | 212.35 |
| Verify, 10 s | 500 / 0 | 49.63 | 79.04 / 84.39 / 98.84 | 40.06 | 2.00 | 2.62 / 3.15 | 212.72 |
| Mixed, 60 s | 2,907 / 1,454 | 48.39 | 80.99 / 91.89 / 112.55 | 41.25 | 2.00 | 2.65 / 3.38 | 214.16 |

3,902 timed operations, 1,949 screening calls, zero ordinary overflows and deadlines. Peak RSS **214.28 MiB**, resting RSS **150.27 MiB** after one second; peak sampled cgroup current **170.76 MiB**. In a separate eight-request verification burst four completed and four overflowed; the next verification succeeded and active/queued counts returned to zero. Mean wait is per phase; reported maximum wait and peak occupancy span the controller lifetime.

4,800 timed loopback probes returned expected statuses without missed intervals. During mixed load, p95 was 6.20 ms for liveness, 6.26 ms for API discovery and 6.50 ms for disabled readiness (503). The benchmark uses a same-process client, no real database or traffic, and a discarded log destination. Both CPUs were consumed under saturation. Retain the [CPU headroom and qualification gates](credential-readiness-00310.md#deployment-budget-proposed-not-measured-minima); do not infer production limits, isolated blocklist overhead or multi-hour stability from these windows.

### Reproduction and regression

From `apps/backend` with the existing lockfile dependencies and Docker cgroup v2. The command emits aggregate JSON only. The digest pins a benchmark artifact, not a production runtime upgrade.

```sh
out="dist/verification-00311-$(uuidgen)"
npm_config_ignore_scripts=true npm run build -- --outDir "$out"
docker run --rm --read-only --network none --user node --cpus 2 \
  --memory 768m --memory-swap 768m -e UV_THREADPOOL_SIZE=4 \
  --mount "type=bind,source=$PWD/$out,target=/app/dist,readonly" \
  --mount "type=bind,source=$PWD/package.json,target=/app/package.json,readonly" \
  --mount "type=bind,source=$PWD/node_modules,target=/app/node_modules,readonly" \
  --mount "type=bind,source=$PWD/scripts,target=/app/scripts,readonly" \
  node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 \
  node /app/scripts/benchmark-profile-b.mjs
```

The final offline run discovered 106 tests: 103 passed (92 previous + [11 new](../../apps/backend/tests/credential-candidate.test.mjs)), zero failed, three gated PostgreSQL tests skipped. A malformed test fixture was corrected to construct and check 128 supplementary scalars / 512 bytes; the validation rules were unchanged. Strict TypeScript, boundaries, isolated production build and lint passed. Compiled liveness/discovery 200, disabled readiness 503, unimplemented users and authentication routes 404. SIGTERM and SIGINT each stopped cleanly with exit 0. The missing-native-API check also failed closed in a disposable process. A separate local cross-check using the retained evaluation reference `argon2@0.45.3` verified synthetic PHC B in both directions; it is not a backend dependency or fallback. No live PostgreSQL test was run.
