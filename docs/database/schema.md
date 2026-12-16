# WSN proposed schema catalog — Milestone 002.1

Status: **Proposed**, not DDL or a migration. See [verified reconciliation](reconciliation-report.md), [ADRs](decisions/README.md) and [archived full baseline](baseline-002/schema.md). Only legacy identity.users is verified live. This catalog replaces conflicting *proposed* shapes while preserving the old text in the archive. Every new entity is phase-scoped; no table is created merely because it appears here.

## Conventions and invariants

`id` means uuid NOT NULL PK DEFAULT gen_random_uuid(). `C` means created_at timestamptz NOT NULL DEFAULT now(); `U` means updated_at with that default and a shared update trigger. Other listed fields are NOT NULL unless suffixed `?`; defaults are only those explicitly given. A PK/FK is NOT NULL. Multi-column PK/UNIQUE and partial unique indexes have their stated scopes. FKs reference the named PK unless a column is specified; default deletion is RESTRICT and updates NO ACTION, with CASCADE exceptions stated per table. Index every operational FK lookup as described; additional indexes require query evidence. No user removal bypasses retention/legal hold through cascades.

Tokens use SHA-256 bytea digests with octet_length=32, never plaintext; password verifiers use Argon2id. All exact position evidence lives in sensitive; proposed original media evidence explicitly expands the old single-table constraint. Public-area coordinates are independently approved coarse geometry, not exact device positions. State checks require both row constraints and operation-level concurrency control where cross-table proof is needed. A CHECK cannot enforce arbitrary cross-table relationships; those assertions require FK combinations or a reviewed trigger/function.

Published policy/content versions are immutable. A draft's mandatory children (zone bundle, guide steps, profile creation) are transaction/publication invariants; a child FK alone does not force existence. ERD optionalities represent what constraints allow, not lifecycle aspirations. Phase 2 rows referencing Phase 3 entities receive those optional columns/FKs only in Phase 3, or the entire dependent table is deferred: no migration may reference a nonexistent phase dependency.

## Entity catalog

### ref.risk_levels

Phase 1. **Fields:** code:text PK; rank:smallint UNIQUE; label:text; public_summary:text; is_active:boolean=true.

**Integrity and indexes:** code lowercase; rank>=0; label 1–40. Codes unknown/low/moderate/high/critical; danger_code DTO uses these codes.

**Access and retention:** Public approved projection; preserve referenced inactive codes.

### ref.zone_types

Phase 1. **Fields:** code:text PK; label:text; classification:text; admission_policy:text; publication_policy:text.

**Integrity and indexes:** classification human/protected/corridor; admission_policy allow/deny/none; publication_policy allow/suppress. Protected must deny/suppress. Corridor alone has admission none.

**Access and retention:** Staff policy operations; only approved public labels exposed. Preserve versions.

### ref.species

Phase 1. **Fields:** id; code:text UNIQUE; common_name:text UNIQUE; scientific_name:text?; species_group:text; default_risk_code:text FK ref.risk_levels.code; is_active:boolean=true; description:text?; C; U.

**Integrity and indexes:** code lowercase slug; group mammal/reptile/bird/other; index(is_active).

**Access and retention:** Public active projection; no exact location. RESTRICT references on removal.

### ref.data_sources

Phase 1. **Fields:** code:text PK; label:text; is_automated:boolean=false; trust_rank:smallint UNIQUE; is_active:boolean=true.

**Integrity and indexes:** community/verified_guide/ranger/authority/sensor codes. is_automated iff sensor. Source assigned server-side.

**Access and retention:** Active catalog; sensor ingress disabled until separate scope approval.

### ref.roles

Phase 1. **Fields:** code:text PK; label:text; description:text; is_staff:boolean.

**Integrity and indexes:** verified_guide/ranger/wildlife_authority/administrator. Profile account_kind grants none of these.

**Access and retention:** Not a public authorization oracle; preserve referenced codes.

### ref.permissions

Phase 1. **Fields:** code:text PK; description:text.

**Integrity and indexes:** Explicit permission matrix below; no implicit administrator wildcard.

**Access and retention:** Staff role management only.

### ref.role_permissions

Phase 1. **Fields:** role_code:text PK/FK ref.roles.code; permission_code:text PK/FK ref.permissions.code.

**Integrity and indexes:** Composite PK(role_code,permission_code).

**Access and retention:** Restricted; audited changes.

### ref.geographic_zones

Phase 1. **Fields:** id; code:text UNIQUE; internal_name:text; C.

**Integrity and indexes:** Stable identity only; classification/geometry/status live on immutable zone_versions, not mutable catalog rows.

**Access and retention:** Staff; public reads use public_areas, not this table.

### ref.zone_policy_versions

Phase 1. **Fields:** id; version:integer UNIQUE; status:text=draft; effective_at:timestamptz?; approved_by:uuid? FK identity.users.id; approved_at:timestamptz?; C.

**Integrity and indexes:** status draft/approved/active/retired; version>0; activation requires approval/time and complete valid zones. Partial unique constant index WHERE status=active; activation transaction serializes switching.

**Access and retention:** Staff zone.manage; history retained; no public geometry.

### ref.zone_versions

