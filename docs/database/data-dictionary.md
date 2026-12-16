# WSN data dictionary — Milestone 002.1 proposal

Status: **Proposed**. Full field types/nullability/defaults/constraints are in [schema](schema.md); prior definitions remain in [baseline dictionary](baseline-002/data-dictionary.md). This document defines interpretation and trust, not live database state. [Reconciliation](reconciliation-report.md) is the verified source.

## Identity and security terms

| Term | Meaning / trust boundary |
| --- | --- |
| user id | Internal account identity. Never accepted as authorization proof |
| account_kind | Self-description; grants no role, operator verification or staff privilege |
| status | Proposed account state. Legacy is_active cannot distinguish suspension/deactivation; null transitional status is not authentication eligibility |
| email_verified_at | Actual verified instant, not a timestamp manufactured from legacy true. Preserve is_email_verified until approved mapping |
| credential_version | Monotonic password/security version; login completion must match the verifier version used before hashing |
| password_hash | Encoded Argon2id verifier, available only to auth service through a narrow auth-only operation; not a general repository/public/staff output |
| auth_sessions.id | One device login and refresh family. Revocation applies to access and refresh authority |
| access token | Proposed opaque random bearer secret; database hashes it and resolves a live session; no arbitrary actor GUC |
| refresh generation | One-use token in a family. Consumed token reuse revokes the family, even after a concurrent request succeeded |
| token_hash | SHA-256 digest of a high-entropy random token, not a password hashing scheme. Never return stored digest |
| account token purpose | reset_password or verify_email; a token for one purpose cannot authorize another |
| visitor session | Public read/subscription scope, separate from user sessions; QR access never upgrades to staff |
| role scope | Sensitive report investigation requires current permission plus an assigned case; emergency read requires request/dispatch assignment. Admin status alone is insufficient |

## Report, evidence and temporal terms

| Field | Meaning |
| --- | --- |
| report id | Internal reporting.reports.id; never public |
| submission_ref | Random owner-scoped handle for own receipt/media/status; not a public discovery/list identifier |
| public alert id / public_report_ref | Public warning id; feedback/comments address the alert id even under /reports/:id. It is never the internal report id. Moderator resolves the link privately |
| species_id / species_note | Claimed identification; no species FK means an explicit unknown-species note. Verification can correct assessment with history |
| reported_danger_code | Reporter-selected danger. Untrusted. Shown on a provisional warning only as the reporter's claim |
| assessed_danger_code | Professionally assessed danger. Null while `verification_status` is provisional. Set only by an authorised person. Automated checks must not fill it |
| verification_status | Report assessment state. `provisional` awaits authorised assessment. `verified` means an authorised person assessed it. Not publication and not expiration |
| assessment_state | Copy of the official assessment on the public alert: `provisional` or `verified`. Community feedback does not change it |
| publication_status | `published` or `withdrawn`. Withdrawal removes the warning from active public distribution. It does not by itself declare the sighting false or verified |
| expiration_status | `active` or `expired`. Expired means the public warning period ended. It does not mean the report was false and it does not change verification |
| behavioral_note | Untrusted exact narrative. Public safe_summary is separately generated/moderated, never copied by default |
| source_code | Derived server capability (community/verified guide/ranger/authority/future sensor). Not a client authority claim |
| admission_path | F01 Accepted. `community_human_zone` means the point passed human-zone coverage and no suppression overlap. `ranger_exception` is the only stored report that failed that community test |
| reporting_purpose | Required text for `ranger_exception`, null for community admission. It records why the ranger filed the exceptional report. It is not a public field and it is not a coordinate |
| capture_source | camera/gallery/unknown; client provenance claim, not proof of live capture |
| observed_at | Reporter-claimed observation instant; drives freshness only after validation/review |
| device_captured_at | Device clock claim; may differ from observed_at and may be wrong |
| received_at / uploaded_at | Server receipt instants for report/media respectively. Upload time never makes old evidence fresh |
| exif_capture_local / exif_offset_minutes | Original untrusted clock value and offset. Without interpretable offset, exif_captured_at stays null; do not assume UTC |
| exif_captured_at | Interpretable EXIF instant, still untrusted. Never a proof of place/time |
| temporal_class | live/delayed/historical/unknown under policy: exact age boundaries require F05 approval; never infer live solely from camera mode |
| extraction_status | pending/complete/absent/failed. No EXIF is a supported input. Failed extraction differs from absent metadata |
| location_checks.result | consistent/mismatch/insufficient/failed evidence comparison; consistent does not mean authentic. No public distance or EXIF evidence |
| device position / exif_position | Separate restricted claims. Never silently overwrite device GPS with EXIF GPS or the reverse |
| accuracy_meters | Device precision claim, not public warning size or correctness guarantee |
| policy_id / zone_version_id | Immutable admission policy bundle and matched zone version; historical decisions must be reproducible |
| revision | Monotonic resource version for optimistic concurrency and event ordering; not a timestamp |
| publication decision | Append-only record that F02's automated safeguards were evaluated. `publish_provisional` is permission to show a labelled provisional warning. It is not professional verification. No threshold or duration is stored |

