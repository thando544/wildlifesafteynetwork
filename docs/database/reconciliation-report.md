# Milestone 002 — database discovery and schema reconciliation

Date: 2026-12-14 (Africa/Harare). Status: discovery complete; implementation requires review and approval.

**Conclusion:** the live database contains one legacy identity table, not the reviewed identity subsystem. The configured application identity is a superuser. PostGIS is absent, and the proposed PostGIS 3.5 image tags do not match the current ARM64 platform. Preserve the existing database and volume; do not run the old drafts or bootstrap the design as if this were an empty database.

## Evidence and scope

- **Verified** means observed in repository files, PostgreSQL catalogs, Docker metadata or registry manifests during this inspection.
- **Design** means specified by the five baseline documents, which themselves say “design for review”; this report does not infer approval from their existence.
- **Finding** means a comparison or security implication of that evidence.
- **Recommendation** means future work, not an executed operation or an approved design change.

Read in full: [architecture](architecture.md), [schema](schema.md), [ERD](erd.mmd), [data dictionary](data-dictionary.md), and [API data contracts](api-data-contracts.md). Also inspected Compose, current TypeScript database/configuration code, the migration-directory README and the existing working-tree status. Previous changes and migration drafts were preserved.

Database inspection used the existing configured database and role, overriding only the inspection client's host/port to `127.0.0.1:5435`. The client requested `default_transaction_read_only=on` at connection startup; `transaction_read_only` returned `on`. All executed SQL was SELECT against catalogs, metadata views or built-in inspection functions. No application relation was queried, including no row counts or password hashes. No database passwords, role password verifiers, query texts from other sessions or container environment dumps were collected.

Catalog sources: `pg_database`, `pg_namespace`, `pg_class`, `pg_attribute`, `pg_attrdef`, `pg_collation`, `pg_constraint`, `pg_index`, `pg_trigger`, `pg_proc`, `pg_language`, `pg_extension`, `pg_available_extensions`, `pg_roles` (explicit non-password fields), `pg_auth_members`, `pg_default_acl`, `pg_policies`, and connection identity/count fields in `pg_stat_activity`. Definitions came from `pg_get_constraintdef`, `pg_get_indexdef`, `pg_get_triggerdef` and the one application's `pg_get_functiondef`; privileges from ACL expansion and `has_*_privilege`. Relation enumeration covered all non-system schemas, not just migration-name guesses.

The sandbox initially denied host socket access (EPERM); host access was authorized without changing the database role. One metadata query failed with SQLSTATE 42704 because it treated `lc_collate`/`lc_ctype` as server settings. The corrected query read them from `pg_database`. **No catalog permission denial occurred, and no database privilege elevation was attempted.** Queries ran as separate read-only statements, not an atomic snapshot; repeat the inventory immediately before any future migration.

## 1. Existing database inventory

### Server and persistence — verified

| Item | Observed value |
| --- | --- |
| Server | PostgreSQL **17.12**, server version number `170012` |
| Build | `aarch64-unknown-linux-musl`, GCC Alpine 15.2.0, 64-bit |
| Database / owner | `wsn-dev` / `wsn-local` |
| Inspection current_user / session_user | `wsn-local` / `wsn-local` |
| Encoding / locale | UTF8; `en_US.utf8` for collation and ctype; libc provider; no recorded collation version |
| Session search_path | `"$user", public` |
| Data directory | `/var/lib/postgresql/data` |
| Container / image reference | `backend-postgres-1` / `postgres:17-alpine` |
| Running image ID / local repository digest | `sha256:526f86d93c6ea08fd3f1fe5605650cacc781b2c6013169a0ad8f42c7d3d84f32` |
| Image platform | `linux/arm64` |
| Compose volume key / actual volume | `postgres_data` / **`backend_postgres_data`** |
| Volume driver / mount | local; mounted read-write at `/var/lib/postgresql/data` |
| Docker volume source | `/var/lib/docker/volumes/backend_postgres_data/_data` inside Docker's environment |
| Published port | `127.0.0.1:5435` → container `5432` |

Compose's fallback names `wsn_dev`/`wsn_local` are not the actual hyphenated database/role names above. Preserve configured names; a fallback is not evidence of the initialized cluster's identity. No volume contents were opened and no container was restarted, replaced or created.