Phase 1. **Fields:** id; zone_id:uuid FK ref.geographic_zones.id; policy_id:uuid FK ref.zone_policy_versions.id; zone_type_code:text FK ref.zone_types.code; boundary:geography(MultiPolygon,4326); status:text; source_note:text; source_date:date; C.

**Integrity and indexes:** UNIQUE(zone_id,policy_id); status enabled/disabled; nonempty valid SRID geometry, authoritative source. GiST(boundary); btree(policy_id,status). Immutable after bundle approval; archive referenced rows.

**Access and retention:** Exact policy geometry restricted; versioned human/protected/corridor shapes. Staff reviewer only.

### ref.public_areas

Phase 1. **Fields:** id; code:text; revision:integer; label:text; safe_landmark:text?; area:geography(MultiPolygon,4326); center:geography(Point,4326); warning_radius_m:integer; kind:text; status:text; approved_by:uuid? FK identity.users.id; approved_at:timestamptz?; C.

**Integrity and indexes:** UNIQUE(code,revision); kind human/corridor; valid nonempty geography and center covered by area; radius>0; draft/published/retired with approval pairing. GiST(area), GiST(center); index(status,code). Immutable published revisions. Minimum area/public sensitivity rules are tested publication constraints, not rounding.

**Access and retention:** Public published projection; independent of protected geometry. Offline permitted only approved coarse areas.

### ref.corridor_rules

Phase 2. **Fields:** id; zone_version_id:uuid FK ref.zone_versions.id; public_area_id:uuid FK ref.public_areas.id; version:integer; travel_mode:text; risk_code:text FK ref.risk_levels.code; rule_kind:text; timezone:text; weekday_mask:smallint; starts_local:time?; ends_local:time?; valid_from:date; valid_until:date?; message:text; status:text; approved_by:uuid? FK identity.users.id; approved_at:timestamptz?; C.

**Integrity and indexes:** UNIQUE(zone_version_id,version,travel_mode); travel_mode walking/cycling/driving; rule_kind advisory/restriction; status draft/published/retired. weekday mask 1–127; time pair both set or both null (all day); unequal times; valid_until>=valid_from; timezone Africa/Harare initially; approval pairing. Zone must classify corridor. Index(status,valid_from,valid_until). Distinct versions represent seasonal periods; conflicts resolved to most restrictive active rule.

**Access and retention:** Public safe area/message only; original wildlife corridor geometry staff-only. Dates/schedule review required.

### ref.safety_instructions

Phase 1. **Fields:** id; code:text UNIQUE; species_id:uuid? FK ref.species.id; risk_code:text? FK ref.risk_levels.code; travel_mode:text; C.

**Integrity and indexes:** mode walking/cycling/driving; null species/risk means generic guidance. UNIQUE NULLS NOT DISTINCT(species_id,risk_code,travel_mode,code).

**Access and retention:** Stable catalog; no body here; versions below. Do not duplicate a safety schema.

### ref.safety_instruction_versions

Phase 1. **Fields:** id; instruction_id:uuid FK ref.safety_instructions.id; version:integer; language:text; title:text; status:text=draft; reviewer_id:uuid? FK identity.users.id; approved_at:timestamptz?; valid_from:timestamptz?; valid_until:timestamptz?; content_hash:bytea; C.

**Integrity and indexes:** UNIQUE(instruction_id,version,language); status draft/in_review/published/retired; positive version; hash 32 bytes; published needs approved reviewer and valid_from; valid_until>valid_from; title 1–160. Published versions immutable. Index(instruction_id,language,status).

**Access and retention:** Public only approved valid projection; signed offline packs with validity. Retain review history.

### ref.safety_instruction_steps

Phase 1. **Fields:** version_id:uuid PK/FK ref.safety_instruction_versions.id; ordinal:smallint PK; body:text.

**Integrity and indexes:** Composite PK(version_id,ordinal); ordinal>0; body 1–4000; publication requires nonempty contiguous steps under transaction.

**Access and retention:** Public through published parent; cascade only deleting unpublished draft version.

### ref.emergency_contacts

Phase 1. **Fields:** id; name:text; organization:text; phone:text; email:citext?; zone_id:uuid? FK ref.geographic_zones.id; contact_kind:text; priority:smallint=100; is_public:boolean=true; is_active:boolean=true; verified_at:timestamptz?; C; U.

**Integrity and indexes:** phone length 3–32; kind police/wildlife_authority/medical/ranger_station/general; index(is_public,is_active,priority).

**Access and retention:** Public projection requires public+active and excludes internal zone linkage. Staff private directory via permission; periodically review accuracy.

### identity.users

Phase 1. **Fields:** id; email:citext UNIQUE; username:citext UNIQUE; password_hash:text; credential_version:integer=1; status:text?; email_verified_at:timestamptz?; last_login_at:timestamptz?; C; U; legacy is_active:boolean and is_email_verified:boolean retained during adoption.

**Integrity and indexes:** Target status active/suspended/pending_verification/deactivated; nullable only during approved transition; legacy unclassified accounts cannot authenticate. Username text-cast lowercase regex and length 3–30; email length 6–254 plus boundary validation; hash encoded format/size per approved algorithms, not arbitrary 200-char Argon2 cap; credential_version>0. Index(status). Do not fabricate legacy mapping.

