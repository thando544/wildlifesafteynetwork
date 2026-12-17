# Credential readiness · 003.10

17 December 2026 · **Founder review, not deployment approval.** [ADR 002](../database/decisions/002-authentication-boundary.md) remains Proposed. Package A covers the isolated [credential boundary](../database/002-identity-access.md#isolated-password-credentials--0039), not a production implementation, persistence, grant, account workflow or session policy.

## Founder decision requested

**Recommend native Node.js Argon2id, profile B (32 MiB, three passes, one lane), not a production switch.** B sustained about twice C's throughput on the target architecture and used more memory-hard work than A without A's observed retention. The native adapter led on Linux and avoids adding a binary dependency. Neither the fastest KDF nor a successful isolated test defines a production capacity guarantee.

Approve or defer each item separately:

1. Native adapter, exact patched Node 24 runtime and pinned Bookworm digest with a patch requalification process. API floor 24.7.0, tested Linux patch 24.24.0. No fallback.
2. Profile B for new credentials, v19, 16-byte random salt, 32-byte tag. Decide the production verification allowlist explicitly; do not grandfather evaluation profiles or downgrade stronger verifiers by default. Preserve credential-version invalidation.
3. One controller per process, **at most two active, two waiting, 1,000 ms total**. Start with one active on a shared two-vCPU API; qualify two with dedicated CPU headroom. Reject overflow immediately; deadlines include screening and queue wait. Separately approve distributed admission, abuse controls and service-level objectives.
4. Provision a **768 MiB evaluation envelope**, one process, and qualify three vCPUs for two active jobs (only two vCPUs were measured). Require a sustained production-like test with the actual provider, concurrent API mix, observability, memory alerts and independent HTTP driver before activation. Agree on acceptable p99, queue rejection, timeout and recovery rates; observed maxima are not SLOs.
5. Local exact screening with authenticated offline updates; approve license, coverage, format, freshness window, update ownership and failure policy before choosing any provider.

Approval here does not authorize storage, endpoints, token issuance, MFA, session policies, database grants or automatic ADR acceptance.

## Observed results

Eleven independent Linux cases completed. **20,044 timed KDF operations, zero ordinary overflows or deadlines**, and 20,937 expected HTTP responses including baselines. One scheduled trio was missed; maximum recorded dispatch lag was 49.1 ms. Overload tests are separate below. These are closed-loop measurements, not sustainable external arrival-rate guarantees.

Two slots plus two waiting; default allocator. Latency includes queueing. Hash and verify each show **median / p95 / p99 ms**; throughput in operations/s. Mixed columns are repeated alternating windows. Memory is whole-case process high-water / one-second rest / container high-water in MiB.

| Candidate | Hash ms | Verify ms | Hash / verify per s | Mixed per s, runs 1 / 2 | Verify mean wait ms | Memory MiB |
| --- | --- | --- | --- | --- | --- | --- |
| Native A | 30.10 / 33.68 / 37.78 | 29.99 / 33.34 / 38.40 | 130.31 / 131.33 | 126.77 / 130.42 | 15.15 | 274.36 / 271.64 / 230.34 |
| Addon A | 33.43 / 39.64 / 44.99 | 33.41 / 36.72 / 44.26 | 115.36 / 117.70 | 115.87 / 116.41 | 16.91 | 222.26 / 222.26 / 177.37 |
| Native B | 78.76 / 85.98 / 144.33 | 78.81 / 85.08 / 88.43 | 49.59 / 50.20 | 49.46 / 50.20 | 39.48 | 211.51 / 126.46 / 166.68 |
| Addon B | 90.66 / 95.76 / 100.48 | 90.85 / 97.36 / 119.96 | 43.79 / 43.50 | 44.15 / 43.67 | 45.58 | 204.42 / 135.35 / 159.00 |
| Native C | 165.75 / 182.92 / 190.40 | 166.60 / 181.90 / 194.25 | 23.80 / 23.71 | 21.30 / 22.69 | 82.95 | 272.23 / 138.20 / 227.21 |
| Addon C | 192.74 / 215.22 / 271.71 | 201.74 / 231.60 / 248.78 | 20.17 / 19.50 | 17.88 / 19.75 | 100.80 | 274.84 / 140.62 / 229.81 |

### Repetition, CPU and ordinary HTTP traffic

Native B mixed, changing both active slots and closed-loop client count. One and four slots ran 10 s each. Two slots ran six 20 s windows; throughput is weighted across windows and latency values are ranges of per-window statistics. These are operating points, not a fixed-arrival head-to-head comparison.

| Slots | Jobs / ops per s | CPU cores | Median / p95 / p99 ms | Mean wait ms | RSS / cgroup peak MiB | Loop p99 ms | HTTP p95 ms: live / discovery / readiness |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 269 / 26.63 | 1.05 | 108.60 / 136.54 / 166.22 | 74.62 | 176.89 / 132.45 | 3.04 | 1.91 / 1.88 / 1.86 |
| 2 | 5,674 / 47.11 | 2.00 | 80.42–85.00 / 84.94–129.00 / 96.33–174.13 | 40.32–44.90 | 209.04 / 165.36 | 3.05–5.06 | 1.07–6.07 / 0.97–6.10 / 0.99–6.17 |
| 4 | 401 / 39.64 | 2.00 | 152.76 / 197.94 / 220.23 | 50.06 | 276.64 / 231.91 | 51.12 | 50.14 / 50.08 / 50.28 |

Four slots made all three endpoint p95s roughly ten times their own HTTP-only baseline (4.81 / 4.61 / 4.64 ms). They consumed the same quota as two while doing less work. CPU contention is consistent with these measurements; they do not isolate scheduling from worker contention. Do not raise concurrency on memory availability alone.

The two-slot soak baseline was 4.03 / 4.02 / 4.15 ms. Mixed throughput by window was 47.49, 47.97, 46.84, 49.42, 46.58 and 44.35/s. Window peak RSS was 206.28–209.04 MiB. End RSS rose from 118.56 to 142.36 after the second window and ended at 145.06, still above the 105.67 baseline. That short plateau does not establish long-term stability. No cross-platform ranking is inferred from the different 003.9 standalone test.

### Bursts, recovery and shutdown

- Standard bursts: 89 submissions, 45 completed, 44 overflow (49.44%), no deadline. Four slots fewer than demand in each case by design. A new verification succeeded after every drain (15.48–91.68 ms).
- Native B, two active plus the maximum **32 queued**: 38 submitted, 34 completed, 4 overflow (10.53%), zero deadline, 709.50 ms to drain and 38.95 ms for a fresh verification. At an intentionally short 25 ms caller budget: 4 overflow and 34 deadline (89.47% of attempts), no successes, 44.35 ms to actual drain, then 37.45 ms to verify normally. Caller cancellation does not stop native work.
- In all cases the listener stopped in 0.38–1.76 ms with jobs outstanding. All work settled within 32.12–194.85 ms from shutdown start; no active or pending work remained. Future runtime integration must stop admission and join outstanding work explicitly. The signal checks below test the unmodified compiled server separately.

### Deployment budget (proposed, not measured minima)

The HTTP-only RSS range was 95.18–106.01 MiB. For planning reserve **160 MiB process baseline + 64 MiB container/operational overhead + 192 MiB allocator/transient allowance + 2 MiB queue allowance + 192 MiB untouched safety margin**. These are conservative, non-attributed allowances, not additive measurements. The queue allowance models up to 32 small private work items at 64 KiB each, not request bodies, open HTTP sockets, or an entire blocklist. Measure the actual provider and any additional replicas/sidecars separately.

Add nominal B workspaces of 32, 64 or 128 MiB for one, two or four active operations: **642, 674 or 738 MiB** total modeled budget. If C is accepted, budget for it even when generating B: 674, 738 or 866 MiB. Under a 768 MiB cap, `floor((768 − 610) / worst_allowed_workspace)` allows four B or two C slots after applying the code cap, **not** permission to use them. On two CPU equivalents the observed saturation already consumed both at two slots. Reserve roughly one CPU equivalent for ordinary API work or isolate hashing; use the tighter of the CPU, memory and controller limits. At two slots the 32-waiter stress queue could consume most of the deadline even without real screening.

Suggested next **evaluation** settings, not separate pools or production policy: community B up to two active/two waiting with CPU headroom; privileged staff B one active/one waiting with separately authenticated assurance, not a stronger KDF inferred from a client role; recovery B one active/no waiting, freshness-checked screening and independent abuse controls. All share the same 1 s maximum KDF budget and aggregate process ceiling. Never sum these limits, reveal account type through pre-authentication behavior or grant privileged access on a password match.

## Measurement design

[Aggregate JSONL evidence](credential-load-00310.jsonl) · [benchmark entry](../../apps/backend/scripts/benchmark-credentials.mjs) · [Linux workload](../../apps/backend/scripts/credential-load.mjs) · [summary and completeness checks](../../apps/backend/scripts/summarize-credential-load.mjs). The first line identifies the host, image, thread pool and ordered cases. Each subsequent line describes a fresh process and cgroup. No input, salt, tag, verifier or individual request log is saved.

- Apple M4, 16 GiB, macOS 27.2.1, Darwin 27.2.0 ARM64, host Node 24.22.1; Docker 29.10.1. Debian Bookworm ARM64, LinuxKit 7.0.14, glibc 2.36, Node **24.24.0**, pinned `node:24-bookworm-slim` digest in the manifest. Two CPU equivalents, 768 MiB limit, no additional swap, four libuv workers. Sequential network-disabled, read-only containers, unprivileged user. Compiled server and installed backend modules mounted read-only, not a deployed image. No Compose changes. The developer machine was not reserved exclusively.
- Each case uses the same WSN code, randomly generated synthetic input, fresh salts, one known-good verifier, no-op screening fixture, logger with discarded output, `startServer` without a database dependency and a real loopback listener. Only the injected raw KDF changes. A/B/C mean **19 MiB × 2 / 32 MiB × 3 / 64 MiB × 3**, respectively, all one lane, 16-byte salt, 32-byte result. These are nominal workspace sizes and pass counts, not process memory or per-pass concurrent allocations.
- One priming HTTP trio, 3 s HTTP-only baseline, one hash and 12 serial verifications, then 1 s mixed warmup. Matrix: 6 s hash, 6 s verify and two 5 s mixed windows. Mixed alternates by submission, not by completion. For each engine repeat A with only `MALLOC_MMAP_THRESHOLD_=131072` changed. Native B additionally runs 10 s with one active job, 10 s with four and six consecutive 20 s mixed windows with two. Timers stop new work, then drain; each window uses a fresh controller in the same process. The two-minute soak is not a multi-day leak test.
- Closed-loop clients = active limit + two, keeping the two waiting slots busy. Each successful completion admits a replacement. Default trial deadline 1 s including queue. Normal windows require every decision to succeed; errors stop the run rather than disappearing from percentiles. The separate verification bursts force rejection. After drain, another verification on the same controller checks recovery. The last burst starts shutdown with active and pending work; the harness separately joins HTTP shutdown and all submitted jobs. No server hook is installed.
- Each 50 ms, attempt one parallel trio: `/health/live` 200, `/api/v1` 200, `/api/v1/health` **503**. A missed tick is counted, never replayed. Response latency includes reading the body, not scheduling lag (recorded separately). Same-process traffic understates stalls compared with an independent client. The initial baseline includes runtime warmup; faster subsequent probes do not establish that hashing helps HTTP. No DB test, TLS, external traffic, disk logging, real screening cost or distributed limiter.
- All timings in ms. Median averages the middle pair, p95/p99 use nearest rank; omit p99 below 100 samples. Per-window quantiles are not pooled. Throughput includes drain time, queue waits use controller totals, CPU cores = process user + system CPU time divided by elapsed time. Event loop sampled at 2 ms resolution; RSS and cgroup current sampled every 10 ms. `rssHwm` and `containerHwm` are kernel lifetime peaks, not sums or necessarily simultaneous. `rest` is one second after the last timed window **before** stress bursts. `anonymous` is Linux RssAnon; V8 heap/external values cannot attribute all native allocations.

## Investigating the Linux RSS inversion

With native A at default glibc settings, the process showed **105.59 MiB before hashing → 105.83 after the first hash → 239.26 after 12 serial verifies**. Over that same serial sequence, anonymous RSS increased from 54.10 to 187.49 MiB while V8 heap used rose from 22.98 to 23.41 MiB. This happened before concurrent work. Two active 19 MiB workspaces cannot explain that pattern on their own. Peak RSS was 274.36 MiB; 271.64 remained after a second idle. The cgroup peaked at 230.34 MiB.

Under a fixed 128 KiB mmap threshold, native A was **95.18 → 95.48 → 95.94 MiB**, with a 176.29 MiB peak and 116.67 MiB at rest. Compare increases within cases: +133.67 vs +0.76 MiB after the serial sequence, not just the difference between absolute process peaks. Addon A showed the same direction: +76.60 vs +0.57 MiB after serial work, with 222.26 vs 111.63 MiB at rest. Weighted throughput fell from 129.81 to 125.26/s native and 116.35 to 110.32/s addon. Both runs followed the same schedule, not the same completed operation count. The setting was confined to disposable controls, not applied to the API.

[glibc documents](https://sourceware.org/glibc/manual/latest/html_node/Memory-Allocation-Tunables.html) that fixing this threshold disables dynamic adjustment and favors separate mappings for large allocations. The control supports allocator-dependent retention of anonymous memory after work completes. Native worker arenas, reuse and fragmentation are plausible contributors. These counters do **not** identify individual allocations, prove a leak, exclude one, or establish that any credential data remains. Do not adopt a global allocator setting from one comparison. RSS counts resident mapped pages; memory.current and memory.peak track cgroup charges including kernel and cache costs and may exclude pages charged elsewhere. The counters can cross; subtracting one from the other is not a measure of overhead.

## Reproduce

From `apps/backend` on the recorded architecture, with lockfile dependencies installed, a compatible Node 24 patch and Docker with cgroup v2. Use a fresh output name: the runner refuses to overwrite evidence. Only the isolated addon prefix is needed for comparison; the production dependency graph is unchanged. No test URL, `.env` or database connection is required.

```sh
out="dist/verification-00310-$(uuidgen)"
candidate="$(mktemp -d)/candidate"
report="dist/credential-load-$(uuidgen).jsonl"
npm_config_ignore_scripts=true npm run build -- --outDir "$out"
npm install --prefix "$candidate" --ignore-scripts --no-save --no-package-lock --no-audit --no-fund argon2@0.45.3
node scripts/benchmark-credentials.mjs "$out" "$candidate" --sustained "$report"
node scripts/summarize-credential-load.mjs "$report"
```

To check the archived observations directly, run `node scripts/summarize-credential-load.mjs ../../docs/backend/credential-load-00310.jsonl`. The original two-argument benchmark remains available for raw PHC interoperability and short platform comparisons.

## Implementation and security review

The native asynchronous [Node crypto API](https://nodejs.org/docs/v24.24.0/api/crypto.html#cryptoargon2algorithm-parameters-callback) was added in **24.7.0**. That is the API floor, not a recommended unpatched release. The crypto module is stable; this newer entry has no separate experimental marker in the checked manual. It returns bytes, so WSN owns canonical encoding and constant-time comparison. Node 24.22.1 on macOS and 24.24.0 on Linux worked in 003.9; this sustained evaluation is Linux only. These are not tests of every 24.x patch or an isolated comparison of OS performance. `engines: 24.x`, newer Node typings and a floating Compose build base do not guarantee runtime support. Pin and requalify the exact patched runtime and image digest before release.

`argon2@0.45.3` provides asynchronous raw and encoded APIs, prebuilt Node-API binaries on both evaluated ARM64 platforms and bidirectional profile A PHC compatibility in 003.9. The addon is viable but adds a native artifact, transitive dependencies and potential `node-gyp` fallback on unsupported platforms. A working prebuild is not provenance verification. Lock transitive dependencies, verify release artifacts and test clean installs separately if selected. Native shifts patch responsibility to Node and the base image. Neither option gets automatic approval from speed, API availability or these tests.

The [credential tests](../../apps/backend/tests/credentials.test.mjs) and [controller tests](../../apps/backend/tests/password-workload.test.mjs) exercise the actual private interfaces. PHC parsing gates Argon2id v19, exact tuples, canonical Base64, salt/output lengths and overall size **before dispatch**. Reject malformed Unicode, count 15–128 scalar values, cap UTF-8 at 512 bytes and preserve exact whitespace and normalization. Unavailable screening cannot permit creation. A mismatch denies, malformed trusted storage and broken adapters fail as unavailable; authentication never delegates permissions. Costs can flag an upgrade, not a downgrade or a write. A future committed replacement still advances the credential version.

Deadline and cancellation remove waiters, signal cooperative dependencies and retain active slots until settlement. A nonsettling provider can exhaust all slots despite bounded memory; require its own timeout and isolation. The controller is per instance, not cross-replica admission or reserved worker capacity. Keep a single shared budget per process. HTTP logging uses metadata only; private generated values and lookup digests are not safe DTOs. Top-level redaction is not a general sanitizer. No proof of memory erasure, unknown-account timing parity, live persistence, or production abuse protection follows from this evaluation.

**Regression evidence:** 95 tests discovered, 92 passed, 0 failed, 0 cancelled, 3 existing live PostgreSQL tests skipped with no test URL. All 20 credential/controller tests preserved; no tests changed. Strict TypeScript, module boundaries, production compilation and Oxlint passed. Fresh compiled processes returned 200 for liveness/discovery, 503 for disabled readiness and 404 for users/login, then logged clean stops with SIGTERM and SIGINT respectively (exit 0). No live PostgreSQL verification.

## Compromised-password screening

- **Local snapshot:** highest request privacy and no network dependency. Requires a licensed corpus, secure updates, versioning, disk or memory capacity, checks for corruption and accountable freshness. Measure the real index separately; an in-memory corpus is not included in this budget.
- **Remote partial lookup:** can reduce disclosure relative to a full digest but still discloses a prefix, requester and timing. Padding and controlled egress help, not eliminate, correlation. Network failure, quotas and provider terms affect availability. A service using a different digest cannot be queried by converting the existing SHA-256 lookup. No plaintext, full digest or account identifier should leave the boundary.
- **Managed screening:** potentially less update work and better freshness guarantees, with fees, contractual retention/residency review, outages and vendor dependency. Reject any integration that needs plaintext or correlates lookups to account identities.
- **Recommended hybrid, not enabled:** fetch authenticated, licensed deltas out of band; validate integrity, coverage, age and rollback safety, then atomically replace a versioned local index. Use the existing injectable `contains` interface for local exact membership, never remote fallback during a request. Confirm approximate positives locally. Keep a last-known-good snapshot only within an approved maximum age; absent, invalid or stale data means unavailable for generation. Existing verification is independent. Apply generic registration/recovery responses, consistent processing for unknown accounts and shared admission controls to avoid exposing account existence. Approve operator, source rights, refresh SLA, failure handling and storage cost separately.
