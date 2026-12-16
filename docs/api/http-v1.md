# WSN HTTP API v1 — proposed contract

Status: **Proposed design contract**, Milestone 002.1. None of the product routes below is implemented. There is no reports API, alerts API, or staff API in the application. [Architecture](../database/architecture.md), [ADRs](../database/decisions/README.md) and [requirements](../product/requirements.md) govern the design. A health check is not one of these product routes.

## Common contract applied to every endpoint

JSON UTF-8, strict allowlisted fields (`additionalProperties=false`), timestamps RFC3339 UTC, UUID strings, finite numbers. Bodies max 1 MiB except scoped object uploads. Responses use `{data: DTO}` or `{data: DTO[], page:{next_cursor:string|null}}`; error `{error:{code,message,request_id}}`. No database entities or arbitrary JSON fragments. Public responses never contain raw location/EXIF/hash/storage keys/internal staff or report ids. Generalized geometry is explicitly `warning_area`/`PublicArea`, never a device fix.

Auth labels: **A** anonymous public read; **U** live user opaque bearer session; **V** scoped visitor bearer session; **S permission** user session + separate staff SQL capability + named current permission + operation scope. Unauthorized authentication gives 401; missing operation permission 403; inaccessible/missing object 404 without existence disclosure. Browser cookies require Secure/HttpOnly/SameSite and CSRF protections; native clients use secure OS token storage and Authorization bearer. Session/permission checks run per request. No actor/role fields accepted from clients.