**Access and retention:** Only auth functions can return hash to trusted Node auth service. Accounts deactivated; dependent historical records RESTRICT deletion.

### identity.user_profiles

Phase 1. **Fields:** user_id:uuid PK/FK identity.users.id; display_name:text; bio:text?; locality:text?; account_kind:text; organization:text?; phone:text?; avatar_storage_key:text?; avatar_content_type:text?; avatar_byte_size:integer?; avatar_updated_at:timestamptz?; C; U.

**Integrity and indexes:** User FK CASCADE; display 1–80, bio<=500; account_kind resident/tourist/guide/wildlife_personnel; avatar key/type/size all-or-none, approved type and 1–5000000 bytes. Existing missing fields require approved reconciliation.

**Access and retention:** Own profile functions; public profile excludes phone/email/storage key and uses sanitized avatar URL. No coordinates.

### identity.user_follows

Phase 2. **Fields:** follower_id:uuid PK/FK identity.users.id; followee_id:uuid PK/FK identity.users.id; C.

**Integrity and indexes:** Both user FKs CASCADE; composite PK; unequal users; index(follower_id,created_at,followee_id), index(followee_id,created_at,follower_id) for keysets.

**Access and retention:** Public profile summaries only if product follow visibility approved; own writes; no location trail.

### identity.user_roles

Phase 1. **Fields:** id; user_id:uuid FK identity.users.id; role_code:text FK ref.roles.code; granted_by:uuid? FK identity.users.id; granted_at:timestamptz=now(); revoked_at:timestamptz?; revoked_by:uuid? FK identity.users.id.

**Integrity and indexes:** Revocation pair both null/set, revoked_at>=granted_at; partial UNIQUE(user_id,role_code) WHERE revoked_at IS NULL; index(role_code) active. Null granter only approved bootstrap.

**Access and retention:** Audited administrator operations with no automatic GPS role.

### identity.auth_sessions

Phase 1. **Fields:** id; user_id:uuid FK identity.users.id; created_at:timestamptz=now(); last_used_at:timestamptz; idle_expires_at:timestamptz; absolute_expires_at:timestamptz; revoked_at:timestamptz?; user_agent:text?; client_ip:inet?.

**Integrity and indexes:** User FK CASCADE after retention approval; expiries>creation and idle<=absolute; agent<=300; index(user_id,created_at,id). One row is a device session and refresh family; no raw token column.

**Access and retention:** Auth service; own session summaries; remove after approved post-expiry retention, never before needed reuse detection.

### identity.access_tokens

Phase 1. **Fields:** id; session_id:uuid FK identity.auth_sessions.id; token_hash:bytea UNIQUE; expires_at:timestamptz; revoked_at:timestamptz?; C.

**Integrity and indexes:** Session FK CASCADE; digest exactly 32 bytes; expiry>creation; index(session_id,expires_at).

**Access and retention:** DB-verifiable opaque bearer authority; no hash output to ordinary app; no JWT is implied.

### identity.refresh_tokens

Phase 1. **Fields:** id; session_id:uuid FK identity.auth_sessions.id; generation:integer; token_hash:bytea UNIQUE; expires_at:timestamptz; consumed_at:timestamptz?; revoked_at:timestamptz?; C.

**Integrity and indexes:** Session FK CASCADE; UNIQUE(session_id,generation), generation>=0, digest32, expiry>creation; partial UNIQUE(session_id) WHERE consumed_at IS NULL AND revoked_at IS NULL. Family lock serializes rotation; consumption/reuse atomically handled.

**Access and retention:** Auth only; preserve consumed generations until family expiry plus review retention.

### identity.account_tokens

Phase 1. **Fields:** id; user_id:uuid FK identity.users.id; purpose:text; token_hash:bytea UNIQUE; expires_at:timestamptz; consumed_at:timestamptz?; credential_version:integer; C.

**Integrity and indexes:** User FK CASCADE; purpose reset_password/verify_email; digest32; expiry>creation; index(user_id,purpose,expires_at); consume under lock and verify current credential/version intent.

**Access and retention:** Auth only; purpose-bound and never public hashes; expire and retain only minimal security history.

### identity.notification_preferences

Phase 1. **Fields:** user_id:uuid PK/FK identity.users.id; nearby_alerts_enabled:boolean=true; radius_meters:integer=5000; minimum_risk_code:text=moderate FK ref.risk_levels.code; in_app_enabled:boolean=true; push_enabled:boolean=false; email_enabled:boolean=false; quiet_hours_start:time?; quiet_hours_end:time?; U.

**Integrity and indexes:** User FK CASCADE; radius 500–50000; quiet-hours paired. Preferences alone do not locate a user; explicit public-area subscriptions or transient foreground proximity are required.

**Access and retention:** Own functions; no persistent home/device GPS. User parent can exist without preferences during adoption.

### identity.notification_species_mutes

Phase 1. **Fields:** user_id:uuid PK/FK identity.users.id; species_id:uuid PK/FK ref.species.id; C.

**Integrity and indexes:** Composite PK; user/species FKs CASCADE; index(species_id).

**Access and retention:** Own functions; mute affects notification fan-out, not public alert presence.

