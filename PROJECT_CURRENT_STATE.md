# Project Current State — Conference Management System

Last verified handoff: 2026-12-11 (Africa/Cairo)
Repository: `ramyawny37/conference-management-system-v1`

## Current state — 2026-12-11 (supersedes the 3.6.2 sections below, which are kept as history)
- Production application version is **3.6.4** (promoted 2026-12-10). `main` and `develop` are identical (`f5130043`); keep them identical.
- Version rule: the version number is raised only when the owner says so. Ordinary transfers to `main` keep the number; non-promotion readiness requires version, cache and shell revisions unchanged.
- 3.6.4 promotion: 18 incremental migrations applied to Production in order, Edge Functions `platform-device-operation` (v32) and `platform-notifications` (v20) deployed with hashes identical to Development; Production data was counted before and after and only intended rows changed.
- After 3.6.4, one more Production migration was applied without a version bump: `20261211000000_conference_house_unassign_releases_empty_rooms.sql`. Cancelling a house for a conference now releases that house's empty room assignments in the same transaction and is refused only when guests are housed (`HOUSE_ASSIGNMENT_HAS_OCCUPANCIES`). It is recorded as the 19th entry of `controlled-production-incremental-3.6.4.json`; the structural-parity function digest is pinned to `1209b0cd1ee19db08af960c866d8afc4 on Development` (374 functions, 1396 columns; Development after the bed-kind migration pins 1398 columns).
- Front-end changes now on `main`: mobile accommodation hero keeps the blue card and original ring colours; room air conditioning dialog picks days from a list (no keyboard); the house/room picker folds floors, selects a whole floor and scrolls inside its own list; the installed PWA reopens on the last page (`js/application-routing.js`, standalone mode only); accommodation floors are collapsible sections with their rooms inside and show occupied/total beds.
- Second Production migration without a version bump (applied 2026-12-11, then transferred): `20261211130000_room_bed_kind_counts.sql` adds `upper_bed_count` and `floor_bed_count` (0..50, default 0, informational only: they never change capacity or occupancy) to `conference_accommodation_rooms` and patches `list_conference_houses`, `get_conference_accommodation` and `mutate_conference_house_directory`. Production counts before and after were identical (house assignments 2, room assignments 17, occupancies 48, houses 2, rooms 42, conferences 2, room fingerprint unchanged); columns went 544 to 546 and all three functions carry the new fields with no anon/authenticated/PUBLIC execute. CI structural-parity pins are columns 1398 / functions 374.
- Front-end changes added after that and now on `main`: bed-kind marks on the room card (icon plus number, only when set); houses page dashboard per selected house with room-type filters and foldable floors; the accommodation tab refreshes in place after every operation (no loading screen, scroll and focus kept), watches other users and the house directory while open, loads accommodation/AC/finance in parallel and reuses the snapshot a mutation just applied; room leases are released in the background and the next operation on that room waits for the release; a guardian chosen in a room bed counts for a companion child before the family draft is saved; the room person filter is grouped into foldable sections with search; the room note card has one grid layout (extra beds row, closure switch with its "from day" field, saved only when the room is closed).
- Known gap: the visual result of these changes was not checked on a phone by the assistant. Old CSS layers remain in `style.css` (about 340 KB; three guarded `room-command-center` rules); they are to be removed screen by screen when each remaining screen moves to the shared design tokens.
- Test baseline: 159 failures that need PostgreSQL or the CI environment; no new failures are accepted. Asset revision is `accommodation-approved-design-v63`; `js/platform-integration.js` revision is `live-sync-v2`.
- Transfer rules: no Production database backup is required, but every transfer must verify before and after that existing data is preserved. `main` and Production are changed only after the owner says to transfer. Preview is published last, from the exact `develop` SHA.
- Postponed by the owner: link AC periods to accounts/report calculations; hide edit buttons in accounts/cards/restaurant/AC when read-only; review who holds `stock.adjust`/approve on Development; person editing from the accommodation page; performance (minify/lazy-load); migrating to .NET 10 + Angular.
- Not verified by the assistant: visual result on a phone for the latest front-end changes; owner acceptance pending.