[F03](../product/requirements.md#f03--community-comments-and-moderation): A may browse public sightings via active alerts, published comments, species information and safety guides. Submitting or confirming a sighting and commenting require U, not a visitor session. Comment routes use the public alert ID as `:id`, never an internal report ID.

Every endpoint also inherits: 400 INVALID_REQUEST, 429 RATE_LIMITED with Retry-After, 503 SERVICE_UNAVAILABLE for required dependency failure, 500 INTERNAL_ERROR with sanitized message. Malformed JSON/type errors are400; well-formed policy denial422. Rows below list additional errors. No protected-zone reason, SQL detail or account-existence clue leaks. Body/URL/auth/location values are excluded from logs.

**Pagination:** collection rows explicitly name their keyset. PageQuery is `{limit?:integer 1..50 default30,cursor?:opaque string max2048}`; no offset. Cursors signed, expire and bind filters/audience/subject/version. A snapshot watermark handles concurrent changes; no cursor grants permission. Single-resource/action endpoints say none.

**I (write idempotency):** Idempotency-Key UUID required where stated. Store key with actor+operation+target+canonical request digest and safe response reference for a proposed24h. Same key/different input409; concurrent same-key calls serialize. Response replay rechecks current authorization and publication state. Never store credentials/exact response bodies in a public replay cache. Sensitive reads are audited per delivery and auth refresh deliberately has no retry grace. This requires a later private idempotency store (shared Redis or reviewed DB metadata), not an implemented table assumption.

**Data classes:** P public-safe; O subject-only; R restricted operational; S precise location/evidence/credentials. Mixed classification applies to input and output separately. Public upload requests may contain S data; public responses cannot echo it. All sensitive/O/R responses no-store, no CDN/offline persistence. Public caching must respect expiry/withdrawal and signed-media revocation.

## Proposed rate-limit profiles

Configurable targets, not implemented constants. Distributed atomic admission required. IP comes only from configured trusted proxies; keys use HMAC account identifiers. Multiple relevant budgets apply together; endpoint rows name the profile. Shared-store failure closes auth/write admission. Public cached guides/contacts may remain available under independent edge limits, labeled with their validity.

| Profile | Proposed budget/key |
| --- | --- |
| read | 60/min/IP; authenticated/visitor subject additional120/min; public scrape-area budgets reviewed |
| report-write | 5/10min/user plus30/hour/IP; counts denied geofence probes |
| media-write | 10/hour/user, aggregate100MiB/day/user and object-size cap |
| community-write | 10/10min/user and independent30/hour/IP |
| staff-read / staff-write | 120/min/session /30/min/session; scoped operational quotas |
| sensitive-read / audit-read | 10/10min/user /10/min/user, plus investigation/export review |
| visitor-create / registration | 10/hour/IP /3/hour/IP plus delivery-recipient budget |
| emergency-write | 3/10min/subject + independent IP budget; public emergency contacts remain accessible; no automatic dispatch claim on429 |
| login-failure / login-burst | 5 failures/15min and3 attempts/10sec, IP+normalized account; reserve in-flight attempts |
| otp | proposed5/10min/session+user or challenge+account; within target3–5/5–10min |
| password-reset | 3/hour/account+IP plus independent recipient and IP caps |
| refresh / auth-write | 20/hour/user+family /20/hour/session |
| ws-upgrade | 10/min/IP+subject; single-use ticket; connection limits in WebSocket spec |

## Explicit DTO notation

Fields are required unless `?`; `[]` is an array. Nested named types are closed objects. Null is allowed only where stated. `Id`=UUID; `Time`=RFC3339 UTC; `Danger`=unknown/low/moderate/high/critical; `Mode`=walking/cycling/driving. IDs are scoped as described below, never implicit raw FK values.

| DTO | Fields and validation |
| --- | --- |
| NoBody | No JSON body |
| Accepted | {status:"accepted"}; no account existence or delivery confirmation |
| CreateReport | {species_code?:slug,species_note?:text1..200,reported_danger_code:Danger,behavioral_note:text1..2000,report_kind:sighting/safety_incident/animal_injury/other,observed_at:Time,device_captured_at?:Time,capture_source:camera/gallery/unknown,location:{latitude:number[-90,90],longitude:number[-180,180],accuracy_meters?:number[0,10000]}} |
| V-report | Species or note required; future timestamp tolerance proposed5min; maximum age proposed30days F05; classification thresholds reviewed; exact point must pass approved human/protected policy; coordinates input-only. Report source assigned server-side |
| SubmissionReceipt | {submission_ref:Id,verification_status:provisional/verified,media_status:awaiting_upload/processing/needs_review/ready,created_at:Time,public_alert_id:Id|null}; no suppression reason, GPS, or claim that an authority verified the sighting. Design contract only |
| MediaUploadRequest | {content_type:image/jpeg or image/png or image/webp,byte_size:int1..15000000,sha256:hex64,capture_source:camera/gallery/unknown}; no trusted metadata_stripped flag |
| MediaReceipt | {media_id:Id,status:quarantined/processing/needs_review/approved/rejected,upload_grant?:{url:string,method:"PUT",expires_at:Time,max_bytes:int}}; upload URL is write-only scoped capability, never public original-read URL |
| MediaComplete | {media_id:Id,sha256:hex64}; server verifies actual object hash/type/size; V-media also checks dimensions<=20000 and scan/decode limits |
| CommunityFeedback | {feedback:still_here/moved_away} |
| FeedbackReceipt | {feedback:still_here/moved_away,accepted:true}; no author/internal report id |
| FeedbackSummary | {still_here_count:int>=0,moved_away_count:int>=0}; no exact vote chronology |
| CreateComment | {body:text1..1000}; also used for edits. No client-supplied author or state |
| CommentReceipt | {comment_id:Id,status:published/pending_review}; author only |
| PublicComment | {id:Id,body:public-safe text,display_alias:string,published_window:Time}; no user/staff/internal report id or exact observation claim |
| AbuseRequest | {reason_code:location_disclosure/harassment/spam/misinformation/other}; no raw narrative echo |
| PublicArea | {code:slug,revision:int>0,label:string,safe_landmark:string|null,warning_area:{center:{latitude:number,longitude:number},radius_meters:int>0},valid_until:Time|null}; center and radius from approved coarse catalog, never exact report point |
| PublicAlert | {id:Id,species_code:slug|null,reported_danger_code:Danger,assessed_danger_code:Danger|null,headline:string,safe_summary:string,area:PublicArea,assessment_state:provisional/verified,publication_status:published/withdrawn,expiration_status:active/expired,provisional_notice:string,observed_window:{start:Time,end:Time},published_at:Time,expires_at:Time|null,revision:int>0}; public_report_ref equals this id. While provisional, assessed_danger_code is null and provisional_notice states the sighting is not verified by ZimParks, a ranger, or another wildlife authority. These fields are separate. Design contract only; this route is not implemented |
| AlertQuery | PageQuery + {area_code?:slug,latitude?:number[-90,90],longitude?:number[-180,180],radius_meters?:int500..50000,minimum_danger?:Danger}; location pair either both present or neither; area and point mutually exclusive; no input location stored |
| CatalogQuery | PageQuery + {code?:slug} |
| CorridorQuery | PageQuery + {area_code?:slug,mode?:Mode} |
| CorridorAdvisory | {code:slug,revision:int,area:PublicArea,mode:Mode,risk_code:Danger,message:string,state:scheduled/active/inactive,timezone:"Africa/Harare",starts_at:Time|null,expires_at:Time|null}; optional schedule preview contains only approved safe advisory |
| GuideQuery | PageQuery + {species_code?:slug,danger_code?:Danger,mode?:Mode,language?:string max16,offline?:boolean} |
| SafetyGuide | {code:slug,version:int,language:string,mode:Mode,title:string,steps:[{ordinal:int,body:string}],review_status:"approved",valid_from:Time,valid_until:Time|null,content_hash:hex64}; offline envelope adds bundle_hash/signature/version/expiry, never staff reviewer id |
| ContactQuery | PageQuery + {contact_kind?:police/wildlife_authority/medical/ranger_station/general} |
| PublicContact | {id:Id,name:string,organization:string,phone:string,email:string|null,contact_kind:string,priority:int,verified_at:Time|null}; no private contact or internal zone id |
| VisitorSessionRequest | {qr_code:string,consent_version:string}; no roles/user_id |
| VisitorSession | {access_token:string,expires_at:Time,scope:["public:read","subscription:own"]}; token delivered only at issuance |
| QrAccess | {code:string,label:string,area:PublicArea,operator:PublicOperator|null}; identifier never credential |
| PublicOperator | {id:Id,public_code:slug,name:string,description:string|null,public_contact:string|null,verification_status:"verified"}; no private evidence/reviewer |
| SubscriptionRequest | {public_area_code:slug,consent_version:string} |
| SubscriptionReceipt | {id:Id,public_area_code:slug,active:boolean}; owner implicit from session/membership |
| AssistanceRequest | {category:string max40,callback:string max100,consent_version:string,response_location?:{latitude:number[-90,90],longitude:number[-180,180],accuracy_meters?:number[0,10000]}}; distinct from wildlife submission and protected wildlife evidence |
| AssistanceReceipt | {id:Id,status:requested/transmission_pending/transmitted/acknowledged/dispatch_confirmed/resolved/cancelled/failed,confirmation_source:none/provider/authorized_staff,updated_at:Time}; id is public_ref, no assumed service reception |
| StaffReportQuery | PageQuery + {status?:report state,source_code?:approved source}; scopes from session |
| StaffReport | {id:Id,verification_status:provisional/verified,publication_status:published/withdrawn/none,expiration_status:active/expired/none,source_code:string,reported_danger_code:Danger|null,assessed_danger_code:Danger|null,observed_at:Time,received_at:Time,temporal_class:live/delayed/historical/unknown,review_summary:string,revision:int}; internal id permitted only on the restricted surface. No exact coordinate. `none` means no public alert exists |
| StaffCreateReport | CreateReport + {reporting_purpose:text 1–500}. F01 Accepted: this body is only the ranger exceptional path outside a community human zone. Server sets source ranger, admission_path ranger_exception, and visibility restricted. The client cannot choose a public coordinate or force an alert |
| OfficialVerification | {assessed_danger_code:Danger,notes?:text<=4000,expected_revision:int}; accepted F02 effect is provisional to verified by an authorised person. Dispute and contradictory-report outcomes are not accepted and are not fields on this contract. No public note echo |
| PublicationRequest | {action:publish/withdraw,reason_code:string,expected_revision:int}; no geometry or expiry override bypass; policy selects expiration |
| PublicationReceipt | {publication_status:withdrawn,expiration_status:active/expired,assessment_state:provisional/verified,revision:int}; withdrawal does not change expiration or assessment. Staff-only reason may be logged, not public |
| LocationReadRequest | {report_id:Id,media_id?:Id,case_id:Id,reason_code:string max80}; media chooses evidence read, otherwise location; one object only |
| RestrictedLocation | {report_id:Id,position:{latitude:number,longitude:number},accuracy_meters:number|null,recorded_at:Time}; S response only |
| RestrictedEvidence | {media_id:Id,exif_position:{latitude:number,longitude:number}|null,exif_capture_local:string|null,exif_offset_minutes:int|null,exif_captured_at:Time|null,device_captured_at:Time|null,extraction_status:string,extractor_version:string}; no arbitrary EXIF dictionary or public original link |
| ModerationQuery | PageQuery + {status?:open/in_review/resolved,target_kind?:report/media/comment} |
| ModerationCase | {id:Id,target_kind:string,target_ref:Id,status:string,reason_code:string,revision:int}; authorized content fetched via separately scoped projection; no GPS included |
| ModerationDecision | {decision:approve/reject/hide,reason_code:string,expected_revision:int} for reports/media; for comments use approve/hide/remove/restore. Actions are not lifecycle states. |
| CorridorDraft | {zone_version_id:Id,public_area_code:slug,version:int,mode:Mode,risk_code:Danger,rule_kind:advisory/restriction,timezone:"Africa/Harare",weekday_mask:int1..127,starts_local?:HH:mm,ends_local?:HH:mm,valid_from:date,valid_until?:date,message:text<=1000}; existing surveyed zone version, no unreviewed boundary upload in this endpoint |
| V-corridor | Zone is corridor; paired non-equal times or all-day, date range valid; overnight rule explicit; approved public area; invalid underlying geometry blocks activation |
| CorridorDraftReceipt | {id:Id,version:int,status:"draft"} |
| PolicyApproval | {version:int,review_reference:string max100}; authenticated reviewer and qualification, not caller reviewer_id |
| DispatchQuery | PageQuery + {status?:dispatch state} |
| DispatchCreate | {request_id:Id,assigned_user_id?:Id}; request scope and assignee capability checked |
| DispatchRecord | {id:Id,request_id:Id,status:proposed/confirmed/en_route/arrived/completed/cancelled,assigned_user_id:Id|null,confirmed_at:Time|null,revision:int}; R only |
| DispatchTransition | {status:dispatch state,expected_revision:int,reason_code:string,evidence_reference?:string}; client cannot self-attest provider confirmation; verified manual confirmation attributed to authorized actor |
| AuditQuery | PageQuery + {from:Time,to:Time,action?:string,entity_id?:Id,reason_code:string}; scope limited server-side, max31days |
| AuditEntry | {id:string decimal,occurred_at:Time,actor_ref:Id|null,action:string,entity_ref:Id|null,request_id:Id,reason_code:string|null,outcome:string}; no raw details dump |
| RegisterRequest | {email:string<=254,username:lowercase slug3..30,password:string,display_name:string1..80,account_kind:resident/tourist/guide/wildlife_personnel}; ADR002 password bounds |
| LoginRequest | {email:string<=254,password:string}; uniform failure |
| Session | {access_token:string,access_expires_at:Time,refresh_token:string,refresh_expires_at:Time,session_id:Id}; subject-only response, no user hash/staff roles |
| RefreshRequest | {refresh_token:string}; length bounded, no username/actor |
| AccountRequest | {email:string<=254} |
| TokenRequest | {token:string} |
| ResetComplete | {token:string,new_password:string}; same password policy |
| UpgradeTicket | {ticket:string,expires_at:Time}; single-use secret, no room authorization claims |

## Endpoint contracts

Every row inherits the common auth/error/validation, pagination, rate and idempotency definitions above. These rows plus named closed DTOs are the proposed complete endpoint contract; this is not an OpenAPI server implementation. Phase ownership is in the roadmap.

### POST /api/v1/reports

- Authentication / authorization: U; active account. F01 Accepted: community admission only.
- Request / response: `CreateReport` → `201 SubmissionReceipt`.
- Validation: V-report; point must lie in an approved human reporting zone and in no protected or suppression zone. Overlap is a denial. Rejected coordinates are not stored. Species and danger must be active. The client cannot set a staff source or a reporting purpose.
- Errors beyond common set: 422 REPORT_NOT_PERMITTED; 503 GEO_UNAVAILABLE; 409 IDEMPOTENCY_CONFLICT.
- Rate profile: report-write. Data classification: S input; O output.
- Pagination: none. Idempotency: required I.
- Audit: report.submitted; generic denied-attempt metadata without GPS.

### GET /api/v1/reports/mine

- Authentication / authorization: U; subject only.
- Request / response: `PageQuery` → `200 Page<SubmissionReceipt>`.
- Validation: signed cursor bound to actor.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: O.
- Pagination: keyset(created_at,submission_ref). Idempotency: safe read.
- Audit: request metadata only.

### POST /api/v1/reports/:id/media

- Authentication / authorization: U; owner of submission_ref.
- Request / response: `MediaUploadRequest` → `202 MediaReceipt with scoped upload_grant`.
- Validation: V-media; uncompleted report; immutable hash; grant single-use.
- Errors beyond common set: 409 INVALID_STATE; 413 PAYLOAD_TOO_LARGE; 415 UNSUPPORTED_MEDIA.
- Rate profile: media-write. Data classification: S input/upload target; O receipt.
- Pagination: none. Idempotency: required I.
- Audit: media.upload_requested; bytes never in audit.

### POST /api/v1/reports/:id/media/:media_id/complete

- Authentication / authorization: U; same report/media owner.
- Request / response: `MediaComplete` → `202 MediaReceipt`.
- Validation: grant matches object hash/size; schedule scan; no client exif_stripped proof.
- Errors beyond common set: 409 INVALID_STATE; 422 INVALID_MEDIA.
- Rate profile: media-write. Data classification: O/S.
- Pagination: none. Idempotency: required I.
- Audit: media.processing_requested.

### POST /api/v1/reports/:id/verifications

- Authentication / authorization: U; active warning public_report_ref, not own report.
- Request / response: `CommunityFeedback` → `201 FeedbackReceipt`.
- Validation: feedback still_here or moved_away; no coordinates; one current vote. F02 Accepted: the vote does not set verification_status, assessed danger, or expiration.
- Errors beyond common set: 409 INVALID_STATE; 404 NOT_FOUND.
- Rate profile: community-write. Data classification: P aggregate/O receipt.
- Pagination: none. Idempotency: required I.
- Audit: feedback.updated, no public actor id.

### GET /api/v1/reports/:id/verifications

- Authentication / authorization: A; active public warning only.
- Request / response: `NoBody` → `200 FeedbackSummary`.
- Validation: id is public alert id.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: P.
- Pagination: none (aggregate only). Idempotency: safe read.
- Audit: request metadata only.

### POST /api/v1/reports/:id/comments

- Authentication / authorization: U; active public warning only.
- Request / response: `CreateComment` → `201 CommentReceipt` when published or `202 CommentReceipt` for `pending_review`.
- Validation: publish immediately on passing validation and abuse checks. Withhold uncertain or risky content for review. Block links, precise locations, sensitive movements, private contacts and restricted operational details.
- Errors beyond common set: 422 UNSAFE_CONTENT; 404 NOT_FOUND.
- Rate profile: community-write. Data classification: untrusted S narrative → O receipt.
- Pagination: none. Idempotency: required I.
- Audit: comment.submitted without raw text.

### PATCH /api/v1/reports/:id/comments/:comment_id
### DELETE /api/v1/reports/:id/comments/:comment_id

- Authentication / authorization: U; author only. Check comment ownership and parent linkage. Neither operation can restore moderated content or change the sighting.
- PATCH: `CreateComment` on an eligible public warning; repeat POST checks → `200 CommentReceipt` if published or `202 CommentReceipt` if withheld for review.
- DELETE: `NoBody` → `204` (mark `deleted`). Errors: 404 NOT_FOUND, 409 INVALID_STATE, 422 UNSAFE_CONTENT for edits.
- Rate profile: community-write. Data classification: S edit input/O receipt. Pagination: none. Idempotency: required I. Audit: comment.edited or comment.deleted without raw text.

### GET /api/v1/reports/:id/comments

- Authentication / authorization: A; published comments on active public warning.
- Request / response: `PageQuery` → `200 Page<PublicComment>`.
- Validation: require active public parent and `published` on every page, including cached responses; signed cursor.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: P.
- Pagination: keyset(created_at,id). Idempotency: safe read.
- Audit: request metadata only.

### POST /api/v1/reports/:id/comments/:comment_id/abuse

- Authentication / authorization: U; visible parent/comment.
- Request / response: `AbuseRequest` → `202 Accepted`.
- Validation: reason_code only; dedup actor+target+reason. A flag opens a moderation case without changing comment visibility.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: community-write. Data classification: O; reporter identity restricted.
- Pagination: none. Idempotency: required I.
- Audit: moderation.reported.

### GET /api/v1/alerts

- Authentication / authorization: A. Public list is published and active only. This contract is not an implemented route.
- Request / response: `AlertQuery` → `200 Page<PublicAlert>`.
- Validation: area_code or transient center/radius, not both; max radius50km; no location logging.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P output; S transient search input.
- Pagination: keyset(published_at,id), bounded snapshot. Idempotency: safe read.
- Audit: request ID/status only, omit query point.

### GET /api/v1/alerts/:id

- Authentication / authorization: A; active unexpired public warning.
- Request / response: `NoBody` → `200 PublicAlert`.
- Validation: active/expiry filter in DB surface.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: P.
- Pagination: none. Idempotency: safe read.
- Audit: request metadata only.

### GET /api/v1/zones

- Authentication / authorization: A; public-approved human area projections.
- Request / response: `CatalogQuery` → `200 Page<PublicArea>`.
- Validation: no protected zone lookup; safe public_code filter only.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P.
- Pagination: keyset(code,revision). Idempotency: safe read.
- Audit: request metadata only.

### GET /api/v1/corridors

- Authentication / authorization: A; published safe corridor projections.
- Request / response: `CorridorQuery` → `200 Page<CorridorAdvisory>`.
- Validation: mode walking/cycling/driving; public area code; no original corridors.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P.
- Pagination: keyset(code,revision). Idempotency: safe read.
- Audit: request metadata only.

### GET /api/v1/safety-guides

- Authentication / authorization: A; approved valid guide version.
- Request / response: `GuideQuery` → `200 Page<SafetyGuide>`.
- Validation: species/danger/mode/language filter; published+reviewed; offline manifest optional.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P/offline-approved.
- Pagination: keyset(code,version,language). Idempotency: safe read; ETag.
- Audit: bundle version in telemetry, no personal location.

### GET /api/v1/emergency-contacts

- Authentication / authorization: A; public active contacts.
- Request / response: `ContactQuery` → `200 Page<PublicContact>`.
- Validation: public contact_kind only, no internal zone id filter.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P.
- Pagination: keyset(priority,id). Idempotency: safe read.
- Audit: request metadata only.

### POST /api/v1/visitor-sessions

- Authentication / authorization: A; valid public QR code and abuse policy.
- Request / response: `VisitorSessionRequest` → `201 VisitorSession`.
- Validation: approved active access point; consent_version; no role fields.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: visitor-create. Data classification: O token; never shared cache.
- Pagination: none. Idempotency: no automatic replay; retry may create a distinct short-lived session.
- Audit: visitor.session_created without token.

### GET /api/v1/qr-access/:code

- Authentication / authorization: A; public non-secret code.
- Request / response: `NoBody` → `200 QrAccess`.
- Validation: random opaque code format, active point/operator.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: P.
- Pagination: none. Idempotency: safe read.
- Audit: request metadata only; no staff credential.

### GET /api/v1/operators

- Authentication / authorization: A; verified active operators.
- Request / response: `CatalogQuery` → `200 Page<PublicOperator>`.
- Validation: status filter fixed by DB, public code optional.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: read. Data classification: P.
- Pagination: keyset(name,id). Idempotency: safe read.
- Audit: request metadata only.

### POST /api/v1/operators/:id/subscriptions

- Authentication / authorization: U; active operator manager membership.
- Request / response: `SubscriptionRequest` → `201 SubscriptionReceipt`.
- Validation: published public_area_code; valid consent; no GPS.
- Errors beyond common set: 404 NOT_FOUND; 409 IDEMPOTENCY_CONFLICT.
- Rate profile: community-write. Data classification: O.
- Pagination: none. Idempotency: required I.
- Audit: operator.subscription_created.

### POST /api/v1/subscriptions

- Authentication / authorization: U or V; own public-area subscription.
- Request / response: `SubscriptionRequest` → `201 SubscriptionReceipt`.
- Validation: public area approved; no other recipient ids.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: community-write. Data classification: O.
- Pagination: none. Idempotency: required I.
- Audit: subscription.created.

### DELETE /api/v1/subscriptions/:id

- Authentication / authorization: U or V; own subscription.
- Request / response: `NoBody` → `204 NoContent`.
- Validation: ownership checked.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: community-write. Data classification: O.
- Pagination: none. Idempotency: repeat deletion safe; inaccessible id404.
- Audit: subscription.revoked.

### POST /api/v1/emergency-requests

- Authentication / authorization: U or V; own assistance request, Phase3 only.
- Request / response: `AssistanceRequest` → `202 AssistanceReceipt`.
- Validation: explicit consent for response location; no wildlife raw location linkage.
- Errors beyond common set: 503 INTEGRATION_UNAVAILABLE only if request not durably stored.
- Rate profile: emergency-write. Data classification: S input/O state.
- Pagination: none. Idempotency: required I; preserve request across provider retries.
- Audit: assistance.requested, not dispatched.

### GET /api/v1/emergency-requests/:id

- Authentication / authorization: U or V; own public_ref.
- Request / response: `NoBody` → `200 AssistanceReceipt`.
- Validation: actor bound to request; no staff identifiers.
- Errors beyond common set: 404 NOT_FOUND.
- Rate profile: read. Data classification: O.
- Pagination: none. Idempotency: safe read.
- Audit: request metadata only.

### GET /api/v1/staff/reports

- Authentication / authorization: S report.review; assigned/authorized triage scope.
- Request / response: `StaffReportQuery` → `200 Page<StaffReport>`.
- Validation: state/source filters; no exact point; assignment scope server checked.
- Errors beyond common set: 403 FORBIDDEN.
- Rate profile: staff-read. Data classification: R.
- Pagination: keyset(created_at,id). Idempotency: safe read.
- Audit: report.headers_read.

### POST /api/v1/staff/reports

- Authentication / authorization: S `report.submit_exception`. Authenticated staff identity. F01 Accepted. A community token cannot call this route.
- Request / response: `StaffCreateReport` → `201 StaffReport`.
- Validation: the point must fail community human-zone admission, including protected overlap. Purpose required. Source derived as ranger. Visibility forced to restricted. No public alert row. Snare and fence breach stay restricted. Revision history starts here.
- Errors beyond common set: 422 REPORT_NOT_PERMITTED when the point is actually inside an approved human zone with no suppression overlap, or when purpose is missing; 503 GEO_UNAVAILABLE.
- Rate profile: report-write. Data classification: S input/R output.
- Pagination: none. Idempotency: required I.
- Audit: `staff_report.exception_submitted`, including actor, permission, and purpose. No coordinate in the audit payload.

### POST /api/v1/staff/reports/:id/verifications

- Authentication / authorization: S report.verify; assigned case.
- Request / response: `OfficialVerification` → `200 StaffReport`.
- Validation: expected_revision; authorised person; assessed_danger_code required. Notes private. This is the only accepted path from provisional to verified. Automated checks cannot call it.
- Errors beyond common set: 409 REVISION_CONFLICT; 404 NOT_FOUND.
- Rate profile: staff-write. Data classification: R.
- Pagination: none. Idempotency: required I.
- Audit: report.verified plus immutable history.

### POST /api/v1/staff/reports/:id/publication

- Authentication / authorization: S alert.publish_manual; assigned case.
- Request / response: `PublicationRequest` → `200 PublicAlert or PublicationReceipt`.
- Validation: recheck F01 and suppression. Media security applies only when media was supplied. Cannot supply a coordinate or a validity duration. F02 does not approve a TTL. Manual publication still cannot label the warning as authority-verified.
- Errors beyond common set: 409 INVALID_STATE; 422 PUBLICATION_DENIED.
- Rate profile: staff-write. Data classification: R input/P-safe output.
- Pagination: none. Idempotency: required I.
- Audit: alert.publication_decided.

### POST /api/v1/staff/locations

- Authentication / authorization: S report.read_sensitive_location or report.read_media_evidence; assigned case; fresh session.
- Request / response: `LocationReadRequest` → `200 RestrictedLocation or RestrictedEvidence`.
- Validation: one report/evidence object; purpose/reason; no bulk coordinate query; commit audit before response.
- Errors beyond common set: 404 NOT_FOUND; 503 AUDIT_UNAVAILABLE.
- Rate profile: sensitive-read. Data classification: S; no-store; never WS/offline.
- Pagination: none. Idempotency: no replay cache; every delivery audited.
- Audit: location.read or media_evidence.read with reason/outcome.

### GET /api/v1/staff/moderation

- Authentication / authorization: S moderation.review; queue scope.
- Request / response: `ModerationQuery` → `200 Page<ModerationCase>`.
- Validation: authorized target kinds/status; evidence exact location absent.
- Errors beyond common set: 403 FORBIDDEN.
- Rate profile: staff-read. Data classification: R.
- Pagination: keyset(created_at,id). Idempotency: safe read.
- Audit: moderation.queue_read.

### PATCH /api/v1/staff/moderation/:id

- Authentication / authorization: S moderation.review; assigned case.
- Request / response: `ModerationDecision` → `200 ModerationCase`.
- Validation: expected_revision/decision; resolution reason; cannot override GPS permission.
- Comments: approve pending content, hide, remove or restore with explicit moderator permission. Recheck content and public parent eligibility before release. Restoration returns eligible content to `published`, never a `restored` state.
- Errors beyond common set: 409 REVISION_CONFLICT; 404 NOT_FOUND.
- Rate profile: staff-write. Data classification: R.
- Pagination: none. Idempotency: required I.
- Audit: moderation.resolved; record actor, timestamp and reason for each action.

### POST /api/v1/staff/corridors

- Authentication / authorization: S corridor.manage; approved jurisdiction.
- Request / response: `CorridorDraft` → `201 CorridorDraftReceipt`.
- Validation: V-corridor; trusted geometry source; creates draft only.
- Errors beyond common set: 422 INVALID_GEOMETRY; 409 VERSION_CONFLICT.
- Rate profile: staff-write. Data classification: R input; no automatic public geometry.
- Pagination: none. Idempotency: required I.
- Audit: corridor.draft_created.

### POST /api/v1/staff/corridors/:id/publication

- Authentication / authorization: S corridor.manage; independent qualified reviewer.
- Request / response: `PolicyApproval` → `200 CorridorAdvisory`.
- Validation: review version, effective calendar, safe public_area; no self-approval unless explicitly approved policy.
- Errors beyond common set: 409 VERSION_CONFLICT; 422 POLICY_NOT_APPROVED.
- Rate profile: staff-write. Data classification: R→P-safe.
- Pagination: none. Idempotency: required I.
- Audit: corridor.policy_published.

### GET /api/v1/staff/dispatch

- Authentication / authorization: S emergency.dispatch; assignment/jurisdiction.
- Request / response: `DispatchQuery` → `200 Page<DispatchRecord>`.
- Validation: state and time filters; no exact locations.
- Errors beyond common set: 403 FORBIDDEN.
- Rate profile: staff-read. Data classification: R.
- Pagination: keyset(created_at,id). Idempotency: safe read.
- Audit: dispatch.queue_read.

### POST /api/v1/staff/dispatch

- Authentication / authorization: S emergency.dispatch; authorized request.
- Request / response: `DispatchCreate` → `201 DispatchRecord`.
- Validation: request exists; assignment eligible; starts proposed, not confirmed.
- Errors beyond common set: 404 NOT_FOUND; 409 INVALID_STATE.
- Rate profile: staff-write. Data classification: R.
- Pagination: none. Idempotency: required I.
- Audit: dispatch.proposed.

### PATCH /api/v1/staff/dispatch/:id

- Authentication / authorization: S emergency.dispatch; assigned/authorized confirmer.
- Request / response: `DispatchTransition` → `200 DispatchRecord`.
- Validation: expected_revision + allowed transition; confirmed needs manual attribution/evidence or separately authenticated provider proof.
- Errors beyond common set: 409 INVALID_STATE; 404 NOT_FOUND.
- Rate profile: staff-write. Data classification: R.
- Pagination: none. Idempotency: required I.
- Audit: dispatch.state_changed; actor/evidence provenance.

### GET /api/v1/staff/audit

- Authentication / authorization: S audit.read; authorized scope and reason.
- Request / response: `AuditQuery` → `200 Page<AuditEntry>`.
- Validation: bounded time window <=31days, explicit filters; no raw payload dump.
- Errors beyond common set: 403 FORBIDDEN.
- Rate profile: audit-read. Data classification: R.
- Pagination: keyset(occurred_at,id). Idempotency: safe read; audit every query.
- Audit: audit.read, excluding recursive self-trigger loop.

### POST /api/v1/auth/register

- Authentication / authorization: A; auth-only backend pool.
- Request / response: `RegisterRequest` → `202 Accepted`.
- Validation: password policy; uniform response for duplicate email/username; no session before successful approved verification flow.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: registration. Data classification: credential S; generic output.
- Pagination: none. Idempotency: no secret response cache; duplicate account still202.
- Audit: registration.requested without plaintext email/password.

### POST /api/v1/auth/login

- Authentication / authorization: A; auth-only backend pool.
- Request / response: `LoginRequest` → `200 Session`.
- Validation: dummy verification/parity; credential_version check.
- Errors beyond common set: 401 INVALID_CREDENTIALS.
- Rate profile: login-failure + login-burst. Data classification: credential S/O tokens.
- Pagination: none. Idempotency: no automatic replay.
- Audit: login.succeeded/failed; HMAC account key.

### POST /api/v1/auth/refresh

- Authentication / authorization: refresh bearer; auth-only backend pool.
- Request / response: `RefreshRequest` → `200 Session`.
- Validation: atomic strict rotation; expired/reused/revoked same generic response.
- Errors beyond common set: 401 INVALID_SESSION.
- Rate profile: refresh. Data classification: credential S/O tokens.
- Pagination: none. Idempotency: explicit non-retryable after uncertainty; ADR003.
- Audit: session.rotated or reuse_detected with revocation committed.

### POST /api/v1/auth/logout

- Authentication / authorization: U; own session.
- Request / response: `NoBody` → `204 NoContent`.
- Validation: revoke current family/access tokens.
- Errors beyond common set: 401 INVALID_SESSION.
- Rate profile: auth-write. Data classification: O.
- Pagination: none. Idempotency: repeat safe.
- Audit: session.revoked.

### POST /api/v1/auth/password-reset

- Authentication / authorization: A; auth-only pool.
- Request / response: `AccountRequest` → `202 Accepted`.
- Validation: uniform whether account exists; async delivery.
- Errors beyond common set: 400 INVALID_REQUEST.
- Rate profile: password-reset. Data classification: S input/generic output.
- Pagination: none. Idempotency: recipient delivery dedup; never returns token.
- Audit: reset.requested with keyed identifier.

### POST /api/v1/auth/password-reset/complete

- Authentication / authorization: one-use reset token.
- Request / response: `ResetComplete` → `204 NoContent`.
- Validation: token purpose/expiry/version; password policy; revoke sessions atomically.
- Errors beyond common set: 400 INVALID_TOKEN.
- Rate profile: otp. Data classification: S.
- Pagination: none. Idempotency: token single-use, retry gives generic invalid.
- Audit: password.changed.

### POST /api/v1/auth/email-verification/complete

- Authentication / authorization: one-use verification token.
- Request / response: `TokenRequest` → `204 NoContent`.
- Validation: purpose/expiry; actual verification time only.
- Errors beyond common set: 400 INVALID_TOKEN.
- Rate profile: otp. Data classification: S.
- Pagination: none. Idempotency: single-use.
- Audit: email.verified.

### POST /api/v1/realtime/tickets

- Authentication / authorization: U or V; current session.
- Request / response: `NoBody` → `201 UpgradeTicket`.
- Validation: single-use,30s proposed TTL; bind origin/session/protocol.
- Errors beyond common set: 401 INVALID_SESSION.
- Rate profile: ws-upgrade. Data classification: S token; no-store.
- Pagination: none. Idempotency: never cache/replay secret.
- Audit: realtime.ticket_issued without token.

## Compatibility and implementation gate

API v2 gets separate controllers and DTO validators; shared services expose domain values, not Express requests or v1 types. A breaking field/meaning change requires a new API/event contract. Consumer-tested additive optional fields may remain v1. No retired endpoint is removed without an agreed migration guide, support window and deprecation/sunset announcement. F13 must approve actual support periods; none is invented here.

The earlier `/confirmations`, `/safety-instructions` and report-location shapes remain archived proposals, not deployed compatibility obligations. Do not add aliases that bypass the new authorization checks. Endpoint permission tables are implementation specifications; tests must prove exact-field absence, role denial, state transitions and concurrency before release.