### Schemas, relations and extensions — verified

Schemas: `identity` (owner `wsn-local`), `public` (owner `pg_database_owner`), `pg_catalog`, `information_schema`, and `pg_toast` (the latter three owned by `wsn-local`). No other schemas were returned.

The only non-system table is **`identity.users`**, owned by `wsn-local`. Its three indexes are `users_pkey`, `users_email_unique`, and `users_username_unique`. There are no non-system views, materialized views, sequences, foreign tables or partitioned tables. No migration ledger exists in the inspected database: this includes the absence of `schema_migrations`, `pgmigrations`, Flyway history or any differently named additional user table. This cannot establish whether an external tool or another database once tracked migrations.

Only `plpgsql` 1.0 is installed, in `pg_catalog`, owned by `wsn-local`. `citext` 1.6 and `pgcrypto` 1.3 are available but not installed. `postgis` has no entry in `pg_available_extensions` and is not installed. PostgreSQL's built-in `gen_random_uuid()` is already usable by the column default; a pgcrypto dependency is not implied by that default.

### Live columns — verified

All eight columns are NOT NULL. There are no identity/generated columns or explicit column ACLs.

| Ordinal | Column | Type | Default |
| --- | --- | --- | --- |
| 1 | id | uuid | gen_random_uuid() |
| 2 | username | varchar(30) | none |
| 3 | email | varchar(254) | none |
| 4 | password_hash | text | none |
| 5 | is_active | boolean | true |
| 6 | is_email_verified | boolean | false |
| 7 | created_at | timestamptz | CURRENT_TIMESTAMP |
| 8 | updated_at | timestamptz | CURRENT_TIMESTAMP |

### Constraints, indexes and functions — verified

| Object | Definition / status |
| --- | --- |
| users_pkey | PRIMARY KEY (id), valid nondeferrable constraint and unique btree index |
| users_username_format | CHECK on case-sensitive text regex `^[a-z0-9_]{3,30}$` |
| users_email_not_empty | CHECK `length(trim(email)) > 0` |
| users_password_hash_not_empty | CHECK `length(trim(password_hash)) > 0` |
| users_email_unique | Unique btree expression index `lower(email::text)`; not a UNIQUE constraint |
| users_username_unique | Unique btree expression index `lower(username::text)`; not a UNIQUE constraint |
| users_set_updated_at | Enabled BEFORE UPDATE FOR EACH ROW trigger calling identity.set_updated_at() |
| identity.set_updated_at() | PL/pgSQL trigger function; assigns `NEW.updated_at = CURRENT_TIMESTAMP`, then returns NEW |

All checks are validated; all three indexes are valid and ready. There are **no foreign keys**, no status index and no other application functions. The trigger function is SECURITY INVOKER, owned by `wsn-local`, with no pinned search_path. Row-level security and forced RLS are false on `identity.users`; no policies exist.

### Roles and permissions — verified

`wsn-local` is the only non-predefined role and the only LOGIN role returned. It has SUPERUSER, CREATEDB, CREATEROLE, REPLICATION, BYPASSRLS, INHERIT and unlimited connection count (`-1`). The planned `wsn_owner`, `wsn_app_public`, `wsn_app_staff`, and future `wsn_ingest` do not exist.

The 15 predefined NOLOGIN roles are `pg_checkpoint`, `pg_create_subscription`, `pg_database_owner`, `pg_execute_server_program`, `pg_maintain`, `pg_monitor`, `pg_read_all_data`, `pg_read_all_settings`, `pg_read_all_stats`, `pg_read_server_files`, `pg_signal_backend`, `pg_stat_scan_tables`, `pg_use_reserved_connections`, `pg_write_all_data`, and `pg_write_server_files`. The only explicit memberships are `pg_monitor` inheriting `pg_read_all_settings`, `pg_read_all_stats`, and `pg_stat_scan_tables`, with SET allowed and no admin option. No application-role memberships exist.