### identity.visitor_sessions

Phase 3. **Fields:** id; qr_access_point_id:uuid? FK tourism.qr_access_points.id; token_hash:bytea UNIQUE; expires_at:timestamptz; revoked_at:timestamptz?; consent_version:text; C.

**Integrity and indexes:** digest32; expiry>creation; index(expires_at). No user role or staff/session-family membership.

**Access and retention:** Read/subscription scope only; 24h proposed TTL, 30-day post-expiry purge; no report writes in initial proposal.

### reporting.reports

Phase 1. **Fields:** id; submission_ref:uuid UNIQUE; reporter_user_id:uuid? FK identity.users.id; species_id:uuid? FK ref.species.id; species_note:text?; reported_danger_code:text? FK ref.risk_levels.code; assessed_danger_code:text? FK ref.risk_levels.code; verification_status:text=provisional; behavioral_note:text; report_kind:text; source_code:text FK ref.data_sources.code; admission_path:text; reporting_purpose:text?; capture_source:text; observed_at:timestamptz; device_captured_at:timestamptz?; received_at:timestamptz=now(); temporal_class:text; visibility:text; status:text=submitted; policy_id:uuid FK ref.zone_policy_versions.id; idempotency_key:uuid; revision:bigint=1; C; U.

**Integrity and indexes:** Species or note required; note<=200, behavior1–2000; source sensor iff reporter null; non-sensor requires reported danger. Kind sighting/safety_incident/animal_injury/other/snare/fence_breach; restricted kinds force visibility restricted. capture_source camera/gallery/unknown. temporal live/delayed/historical/unknown. Intake `status` is only `submitted` or `closed`. It is not danger, verification, publication, or expiration. `verification_status` is `provisional` or `verified` (**F02 Accepted**). `assessed_danger_code` is null while provisional and required once verified. Verification changes only through an authorised assessment, never through automated checks or community feedback. `admission_path` is `community_human_zone` or `ranger_exception` (**F01 Accepted**). Community path requires a human-zone hit, no suppression hit, null `reporting_purpose`, and a non-ranger source. Ranger exception requires source `ranger`, non-empty `reporting_purpose` (1–500), and `visibility = restricted`. UNIQUE(reporter_user_id,idempotency_key) for community; future sensor idempotency separately designed. Index(reporter_user_id,created_at,id), (verification_status,created_at,id), (species_id), (admission_path,created_at).

**Access and retention:** Own scoped submission receipt; staff headers without coordinates. Community rejects never insert this row or a location row. A ranger exception is stored and audited, and it does not insert `alerting.public_alerts`. Never expose internal id publicly. Precise observation timestamps, purpose, and behavior are not automatic public text. The public provisional label must not name ZimParks or a ranger as the verifier.

### sensitive.report_locations

Phase 1. **Fields:** report_id:uuid PK/FK reporting.reports.id; position:geography(Point,4326); accuracy_meters:numeric(6,1)?; recorded_at:timestamptz=now(); retention_until:timestamptz; hold_until:timestamptz?.

**Integrity and indexes:** Report FK CASCADE only on approved report deletion; nonempty valid point; accuracy0–10000; retention>recorded; GiST(position), index(retention_until).

**Access and retention:** No public/staff direct SELECT. Scoped audited read only; 0..1 per report after retention. Hold changes audited with reason.

### reporting.report_zone_hits

Phase 1. **Fields:** report_id:uuid PK/FK reporting.reports.id; zone_version_id:uuid PK/FK ref.zone_versions.id; admission_policy:text; publication_policy:text.

**Integrity and indexes:** Composite PK; policy copy allow/deny/none and allow/suppress; report and zone version must share policy bundle via trigger/function; index(zone_version_id). Report FK CASCADE.

**Access and retention:** Restricted evidence; no public hit names/ids. A denied community point creates no report and no hit. An accepted ranger exception records the matched versions, including a suppression hit, so later publication can recheck F01.

### reporting.report_media

Phase 1. **Fields:** id; report_id:uuid FK reporting.reports.id; content_type:text; byte_size:integer; width_px:integer?; height_px:integer?; sha256:bytea; processing_status:text=quarantined; derivative_storage_key:text?; metadata_stripped:boolean=false; extraction_status:text=pending; capture_source:text; uploaded_at:timestamptz=now(); retention_until:timestamptz.

**Integrity and indexes:** digest32; jpg/png/webp only initially, bytes1–15000000, dimensions1–20000 if set; extraction pending/complete/absent/failed; processing quarantined/processing/needs_review/approved/rejected/deleted. Approved requires stripped derivative, successful decoding/scan/moderation. UNIQUE(report_id,sha256) prevents duplicate upload within report, no cross-user existence oracle. index(report_id,uploaded_at,id), index(processing_status).

**Access and retention:** Private derivative keys resolved through access-checked proxy; original key only sensitive evidence. Public media requires active eligible alert and approved derivative.

### sensitive.media_evidence

Phase 1. **Fields:** media_id:uuid PK/FK reporting.report_media.id; original_storage_key:text UNIQUE; original_sha256:bytea; exif_position:geography(Point,4326)?; exif_capture_local:text?; exif_offset_minutes:smallint?; exif_captured_at:timestamptz?; device_capture_at:timestamptz?; extractor_version:text; extraction_status:text; extracted_at:timestamptz?; retention_until:timestamptz; hold_until:timestamptz?.

