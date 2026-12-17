# 003 · Data dictionary — Milestone 001

**Proposed, not deployed.** This is the complete product table catalog for the [001 scope](001-database-architecture.md). It is not a description of a live catalog. Compare [keys and multiplicities](002-entity-relationship-diagram.md), [operation contracts](006-database-functions-and-triggers.md) and [open decisions](009-open-design-decisions.md).

## Reading a field

Each bullet defines one or more columns **of the stated type**, followed by their purposes. `?` means nullable with implicit NULL default. Everything else is NOT NULL. `= value` is a proposed database default; without `=` a required value has **no default**. Quoted words are literal text. `PK`, `U`, `FK` mean primary key, unique and foreign key. `→ schema.table` targets its `id` unless a column is named. Time instants are `timestamptz` (exchange UTC); `now()` is transaction start, not a freshness clock. `revision` is a positive compare-and-swap counter, incremented on each relevant change.

**Rules applying to every entry:**

- UUIDs use PostgreSQL 17's built-in `gen_random_uuid()` where marked. They work across regions without allocating public sequence ranges. Independent random handles prevent reuse of an internal key across audiences; they do not grant access. Compact text codes are stable controlled identifiers; composite keys identify relationships; ordered history uses integer ordinals or an internal identity, never a public sequence.
- All FK actions are immediate `ON DELETE RESTRICT`, `ON UPDATE RESTRICT` unless explicitly stated. No implicit account-to-evidence deletion. Retire/disable parents, purge eligible children explicitly under policy. Composite required FKs cannot contain nulls. Each PK/U creates a unique B-tree. **Also index each FK column tuple with a non-unique B-tree unless already a leading prefix of a non-partial index**. “Index” below means additional B-tree unless GiST/partial is specified. No duplicate physical indexes. Validate cost on real distributions.
- `text` identifiers and required text must be nonblank; optional text is null or nonblank. Codes are lower-case stable machine names; listed alternatives are closed CHECK sets. Enforce valid lengths on ingress and at rest. Digests below are 32-byte `bytea` with length checks. No plaintext tokens. Geographic types refer to the approved PostGIS namespace; see [005](005-spatial-architecture.md) for pre-conversion validation.
- **Check** means a row-local constraint unless marked **operation**. Multi-row, clock-dependent, policy and authority conditions belong in serialized operations with direct writes denied, not in cross-table CHECK expressions. Pair optional fields explicitly; SQL UNKNOWN cannot stand in for a positive check. Audit/history facts are append-only to runtime identities. No unapproved geography, role, retention window, expiry or permission seed is implied.

## Identity and authority

### identity.users

- `id uuid = gen_random_uuid()` PK — account key.
- `email text` — private sign-in address; `username text` — normalized account handle, not a public alias by default.
- `password_hash text` — encoded password verifier for the proposed local-password model; `credential_version integer = 1` — invalidate earlier credentials, positive.
- `status text = 'pending'` — pending/active/suspended/deactivated; `email_verified_at timestamptz?` — actual verification time; `last_login_at timestamptz?` — last successful sign-in.
- `created_at timestamptz = now()` — registration time; `updated_at timestamptz = now()` — last account change.

Check trimmed email length ≤254; username 3–30 lowercase ASCII letters, digits or underscore; updated ≥ created. Unique expression index on `lower(email)` and U(username); use the same normalization for lookup. No fabricated legacy dates. No role or phone column here.

### identity.user_profiles

- `user_id uuid` PK FK → identity.users — profile owner.
- `display_name text` — chosen label; `bio text?` — optional introduction; `locality text?` — coarse self-description, never device position.
- `phone text?` — private contact in international format, plus and up to 15 digits, not numeric; `account_kind text = 'individual'` — individual/organization, not authority.
- `updated_at timestamptz = now()` — edit time.

Check display name ≤100, bio ≤1000, phone pattern and nonzero country prefix. No phone uniqueness or reverse-lookup index by default. Public comments use a separately safe alias.

### identity.roles

- `code text` PK — role bundle key; `label text` — administrative display name.
- `enabled boolean = false` — whether assignments can confer permissions.

No PostgreSQL role equivalence. No implicit power from a label.

### identity.permissions

- `code text` PK — stable operation identifier such as `report.submit_exception`; `description text` — scope and purpose for reviewers.

No wildcard codes. Validate dotted operation identifiers. Changing semantics requires a new code.

### identity.role_permissions