| Scope | Effective/default privileges |
| --- | --- |
| Database | Owned by wsn-local; NULL ACL means default ACL, not “no permissions” (PUBLIC CONNECT/TEMP by default) |
| identity schema | Owner USAGE/CREATE; no PUBLIC schema grant |
| public schema | PUBLIC USAGE; pg_database_owner USAGE/CREATE; PUBLIC has no CREATE grant |
| identity.users | Owner SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN; no explicit grants to other roles |
| identity.users.password_hash | has_column_privilege for wsn-local SELECT = true; no separate protective column ACL |
| identity.set_updated_at() | Default owner EXECUTE **and PUBLIC EXECUTE** |
| Default privileges | No pg_default_acl entries |
| System schemas | pg_catalog/information_schema: PUBLIC USAGE and owner USAGE/CREATE; pg_toast: default owner rights |

Superuser authority exceeds these ACL entries. PUBLIC function EXECUTE does not grant identity schema USAGE, and this trigger function is not callable as an ordinary data-returning function. It is a default-grant warning for future definer functions, not evidence that anonymous callers can currently extract records.

The pool takes DB_USER directly without switching roles, and inspection with the existing credentials connected as `wsn-local`: **the configured application pool uses an excessively privileged role**. Only the inspection session was visible in the sampled database connection inventory; no continuously running application session was observed, so this is a verified configuration finding, not a claim about an observed live application query.

## 2. Live schema versus designed schema

The schema catalog specifies **26 base tables**. One exists in a different shape; **25 are absent**.

| Designed schema | Live state | Missing designed relations |
| --- | --- | --- |
| ref | Schema absent | risk_levels, zone_types, species, data_sources, roles, permissions, role_permissions, geographic_zones, safety_instructions, emergency_contacts |
| identity | Schema exists; users partially matches | user_profiles, user_follows, user_roles, auth_sessions, notification_preferences, notification_species_mutes |
| reporting | Schema absent | reports, report_zone_hits, report_media, confirmations, verifications |
| sensitive | Schema absent | report_locations |
| alerting | Schema absent | public_alerts, notifications |
| audit | Schema absent | audit_log |
| api | Schema absent | All six designed public views and every described API function |

Missing relations necessarily have none of their proposed keys, checks, indexes, triggers, grants or relationships. No exact-location or audit control is implemented simply because its table does not exist yet.

## 3. Identity reconciliation findings

### identity.users: field-by-field comparison

| Design | Live | Finding and proposed handling, subject to approval |
| --- | --- | --- |
| id uuid PK, random UUID | Matches | Preserve IDs and PK; never regenerate accounts |
| email citext NOT NULL, unique | varchar(254), unique lower(text) index | Case-insensitive uniqueness exists, but ordinary equality remains text equality. Install citext only later; evaluate collation/cast/uniqueness semantics before conversion |
| username citext NOT NULL, unique, lowercase | varchar(30), lower(text) unique index and lowercase text regex | Existing constraint enforces lowercase; proposed citext regex can be case-insensitive, so a text cast or explicit lowercase check is needed to preserve that invariant |
| password_hash text, length 50–200 | text, nonblank only | Type matches; strength/format is not established by a nonblank check. No hashes inspected. Future validation must not log hash values |
| status text default active, four allowed states | is_active boolean | Not equivalent. False does not distinguish suspended/deactivated/pending; approve mapping before backfill |
| email_verified_at nullable timestamptz | is_email_verified boolean | Historical timestamp cannot be recovered from true. Do not invent a verification time |
| created_at / updated_at | Same type, defaults CURRENT_TIMESTAMP | Equivalent defaults; retain timestamps |
| last_login_at nullable timestamptz | Absent | Add nullable later; do not fabricate past logins |
| email length 6–254 and format check | Max 254 from type; nonblank check | Lower bound and format absent |
| status btree index | Absent | Add after the approved status expansion |
| ref.touch_updated_at() | identity.set_updated_at() | Timestamp behavior matches; shared function name/location differs. Preserve trigger until safe replacement is reviewed |