**Integrity and indexes:** Media FK CASCADE only via approved cleanup; digest32, offset bounded -840..840; exif_captured_at only when offset/time is interpretable. original/exif position untrusted, no unrestricted JSON EXIF blob. GiST(exif_position) only if investigation query warrants; index(retention_until).

**Access and retention:** Original bytes private quarantine/evidence bucket; staff report.read_media_evidence plus scope/reason/audit. Retention per ADR005.

### reporting.location_checks

Phase 1. **Fields:** id; report_id:uuid FK reporting.reports.id; media_id:uuid? FK reporting.report_media.id; policy_id:uuid FK ref.zone_policy_versions.id; result:text; algorithm_version:text; checked_at:timestamptz=now().

**Integrity and indexes:** result consistent/mismatch/insufficient/failed; media must belong to report when set (composite ownership assertion); index(report_id,checked_at,id). Append-only; no raw distances/GPS in public output.

**Access and retention:** Staff investigation; own receipt only coarse needs_review. Metadata agreement is not verification of truth.

### reporting.status_history

Phase 1. **Fields:** id; report_id:uuid FK reporting.reports.id; from_status:text?; to_status:text; actor_user_id:uuid? FK identity.users.id; reason_code:text; revision:bigint; C.

**Integrity and indexes:** UNIQUE(report_id,revision); valid state graph and consecutive revision under report lock; null from_status only initial. Actor null only authorized system operation. index(report_id,created_at,id).

**Access and retention:** Append-only owner operations; public gets safe current status only; no exact fields.

### reporting.verifications

Phase 1. **Fields:** id; report_id:uuid FK reporting.reports.id; verifier_user_id:uuid FK identity.users.id; outcome:text; assessed_danger_code:text? FK ref.risk_levels.code; notes:text?; C.

**Integrity and indexes:** The accepted F02 transition is an authorised verifier moving `verification_status` from `provisional` to `verified` and setting `assessed_danger_code`. Notes<=4000. Permission checked. Index(report_id,created_at,id). Append-only. Header, alert assessment state, revision, and history commit together. Dispute, rejection-as-assessment, and contradictory-report outcomes stay Proposed and are not an accepted state.

**Access and retention:** Staff official verification only. Community votes never insert this row and never set `verified`. Notes stay restricted. The public label remains "authorised assessment" and does not claim a named agency unless a later approved field records that agency.

### reporting.community_verifications

Phase 2. **Fields:** id; public_alert_id:uuid FK alerting.public_alerts.id; user_id:uuid FK identity.users.id; feedback:text; superseded_at:timestamptz?; C.

**Integrity and indexes:** feedback still_here/moved_away; partial UNIQUE(public_alert_id,user_id) WHERE superseded_at IS NULL; index(public_alert_id,created_at,id). Lock current vote and append replacement; deny reporter self-vote through internal mapping.

**Access and retention:** Public approved aggregates only, no contributor IDs, positions, or exact times. Retain restricted history. A vote does not verify the report, set `assessed_danger_code`, withdraw a warning, or extend expiration. Renewal rules stay Proposed.

### reporting.comments

Phase 2. **Fields:** id; public_alert_id:uuid FK alerting.public_alerts.id; author_user_id:uuid FK identity.users.id; body:text; moderation_status:text; revision:integer=1; C; U.