- `role_code text` FK → identity.roles.code — bundle.
- `permission_code text` FK → identity.permissions.code — included authority.

PK(role_code, permission_code). Changes through audited policy administration only; historical changes recorded in audit.events.

### identity.user_roles

- `id uuid = gen_random_uuid()` PK — grant episode.
- `user_id uuid` FK → identity.users — recipient; `role_code text` FK → identity.roles.code — assigned bundle.
- `granted_by uuid?` FK → identity.users — authorizing administrator, absent only for controlled founding setup; `granted_at timestamptz = now()` — start.
- `revoked_by uuid?` FK → identity.users — revoking administrator; `revoked_at timestamptz?` — end.

Check revocation pair both present/absent and end ≥ start. Partial U(user_id, role_code) where revoked_at is null. Operation: no self-grant; null grantor only with separate bootstrap authority and audit. Regrant inserts a new episode.

### identity.auth_sessions

- `id uuid = gen_random_uuid()` PK — one device/session family; `user_id uuid` FK → identity.users — authenticated account.
- `credential_version integer` — positive credential snapshot; `created_at timestamptz = now()` — start.
- `idle_expires_at timestamptz` — inactivity cutoff; `absolute_expires_at timestamptz` — outer limit; `revoked_at timestamptz?` — invalidation.

Check created < idle ≤ absolute and revocation ≥ creation. Index (user_id, absolute_expires_at) where not revoked. Operation checks current user state and version on each protected use.

### identity.session_tokens

- `id uuid = gen_random_uuid()` PK — issuance identifier; `session_id uuid` FK → identity.auth_sessions — family.
- `kind text` — access/refresh; `generation integer` — nonnegative issuance round; `token_hash bytea` U — digest of random secret.
- `issued_at timestamptz = now()` — creation; `expires_at timestamptz` — validity cutoff; `consumed_at timestamptz?` — refresh rotation; `revoked_at timestamptz?` — cancellation.

U(session_id, kind, generation). Partial U(session_id) for refresh with both consumption and revocation null. Check expiry > issuance; consumption only for refresh; cancellation/consumption ≥ issuance. Index (expires_at). Retain consumed generations for reuse detection under reviewed retention. Combines two proposed token tables while keeping purposes disjoint.

### identity.account_tokens

- `id uuid = gen_random_uuid()` PK — challenge; `user_id uuid` FK → identity.users — subject.
- `purpose text` — verify_email/reset_password; `token_hash bytea` U — one-use secret digest; `credential_version integer` — positive issuance version.
- `issued_at timestamptz = now()` — start; `expires_at timestamptz` — cutoff; `consumed_at timestamptz?` — redemption.

Check expiry > issuance and redemption in [issuance, expiry). Index (expires_at). Operation checks current purpose, version and expiry, consumes atomically and invalidates competing challenges.

## Regional reference data and reviewed content

### ref.regions

- `id uuid = gen_random_uuid()` PK — jurisdiction; `code text` U — stable regional key; `name text` — operating area name.
- `country_code text` — two uppercase ISO country letters; `time_zone text` — IANA schedule identifier; `enabled boolean = false` — authorization to operate.

Operation validates timezone against supported names. Victoria Falls would use Africa/Harare. Region is not a client-controlled admission shortcut.

### ref.species_categories

- `code text` PK — taxonomy grouping; `label text` — reviewed category name.

Grouping is not a danger classification.

### ref.species

- `id uuid = gen_random_uuid()` PK — taxon; `code text` U — stable API lookup code.
- `category_code text` FK → ref.species_categories.code — group; `common_name text` — display name; `scientific_name text?` — taxonomic name; `description text?` — reviewed public information.
- `active boolean = false` — usable in new reports; `publicly_listed boolean = false` — catalog disclosure approval.

Check public implies active. Index (category_code, common_name, id) for active public entries. Common names need not be globally unique. Listing does not approve an alert.

### ref.risk_levels

- `code text` PK — danger vocabulary key; `rank smallint` U — nonnegative display order; `label text` — public wording.

Not a publication threshold; an unknown claim is distinct from an absent professional assessment.

### ref.geographic_zones

- `id uuid = gen_random_uuid()` PK — stable zone identity; `region_id uuid` FK → ref.regions — steward.
- `code text` — regional catalog key; `internal_name text` — non-public administrative label.

U(region_id, code), U(id, region_id) for composite version reference.

### ref.zone_policy_versions