The two booleans are legacy extra columns, not grounds to discard information. An expand/contract plan should retain them through an approved transition. Case-insensitive expression indexes do not automatically make all email lookup predicates case-insensitive. Switching to citext also removes varchar length limits unless the target checks replace them. Its regex operators match case-insensitively unless explicitly cast to text; see [PostgreSQL citext behavior](https://www.postgresql.org/docs/17/citext.html).

### Other identity tables: all absent

| Table | Required columns / integrity to establish later |
| --- | --- |
| user_profiles | user_id PK/FK → users CASCADE; display_name, bio, locality, account_kind, organization, phone, avatar_storage_key/content_type/byte_size/updated_at, created_at/updated_at. Display length, bio length, account-kind vocabulary and avatar all-or-none/type/size checks. Existing accounts have no inspected source for required display_name/account_kind; do not invent them |
| user_follows | Composite PK (follower_id, followee_id), both FKs → users CASCADE, created_at; no-self-follow check; reverse followee index |
| user_roles | UUID PK, user_id, role_code, granted_by, granted_at, revoked_at, revoked_by; user/actor FKs RESTRICT and role FK → ref.roles. Revocation pairing/time checks; unique active (user_id, role_code) and active role_code index |
| auth_sessions | UUID PK, user_id FK → users CASCADE, token_hash, expires_at, revoked_at, created_at, user_agent, client_ip; unique token_hash, length-64 check, expiry-after-creation check; (user_id, expires_at) index |
| notification_preferences | user_id PK/FK → users CASCADE; nearby_alerts_enabled, radius_meters, minimum_risk_code FK → ref.risk_levels, in_app_enabled, push_enabled, email_enabled, quiet_hours_start/end, updated_at. Radius 500–50000 and quiet-hour pairing checks; approved defaults |
| notification_species_mutes | Composite PK (user_id, species_id), FKs → users and ref.species CASCADE, created_at |

Reference roles, permissions, risk levels and species must exist before these dependent identity features. A profile PK/FK enforces at most one profile per account; it does not enforce that every account has one. Registration transactions and explicit legacy-account reconciliation must satisfy the intended one-to-one lifecycle.

## 4. Security findings and design conflicts

### Current controls

**High priority, verified:** the application configuration uses the database owner/superuser. It can read password hashes, bypass RLS, change objects and grants, and would bypass the intended sensitive-schema separation. Separate least-privilege application roles and migration ownership are required before authentication or sensitive-location features are enabled. No roles or grants were changed here.

**Verified absence:** no sensitive.report_locations, API views, SECURITY DEFINER functions, audit log, or staff/public role split exists. There is no implemented audited GPS read path to test. Absence of a GPS table is not proof that arbitrary external systems contain no location data; this report covers this database only.

**Recommendation:** future definer functions need narrow owners, fully qualified object references, a trusted fixed search_path with pg_temp last, and explicit revocation of default PUBLIC EXECUTE in the same deployment transaction. Do not include any schema writable by application roles. The existing invoker trigger references only NEW and CURRENT_TIMESTAMP; its unset path is not evidence of a present definer escalation. PostgreSQL documents these definer precautions and default function privileges in [CREATE FUNCTION](https://www.postgresql.org/docs/17/sql-createfunction.html).

### Baseline inconsistencies requiring decisions, not silent edits

| ID | Evidence across baseline documents | Finding / recommendation for review |
| --- | --- | --- |
| D01 | Architecture §1: no tables/migrations, start from scratch; live catalog: users exists | Corrected factual premise in architecture. Preserve/reconcile users and document unknown history |
| D02 | Architecture §1/§10: fresh volume required; current persistent ARM64 cluster exists | Removed unconditional fresh-volume instruction. A compatible extension-capable build may use a compatible data directory, but ABI/platform/locale checks and rehearsal are mandatory; never discard the original volume |
| D03 | Architecture migrations path is apps/backend/db/migrations; foundation boundary is apps/backend/database/migrations | Corrected architecture path to the existing foundation location; no migration files moved |
| D04 | Architecture grants/API-only claim versus schema “security_invoker” and selective base-column grants | Invoker views require underlying permissions. Column grants are not row filters; with reachable base relations they let callers bypass view predicates. The emergency-contact promise of no base SELECT conflicts with invoker execution; granting contact columns would expose private rows without another control. Recommend filtered owner-context views with security_barrier where appropriate, owned by a narrowly privileged trusted role, or vetted definer read functions. RLS is an alternative needing an explicit redesign, not an assumed fix |
| D05 | Architecture nearby query uses public_position from api.public_alerts_v; schema expressly omits that column | Query cannot run against the documented view. Approve either a bounded nearby-alert read function or a revised generalized-geography view contract |
| D06 | public_alerts_v confirmation_count and public_report_media_v link by internal report IDs; public grants exclude report_id | Invoker joins/counts cannot use withheld columns without privileges; exposing those columns would defeat the stated boundary. Resolve with a restricted read surface; do not broaden grants as a workaround |
| D07 | Public alert view leaves status/expiry filtering to caller; contracts require expired/withdrawn IDs to be hidden | A public DB role can omit caller-side filtering. Public media only requires an alert row, not an active alert. Put active/expiry/publication restrictions in the protected DB surface, and define starts_at behavior |
| D08 | Architecture says hashes unreadable by app and prefers database password comparison; also permits hash-returning public function; contracts say plaintext stays out of transactions | These are different trust models. Select one before implementation. pgcrypto is available but uninstalled; in-database bcrypt would add an extension/dependency decision, while an Argon2 choice needs a compatible verification path. Do not equate “not selectable as a column” with “cannot obtain through a function” |
| D09 | Actor comes from set_config, function checks “session user is staff,” all functions run as owner | current_user changes inside definer functions; session_user/role membership semantics must be explicit. Caller-writable actor settings are assertions by trusted backend code, not cryptographic authentication; staff credentials can spoof an actor if compromised. Define session binding and authorization tests |
| D10 | Architecture/dictionary mention user.manage and staff profile management; permission seed omits user.manage | Approve the permission and function matrix. read_own_profile, refresh, staff contacts, worker notification operations and media-key resolution lack a complete catalogued API surface; do not grant raw tables to fill gaps |
| D11 | Auth refresh contract makes rotation optional; backend security plan keys limits by token family; auth_sessions has no family/reuse model | Decide refresh rotation/reuse detection and token-family representation before auth migrations. Registration returns a session but its documented transaction only creates user/profile/preferences/audit |
| D12 | ERD uses mandatory parents for nullable species/risk/zone/reporter/public_alert links; mandatory location despite retention deleting it | Correct logical optionalities after review: sensor reporter and several catalog references can be null; retained reports can have zero locations. Profile/preferences mandatory existence is a service invariant, not enforced by a child FK alone. ERD's reduced field lists are intentional, not automatically missing-column defects |
| D13 | Public reports can be seven days old; alert expires observed_at+12h, starts_at defaults now, check expires_at>starts_at | Older accepted reports cannot publish under those defaults. Define accepted-but-no-alert outcome/expiry semantics; manual publish allows up to 24h in contracts versus catalog's shorter-window wording |
| D14 | Park suppression precedes restricted-kind suppression in architecture; staff contract promises suppressed_restricted_kind for restricted kinds | Decide which outcome wins for a restricted report inside a park; both must still prohibit publication |
| D15 | Dictionary defines precision_meters as cell width; API tells clients to draw a circle of that radius | Define geometry/display semantics precisely. Different presentation bounds are possible, but a width and a radius are not interchangeable claims |
| D16 | Notification preferences use radius; dictionary intentionally stores no user location and defers background alerting | A radius alone cannot select nearby recipients. Keep geographic background fan-out deferred or approve a consented subscription-area model; do not silently add tracking |
| D17 | Audit key denylist and narrative coordinate-pair check are treated as disclosure protection | These cannot guarantee exclusion of nested/renamed/encoded coordinates or landmarks. Define recursive validation and allowlisted audit payloads; review public free text and photographs for contextual location disclosure, beyond EXIF stripping |
| D18 | API confirmations/follows require report IDs or ordered profile pages; public alert hides report_id; planned indexes omit some cursor tie-breakers | Define how a public client confirms an alert without revealing internal IDs. Review composite (created_at,id) access paths and follower-direction indexes before pagination implementation |
| D19 | Public-alert safety trigger described primarily on INSERT; owner controls functions, triggers and audit | Define UPDATE/parent-state-change checks so changing report_id or report visibility cannot leave unsafe publication. Append-only grants protect against app roles, not owner/superuser tampering; audit retention and privileged operational oversight remain separate controls |
| D20 | Architecture retention wording says remove coordinates; schema/dictionary explicitly delete location row; dictionary says system retention actions start system. but names location.expired | Adopt one retention/action convention after review. Deleting a location row is consistent with NOT NULL position; blanking the position is not |

D04 is grounded in [PostgreSQL 17 view permission semantics](https://www.postgresql.org/docs/17/sql-createview.html): security-invoker views check the caller's base-relation privileges. The proposed view/function alternatives are recommendations, not implemented changes. No live view exists to exploit or test.

## 5. PostGIS provisioning plan — future approved work only

### Image evidence and selection gate

The original target remains **PostgreSQL 17 with PostGIS 3.5**. Do not silently adopt a newer major extension or PostgreSQL version.

Registry manifest inspections of both tags succeeded:

| Candidate | Advertised runnable platform | Platform manifest digest |
| --- | --- | --- |
| postgis/postgis:17-3.5-alpine | linux/amd64 only | sha256:1e85984a7261b01b38a8e7d4166abcdb35370e6b7667a6d6fd9caa057f64eab6 |
| postgis/postgis:17-3.5 | linux/amd64 only | sha256:8dfee83d8bd4c2873dc4a233c13ba2799a44f2edb16a0552d58715917fac32ba |

Additional unknown/unknown manifest entries are not ARM64 support. Neither inspected tag is a native replacement for the running linux/arm64 image. Manifest existence does not verify the contained PostgreSQL patch level, library ABI or restore behavior; no candidate was pulled or started. The [upstream image documentation](https://github.com/postgis/docker-postgis) confirms PostgreSQL 17 uses `/var/lib/postgresql/data` and initialization scripts only run for empty data directories. Changing a tag does not install extensions into an already initialized database.

**Recommended selection:** obtain or build a reviewed, pinned native ARM64 PostgreSQL 17 image containing a patched PostGIS 3.5 build and dependencies, preferably matching the existing Alpine family. Verify its actual server version is compatible and not an unreviewed downgrade from 17.12. Record digest, OS/libc, architecture, UID/ownership expectations, PGDATA, locale/collation, PostgreSQL build settings and extension versions. If no maintainable native image can be supplied, require a separate decision for a logical restore to an AMD64 target (or a revised PostGIS version); do not attach the ARM64 physical volume to an AMD64 image or assume emulation makes that safe.

### Safe sequence

1. **Authorize and prepare.** Schedule a change window, assign owner, define acceptable downtime/RPO, capture fresh catalogs and image/volume metadata. Inventory all databases in the cluster before a volume-level transition; this task inspected only the configured WSN database. Check storage capacity and current writers. No backup has been taken in this task because it would read application data.
2. **Back up.** In a separately authorized operation, take an encrypted custom-format logical database dump with PostgreSQL-17-compatible tools, plus securely handled global role/ownership definitions (avoid exporting role password verifiers by default). Protect credentials outside command arguments/logs. Check dump integrity and restore into an isolated approved rehearsal target. Logical dumps are portable across architectures; role definitions are cluster-wide and require separate handling. See [PostgreSQL SQL dump guidance](https://www.postgresql.org/docs/17/backup-dump.html).
3. **Preserve the original volume.** Record `backend_postgres_data` explicitly; keep its original image digest. After writers are stopped in the approved window, take a consistent physical backup/snapshot using an appropriate database-aware method or a cleanly stopped cluster. Do not copy a running PGDATA directory as if it were a consistent backup. No `down -v`, volume removal, initdb, or overwriting the original. A future clone/restore target is additional storage, not replacement of the original; none was created here.
4. **Rehearse compatibility.** Test the selected image against a restored logical backup or isolated compatible clone, never against the sole original. Validate locale/collation behavior, existing unique indexes, ownership, ACLs, trigger behavior and extension-library loading. Inspect restore warnings rather than suppressing them. A musl-to-glibc move favors logical restore and explicit collation/index checks, not a blind in-place swap.
5. **Install extensions only after approval.** Provision PostGIS binaries first. A privileged, separately reviewed migration then installs `postgis` in the agreed schema and `citext`; install pgcrypto only if the auth decision requires it. Existing populated volumes skip initialization scripts, so this must be an explicit deployment step. No such SQL was executed or migration file authored here.
6. **Verify.** Read `pg_extension` and available versions; run PostGIS version/full-version inspection after installation. On rehearsal data, test geography(Point,4326), MultiPolygon validity, ST_Covers boundary cases, ST_DWithin meters, EPSG:32735 transforms and deterministic cell-center logic. Test suppression and role isolation with synthetic fixtures in the rehearsal database. Reconcile catalogs, then verify the live approved cutover before reopening writes.
7. **Rollback.** If compatibility/rehearsal fails, leave the original cluster untouched. If cutover fails before accepting writes, revert to the preserved original volume and exact previous image/configuration. Once new writes are accepted, simply switching back loses data: stop writes and choose an approved forward fix or reconciled restore/PITR within the agreed RPO. Do not run the old image against a volume now containing PostGIS catalog objects without its required libraries. Do not use extension deletion or destructive down migrations as the recovery strategy.

## 6. Migration strategy

### Tool and location recommendation

Use **dbmate with reviewed plain SQL migrations**, pinned to a tested release, under `apps/backend/database/migrations`. It suits the SQL-heavy constraints, PostGIS, ACLs and functions without introducing an ORM. node-pg-migrate is a reasonable Node-native alternative, but its programmatic layer is not needed for this design.

Dbmate supports configurable migration directories, transactional SQL migrations and a `schema_migrations` ledger. Its current documentation offers PostgreSQL migration locking and strict ordering; verify those options in the pinned release and use a bounded migration lock with a direct/session connection. Its default ledger records versions, not content checksums. Retain immutable files and a reviewed checksum manifest/schema fingerprint alongside release artifacts. See [dbmate documentation](https://github.com/amacneil/dbmate).

Prefer an explicit deployment job targeting an existing database, never application startup or a tool's implicit database-creation mode. Credentials must be injected securely without changing the current `.env` contract or logging a URL. A dedicated migration login may assume a non-login owner role; restricted app logins must not inherit that role. Extension/role bootstrap may need a separately approved administrator step. Recommend a private migration-metadata schema outside extension-reserved public; its name and initial creation are decisions for implementation. No tool installed, runner created, ledger created or migrations marked here.

### Baseline reconciliation without fictional history

1. Freeze and approve a catalog fingerprint of the existing users table, keys, checks, indexes, trigger/function, ownership, grants and extensions. Matching table name alone is insufficient; refuse unexpected objects or drift.
2. Do not replay either legacy SQL draft. The live DDL resembles the draft's table/index/trigger shape, but this does not prove its seed succeeded or the file was applied as one migration. Existing rows, count and validity were not inspected.
3. Author, only after approval, a new **adoption baseline** with two explicit branches: on an empty approved target, create the exact legacy baseline; on this existing target, assert the complete expected state and preserve it. Fail on partial/mismatched state. Let the migration tool record successful execution of that new baseline only after its assertions succeed; do not insert historical migration versions or use fake/skip flags. A completed adoption baseline means “verified legacy state adopted,” not “full design implemented.”
4. Follow with real forward migrations from that legacy state to the approved design. Preserve UUIDs and timestamps. Expand status/timestamps/profile support before retiring booleans. Review mapping for inactive accounts, historically verified accounts with unknown timestamp, and missing required profile fields. Do not assign staff roles from self-described account_kind.
5. Future data-quality validation requires separate authorization: this catalog-only inspection cannot establish that rows satisfy proposed email/hash checks or collation rules. Use restricted aggregate/precondition checks and remediation processes without printing personal data. Add constraints in staged validation steps where appropriate; prove compatibility before NOT NULL/type changes or replacing unique indexes.
6. Test both empty-database and restored-legacy paths in isolation; compare final catalogs, constraints, indexes, functions and grants. Exercise least-privilege tests as actual app roles. Permit the ledger to advance only when transactional work and postconditions succeed. Separate nontransactional operations explicitly rather than weakening all migrations.
7. Applied SQL becomes immutable. Reconcile checksum drift as an incident/review; correct forward. Destructive down scripts are not the production rollback plan. Maintain backups, release fingerprints and documented restoration rehearsal.

### Controlled dependency order

Administrative bootstrap and backup prerequisites → approved extension provisioning → application schemas and private migration metadata → adoption baseline / reference catalogs → identity expansion and dependent tables → reporting and sensitive tables → alerting and audit tables → indexes and shared safety triggers → API views/functions and tightly scoped grants → reference seed rows → sourced operational data migrations. Install security defaults before callable definer functions and expose grants only once dependencies and authorization checks are complete. Risk/role/species seeds must be present before code creates preferences, grants or mutes. Zone polygons remain independently reviewed operational data, never invented launch fixtures.

## 7. Risks, unresolved decisions and architecture changes

**Implementation blockers:** privileged application connection; no approved legacy-data mapping; no baseline ledger; incomplete view/grant model; unresolved authentication/hash/session boundary; no native compatible candidate image verified; no restored backup rehearsal. Presence of users is not permission to proceed with authentication.

**Unknown by design:** user record count/content, existing email/hash validity, actual verification/login history, backup freshness/restorability, all other databases' application schemas, candidate image binary compatibility, future production roles/hosting and authorization policy. No availability/backup guarantees are inferred from a Docker volume.

Only factual/environment corrections were made to architecture.md:

| Correction | Reason |
| --- | --- |
| Current backend/config paths and environment example status | TypeScript foundation and DB_* example already exist; old port assignment defect is already fixed |
| Existing table and migration-history statement | Catalog proves identity.users and its objects exist; repository contains preserved draft SQL but no live ledger |
| Database/role names distinguished from Compose defaults | Actual initialized names contain hyphens, defaults contain underscores |
| Remove unconditional fresh-volume instruction and automatic tag substitution | Persistent ARM64 volume exists; proposed tags are AMD64 and compatibility is unverified |
| Migration location | Existing foundation reserves database/migrations, while older document says db/migrations |
| Implementation-order wording | Backup, compatibility, baseline and security reconciliation must precede schema/auth implementation |

Every replacement is annotated in architecture.md with its reason and linked here. Other baseline documents remain untouched. Security/product decisions D04–D20 are proposals for review, not retrospectively declared settled.

## 8. Recommended implementation order and review gate

1. Review this report and resolve the blockers: public read-surface permissions, password verification/session strategy, legacy identity mappings and PostGIS platform choice.
2. Approve backup and restore rehearsal plus a compatible, digest-pinned PostgreSQL 17/PostGIS 3.5 provisioning plan. Preserve the original cluster/volume.
3. Approve the migration tool, metadata ownership, baseline assertions and empty/legacy test paths; then implement the reviewed migration job separately.
4. Provision least-privilege roles and extension support in a controlled deployment; reconcile identity and its reference dependencies with staged, tested migrations.
5. Verify public/staff/owner boundaries and hash protection using dedicated-role tests before enabling authentication. Implement auth only after reconciliation review and approval, as a separate milestone.
6. Implement reporting/sensitive-location storage, audited reads and geospatial suppression; validate against synthetic park/corridor fixtures before public publication.
7. Add notifications and further capabilities only after resolving subscription-area consent, worker privileges, idempotency and retention decisions.

Completion of this report authorizes none of these execution steps. No CREATE/ALTER/DROP/TRUNCATE/INSERT/UPDATE/DELETE statements were executed; no extensions, roles, migrations, database volumes or containers were changed; `.env` and existing working-tree changes were preserved; no Git commit was made.

## Milestone 002.1 addendum — 2026-12-14

The original Milestone 002 findings and recommendations above are preserved without alteration. They describe the 26-table **earlier design**, now retained in [baseline-002](baseline-002/README.md), and the catalog evidence obtained during that earlier task. Milestone 002.1 did not reconnect to PostgreSQL or re-inspect Docker. Its expanded [54-entity proposed catalog](schema.md) does not change the verified fact that only legacy identity.users was observed live.

The [eight ADRs](decisions/README.md), [integrated architecture](architecture.md), [product requirements](../product/requirements.md), [HTTP](../api/http-v1.md) and [WebSocket](../api/websocket-v1.md) contracts propose resolutions and new scope. All ADRs remain Proposed. [Security review](../product/security-review.md) maps D01–D20 and the additional policy conflicts to founder decisions F01–F13. No old boolean/status/timestamp mapping is fabricated, and no historical migration is declared applied. The native PostGIS candidate remains unbuilt/unverified. No authentication or database implementation is authorized by this addendum.

## F01 acceptance note — 2026-12-16

Thando Mpofu accepted F01 after this discovery. Community sightings are limited to approved human reporting zones. Rejected community coordinates, including protected and suppression overlaps, are not retained, and suppression wins when polygons overlap. Authorised rangers have a separate restricted workflow outside those zones, with authenticated staff identity, `report.submit_exception`, a recorded purpose, and audit history. Those reports do not automatically become public alerts. This note does not change any verified catalog fact above, does not accept ADR 005, and does not record a migration or a live schema change.