### Staff family management in Reservations — Development only (2026-12-11, owner tested in Preview)
- **Not on `main` and not on Production.** Development migrations: `20261211150000` (request `source` column, `public`/`staff`), `150100`, `160000`, `160100`, `170000`, `170100`, `170200`, `180000` (all listed in the controlled manifest, now 28 incremental entries; structural pins 1399 columns / 378 functions). Edge Function `platform-device-operation` on Development is v81 with the new operations in its `reservations` allowlist.
- A family is still a registration request with members. Staff-created families use `source='staff'` and are hidden from the public inbox and notifications. Operations: `create_staff_family_registration` (new family from "حجز عائلي", two-phase central identity resolution, nothing written until resolved), `add_staff_family_member` (adds an adult, a paid child or a dependent child to a guardian's booking; a guardian with only an individual booking gets a staff family wrapper built around the existing booking, which is never changed), `update_staff_family_dependent` and `remove_staff_family_dependent` (dependent children have no booking of their own; removal is refused while the child is placed in accommodation). Members with a booking are edited and removed through their own booking.
- Staff adding a member never assigns a room or house; the place is chosen afterwards in accommodation.
- Approval of every staff family reuses `decide_public_registration_family_request` (central matching, booking creation, capacity, Conference projection).
- Fixed on the way: `correct_approved_public_registration_member_role` called `uuid_generate_v5` unqualified under an empty `search_path` (error 42883 when converting a dependent to a booked member); dependents now expose phone and notes in `booking_family_context`; the details page reloads after family changes.
- **Sync direction:** Reservations writes to Conference (participation, guardian and family root). Conference-side `set_conference_participation_guardian` does **not** write back to Reservations. Whether to build the reverse sync is an open decision and is not built.
- Not exercised end to end by the assistant: the staff operations need a real device session, so CI only checks structure and applies the migrations on PostgreSQL 17; the owner tested creating a family, adding members, editing, converting and removing in the Preview.
- Separate, later track (not started): over-capacity / waiting list per house ("قايمه فوق العدد") for Reservations → Accommodation. Current rules stay: capacity counts active bookings, dependent children are not counted, price follows the booking type.
- Still postponed: person editing from the accommodation page as a popup (choose update central or conference).

## Canonical source-control state
- Controlled Production promotion completed successfully for release **3.6.2**.
- 3.6.2 Production release baseline: `d9cf1f61ee0b0c50b2903a07612e6f73b87ec642` (historical promotion SHA; not the current `develop` HEAD).
- Release 3.6.2 was required because Production `main` already carried version 3.6.1 at `9c3006f4dc0e5f814fd94b175d83a6f11fc439ea`; reusing 3.6.1 would have violated the promotion/version guard.
- Supabase Development: `gppwltrifgfxrkzvvxoe`. Supabase Production: `mpezfbvcdfxpgflehuot`.
- Development Preview run `47444680279`: **SUCCESS**, exact Platform source `d9cf1f61...`, including fail-closed artifact guard.
- Production GitHub Pages run `47444876610`: **SUCCESS**, exact Platform source `d9cf1f61...`.
- Production database structural parity and access parity both passed after the controlled migration delta.
- Production `platform-device-operation` is ACTIVE version 28 with deployed source hash `57a1a48121e0a4fa9bcc085b5962038e8a8d5c8f1e9ab75a902523492c7ccb43`.
- Production `platform-notifications` remained verify-only because its source already matched Development; it is ACTIVE version 17 with hash `0654d2fb5232181326ff64c4fb5b8d2e32cac44957ca06e55695c6ca3f6fd702`.

## 3.6.2 release closure
- Production received exactly five new migrations: customer communication rendering, accommodation communication preparation, late-link dependent scope rekey, current-workspace communication dedupe, and the canonical accommodation prepare definition.
- Previously applied WhatsApp/retry migrations were treated as established Production history and were not replayed.
- `20261204225500_canonical_platform_owner_helper_reconciliation.sql` was not applied merely to align history because Development and Production already had the same canonical helper definition and ACL.
- SMS remains deferred by product decision. WhatsApp remains the first external messaging channel.
- Canonical rules remain: one communication path, bounded failed-only retry, reviewed manual retry for failed deliveries, no resend of successful deliveries, live status projection, and accommodation communication prepared from the current source fingerprint.

## Unified Messaging / accommodation communication
- Canonical communication intents, review, delivery attempts/retry history, current-workspace projection, and accommodation communication preparation are part of the current Development foundation.
- `20261204223000_communication_current_workspace_dedupe.sql` defines the latest logical-intent projection and accommodation idempotency behavior.
- `20261204224500_communication_accommodation_prepare_canonical_definition.sql` replaces baseline-dependent accommodation patching with a full canonical definition.
- `20261204225500_canonical_platform_owner_helper_reconciliation.sql` contains the canonical owner-helper reconciliation. During the parity investigation, the Development helper definition was verified to match the intended canonical definition.
- Product rules remain: successful deliveries must not be resent; failed deliveries may follow bounded automatic retry and reviewed manual retry; status should update without manual refresh; accommodation communication may be prepared individually or in bulk without creating duplicate current intents for an unchanged source fingerprint.

## Structural-parity incident and root fix — 2026-12-04/05
- Zero-data Production Preparation initially failed only in `development-schema-export` while `zero-data-guards` and `disposable-catalog-replay` passed.
- Failure had 347 functions on both sides but an obsolete expected aggregate fingerprint `a2bd93f71d73b8500530bf88622561e0` versus the verified current fingerprint `91eaf70cae5918944001b52ab730e016`.
- Per-function semantic comparison isolated exactly two intentional Development differences from the older canonical bootstrap: `platform_private.list_communication_intents(uuid,uuid,text)` and `platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)`. Both correspond to reviewed current-workspace/accommodation migrations above.
- Commit `45aae4debb3ecc867e9f9e88e0fafd96e0fc42c0` aligned the structural parity baseline to the reviewed definitions.
- The next CI run correctly caught a stale regression assertion still pinning the obsolete fingerprint. Commit `5249d901be1f867c8ba20b0c3bf7cc6eefebf9ce` updated that existing guard test to the same reviewed fingerprint; the guard itself was not removed or weakened.

## Verified CI evidence
- SHA `5249d901be1f867c8ba20b0c3bf7cc6eefebf9ce` — Reservations Integration run `47440617420`: **SUCCESS**.
- Same SHA — Zero-data Production Preparation run `47440617410`: **SUCCESS**.
- Run `47440617410` jobs: `zero-data-guards` **SUCCESS**; `disposable-catalog-replay` **SUCCESS**; `development-schema-export` including extracted-schema rehearsal on disposable PostgreSQL 17 **SUCCESS**.
- The successful run generated current `develop` HEAD `806e0611...` as the proven canonical clean-bootstrap evidence commit.

## Current release boundary / next actions
1. Release 3.6.2 controlled promotion is closed technically: exact-source CI, Development Preview, Production migrations, Edge delta, structural/access parity, and Production Pages all passed.
2. Continue normal product acceptance on Production using the existing canonical flows; do not introduce a parallel messaging/accommodation path.
3. Future changes return to `develop` first and require a new version/cache revision before the next controlled promotion.

## Product and architecture rules
- Arabic SPA; one canonical implementation only.
- Each event is standalone in people, bookings, accounts, payments/refunds, accommodation, transport, dashboards, reports, and communication scope.
- Apology remains visible for history but excluded from active operational counts/accommodation; deletion removes event operations while preserving central identity and required financial history.
- Participant list must not auto-open the first preview; row click opens preview and preview has a close action. New participant numbering uses the last available sequence position.
- Public registration approval moves the accepted booking into normal participant/reservation operations; request tracking uses “تم الحجز” for the booked state.
- Completion requires root-cause correction, regression coverage, successful CI for the exact source, matching Development Preview, Development database/release verification, and controlled Production promotion. Deployment success alone is not operational acceptance.


## Current Development follow-up — 2026-12-05 (after 3.6.2 closure)
- Platform `develop`: `db11b5f1ae2eac2a514dfee9f381e749c0cb988c` (`chore(reservations): integrate verified exact-SHA artifact`). Platform `main`: `0852a88018a99b53c01ffa94ee8face805114dbb`; comparison confirms `develop` is 6 commits ahead and 0 behind. No Platform `main` update was made in this round.
- Reservations source `develop`: `e9bb84d56bda03de9f0515daf0626b1792bbd69c`. Reservations CI run `47463400298` **SUCCESS** (TypeScript, Lint, all unit/contract tests, module build, canonical runtime contract, artifact publish). Reservations develop validation run `47463400300` **SUCCESS**.
- Reservations CI artifact `15908641624` was integrated only through the existing fail-closed Platform preflight and canonical integrator. Preflight run `47463662834` **SUCCESS**; integration commit `db11b5f1ae2eac2a514dfee9f381e749c0cb988c` changed exactly the generated Reservations JS/CSS/contract, `index.html`, `service-worker.js`, and artifact policy.
- Platform artifact policy now records runtime revision `source-e9bb84d56bda` and exact JS/CSS/contract SHA-256 values; `approvedIntegrations` is empty after integration. The rejected historical artifact remains explicitly rejected.
- Exact Platform integration validation run `47463678249` **SUCCESS**. All workflow steps passed, including 738 tests, WhatsApp retry/concurrency, accommodation lifecycle, public registration, identity, permissions, promotion readiness, and Development Preview contract validation.
- Development Preview deployment-controller commit `52bac934058fdce1d4db37282f67b864a0f781eb` changed only the exact-SHA trigger comment in the Preview repository. Deployment run `47463933859` **SUCCESS** (build and deploy). It reports Platform source `db11b5f1ae2eac2a514dfee9f381e749c0cb988c`.
- Published Pages artifact `15907747992` was downloaded and inspected: `development-preview-sources.json` records the exact Platform SHA above; embedded Reservations JS SHA-256 is `5863e414491229d766497c00d397e69d79db455964970e5a21c1ff7f06ff2f6e` and CSS SHA-256 is `1ac195606ba67e8bf382bffe901c31ee11a892d35fb2e7ea3706fdcef60c2ebc`. Both hashes match the approved artifact policy and downloaded published assets.
- No Supabase migration, Edge Function deployment, Production data write, Platform `main` promotion, or Production Pages deployment occurred in this round. Production remains at the prior 3.6.2 release.
- Manual visual acceptance in a user browser/device remains **PENDING**; CI and Pages deployment success do not substitute for that acceptance.


## Current Development follow-up — 2026-12-05 — Communications UX preview
- Reservations UI source fixes and tests were published as source commit `6c85ce528fc4601588e52141715cc605b0192e00`; Reservations CI and develop validation passed before artifact integration.
- The first Platform artifact-policy preflight rejected extra approval metadata; policy approval was reduced to the exact supported `{artifactId, sourceCommit}` contract. Platform integration commit: `edc4b6a0410f9929d5719802145d44e1a90d6664`.
- Platform validation run `47467255710`: **SUCCESS**; every listed job step passed, including lifecycle, source boundary/cache, Platform regressions, WhatsApp retry/concurrency, promotion readiness, accommodation, permissions, identity, public registration, and Development Preview validation.
- Development Preview controller commit `54c7804f1a8f9382705b52c4a5781d48a81b7d05` updates only its exact-SHA trigger comment to the validated Platform develop SHA. This is the Preview controller repository, not Platform `main`.
- Development Preview run `47467481510`: **SUCCESS** for build and deploy. All build steps passed, including exact-SHA validation, `npm run check`, `npm run check:development-preview`, canonical conference opening tests, isolated artifact preparation, Development Supabase config guard, and fail-closed artifact guard. Deploy step passed.
- Published Pages artifact `15909829908` was downloaded and inspected. `development-preview-sources.json` reports Platform `develop` SHA `edc4b6a0410f9929d5719802145d44e1a90d6664`; embedded Reservations JS SHA-256 `fe289f0f6b77002455cec1e68f4467f3e62439d868d0ebb7147d4c43589689ba` and CSS SHA-256 `f05256feb91fea58dbff3d0e2c51001dda86ac2e9b511a9f6e90074bfc7f97e9`. Both hashes match the approved artifact and extracted published files.
- Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/ . Automated deployment is verified; manual visual acceptance by the user on browser/mobile remains pending.
- Platform `main`, Production Pages, Production Supabase, migrations, Edge Functions, and Production data were not changed.


## 2026-12-05 — Inline accommodation-message review UI preview checkpoint
- Reservations UI source fix commit: `fedf17fd02f28f4d783fdaecaceecbedfab48ccc`. It fixes the split-pane JSX conditional rendering for the accommodation review workspace. The UI intent remains: message queue on the left, message preview on the right, and per-message approve/send actions visible inline without opening details.
- Reservations CI and develop validation passed for the corrected source; the exact-SHA Reservations artifact was integrated into Platform develop.
- Platform develop HEAD verified: `60f6b1c6ccf18876b249e12559453e5e632fffb6`. Platform main HEAD verified: `0852a88018a99b53c01ffa94ee8face805114dbb`; no Platform main update was made.
- Development Preview workflow run `47469299951`: SUCCESS. Exact source SHA reported in deploy log: Platform develop `60f6b1c6ccf18876b249e12559453e5e632fffb6`. Build validation, preview contracts, canonical opening tests, Development Supabase config guard, fail-closed artifact guard, Pages artifact upload, and deploy all passed.
- Published Pages artifact `15911355157` (`github-pages`, 5,048,411 bytes) exists and is not expired. Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/ .
- User visual acceptance is still pending. Do not treat layout as approved until the user confirms the actual preview on their device. No Production Pages deployment, Production Supabase change, migration, Edge Function deployment, or data change was made.


## 2026-12-05 — Conference module navigation and viewport regression closure
- Verified current source baseline before documentation-only updates: Platform `develop` `44a668da12140549b6cead9d5272ea0abfd62a5a`; Platform `main` `f9ae583bbf7e693d1eb19d6f565ef2d970a8eb9d`. `develop` is 16 commits ahead and 0 behind; Production `main` was not changed.
- Reservations source `develop` remains `e89dafd6e962e756a930fba860e40e5ecdd65b91`; its exact-SHA CI/develop validation and artifact integration were already successful. Platform artifact policy retains the matching runtime hashes and has no pending approved integration.
- Root cause of the Conference return-scroll defect: a module switch could return to the same numeric tab, so the tab-level reset correctly preserved same-tab reading position but did not reset the shared document viewport on module entry. In addition, `openConferenceWorkspace()` focused its workspace without `preventScroll`, allowing the browser to scroll the page after the initial reset.
- Canonical fix: `js/platform-integration.js` resets the shared document scroll only when activating a different module; `script.js` focuses the Conference workspace with `preventScroll:true`. Existing tab-level behavior remains unchanged: real tab changes reset; same-tab rerenders preserve reading position.
- Regression coverage: returning from Reservations to `/conference/app/accommodation` with the same tab resets scroll; opening the Conference workspace moves focus without moving the viewport. Existing navigation, permissions, and workspace ownership tests remain enabled.
- PWA freshness: bumped the exact runtime asset revisions in `index.html` and `service-worker.js` to `room-bed-kind-counts-v1` and `conference-workspace-viewport-v1`; aligned the existing asset-contract tests. Application version remains **3.6.2**; no release-version upgrade was made.
- Branch ancestry: merged ancestry-only PR #54 (`main` into `develop`) with zero changed files, creating sync commit `fbcadac00328cfa2de87fa887a998ff1c86d8da3`. This changed only `develop` history; `main` remained untouched. Promotion-readiness subsequently passed.
- Final Platform validation run `47543506279`: **SUCCESS**. All jobs/steps passed, including 740 Platform regression tests, Reservations lifecycle, exact artifact/cache boundary, WhatsApp retry/concurrency, accommodation lifecycle, public registration, identity/permissions, promotion readiness, and Development Preview validation (129 platform test files).
- Conference canonical people flow run `47543307848`: **SUCCESS**. The focused Conference focus/viewport test passed in the full Platform regression suite.
- Development Preview run `47543714118`: **SUCCESS** for build and deploy. Deploy log reports exact Platform `develop` SHA `8c2dce8363c40ddb16d8bd470c5039c8232e749a`; published Pages artifact `15942073068` is present and unexpired. Artifact manifest and embedded assets were inspected and match the source SHA and new runtime asset revisions. Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/ . Manual browser/mobile visual acceptance remains pending.
- No Supabase migrations, Edge Function deployments, Production database changes, Production Pages deployment, or Platform `main` changes occurred.


## 2026-12-05 — Deleted-booking re-projection root fix (3.6.2)
- Root cause confirmed against live Supabase Development and Production: `reservations_private.link_standalone_event_to_conference(uuid,jsonb)` iterated every booking for the linked event and called `link_booking_to_canonical_participation` without filtering `lifecycle_status`. Deleted booking identities could therefore be re-created as active Conference participations during a later standalone-event link.
- Canonical correction: migration `20261205190000_reservations_link_excludes_deleted_bookings.sql` updates the existing function in place. The existing projection loop now selects only `lifecycle_status in ('active','apologized')`; deleted bookings are excluded. Apologized rows retain their existing display lifecycle. No parallel function/path was added.
- Migration preconditions and postconditions fail closed on unexpected function drift. Deterministic `uuid_generate_v5(v_operation_id,v_booking_id::text)`, `link_booking_to_canonical_participation`, scope relink guard, and all scope re-key logic remain intact. The migration does not delete or rewrite Person, booking, payment, or historical rows.
- Regression coverage: `tests/platform-reservations-link-excludes-deleted-bookings.test.js`; controlled 3.6.2 package and generator updated with a sixth ordered incremental entry. No application version bump.
- Development Supabase `gppwltrifgfxrkzvvxoe`: migration applied successfully; read-back confirms the deleted-booking filter and stable operation identity.
- Platform PR #57 merged to Production `main` as `870e3711058cb5106dbe25ee5eddcf740d0dd0e5`. PR #58 synchronized main ancestry back into develop as `1df6b1dc4a8fc76741870be69bba145377297f60`, zero source-file changes.
- CI: Reservations integration push run `47546877384` **SUCCESS**; PR validation run `47546882898` **SUCCESS**. Both passed Platform regression, Reservations lifecycle, manifest generator, Promotion readiness, Conference ownership/accommodation, identity, public-registration, and Development Preview validation steps.
- Development Preview run `47547019227`: **SUCCESS** build and deploy. Exact Platform source SHA `32266df21b23d2e23c3f2c73d8c7c5ba60cc9edb`; Pages artifact `15943627681` downloaded and inspected. Its provenance manifest records that SHA, and `index.html` / `service-worker.js` retain the expected current runtime revisions.
- Production Supabase `mpezfbvcdfxpgflehuot`: migration applied as recorded version `20261205172008`; read-back confirms the same function fingerprint as Development and all four guards (deleted filter, stable operation identity, canonical helper, scope relink guard).
- Production verification for Conference `ed3c7717-1f1d-41e8-93c7-3e2d744f0f61`: the three deleted test people remain absent; active bookings `RES-2026-0005` (يوثام صبحي) and `RES-2026-0006` (رامي عوني) retain their participations. Rami's older deleted booking `RES-2026-0001` shares the same person identity as active booking `0006`; retaining his Conference participation is correct and does not represent deleted-booking re-projection.
- No Edge Function deployment, unrelated migration, new data cleanup, or application version change was performed. Release remains **3.6.2**.


## 2026-12-05 — Guardian/child projection on late Conference linking (develop only, 3.6.2)
- Root cause: public family approval persists event-scoped `reservations.event_guardian_children`; when the event is standalone, no Conference Participation can be linked. The late-link function previously re-keyed that relationship but only projected bookings, so `child_dependent` (no booking by contract) remained absent from Conference participation and accommodation candidate data.
- Added `20261205200000_reservations_late_link_guardian_children.sql` to the canonical `reservations_private.link_standalone_event_to_conference(uuid,jsonb)` function. After existing booking projection, it reads explicit event-scoped guardian-child relations, requires the exact active guardian Participation, creates a canonical Participation for a dependent child without creating a booking/payment, and links paid-child Participation through the audited `set_conference_participation_guardian` operation. Paid children are considered only when their linked booking is active/apologized; deleted paid-child bookings remain excluded.
- The projection uses stable UUIDv5 operation IDs per relation for idempotency. Conflicting or missing guardian/child states fail closed, rolling back the whole event link and scope re-key. No name matching, global Person guardian column, direct payment/bookings writer, or parallel link path was added.
- Regression test: `tests/reservations-late-link-guardian-child.test.js`. Controlled incremental Production manifest and generator include this migration as entry 7 in release 3.6.2. Application version unchanged.
- Supabase Development `gppwltrifgfxrkzvvxoe`: migration applied successfully and live function read-back confirms the new family projection block. Initial application attempt was rejected by an overbroad precondition (the existing function legitimately references `event_guardian_children` for scope re-key); the precondition was corrected to detect an existing family projection block, then the migration applied successfully. No failed/partial database migration was recorded.
- Development has no matching live family rows for the previously reported Production event, so no real-child UI validation has been claimed. Full CI and exact-SHA Development Preview validation remain required before Production promotion.
- Production/main untouched. No Production database or messaging provider changes. Gupshup approved templates remain separate from Meta Cloud API activation.


- Follow-up for already-linked conferences: added `20261205203000_reconcile_existing_linked_guardian_children.sql`. It preflights guardian participation, missing paid-child participation, and conflicting guardian links; then creates only missing dependent-child Conference Participations and links existing paid-child Participations. It does not create bookings/payments/Persons and excludes deleted paid-child bookings. Applied successfully to Development; no matching linked family rows existed there, so backfill changed no Development customer rows. This migration is required to repair conferences linked before the forward projection fix when promoted to Production.
- Added `tests/reservations-existing-guardian-child-backfill.test.js`; controlled 3.6.2 package now has eight ordered entries, including both forward projection and existing-linked data repair.


## 2026-12-07 — Stable Production checkpoint — public-registration unread inbox closure
- User browser acceptance confirmed after Production deployment: the requested registration inbox changes are visible and functioning on the actual Production UI.
- Stable Platform baseline: `develop` = `main` = `e6d80570eb6e6c947dbff37efbf90f8515384106`. No release-version bump was made.
- Canonical unread-list repair: `20261207103000_fix_public_registration_unread_list_grouping.sql` bounds request rows before JSON aggregation and preserves the exact `reservations.public_registration.submitted` notification identity and actor authorization guard. This closed SQLSTATE `42803` without weakening permissions or list bounds.
- Canonical decision/read invariant: `20261207121500_public_registration_decision_consumes_unread.sql`. A successful state transition to `approved`, `rejected`, or `waitlisted` consumes the original submitted notification for the deciding user in the same database transaction. Opening a request continues to use the existing `platform-resource-opened` / `mark_my_notification_resource_read` path.
- Historical reconciliation is deliberately bounded to decided requests where the notification recipient equals `decided_by`; it does not mark untouched submitted requests as read.
- Development and Production read-back confirmed trigger `trg_public_registration_submission_read_after_decision` is present and helper function MD5 is `c80e135c0592eeaff16ee47b9bffa06e` in both environments.
- Production postcondition: `decided_unread_remaining = 0`. For the verified event/user at closure, every remaining unread registration request was still in `submitted` state; no `approved`, `rejected`, or `waitlisted` request remained in unread.
- Structural parity was updated to the replay-proven canonical value: functions count `354`, functions digest `5d1fe2407b0ce7d91b5556ed1f18ef48`. Guards remain fail-closed.
- Zero-data preparation passed after the fingerprint update: `zero-data-guards`, `disposable-catalog-replay`, and `development-schema-export` all SUCCESS. Generated canonical bootstrap commit is the stable baseline above.
- Development Preview run `47785551694`: SUCCESS build/deploy, explicitly deploying Platform `e6d80570eb6e6c947dbff37efbf90f8515384106`; Pages artifact `16044775518`.
- Production Pages run `47785819367`: SUCCESS after fast-forward promotion to the same SHA. Production Supabase migration and post-deploy read-back succeeded.
- This checkpoint is the approved stable rollback/reference point for subsequent work. Future work starts from this exact baseline and must preserve the unread/decision invariant unless intentionally superseded by a separately validated canonical change.