- `id uuid = gen_random_uuid()` PK — immutable bundle identity; `region_id uuid` FK → ref.regions — scope; `version integer` — positive regional revision.
- `status text = 'draft'` — draft/active/retired; `approved_by uuid?` FK → identity.users — reviewer; `approved_at timestamptz?` — authorization time.
- `effective_at timestamptz?` — activation instant; `retired_at timestamptz?` — end of applicability.

U(region_id, version), U(id, region_id). Partial U(region_id) for active. Draft has all approval/effective/end fields null; active and retired require reviewer and approval ≤ activation; only retired has end ≥ activation. Operation atomically swaps complete bundles; uniqueness enforces at most one, not completeness.

### ref.zone_versions

- `id uuid = gen_random_uuid()` PK — concrete zone revision.
- `zone_id uuid` — stable zone; `policy_id uuid` — version bundle; `region_id uuid` — shared regional FK component.
- `classification text` — human/protected/suppression; `boundary geography(MultiPolygon,4326)` — restricted authoritative perimeter.
- `source_reference text` — provenance pointer; `surveyed_on date` — source vintage.

FK(zone_id, region_id) → ref.geographic_zones(id, region_id); FK(policy_id, region_id) → ref.zone_policy_versions(id, region_id). U(policy_id, zone_id). Check nonempty, valid geometry. GiST(boundary). Operation prohibits edits of activated versions; no public polygon projections.

### ref.public_areas

- `id uuid = gen_random_uuid()` PK — curated display revision; `region_id uuid` FK → ref.regions — jurisdiction.
- `code text` — stable public key; `revision integer` — map revision; `label text` — safe area name; `safe_landmark text?` — reviewed orientation cue.
- `area geography(MultiPolygon,4326)` — approved generalisation footprint; `center geography(Point,4326)` — independent display point; `warning_radius_m integer` — positive public coverage radius.
- `status text = 'draft'` — draft/active/retired; `approved_by uuid?` FK → identity.users — privacy reviewer; `approved_at timestamptz?` — approval evidence.

U(code, revision); partial U(code) for active. Both approval fields required outside draft, absent in draft. Nonempty valid shapes; operation validates center coverage, conservative radius and independence. GiST(area), GiST(center). Changes require a revision; no derivation from a reported fix.

### ref.safety_guides

- `id uuid = gen_random_uuid()` PK — content revision; `region_id uuid` FK → ref.regions — applicable authority.
- `species_id uuid` FK → ref.species — subject; `danger_code text?` FK → ref.risk_levels.code — optional specialization.
- `travel_mode text` — walking/cycling/driving; `language text` — language tag; `version integer` — positive scoped edition; `title text` — safe heading.
- `status text = 'draft'` — draft/published/retired; `reviewer_id uuid?` FK → identity.users — qualified reviewer; `approved_at timestamptz?` — approval.
- `valid_from timestamptz?` — release start; `valid_until timestamptz?` — offline cutoff; `content_hash bytea?` — digest of canonical approved content.

U NULLS NOT DISTINCT(region_id, species_id, danger_code, travel_mode, language, version); same partial unique scope without version for published. Draft has no release evidence; otherwise require all five reviewer/time/hash fields, approval ≤ start < cutoff. Operation requires qualified approval and complete ordered steps, freezes content, serves only currently valid editions.

### ref.safety_steps

- `guide_id uuid` FK → ref.safety_guides — exact edition; `ordinal smallint` — positive order; `body text` — reviewed instruction.

PK(guide_id, ordinal). Publication requires contiguous steps from one; only draft steps are editable.

## Intake, evidence and assessment

### reporting.reports

- `id uuid = gen_random_uuid()` PK — private incident key; `submission_ref uuid = gen_random_uuid()` U — independent owner receipt.
- `reporter_user_id uuid` FK → identity.users — actual authenticated submitter; `idempotency_key uuid` — per-submitter request key.
- `policy_id uuid` FK → ref.zone_policy_versions — primary jurisdiction bundle; `admission_path text` — community_human_zone/ranger_exception.
- `source_code text` — community/ranger, server-derived; `reporting_purpose text?` — restricted exception justification.
- `species_id uuid?` FK → ref.species — catalog claim; `species_note text?` — unrecognized taxon claim.
- `reported_danger_code text` FK → ref.risk_levels.code — immutable reporter claim; `assessed_danger_code text?` FK → ref.risk_levels.code — professional judgment.
- `verification_status text = 'provisional'` — provisional/verified; `status text = 'submitted'` — intake submitted/closed only.
- `behavioral_note text` — untrusted private narrative; `report_kind text` — sighting/safety_incident/animal_injury/other. Additional staff-only kinds require contract review.
- `capture_source text` — camera/gallery/unknown; `observed_at timestamptz` — claimed sighting time; `device_captured_at timestamptz?` — device clock.
- `received_at timestamptz = now()` — server receipt; `temporal_class text` — live/delayed/historical/unknown from reviewed policy; `revision bigint = 1` — decision input version.

