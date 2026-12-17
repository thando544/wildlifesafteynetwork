# 008 · Database testing strategy — Milestone 001

**Planned tests, not results.** No database connection, SQL execution or fixture creation is authorized here. Run only after separate approval and implementation. The [dictionary](003-data-dictionary.md), [security matrix](004-security-and-rbac.md), [spatial rules](005-spatial-architecture.md) and [operation contracts](006-database-functions-and-triggers.md) define the expected behavior.

## Harness and evidence

- Use a disposable PostgreSQL 17 cluster with a distinct data directory, explicit test-only address, identities and sentinel. Require positive cluster and database identity checks before setup or teardown; refuse developer, default, `wsn_dev`, `wsn-dev`, legacy and production targets. No inherited developer environment or fallback connection. Use separate native ARM64 compatibility and application test runs.
- Build from reviewed migrations only. Use synthetic accounts, invented polygons unrelated to parks, artificial timestamps and harmless media with synthetic metadata. Never copy wildlife coordinates, production credentials or user records. Use dedicated fixtures for two jurisdictions, a disabled/invalid configuration, community account, ranger, moderator, professional, investigator, operator and administrator with distinct grants.
- Run catalog assertions as an isolated test inspector. Run behavior tests through **actual restricted logins**, not as owner or by switching from a superuser. Include separate sessions and commit boundaries for race, audit, lock and expiry tests. Restore fresh fixture state between tests. Test rollback, post-commit behavior and failed commit separately.
- For every scenario record fixture version, expected outcome, observed status, affected row counts, history/audit effects, role class, timings and redacted failures. Include a negative assertion about what did **not** happen. Compare API schemas independently of database rows. Fail the release on an unexplained difference.

## Structural acceptance

| ID | Positive case | Negative case and expected result |
| --- | --- | --- |
| K01 | Compare all 35 table names, column types, defaults, FK actions, PK/unique/partial/GiST definitions and owners to 002/003. Verify ordinary inserts through approved operations. | Missing FK index, invalid index, public grant, wrong owner or unexpected object fails the fingerprint gate. |
| K02 | One account with no profile, then one private profile with phone. Allow different users with distinct normalized identifiers. | Duplicate profile, case-equivalent email, malformed phone, orphan or invalid username rejected. No phone in public API, logs or events. |
| K03 | One user with several live roles; revoke then regrant, retaining both episodes. | Duplicate active grant or role-permission edge, partial revocation pair, self-grant or unapproved null grantor fails. Referenced roles/users cannot be deleted. |
| K04 | Insert versions within one region and activate a complete approved bundle. Allow many drafts. | Attach a geographic zone to another region's policy, activate two bundles, or change published geometry: refuse. No active bundle means no admission. |
| K05 | Correct report/decision pair; single warning; status, assessment and alert histories keyed by distinct revisions. | Mismatched report and approval, reused decision, second alert for same report, duplicate revision or orphan media rejected. Deleting a referenced report is restricted. |
| K06 | A draft safety guide may lack steps; approve a qualified, ordered edition, with optional risk. | Missing reviewer, step gap, repeated ordinal, duplicate null-risk published scope, expired or retired guide: no public edition. |
| K07 | Each case has exactly one target. Human action has a human actor, automated action a service. | Empty or multi-target case, missing actor, mismatched case/target revision or empty reason fails at constraint or operation as specified. |

Where a row check is sufficient, assert a database constraint rejection using an isolated fixture writer (e.g. FK `23503`, uniqueness `23505`, CHECK `23514`). A runtime permission rejection alone does not prove that a CHECK exists. Conversely, a privileged fixture write cannot prove runtime isolation.

## F01 and spatial correctness

