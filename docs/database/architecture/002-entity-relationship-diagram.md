# 002 · Entity relationships — Milestone 001

**Proposed.** Four views of one model, not separate deployments. The first underscore divides schema from relation: `reporting_report_media` means `reporting.report_media`. Repeated nodes are references, not duplicate tables. Attribute blocks show keys; [003](003-data-dictionary.md) defines all columns, expressions, constraints and index predicates. `api` owns no rows.

Read left to right: the parent is on the left, the child owns the labelled FK. `||` at the parent means exactly one parent per child; `|o` means zero or one. `o{` at the child means zero or many; `o|` means zero or one (unique FK). Solid lines identify a child through its PK, dashed lines are non-identifying. Multiple PK fields form one composite key. UK marks single-column uniqueness only. Composite FK labels each describe **one** reference.

## Accounts, grants and audit

```mermaid
erDiagram
    identity_users {
        uuid id PK
        text username UK
    }
    identity_user_profiles {
        uuid user_id PK, FK
    }
    identity_roles {
        text code PK
    }
    identity_permissions {
        text code PK
    }
    identity_role_permissions {
        text role_code PK, FK
        text permission_code PK, FK
    }
    identity_user_roles {
        uuid id PK
        uuid user_id FK
        text role_code FK
        uuid granted_by FK
        uuid revoked_by FK
    }
    identity_auth_sessions {
        uuid id PK
        uuid user_id FK
    }
    identity_session_tokens {
        uuid id PK
        uuid session_id FK
        bytea token_hash UK
    }
    identity_account_tokens {
        uuid id PK
        uuid user_id FK
        bytea token_hash UK
    }
    audit_events {
        bigint id PK
        uuid actor_user_id FK
    }
    identity_users ||--o| identity_user_profiles : user_id
    identity_roles ||--o{ identity_role_permissions : role_code
    identity_permissions ||--o{ identity_role_permissions : permission_code
    identity_users ||..o{ identity_user_roles : user_id
    identity_roles ||..o{ identity_user_roles : role_code
    identity_users |o..o{ identity_user_roles : granted_by
    identity_users |o..o{ identity_user_roles : revoked_by
    identity_users ||..o{ identity_auth_sessions : user_id
    identity_auth_sessions ||..o{ identity_session_tokens : session_id
    identity_users ||..o{ identity_account_tokens : user_id
    identity_users |o..o{ audit_events : actor_user_id
```

Users ↔ roles and roles ↔ permissions are many-to-many. Only a live grant is unique per user/role, not the grant history. Profiles are optional and confer no role. A service event may have no human. Audit target and session references are snapshots, not missing FK edges.

## Jurisdictions, species and guidance

```mermaid
erDiagram
    ref_regions {
        uuid id PK
        text code UK
    }
    ref_species_categories {
        text code PK
    }
    ref_species {
        uuid id PK
        text code UK
        text category_code FK
    }
    ref_risk_levels {
        text code PK
        smallint rank UK
    }
    ref_geographic_zones {
        uuid id PK
        uuid region_id FK
    }
    ref_zone_policy_versions {
        uuid id PK
        uuid region_id FK
        uuid approved_by FK
    }
    ref_zone_versions {
        uuid id PK
        uuid zone_id FK
        uuid policy_id FK
        uuid region_id FK
    }
    ref_public_areas {
        uuid id PK
        uuid region_id FK
        uuid approved_by FK
    }
    ref_safety_guides {
        uuid id PK
        uuid region_id FK
        uuid species_id FK
        text danger_code FK
        uuid reviewer_id FK
    }
    ref_safety_steps {
        uuid guide_id PK, FK
        smallint ordinal PK
    }
    ref_species_categories ||..o{ ref_species : category_code
    ref_regions ||..o{ ref_geographic_zones : region_id
    ref_regions ||..o{ ref_zone_policy_versions : region_id
    identity_users |o..o{ ref_zone_policy_versions : approved_by
    ref_geographic_zones ||..o{ ref_zone_versions : "zone_id, region_id"
    ref_zone_policy_versions ||..o{ ref_zone_versions : "policy_id, region_id"
    ref_regions ||..o{ ref_public_areas : region_id
    identity_users |o..o{ ref_public_areas : approved_by
    ref_regions ||..o{ ref_safety_guides : region_id
    ref_species ||..o{ ref_safety_guides : species_id
    ref_risk_levels |o..o{ ref_safety_guides : danger_code
    identity_users |o..o{ ref_safety_guides : reviewer_id
    ref_safety_guides ||--o{ ref_safety_steps : guide_id
```

Region is shared by both zone-version FKs, so a zone cannot join another jurisdiction's bundle. A public area has **no FK to a protected polygon or GPS fix**. Drafts may lack approval and steps; activation/publication imposes stronger conditions than basic FK existence.

## Reports and evidence