**Integrity and indexes:** body1–1000; `moderation_status` is `published`, `pending_review`, `hidden`, `removed` or `deleted`. Apply [F03](../product/requirements.md#f03--community-comments-and-moderation) checks on creation and edit. Index(public_alert_id,created_at,id) WHERE moderation_status='published'.

**Access and retention:** Public only `published` comments on an active public alert, pseudonym subject to review; no staff/internal ids. Moderation retains necessary restricted evidence per approved policy.

### reporting.moderation_cases

Phase 1. **Fields:** id; comment_id:uuid? FK reporting.comments.id; media_id:uuid? FK reporting.report_media.id; report_id:uuid? FK reporting.reports.id; reporter_user_id:uuid? FK identity.users.id; reviewer_user_id:uuid? FK identity.users.id; reason_code:text; status:text=open; resolution_code:text?; revision:bigint=1; C; U.

**Integrity and indexes:** Exactly one target non-null; status open/in_review/resolved; resolved needs reviewer/resolution; partial uniqueness(target,reporter_user_id,reason_code) per target for open duplicate abuse reports. Index(status,created_at,id). Resolution audited.

**Access and retention:** Phase1 report/media investigation assignments; comment target added Phase2. An assigned open/in_review case with reviewer_user_id equal to the token-derived actor and matching report/media is required for sensitive investigation; report/media owner links are checked. Assignment/reassignment requires report.review or moderation.review through an audited operation; users cannot self-assign. Abuse API never returns other reporters. Retention per approved review policy.

### alerting.expiration_policies

Phase 1. **Fields:** id; species_id:uuid? FK ref.species.id; danger_code:text? FK ref.risk_levels.code; version:integer; ttl_seconds:integer; status:text=draft; approved_by:uuid? FK identity.users.id; approved_at:timestamptz?; C.

**Integrity and indexes:** UNIQUE NULLS NOT DISTINCT(species_id,danger_code,version); partial UNIQUE NULLS NOT DISTINCT(species_id,danger_code) WHERE status=active; ttl>0 with approved bounds. Status draft/active/retired; activation requires approval.

**Access and retention:** Staff configuration. A selected version can be frozen on an alert only after a validity period is approved. F02 does not approve a duration, so no 2-hour or 4-hour seed is implied. F09 remains the open TTL decision.

### alerting.publication_decisions

Phase 1. **Fields:** id; report_id:uuid FK reporting.reports.id; decision:text; f01_admitted:boolean; suppression_clear:boolean; fields_valid:boolean; privacy_generalised:boolean; media_check:text; abuse_clear:boolean; decided_at:timestamptz=now().

**Integrity and indexes:** `decision` is `publish_provisional` or `do_not_publish`. Each boolean records that the named F02 safeguard was evaluated. `media_check` is `not_applicable`, `passed`, or `failed`. `publish_provisional` requires every boolean true and `media_check` either `not_applicable` or `passed`. No threshold, species-pair, or duration column. Index(report_id, decided_at, id). Append-only.

**Access and retention:** Staff and audit only. The public alert cites the decision id internally and does not expose the check row. A passed decision is not a professional assessment. Ranger exceptional reports are not eligible for `publish_provisional`.

### alerting.public_alerts

Phase 1. **Fields:** id; report_id:uuid UNIQUE FK reporting.reports.id; publication_decision_id:uuid UNIQUE FK alerting.publication_decisions.id; public_area_id:uuid FK ref.public_areas.id; species_id:uuid? FK ref.species.id; reported_danger_code:text FK ref.risk_levels.code; assessed_danger_code:text? FK ref.risk_levels.code; expiration_policy_id:uuid? FK alerting.expiration_policies.id; headline:text; safe_summary:text; assessment_state:text=provisional; publication_status:text=published; expiration_status:text=active; observed_window_start:timestamptz; observed_window_end:timestamptz; published_at:timestamptz=now(); expires_at:timestamptz?; revision:bigint=1; C; U.

**Integrity and indexes:** `assessment_state` is `provisional` or `verified`. `publication_status` is `published` or `withdrawn`. `expiration_status` is `active` or `expired`. These three are not one status, and none of them is a danger code. Provisional rows have null `assessed_danger_code`. Verified rows require it and match the report. `expires_at` may be null while a validity period is still an unapproved F02 parameter. When a period is later approved, `expires_at` must be after `published_at`. Setting `expiration_status` to `expired` does not change `assessment_state` and does not mean the report was false. Withdrawal does not expire the row and does not verify it. Window start is before window end. Index(publication_status, expiration_status, expires_at), (published_at, id), (public_area_id).

**Access and retention:** Public filtered owner-context view or function only, and only while published and active. The public copy says the warning is provisional unless `assessment_state` is `verified`. It must not attribute verification to ZimParks, a ranger, or another authority. Internal `report_id` is absent. Area center and radius come from the curated public area, not from the device point. Expired and withdrawn history stays restricted.

### alerting.notifications

Phase 2. **Fields:** id; recipient_user_id:uuid? FK identity.users.id; visitor_session_id:uuid? FK identity.visitor_sessions.id; public_alert_id:uuid? FK alerting.public_alerts.id; channel:text; title:text; body:text; status:text=pending; delivery_key:uuid UNIQUE; sent_at:timestamptz?; read_at:timestamptz?; provider_message_id:text?; C.

**Integrity and indexes:** Exactly one recipient; channel in_app/push/email, status pending/sent/failed/read; read implies in_app; visitors in_app only initially. index(recipient_user_id,created_at,id); analogous visitor index; partial unread and pending indexes.

**Access and retention:** Only recipient sees own safe content; worker operation claims delivery idempotently. 180-day proposed retention.

### alerting.subscriptions

Phase 2. **Fields:** id; user_id:uuid? FK identity.users.id; visitor_session_id:uuid? FK identity.visitor_sessions.id; operator_id:uuid? FK tourism.operators.id; public_area_id:uuid FK ref.public_areas.id; consent_version:text; expires_at:timestamptz?; C.

**Integrity and indexes:** Exactly one owner; partial UNIQUE(owner,public_area_id) per owner kind; indexes public_area_id and each owner. User feature Phase2, visitor/operator FKs attached in Phase3.

**Access and retention:** Chosen public area, not raw home GPS; operator membership checked; revoke/delete on consent withdrawal. Foreground proximity may use transient device coordinates without persistence.

### alerting.corridor_warning_instances

Phase 2. **Fields:** id; corridor_rule_id:uuid FK ref.corridor_rules.id; starts_at:timestamptz; expires_at:timestamptz; status:text=active; revision:bigint=1.

**Integrity and indexes:** UNIQUE(corridor_rule_id,starts_at); expiry>start; active/deactivated/expired; index(status,expires_at).

**Access and retention:** Public-safe area/rule advisory projection; no live animal movement route.

### alerting.event_outbox

Phase 2. **Fields:** id; event_type:text; event_version:integer; audience:text; resource_id:uuid; resource_revision:bigint; stream_key:text; payload:jsonb; occurred_at:timestamptz=now(); delivered_at:timestamptz?; attempts:integer=0.

**Integrity and indexes:** Unique(event_type,resource_id,resource_revision,audience,stream_key); version>0, attempts>=0; payload validated against exact registered schema; partial index(occurred_at,id) WHERE delivered_at IS NULL. resource_id is polymorphic delivery reference, not FK; publication operation verifies resource and never grants access by id alone.

**Access and retention:** Worker only; public-safe payload or minimal private references, never GPS/EXIF/hash. Per-instance consumers/replay tracking required before scale, durable audience-safe cursor; proposed replay24h.

### audit.audit_log

Phase 1. **Fields:** id:bigint IDENTITY PK; occurred_at:timestamptz=now(); actor_user_id:uuid?; actor_session_id:uuid?; action:text; entity_schema:text; entity_table:text; entity_id:uuid?; request_id:uuid; reason_code:text?; outcome:text; details:jsonb.

**Integrity and indexes:** Logical actor/entity identifiers intentionally no FK so history survives permitted deletion. action3–80; details allowlisted object, recursive secret/location rejection. index(occurred_at,id), (entity_schema,entity_table,entity_id), (actor_user_id,occurred_at), (action,occurred_at).

**Access and retention:** Narrow append-only definer; sensitive read succeeds only after audit commit. No public SELECT; audit.read scoped staff. >=24months proposed; owner/DBA is separate threat boundary.

### tourism.operators

Phase 3. **Fields:** id; public_code:text UNIQUE; name:text; description:text?; status:text=pending; public_contact:text?; C; U.

**Integrity and indexes:** status pending/verified/suspended/retired; publication only after current verification; unique public code; index(status).

**Access and retention:** Public verified projection; evidence not public, no staff privileges from verification.

### tourism.operator_verifications

Phase 3. **Fields:** id; operator_id:uuid FK tourism.operators.id; reviewer_id:uuid FK identity.users.id; outcome:text; evidence_key:text?; expires_at:timestamptz?; C.

**Integrity and indexes:** Outcome approved/rejected/suspended; evidence in private store; expiry>creation when present; index(operator_id,created_at,id); append-only.

**Access and retention:** operator.verify staff; audited; retention/evidence policy approved before Phase3.

### tourism.operator_memberships

Phase 3. **Fields:** operator_id:uuid PK/FK tourism.operators.id; user_id:uuid PK/FK identity.users.id; member_role:text; revoked_at:timestamptz?; C.

**Integrity and indexes:** Composite PK; member_role manager/member; index(user_id); membership changes audited; staff cannot be gained via operator membership.

**Access and retention:** Scoped operator subscription management, no privileged database inheritance.

### tourism.qr_access_points

Phase 3. **Fields:** id; public_code:text UNIQUE; operator_id:uuid? FK tourism.operators.id; public_area_id:uuid FK ref.public_areas.id; label:text; status:text=active; C.

**Integrity and indexes:** Public code random >=128bits; active/retired; code not credential; index(status).

**Access and retention:** Public safe identifiers/landing data only. Physical placement approval; no precise sensitive landmarks.

### emergency.assistance_requests

Phase 3. **Fields:** id; requester_user_id:uuid? FK identity.users.id; visitor_session_id:uuid? FK identity.visitor_sessions.id; public_ref:uuid UNIQUE; status:text=requested; contact_callback:text; category:text; idempotency_key:uuid; C; U.

**Integrity and indexes:** Exactly one requester; state requested/transmission_pending/transmitted/acknowledged/dispatch_confirmed/resolved/cancelled/failed; per-requester idempotency unique indexes. State proof transitions checked via history, not arbitrary PATCH. index(status,created_at,id).

**Access and retention:** Requester safe receipt; authorized response staff. Callback personal data; approved emergency retention only; not a wildlife report.

### sensitive.emergency_locations

Phase 3. **Fields:** request_id:uuid PK/FK emergency.assistance_requests.id; position:geography(Point,4326); accuracy_meters:numeric(6,1)?; retention_until:timestamptz; C.

**Integrity and indexes:** Request FK CASCADE by approved cleanup; valid point; accuracy0–10000; retention>creation.

**Access and retention:** Optional consented responder location; no public/event coordinates; emergency.read_location with request scope/reason/audit; policy before integration.

### emergency.transmission_attempts

Phase 3. **Fields:** id; request_id:uuid FK emergency.assistance_requests.id; provider_code:text; attempt:integer; provider_idempotency_key:uuid; status:text=pending; provider_reference:text?; acknowledged_at:timestamptz?; C.

**Integrity and indexes:** UNIQUE(request_id,provider_code,attempt); attempt>0; status pending/transmitted/acknowledged/failed; provider idempotency key stable for same intended transmission, retries do not create duplicate requests. index(request_id,created_at,id).

**Access and retention:** Worker integration only; acknowledgements require authenticated proof, not network-send success; no invented provider connection.

### emergency.dispatches

Phase 3. **Fields:** id; request_id:uuid FK emergency.assistance_requests.id; assigned_user_id:uuid? FK identity.users.id; status:text=proposed; confirmed_at:timestamptz?; confirmed_by:uuid? FK identity.users.id; provider_reference:text?; revision:bigint=1; C; U.

**Integrity and indexes:** status proposed/confirmed/en_route/arrived/completed/cancelled; confirmed states need time and authorized manual confirmer or authenticated provider reference; assignment checked for dispatch permission. index(request_id,created_at,id), (assigned_user_id,status).

**Access and retention:** Staff only; requester sees attributed status, never staff identity/internal assignment; no automatic dispatch from a report.

### emergency.status_history

Phase 3. **Fields:** id; request_id:uuid FK emergency.assistance_requests.id; dispatch_id:uuid? FK emergency.dispatches.id; from_status:text?; to_status:text; actor_user_id:uuid? FK identity.users.id; evidence_kind:text; evidence_reference:text?; C.

**Integrity and indexes:** Append-only; dispatch belongs to request when set; evidence_kind user/system/provider/staff; legal transition graph; ack/dispatch needs evidence; index(request_id,created_at,id).

**Access and retention:** Audit-linked restricted history; requester projection strips operational identifiers. Retention F11 approval.

## State and policy operations

Reports: submitted → under_review → verified/rejected → closed; direct submitted→rejected is permitted for processing failure. Reopen requires a new reviewed history transition and revision, never editing past history. Publication status is separate; a verified report can remain withheld. Expired alerts never automatically become active due to votes or edits. Feedback updates append history while superseding the current vote atomically. Comment edits cannot override moderation.

Expiration resolution: exact species+danger → species-only → danger-only → global fallback; activation rejects conflicting active policies at the same specificity. Lifetime derives from approved observation time and selected ttl_seconds, not upload time. No applicable policy means no publication. An already elapsed window yields not_published_historical, with no invalid expires_at<=published_at row.

Media is admitted for a scoped own report. An original hash and an extraction result do not prove the sighting. Reviewer approval cannot override a protected-zone veto. **F02 Accepted:** when media is supplied, provisional publication waits for the media security check. When no media is supplied, that check is `not_applicable` and is not a silent pass of a file that exists. Ingest can precede upload. Failed storage or database coordination uses orphan cleanup, not a long transaction that holds a network upload. Validity periods and mandatory staff review remain Proposed, so this catalog does not store a default TTL.

## Permission and access-surface matrix

**D21 is Accepted** as a principle. The application connection must not be a superuser or the database owner. Public and staff work, and migration ownership, stay separate. This catalog does not accept a role name, a grant, a view, a function owner, or a row-level security policy. The matrix below is the proposed application permission vocabulary. It is not a PostgreSQL grant script.

| Capability | Proposed operation | Restrictions |
| --- | --- | --- |
| Anonymous/public read | Active alert, public area/corridor/guide/contact/operator projection | No base grants, exact points, historical feed or internal report/staff ids |
| Authenticated self-service | Own submission/profile/preferences/session/feedback/comment operations | Actor from live token; no caller actor id |
| report.submit_exception | Ranger exceptional report outside community zones | Authenticated staff identity plus this permission. Requires reporting_purpose and audit. Restricted visibility. No automatic public alert. Not implied by administrator |
| report.review / report.verify | Staff report review/official verification | Current permission and scoped report; no GPS in list |
| report.read_sensitive_location / report.read_media_evidence | Explicit investigative read | Staff SQL role, actor permission, scope, reason and successful audit commit |
| moderation.review | Resolve comments/media/abuse cases | Audit each action with actor, timestamp and reason; no privileged evidence by default |
| zone.manage / corridor.manage / safety.approve | Versioned reviewed policy/content publication | Qualified reviewer and immutable versions; no automatic park override |
| user.manage / user.grant_role | Account administration / explicit grants | Separate capabilities; not a blanket GPS grant |
| operator.verify | Operator review | No staff role conferred to operator members |
| emergency.dispatch / emergency.read_location | Dispatch workflow / consented response location | Separate permissions and scopes; confirmed state requires proof |
| audit.read | Scoped audit query | No secrets/coordinates in payload; audited access/export |
| worker capabilities | Expire alerts, process media, claim outbox, deliver notifications | Explicit function identities; no arbitrary user impersonation |

api views are filtered owner-context projections, not security_invoker views over publicly granted base columns. Nearby reads and signed-media resolution use bounded functions. Every function signature and execution owner must be enumerated in the approved migration manifest; this document does not authorize blanket EXECUTE. Sequence access belongs only to execution owners that insert identity-numbered rows. See ADR 001/004.

## Baseline and implementation gates

Legacy users retain is_active/is_email_verified until approved reconciliation. Nullable target status is transitional and not an invented mapping; unclassified legacy accounts cannot authenticate under the proposal. ref.touch_updated_at replaces the existing identity trigger only after behavior comparison and adoption. No fabricated historical timestamps, ledger rows, public polygons, species expiry values or qualified-review records.

[ADR 007](decisions/007-migration-adoption.md) controls adoption. [Roadmap](../product/implementation-roadmap.md) controls phase ordering. Future sensor contributions, offline queued report resubmission, push-device registration, external dispatch integrations and legal holds require their approved follow-up details before implementation. Tables above model scope without claiming those integrations exist.