| ID | Exercise | Expected evidence |
| --- | --- | --- |
| S01 | Interior and human-only edge; multiple overlapping human polygons in one jurisdiction; point in a hole or outside all. | Covered human point admitted once with one fix, all matches, initial status and audit. Hole/outside denied generically, no persistent input. |
| S02 | Protected-only, suppression-only, overlapping human/protected, shared edge, shared vertex, cross-region veto. Reverse evaluation order. | Suppression always wins. Same non-disclosing denial; no report, location, hit, media request, publication decision or coordinate-bearing denial log. |
| S03 | Wrong SRID/type, empty polygon, self-intersection, swapped out-of-range axes, non-finite values, valid multipolygon and geographic holes. | Reject before normalization/activation where appropriate. Valid lon/lat round-trip and topology match independent fixture expectations. Bad configuration never becomes an apparent outside-zone result. |
| S04 | Missing bundle, region ambiguity, extension unavailable and spatial evaluation error, including attempted ranger intake. | Fail closed, no write and no ranger outage bypass. Distinguish 503 dependency failure from generic valid policy denial without exposing boundaries. |
| S05 | Authenticated authorised ranger with purpose and valid negative community test; repeat with missing permission, purpose, assignment, failed audit or ordinary eligible point. | First commits one restricted exception and audit, no alert. All invalid cases leave no partial incident. A staff login or administrator alone is insufficient. |
| S06 | Test points just inside/outside a synthetic metre radius, exact boundary, invalid public center, unsafe landmark and too-small display area. | Geography distance behaves in metres; vetted area contains display point and conservatively covers approved footprint. No exact-point fallback. Verify independent coarse mapping across nearby samples. |
| S07 | Concurrent bundle swap while submitting and publishing; then add overlapping suppression in a different region. | Either complete old or complete new policy, never mixed; relevant reads stop at activation. No stale warning, cache hit or replay after withdrawal. |
| S08 | Evaluate approved representative loads and query plans with sparse and dense regions, large polygons and area searches. | Verify GiST eligibility, exact predicate recheck, bounded response size, lock time and reviewer-approved latency budgets. Small fixtures may legitimately use sequential scans. |

## F02 and privacy

| ID | Exercise | Expected evidence |
| --- | --- | --- |
| P01 | Eligible community sighting, approved synthetic rules and validity, all gates passed. | Atomic approval, one alert and history. Reported danger preserved, assessed danger null, provisional label and explicit absence of authority verification. No official verification row. |
| P02 | Independently set each admission, suppression, species, fields, privacy, media, abuse, rate and eligibility gate to failed or not_run. Try untrusted or stale input. | Completed negative evaluations preserve per-check outcomes and reason; no active new warning. Unauthorized calls cannot manufacture decisions. Missing prerequisites never become passed. |
| P03 | No media; then supplied quarantine, failed scan, unstripped file, conflicting EXIF, absent EXIF, safe approved derivative and attachment added during release. | Only no attachment permits not_applicable. Missing EXIF alone is not fraud. Conflicts follow safety review. Changed revision prevents stale release. No original key, EXIF, raw narrative or precise landmark in public output. |
| P04 | Assigned professional assesses a provisional report; attempt identical operation as worker, voter, unassigned staff and administrator without permission. | Only authorised assessment updates danger/verification/history. Stale release becomes ineligible until fresh decision. Votes, automation and staff publication never create official assessment. |
| P05 | Test all four expiration specificity levels, separate provisional/verified scope, unknown risk, no rule, duplicate active wildcard, historic upload and exact cutoff. | Deterministic approved match or no release. No null/elapsed cutoff, duplicate wildcard or upload-based refresh. At equality public read stops even if worker is delayed. |
| P06 | Withdraw before deadline; run concurrent expiry workers twice; repeat a confirmation and attempt a ranger auto-release. | Withdrawal and expiry can coexist; no duplicate transition, extension, assessment reversal, automatic renewal or ranger alert. Expired history remains private. |
| P07 | Compare multiple audiences, adjacent areas, repeated observations, error paths, thumbnails, offline bundles and event replay. | Only curated areas, coarse time and safe content; no path, internal report/staff ID, rejected GPS, original/EXIF, hidden content or cached evidence. Check composed disclosures, not just field names. |

## F03 and community participation