U(reporter_user_id, idempotency_key). Require species or note (≤200), behavior ≤2000. Community iff source community and purpose null; exception iff source ranger with nonblank purpose ≤500. Provisional iff assessed danger null. All report rows private; scope and publication are separate. Index (reporter_user_id, received_at, id), (verification_status, received_at, id) for submitted. Operation admits only after [F01](005-spatial-architecture.md); no anonymous/sensor intake. Increment revision for evidence and assessment changes as well.

### sensitive.report_locations

- `report_id uuid` PK FK → reporting.reports — sole owning report.
- `position geography(Point,4326)` — restricted device fix; `accuracy_meters numeric(6,1)?` — claimed accuracy, 0–10000.
- `recorded_at timestamptz = now()` — accepted evidence receipt; `retention_until timestamptz` — approved purge deadline; `hold_until timestamptz?` — reviewed legal hold end.

Check nonempty point, deadlines after receipt. Index (retention_until); restricted GiST(position) only for an approved spatial workload. Required on admission, optional after deletion. No rejected location, even temporarily in a table.

### sensitive.report_zone_hits

- `report_id uuid` FK → reporting.reports — admitted incident; `zone_version_id uuid` FK → ref.zone_versions — exact matched perimeter, potentially across regions.

PK(report_id, zone_version_id). Restricted location inference; purge with location. Ranger outside every polygon can have zero hits. No rejected-community hit records.

### reporting.report_media

- `id uuid = gen_random_uuid()` PK — attachment; `report_id uuid` FK → reporting.reports — owning incident.
- `content_type text` — validated MIME type; `byte_size bigint` — positive measured size; `sha256 bytea` — content digest for duplicate detection.
- `capture_source text` — camera/gallery/unknown; `uploaded_at timestamptz = now()` — server receipt.
- `processing_status text = 'quarantined'` — quarantined/processing/approved/rejected; `metadata_stripped boolean = false` — sanitized derivative evidence; `derivative_key text?` — private reference to releasable copy.

U(report_id, sha256). Approved requires stripping and a derivative key; no key on other states. Index (uploaded_at, id) for quarantined. Operation requires scanning, decoding and visual review before release, independent of EXIF. A deleted original need not remove the safe derivative.

### sensitive.media_evidence

- `media_id uuid` PK FK → reporting.report_media — restricted original owner; `original_key text` U — private storage locator.
- `exif_position geography(Point,4326)?` — untrusted embedded point; `exif_capture_local timestamp without time zone?` — unconverted capture clock; `offset_minutes smallint?` — claimed UTC offset; `exif_captured_at timestamptz?` — resolved instant only if interpretable.
- `extraction_status text = 'pending'` — pending/complete/absent/failed; `comparison text = 'unknown'` — unknown/consistent/mismatch/insufficient/failed; `algorithm_version text?` — comparison ruleset.
- `retention_until timestamptz` — original purge deadline; `hold_until timestamptz?` — exceptional hold end.

Check nonempty point if present; offset −840…840, resolved instant requires local and offset, absent means no EXIF values, non-unknown comparison needs version. Index (retention_until). Never replace device claims from EXIF. Operation deletes original object and private metadata under reviewed retention, with retries and audit.

### reporting.status_history

- `report_id uuid` FK → reporting.reports — incident; `revision bigint` — report revision at transition.
- `status text` — resulting submitted/closed intake state; `actor_user_id uuid` FK → identity.users — initiator.
- `reason_code text` — controlled reason; `occurred_at timestamptz = now()` — transition time.

PK(report_id, revision). Append first and subsequent intake states atomically. Revision gaps are allowed for non-intake edits.

### reporting.verifications

- `report_id uuid` FK → reporting.reports — assessed report; `revision bigint` — resulting revision.
- `verifier_user_id uuid` FK → identity.users — accountable professional; `assessed_danger_code text` FK → ref.risk_levels.code — professional risk.
- `reason_code text` — assessment rationale; `notes text?` — private professional context, at most 4000 characters; `assessed_at timestamptz = now()` — assessment instant.