## Spatial, publication and corridor terms

| Field | Meaning |
| --- | --- |
| geographic_zones | Stable internal catalog; version rows hold actual geometry/classification. Human/protected/corridor are distinct classes |
| zone_policy_versions | Complete approved bundle; only one active bundle. Record the bundle used, recheck current suppression before publication |
| zone_versions.boundary | Authoritative geography polygon. Invalid, empty, or wrong-SRID data cannot activate. F01 Accepted: protected or suppression coverage wins over a human reporting zone on overlap and on the boundary. A failed community test stores no GPS. A ranger exception may store the point only with permission, purpose, and audit, and it is not an automatic public alert |
| public_areas | Curated safe geography independent of exact wildlife detection. Public /zones returns these, not internal protected-zone polygons |
| warning_area.center | Approved area centroid/display point. It is generalized, never the reporter's exact fix |
| warning_radius_m | Radius covering the approved display area; must be positive and conservatively cover that area. Not GPS accuracy, not the old ambiguous grid width, not guaranteed animal range |
| safe_landmark | Reviewed human safety reference. No den/nest location, precise animal directions or protected operational feature |
| observed_window_start/end | Coarsened public observation window; publishing exact chronological paths is prohibited |
| expiration_policy_id | Frozen policy version selected by species+danger → species → danger → global precedence |
| expires_at | End of public visibility, derived from validated observation and policy; scheduler delay cannot extend visibility. Historical rows retained privately |
| corridor rule | An advisory/restriction for a travel mode, public area and approved calendar, not an animal movement forecast |
| timezone / local schedule | Africa/Harare initially. UTC instants at evaluation; local weekday/time and effective date range determine rule. Overnight interval belongs to start day; null times mean all day |
| seasonal period | Explicit approved effective dates in a rule version. Repeated years need reviewed intervals, not assumed annual extrapolation |
| official guide | A published approved safety_instruction_version with ordered immutable steps, language and validity. Draft guidance cannot be represented as wildlife-authority advice |

## Community, tourism, emergency and audit terms

Still-here/moved-away is community feedback, not official verification. One active vote per user/warning is retained with superseded history. Votes/comments cannot move a public marker, create a movement trail or extend expiration automatically. Comment edits repeat [F03 checks](../product/requirements.md#f03--community-comments-and-moderation); only `published` comments are public. A moderation case has exactly one target and an accountable reviewer; resolving it does not itself confer sensitive-read permission.

Operator verification is a reviewed organization claim with expiry/history, not a ranger role. QR public_code identifies a safe landing context, not the bearer session. Operator/member subscriptions choose an approved public area; no persistent tracking coordinates are inferred from radius preferences.

Emergency states are distinct: requested means WSN stored a request; transmission_pending means queued; transmitted means the integration reports transport success; acknowledged means the authority confirmed receipt; dispatch_confirmed means separately evidenced dispatch. These states must include provenance and never be inferred from an HTTP request to WSN succeeding. A failed provider connection is not an acknowledgement. assigned_user_id/provider references remain staff-only.

Sensitive access audit records actor/session, request, operation, reason, object and outcome without exact coordinates, EXIF, tokens or passwords. Append-only protects against application roles, not a database owner. audit.read is itself scoped/audited. Retention uses authorized deletion operations; an expired exact-location row can be absent while its report remains.

[Product retention/offline rules](../product/requirements.md#retention-and-offline-handling) are proposed, not a claim of compliant deployment. [HTTP DTOs](../api/http-v1.md) and [event DTOs](../api/websocket-v1.md) define the only fields delivered to clients.