| ID | Exercise | Expected evidence |
| --- | --- | --- |
| C01 | Anonymous public browse; attempt private, withdrawn, expired and unpublished reads. Submit as anonymous/visitor and as an active account. | Only eligible public data readable; account required for report, vote and comment. Public ID cannot substitute for owner receipt or private investigation scope. |
| C02 | Pass, uncertainty and high-risk outcomes on creation and edit; race edit against hide. | Immediate publication on pass, otherwise withhold for review or reject prohibited input. Check exact GPS, movement, private contact and restricted operations including alias. No stale edit reverses moderation. |
| C03 | Flag published comment, retry same flag, receive distinct allegations, then independent high-risk detection. | Case without automatic hiding or proof of misconduct. Retry deduplicated. Only independent risk detection temporarily withholds. No public flagger identity. |
| C04 | Author edits/deletes own comment. Another account attempts same. Moderator approves, hides, removes and restores eligible content; try restoring author deletion. | Only authorized transitions succeed; restoration ends published, never a sixth state. All actions have actor, reason, timestamp and consistent revision. Deleted body not publicly retrievable. |
| C05 | Read every state and paginate while a parent expires or a comment is hidden. Race two feedback updates. | Published only on every page; no stale cached content. At most one live vote per account/alert, history retained. Compare all five F02 fields before and after: unchanged by comments, flags and votes. |

## D21, functions and operational controls

| ID | Exercise | Expected evidence |
| --- | --- | --- |
| A01 | For every signature in 006 test the explicitly granted caller, wrong login, absent/expired/revoked proof, null and malformed required fields, valid and stale revisions. | Exact return types and allowed side effects only. Deny by default. Public credentials cannot perform staff, verifier or migration operations even with a valid staff session. |
| A02 | Check CONNECT, schema USAGE/CREATE, object ownership, tables, sequences, function EXECUTE, inherited membership and role assumption paths including `PUBLIC` and newly created test objects. | Named public views work without base SELECT; no base mutation, privileged role assumption or default execution. Verify projected columns and owner permissions independently of application middleware. |
| A03 | Check fixed trusted search paths and execution owners. If RLS is adopted, run allow/deny fixtures under runtime, projection and function identities. | No dependency on untrusted actor settings. Only assigned case and proper resource type qualify. Document owner exceptions separately. |
| A04 | Read a single synthetic fix through broker, then wrong case, stale proof, wrong evidence scope, unavailable audit and failed commit. | Successful audit durable before delivery. No result on failure, no public/WS/offline evidence. Logs, diagnostics, queue and audit contain no raw coordinates or proofs. |
| A05 | Append audit normally. Exercise trigger with isolated non-owner maintenance fixture for UPDATE/DELETE, then check runtime TRUNCATE rights independently. | Append succeeds, both trigger paths reject, runtime lacks mutation/TRUNCATE. Verify exception rollback versus separately recorded sanitized failure. |
| A06 | Test session expiry, disabled account, credential version change, simultaneous refresh and revoked grant during a privileged call. | At most one refresh generation succeeds; if strict reuse is selected, revocation commits despite denied result. A revoked entitlement cannot authorize a subsequent operation or subscription. |
| A07 | Run final setup twice and concurrently on fresh isolated installations. Repeat after revoking founder and after interrupted setup. | Exactly one successful founding grant and audit, no first-user promotion, self-grant, automatic GPS, DB ownership or superuser entitlement. Subsequent recovery is separate. |
| A08 | Synthetic hold, due purge, repeat purge, storage cleanup failure and restore rehearsal. | Active hold respected, no extra read authority, purge clears point and hits together, expired evidence never reappears after recovery. Preserve non-sensitive history and deletion markers. |
| A09 | Submit identical and conflicting request keys under concurrency. Interrupt an operation between child writes and before commit. | One outcome per accepted request key, no mismatched replay, orphan, leaked denied GPS, premature delivery or partial audit. |

## Release gate

Rehearse [007](007-migration-strategy.md): approved fresh install, repeat run, unexpected legacy table refusal, checksum drift, lock contention, transactional failure, partial nontransactional recovery and restore into an isolated target. Compare restored schema, permissions, business invariants and catalog fingerprint. Record exact PostgreSQL/PostGIS and dependency builds. Require data-owner, wildlife-policy and security review of results. Unapproved parameters use clearly labelled synthetic test values; a passing fixture never approves a production policy.