PK(report_id, revision). Append-only; operation maintains the latest assessment on the locked report. An unsuitable sighting can be closed/withdrawn without a false professional assessment.

## Publication and public distribution

### alerting.expiration_policies

- `id uuid = gen_random_uuid()` PK — frozen rule; `region_id uuid` FK → ref.regions — authority.
- `species_id uuid?` FK → ref.species — taxon or wildcard; `danger_code text?` FK → ref.risk_levels.code — risk or wildcard; `verification_status text` — provisional/verified.
- `version integer` — positive edition; `ttl_seconds integer` — positive reviewed duration, no default.
- `status text = 'draft'` — draft/active/retired; `approved_by uuid?` FK → identity.users — approver; `approved_at timestamptz?` — sign-off.

U NULLS NOT DISTINCT(region_id, species_id, danger_code, verification_status, version); partial U NULLS NOT DISTINCT on the same scope without version for active. Draft has neither approval field; others require both. No default lifetime. Precedence and time anchor are proposals.

### alerting.publication_decisions

- `id uuid = gen_random_uuid()` PK — immutable evaluation; `report_id uuid` FK → reporting.reports — target; `report_revision bigint` — evaluated snapshot.
- `decision text` — publish_provisional/publish_verified/withhold; `reason_code text` — outcome reason; `ruleset_version text` — approved check configuration identifier.
- `policy_id uuid` FK → ref.zone_policy_versions — current primary spatial bundle; `public_area_id uuid?` FK → ref.public_areas — chosen safe area; `expiration_policy_id uuid?` FK → alerting.expiration_policies — selected lifetime rule.
- `admission_check text` — F01 provenance; `suppression_check text` — current protected veto; `species_check text` — eligible species; `fields_check text` — required facts.
- `privacy_check text` — generalisation and content; `media_check text` — all supplied attachments; `abuse_check text` — abuse evaluation; `rate_check text` — applicable limits; `eligibility_check text` — reviewed publication eligibility including assessment and freshness.
- `decided_by uuid?` FK → identity.users — staff reviewer or null for identified automation; `decided_at timestamptz = now()` — evaluation instant.

U(report_id, id) for same-parent references. Index (report_id, decided_at, id). Each check passed/failed/not_run; **only media** also permits not_applicable. Publish requires all passed except media passed/not_applicable, both policy selection outputs present, and reviewer for publish_verified. Operation proves no attachments for not_applicable, matches latest facts, records failures as withhold and binds decision to actor/service in audit. No unauthenticated verdicts or free-form check JSON.

### alerting.public_alerts

- `id uuid = gen_random_uuid()` PK — independent public handle; `report_id uuid` U FK → reporting.reports — single source incident.
- `publication_decision_id uuid` U — approval pointer; FK(report_id, publication_decision_id) → alerting.publication_decisions(report_id, id).
- `headline text` — curated warning; `safe_summary text` — approved non-tracking description.
- `publication_status text` — published/withdrawn; `expiration_status text` — active/expired, independently set.
- `observed_window_start timestamptz` — coarse lower bound; `observed_window_end timestamptz` — coarse upper bound.
- `published_at timestamptz` — authorized release; `expires_at timestamptz` — mandatory cutoff; `revision bigint = 1` — distribution sequence.

Check start < end and published < expiry. Partial indexes (expires_at, id) and (published_at, id) where published and active. Current time is a read predicate, never a partial-index predicate. Operation enforces positive matching decision, safe area and expiry via that decision; derive species, danger and assessment from matching report revision. No duplicate assessment state. No row means never published; neither withdrawal nor expiry deletes history.

### alerting.alert_history

- `public_alert_id uuid` FK → alerting.public_alerts — warning; `revision bigint` — resulting version.
- `decision_id uuid` FK → alerting.publication_decisions — approval in effect; `publication_status text` — published/withdrawn; `expiration_status text` — active/expired.
- `reason_code text` — cause; `actor_user_id uuid?` FK → identity.users — staff or null for audited service; `occurred_at timestamptz = now()` — change time.

PK(public_alert_id, revision). Operation copies current decision and states from the locked alert for each transition; no independent history write.

## Community feedback and moderation

### reporting.community_verifications