```mermaid
erDiagram
    reporting_reports {
        uuid id PK
        uuid submission_ref UK
        uuid reporter_user_id FK
        uuid policy_id FK
        uuid species_id FK
        text reported_danger_code FK
        text assessed_danger_code FK
    }
    sensitive_report_locations {
        uuid report_id PK, FK
    }
    sensitive_report_zone_hits {
        uuid report_id PK, FK
        uuid zone_version_id PK, FK
    }
    reporting_report_media {
        uuid id PK
        uuid report_id FK
    }
    sensitive_media_evidence {
        uuid media_id PK, FK
        text original_key UK
    }
    reporting_status_history {
        uuid report_id PK, FK
        bigint revision PK
        uuid actor_user_id FK
    }
    reporting_verifications {
        uuid report_id PK, FK
        bigint revision PK
        uuid verifier_user_id FK
        text assessed_danger_code FK
    }
    identity_users ||..o{ reporting_reports : reporter_user_id
    ref_zone_policy_versions ||..o{ reporting_reports : policy_id
    ref_species |o..o{ reporting_reports : species_id
    ref_risk_levels ||..o{ reporting_reports : reported_danger_code
    ref_risk_levels |o..o{ reporting_reports : assessed_danger_code
    reporting_reports ||--o| sensitive_report_locations : report_id
    reporting_reports ||--o{ sensitive_report_zone_hits : report_id
    ref_zone_versions ||--o{ sensitive_report_zone_hits : zone_version_id
    reporting_reports ||..o{ reporting_report_media : report_id
    reporting_report_media ||--o| sensitive_media_evidence : media_id
    reporting_reports ||--o{ reporting_status_history : report_id
    identity_users ||..o{ reporting_status_history : actor_user_id
    reporting_reports ||--o{ reporting_verifications : report_id
    identity_users ||..o{ reporting_verifications : verifier_user_id
    ref_risk_levels ||..o{ reporting_verifications : assessed_danger_code
```

The admission operation writes one location and initial history atomically. The child FK alone cannot require this. The point may later be purged. One report can match multiple zones, including none for a valid ranger exception. An unknown species needs a note and cannot automatically publish. Only professional assessment populates assessed danger.

## Publication, feedback and moderation

```mermaid
erDiagram
    alerting_expiration_policies {
        uuid id PK
        uuid region_id FK
        uuid species_id FK
        text danger_code FK
        uuid approved_by FK
    }
    alerting_publication_decisions {
        uuid id PK
        uuid report_id FK
        uuid policy_id FK
        uuid public_area_id FK
        uuid expiration_policy_id FK
        uuid decided_by FK
    }
    alerting_public_alerts {
        uuid id PK
        uuid report_id FK, UK
        uuid publication_decision_id FK, UK
    }
    alerting_alert_history {
        uuid public_alert_id PK, FK
        bigint revision PK
        uuid decision_id FK
        uuid actor_user_id FK
    }
    reporting_community_verifications {
        uuid id PK
        uuid public_alert_id FK
        uuid user_id FK
    }
    reporting_comments {
        uuid id PK
        uuid public_alert_id FK
        uuid author_user_id FK
    }
    reporting_moderation_cases {
        uuid id PK
        uuid comment_id FK
        uuid report_id FK
        uuid media_id FK
        uuid reporter_user_id FK
        uuid reviewer_user_id FK
    }
    reporting_moderation_actions {
        uuid id PK
        uuid comment_id FK
        uuid case_id FK
        uuid actor_user_id FK
    }
    ref_regions ||..o{ alerting_expiration_policies : region_id
    ref_species |o..o{ alerting_expiration_policies : species_id
    ref_risk_levels |o..o{ alerting_expiration_policies : danger_code
    identity_users |o..o{ alerting_expiration_policies : approved_by
    reporting_reports ||..o{ alerting_publication_decisions : report_id
    ref_zone_policy_versions ||..o{ alerting_publication_decisions : policy_id
    ref_public_areas |o..o{ alerting_publication_decisions : public_area_id
    alerting_expiration_policies |o..o{ alerting_publication_decisions : expiration_policy_id
    identity_users |o..o{ alerting_publication_decisions : decided_by
    reporting_reports ||..o| alerting_public_alerts : report_id
    alerting_publication_decisions ||..o| alerting_public_alerts : "report_id, publication_decision_id"
    alerting_public_alerts ||--o{ alerting_alert_history : public_alert_id
    alerting_publication_decisions ||..o{ alerting_alert_history : decision_id
    identity_users |o..o{ alerting_alert_history : actor_user_id
    alerting_public_alerts ||..o{ reporting_community_verifications : public_alert_id
    identity_users ||..o{ reporting_community_verifications : user_id
    alerting_public_alerts ||..o{ reporting_comments : public_alert_id
    identity_users ||..o{ reporting_comments : author_user_id
    reporting_comments |o..o{ reporting_moderation_cases : comment_id
    reporting_reports |o..o{ reporting_moderation_cases : report_id
    reporting_report_media |o..o{ reporting_moderation_cases : media_id
    identity_users |o..o{ reporting_moderation_cases : reporter_user_id
    identity_users |o..o{ reporting_moderation_cases : reviewer_user_id
    reporting_comments ||..o{ reporting_moderation_actions : comment_id
    reporting_moderation_cases |o..o{ reporting_moderation_actions : case_id
    identity_users |o..o{ reporting_moderation_actions : actor_user_id
```

One report has many evaluations but at most one warning, even after expiry. An approval may have no **current** warning link. Area and lifetime are optional on failed evaluations only, mandatory for release. The composite FK prevents attaching a different report's decision; a controlled operation checks its outcome. Feedback and comments target the public handle, never a private incident. Each case has exactly one of three nullable targets. Automated actions identify a service instead of a human. Cases and comment actions have different lifecycles.