- `id uuid = gen_random_uuid()` PK — feedback episode; `public_alert_id uuid` FK → alerting.public_alerts — public sighting; `user_id uuid` FK → identity.users — contributor.
- `feedback text` — still_here/moved_away; `created_at timestamptz = now()` — vote time; `superseded_at timestamptz?` — replacement instant.

Check replacement ≥ creation. Partial U(public_alert_id, user_id) for current rows. Operation serializes replacement, checks live parent and excludes self-vote per proposed HTTP contract. Never changes assessment or expiry. No public vote timeline.

### reporting.comments

- `id uuid = gen_random_uuid()` PK — public-safe comment handle; `public_alert_id uuid` FK → alerting.public_alerts — eligible parent.
- `author_user_id uuid` FK → identity.users — author; `display_alias text` — moderated pseudonym.
- `body text?` — current untrusted submission, cleared on author deletion; `moderation_status text` — published/pending_review/hidden/removed/deleted.
- `revision bigint = 1` — content or state version; `created_at timestamptz = now()` — creation; `updated_at timestamptz = now()` — edit or decision.

Check deleted iff body null, otherwise 1–1000 characters; updated ≥ created. Partial index (public_alert_id, created_at, id) for published. No default publication state. Only accepted public-safe text and alias can be projected. Automated and staff review are revision-bound.

### reporting.moderation_cases

- `id uuid = gen_random_uuid()` PK — work item; `comment_id uuid?` FK → reporting.comments — flagged content; `report_id uuid?` FK → reporting.reports — investigation; `media_id uuid?` FK → reporting.report_media — media review.
- `target_revision bigint` — snapshot under review (parent report revision for media); `reporter_user_id uuid?` FK → identity.users — flagger, null for system referrals.
- `reviewer_user_id uuid?` FK → identity.users — assigned staff; `reason_code text` — allegation or review basis; `status text = 'open'` — open/in_review/resolved.
- `revision bigint = 1` — assignment/decision sequence; `created_at timestamptz = now()` — referral time; `resolved_at timestamptz?` — completion.

Check exactly one target; non-open requires reviewer; resolved iff completion present and ≥ creation. Index (status, created_at, id). Partial U NULLS NOT DISTINCT(comment_id, target_revision, reporter_user_id, reason_code) for unresolved comment cases. Deduplicate retries, not separate flaggers. A case is not a comment state or GPS entitlement.

### reporting.moderation_actions

- `id uuid = gen_random_uuid()` PK — immutable intervention; `comment_id uuid` FK → reporting.comments — target; `revision bigint` — resulting comment version.
- `case_id uuid?` FK → reporting.moderation_cases — related referral when applicable; `actor_kind text` — author/moderator/automation.
- `actor_user_id uuid?` FK → identity.users — human identity; `service_code text?` — authenticated automation identity.
- `action text` — publish/withhold/edit/delete/approve/hide/remove/restore; `result_state text` — one of the five comment states.
- `reason_code text` — mandatory policy reason; `occurred_at timestamptz = now()` — action time.

U(comment_id, revision). Exactly one actor identifier: service only for automation, user otherwise. Moderator actions require a case. Operation verifies case target and revision, allowed actor/action/result combinations and logs every change. No raw body history here.

## Audit and access surfaces

### audit.events

- `id bigint GENERATED ALWAYS AS IDENTITY` PK — internal write-efficient event key, gaps permitted; `occurred_at timestamptz = now()` — event time.
- `request_id uuid` — server correlation key; `actor_user_id uuid?` FK → identity.users — accountable human when known; `service_code text?` — accountable service or bootstrap principal.
- `session_ref uuid?` — internal non-secret correlation snapshot, deliberately not an FK to short-lived sessions; `operation text` — controlled action name.
- `target_kind text` — resource type; `target_ref uuid?` — optional private correlation ID, deliberately not a polymorphic FK; `reason_code text` — controlled justification; `outcome text` — allowed/denied/failed.

Check at least one actor/service, session implies human. Index (request_id), (actor_user_id, occurred_at, id), (target_kind, target_ref, occurred_at), (occurred_at, id). Specific business rows retain real FKs. Never store credentials, arbitrary request payloads, raw text, location or EXIF. Purge/anonymization and archive integrity require review.

### api — no product tables

Only controlled projections and operations. The migration tool's private metadata is operational infrastructure, not an application relation. [006](006-database-functions-and-triggers.md) specifies results; no database row is an HTTP or WebSocket contract.
