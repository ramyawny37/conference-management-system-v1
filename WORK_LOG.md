# Work Log

## 2026-12-12 — Intake limit and over-limit class transferred to main and Production
- Owner tested the Preview (limit, class on manual booking and request approval, move between classes, filters, reports, accommodation pickers) and said to transfer everything and match the branches.
- Also fixed on the way, from the root: module-level grants (`module.operate`, `module.read`) were honoured by the server checks but ignored by two helpers (`effective_capabilities` for the screens, `has_event_permission` for the new-booking event list). A CI guard (`MODULE_LEVEL_AUTHORIZATION_BYPASS`) now fails any new function that reads `platform.permission_grants` without `module_level_authorizes`, except the listed administrative functions.
- UI: intake class mark and filter in all four accommodation person pickers; the participants KPI cards and the main dashboard follow the class filter.
- Production: 5 migrations in order, Edge Function v34, data fingerprints identical before and after, structural digests equal Development, `main` = `develop`. Version stays 3.6.4.
- Later track (not started): per-house capacity and over-limit placement, person editing from the accommodation page, reverse guardian sync, Reservations review items, .NET 10 + Angular.

## 2026-12-11 — Intake limit and over-limit booking class (built on Development)
- Added `events.intake_limit`, `bookings.intake_class`, `public_registration_request_members.intake_class`, three operations and their routes, and the Reservations UI (limit card, approval choice, entry-form choice, badge, filter, move button). Existing bookings stay `primary`; nothing blocks a booking.
- Found while reviewing: event `capacity` is enforced by `create_booking`, and event status `full` blocks bookings, so neither is used for this feature.
- Phase 2: the marker reaches the accommodation page (room occupants and pickers) through two read-only JSON additions, and reports (filter, column, print line).
- Built on the Development database and Preview first; transferred on 2026-12-12 (see above).

## 2026-12-11 — Staff family management in Reservations (transferred to main and Production)

### What was done
- Registered families, added members to a guardian's booking, edited and removed dependent children, and fixed the role-conversion error, all from the Reservations interface. Owner tested each in the Preview and confirmed it works.
- Details are in `PROJECT_CURRENT_STATE.md` ("Staff family management in Reservations").

### Rules kept
- Version stays 3.6.4. Development first, Production only after the owner said to transfer.
- Each batch: push, wait for both workflows on the exact SHA, then publish the Preview. A Preview dispatch is refused when the SHA is not the current `develop` head (a bot commit "record proven canonical clean bootstrap" can land after a push; dispatch again with the new head).
- A change to any function body changes the functions fingerprint in `assert-canonical-structural-parity.sql`; read the real value from the failed zero-data CI log.

### Open decisions and later work
- Reverse guardian sync from Conference to Reservations: undecided, not built.
- Waiting list / over-capacity per house: later track.
- Person editing from the accommodation page via popup: postponed.
- Transferred on the owner's word: 8 migrations on Production, Edge Function v33, `main` = `develop` = `aacc6876`. Real data verified before and after. Follow-up migration `20261211190000` unified the one drifted function on both databases (digest now equal everywhere).

## 2026-12-10 — Permissions model, accommodation room closure, room air conditioning (handoff)

### Working rules (still in force)
- Work on `feature/accommodation-room-card`, push with `git push origin HEAD:develop`. `main` and Production stay untouched until the owner verifies and approves in writing.
- Supabase work on Development project `gppwltrifgfxrkzvvxoe` only. No destructive database action without confirmation.
- Preview deploy is the last step of each batch: dispatch `deploy-preview.yml` in `ramyawny37/conference-management-system-development-preview` with `inputs[platform_sha]=<SHA>`.
- Every change to the Development schema needs a migration file in `supabase/migrations/`, then the structural fingerprint in `tools/production-release/assert-canonical-structural-parity.sql` (and `tests/production-zero-data-export-guards.test.js`) is re-pinned from the CI failure message.
- Cache-busting revisions are pinned in `index.html`, `service-worker.js` and tests; bump them together.
- Tests: 159 failures are the known baseline (needs local PostgreSQL); anything beyond that is new.

### Decisions
- Access levels per module: `module.access` (entry only), `module.read` (read everything), `module.operate` (operate everything except owner-only actions), `module.manage` (platform owner only, never granted from the UI).
- Owner-only: all `*.module.manage`, `conference.members.manage`, `conference.lifecycle.delete`, `conference.lifecycle.archive`, `conference.data.restore`, `warehouse.stock.adjust`, `warehouse.stock.approve`. Booking deletion and payment voiding stay inside full operation.
- Deleting and voiding form their own section ("حذف وإلغاء") in the permissions screen, driven by the action name.
- Hidden, not locked: modules without entry access disappear from the sidebar and home; conference tabs without the matching server capability are hidden.
- Reading the house/floor/room structure is allowed to anyone who can read accommodation. Editing it still needs `conference.houses.manage`.
- Card editing has its own permission `conference.cards.manage`.
- Room air conditioning is switched by hand per room and per conference (accommodation managers): periods of start day and optional end day; an open period runs to the end of the conference. Empty rooms are not counted unless switched on.

### Migrations applied to Development, not yet on Production (apply in this order, only after approval)
(Two stray history rows from a reverted experiment were removed from Development on 2026-12-10; they touched no schema.)
`20261210120000` room closure writer, `20261210130000` conference-scoped closure, `20261210150000` module access levels, `20261210160000` house directory read, `20261210170000` cards.manage and section capabilities, `20261210180000` manage capabilities, `20261210190000` owner-only stock actions, `20261210200000` room air conditioning periods, `20261210210000` room air conditioning and bathroom attributes (house directory).

### Promotion preparation findings (2026-12-10, read-only, nothing applied to Production or main)
- `main` is 125 commits behind `develop` and has no commits `develop` lacks (clean fast-forward). Both carry version 3.6.3 today; the promotion readiness check requires the version to stay unchanged in `develop` and to advance only in the promotion itself (`PROMOTION_APPLICATION_VERSION_NOT_ADVANCED`).
- The promotion is larger than this session's work: 18 migration files differ between `main` and `develop` (nine customer communication migrations dated 20261209, plus the nine 20261210 migrations of this log), two Edge functions differ (`platform-notifications`, `platform-device-operation`), and the reservations module artifact moved.
- The controlled package (`tools/production-release/generate-controlled-manifest.cjs`, `controlled-production-manifest.json`, `controlled-production-incremental-3.6.2.json`, `controlled-production-executor.cjs`) is built per release with hard-coded release version, release SHA, migration names and Edge versions, and its incremental entries are currently empty. The next release needs a new package generated for the new version before anything can be executed.
- Production history must be compared with this list (read-only) before the package is built, so already applied migrations are not replayed.
- Safety backup of `main` before the 3.6.4 promotion: branch `backup/main-before-3-6-4-20261210` at `12db875ddd3874d7fa35dbf78776b7cae785e8c0` (created 2026-12-10; a tag could not be pushed from this environment). Production data at that time (read-only count): 2 conferences, 42 rooms, 48 occupancies, 248 communication intents, 35 active grants. A Production database backup must be confirmed before any Production migration is applied.
- The local run of the readiness check cannot pass here because `npm run check` needs PostgreSQL tools; it is expected to pass in CI.

### Open work
- Next: accounts and report read the air conditioning periods (actual operating days); move room closure fields into the room note card; mobile accommodation page and sheet per the approved mockups; day arrows in the hero (view only); "room has air conditioning / bathroom" option in conference houses.
- Postponed by the owner: person editing from the accommodation page, performance, houses page.
- Later: read-only mode for edit buttons in accounts, cards, restaurant and air conditioning (server capabilities `financeManage`, `brandingManage`, `restaurantManage`, `airConditioningManage` already exist).

## 2026-11-09 — Reservations dashboard correction and financial lifecycle audit

### Application commits
- `ee0b207c881cae5bee61e20dda198aa0dad0a8ee`: service-worker revision for shared Reservations/accommodation financial-cache assets.
- `ea72d0553b7f6e4410649ea7e2c83920b211f055`: `fix(reservations): use payment-enriched bookings on dashboard`. Dashboard collected totals now consume payment-enriched booking rows.
- `1b91e21729fd600b65833e05be31a6480220b368`: `test(reservations): cover dashboard payment source regression`.
- User manually confirmed the dashboard correction.
- Commits after `1b91e217` in this handoff sequence changed documentation only; no application source changed.

### GitHub Actions
- Run 752: `42615328898`, SHA `ea72d0553b7f6e4410649ea7e2c83920b211f055`, **SUCCESS**.
- Run 753: `42615343730`, SHA `1b91e21729fd600b65833e05be31a6480220b368`, **SUCCESS**.
- Run 753 job `129153711499`: every step passed, including apology/refund regressions, source/cache boundary, PostgreSQL-backed platform regressions, canonical accommodation lifecycle, identity replay, and local Development Preview validation.
- Local Development Preview validation passed 85 platform test files.
- Repeated failures immediately before the final successes shared one root cause: a literal escaped newline at line 23 of `tests/reservations-detail-payment-cache-invalidation.test.js` caused `SyntaxError: Invalid or unexpected token`. This was a malformed test source, not a failed application assertion.
- Commit `cde054126a4363771ed86b2d59a0b3535034decb` corrected the test formatting. Run `42612216950` then passed, followed by runs 752 and 753.

### Existing GitHub Pages Development Preview
- Preview repository: `ramyawny37/conference-management-system-development-preview`.
- Deployment run: `42615914678`, **SUCCESS**.
- Build job `129155620580` explicitly approved and checked out Platform SHA `1b91e21729fd600b65833e05be31a6480220b368`.
- Build passed the 85-file Development Preview validation and fail-closed artifact checks, including Development Supabase project reference and Reservations JS/CSS checksums.
- Deploy job `129155841314` succeeded.
- URL: https://ramyawny37.github.io/conference-management-system-development-preview/
- Vercel is retired and not part of this project. An earlier assistant attempt to use Vercel was an unnecessary tooling detour; no Vercel access was granted and no repository integration was created. Do not use or reintroduce Vercel.

### Supabase Development read-only audit
- Project: `gppwltrifgfxrkzvvxoe`.
- No SQL writes, migrations, or data mutations were performed during this audit.
- Canonical tables/views/writers exist for bookings, payments, operational bookings, cancellation settlements, refund disbursements, and event-scoped credit.
- Aggregate state observed: 12 active bookings, 2 apologized, 1 deleted; 3 settlement rows, 1 refund disbursement, and 1 settlement with pending refund.
- Financial integrity checks: 0 settlement allocation mismatches; 0 refund-ledger vs settlement refunded-amount mismatches; no settlement over-refunded.
- Event-scope audit: 1 conference-scoped event and 4 standalone events observed; each had its own scope partition.
- RLS enabled on audited financial tables; no direct SELECT/INSERT grants to anon, authenticated, or service_role.
- Payment record/void lock the booking row; cancellation locks booking and active payments; refund payout locks booking and settlement.
- Refund writer supports dated partial/multiple disbursements, caps each payout at remaining pending plus retained non-refundable amount, records method/reference/reason/executor, and uses operation idempotency/audit. Reporting reads actual refunds from `refund_disbursements` and scopes by event.
- Live UI acceptance for the remaining refund/rebooking journey was not performed in this audit.

### Credit lifecycle — explicitly deferred
- Current apology UI exposes only “لا يُرد حاليًا” and “مع استرداد”; there is no credit option.
- Current `cancel_booking_scoped` rejects positive `credit_amount` with `RESERVATIONS_EVENT_CREDIT_ISOLATION_REQUIRED`.
- Current `redeem_person_credit_scoped` deliberately raises `RESERVATIONS_CREDIT_DESTINATION_REQUIRED`; it cannot atomically apply credit to a destination booking/payment.
- Event-scoped credit account/entry tables have zero rows. No credit balance has been issued or redeemed.
- User decision 2026-11-09: future credit is not wanted in the current scope. Events have defined start/end dates. Preserve fail-closed credit guards; do not implement credit or add a parallel path.

### Next
1. Complete live UI acceptance for non-refund apology, pending refund, later partial/full disbursement (including after event end), deletion financial history, and same-event rebooking without manual refresh.
2. Verify selected-event reports separate active collections, retained apology income, actual disbursement by date, and net collections.
3. Leave future credit out of scope and fail-closed; preserve `develop` only and Supabase Development only; `main` and Production remain untouched.

## Logging rule
Append one dated section per completed work round. Record baseline SHA, final SHA, files/migrations, tests, Actions run IDs and outcomes, Preview source SHA, Development database effects, and unresolved blockers. Keep facts separate from inherited historical notes.

## 2026-11-09 — Event-bounded financial scope confirmation
- User explicitly removed future credit/transfer from the current release; do not implement or activate it.
- Each event has a start and end date. A financial refund disbursement may be recorded after event end, dated by the actual payout, without reopening the event for new bookings.
- Rechecked Development aggregate totals: 12 active, 2 apologized, 1 deleted bookings; 3 settlements, 1 disbursement, 1 pending refund; zero allocation errors, over-refunds, and ledger mismatches.
- This was a read-only database check. No operational user records or Production data were modified.

## 2026-12-05 — 3.6.1 structural parity root fix and proven clean bootstrap

### Baseline and scope
- Work remained on `develop`; `main` and Supabase Production were not modified.
- Investigated Zero-data Production Preparation failure from run `47439091838` at `development-schema-export` / disposable PostgreSQL 17 rehearsal.
- The failing gate reported 347 functions on both sides with expected aggregate digest `a2bd93f71d73b8500530bf88622561e0` and actual `91eaf70cae5918944001b52ab730e016`. Guards and disposable catalog replay were otherwise green.

### Root-cause proof
- Reused the repository's existing per-function semantic fingerprint tooling rather than adding a parallel checker.
- The detailed diff isolated exactly two reviewed semantic differences between the older canonical bootstrap and current Development: `platform_private.list_communication_intents(uuid,uuid,text)` and `platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid)`.
- Those differences are intentional consequences of `20261204223000_communication_current_workspace_dedupe.sql` and `20261204224500_communication_accommodation_prepare_canonical_definition.sql`.
- Development's `platform_private.is_canonical_platform_owner(uuid)` was separately verified to match its canonical definition, so it was not the remaining mismatch.

### Fixes
- `45aae4debb3ecc867e9f9e88e0fafd96e0fc42c0` — `fix(release): align parity with reviewed communication definitions`: updated the structural parity baseline to the proven current aggregate function fingerprint `91eaf70cae5918944001b52ab730e016`.
- The next run correctly failed an existing regression assertion that still pinned the obsolete digest. This was a stale test contract, not a new runtime mismatch.
- `5249d901be1f867c8ba20b0c3bf7cc6eefebf9ce` — `test(release): pin reviewed communication parity fingerprint`: aligned that existing regression assertion. No guard was deleted or weakened.

### Final CI evidence
- Reservations Integration run `47440617420` on `5249d901...`: **SUCCESS**.
- Zero-data Production Preparation run `47440617410` on the same SHA: **SUCCESS**.
- Its jobs all passed: `zero-data-guards`, `disposable-catalog-replay`, and `development-schema-export`, including rehearsal of the extracted Development schema on disposable PostgreSQL 17.
- The successful workflow generated `806e0611264b49f21790cf6f2a6ddc88f8ac43f8` — `release: record proven canonical clean bootstrap`, changing only the canonical bootstrap SQL and evidence JSON.

### Boundary after this round
- `806e0611...` is the proven clean-bootstrap Development baseline from this round.
- Documentation is being brought forward in the existing canonical files rather than creating another handoff path.
- Next gates are Development Preview/source verification and remaining 3.6.1 release-package/Development checks. Production promotion is still blocked until those checks and operational acceptance are green.


## 2026-12-05 — Release 3.6.2 controlled Production promotion closure
- Root release-package drift was corrected: already-applied Production migrations were moved to established history; the current delta was reduced to five reviewed migrations.
- Production already carried application version 3.6.1, so the new post-3.6.1 work was advanced to 3.6.2 rather than bypassing the version guard.
- Final Development runtime/test SHA: `d9cf1f61ee0b0c50b2903a07612e6f73b87ec642`.
- Reservations Integration run `47444518296`: **SUCCESS**, including Platform regression tests, WhatsApp retry concurrency, generator-clean release package, promotion readiness, accommodation, public registration, and Development preview validation.
- Zero-data Production Preparation on runtime release predecessor `bcb588f49c743b5469adff412275588763615ce1`: **SUCCESS**; it generated clean-bootstrap evidence commit `e899f11e4ce73d5893d7d296d71cfa5366df0338`. Subsequent changes to `d9cf1f61...` were regression-test expectation corrections only.
- Development Preview run `47444680279`: **SUCCESS** from exact Platform SHA `d9cf1f61...`; source provenance, Development Supabase identity, fail-closed artifact guard, build, and Pages deployment all passed.
- Platform `main` fast-forwarded from `9c3006f4...` to `d9cf1f61...` only after all Development gates passed.
- Production migrations applied successfully: `customer_communication_rendering_contract`, `accommodation_communication_prepare`, `reservations_late_link_dependent_scope_rekey`, `communication_current_workspace_dedupe`, `communication_accommodation_prepare_canonical_definition`.
- Production `platform-device-operation` deployed ACTIVE version 28; `platform-notifications` was not redeployed because its source was already identical.
- Post-promotion canonical structural parity: **PASS**. Canonical access parity: **PASS**.
- Production GitHub Pages run `47444876610`: **SUCCESS** on exact SHA `d9cf1f61...`.


## 2026-12-05 — Reservations communication-center source fix and exact-SHA Preview deployment

### Reservations source and root-cause correction
- Reservations `develop` source SHA: `e9bb84d56bda03de9f0515daf0626b1792bbd69c`.
- Updated the canonical Communications Center to show accommodation preparation summary counts and per-booking outcomes, including zero-result and skipped cases. Added a dedicated refresh event so newly prepared accommodation intents appear immediately in the existing canonical review list.
- Reworked the message center hierarchy: settings are secondary/collapsible; current status summary remains visible at zero; message details remain closed until the user selects a row; responsive split layout and recipient/status summary are clearer.
- The first CI round found two stale assertions expecting `result.summary` although the typed client stores the response in `prepareResult.summary`. TypeScript and lint were already green; 367 tests passed and 2 failed only on those stale test expectations. Updated the assertions to the actual typed response contract; no tests were removed or weakened.
- Final Reservations CI run `47463400298`: **SUCCESS** — TypeScript, Lint, all tests, module build, canonical runtime contract, and artifact publish. Reservations develop validation run `47463400300`: **SUCCESS**.
- Published CI artifact `15908641624`: ZIP SHA-256 `75188e8c39653541e5e1c2141cccff2d4f15b3ff38fab85fc58e63c1c068afae`; JS SHA-256 `5863e414491229d766497c00d397e69d79db455964970e5a21c1ff7f06ff2f6e`; CSS SHA-256 `1ac195606ba67e8bf382bffe901c31ee11a892d35fb2e7ea3706fdcef60c2ebc`; contract SHA-256 `8600f1ab78c3a5d0905ea4d53039f5206d37830124c275857f43dce5ea04a587`.

### Canonical Platform integration and validation
- Approved exactly source commit `e9bb84d56bda03de9f0515daf0626b1792bbd69c` and artifact ID `15908641624` in the existing artifact policy; the existing preflight and `integrate-reservations-artifact.cjs` performed the integration. Preflight run `47463662834`: **SUCCESS**.
- Platform `develop` integration commit: `db11b5f1ae2eac2a514dfee9f381e749c0cb988c`. The integrator atomically updated the generated runtime, source contract, HTML asset references, Service Worker asset/cache revision, and policy. `approvedIntegrations` returned to an empty list after consumption.
- Exact-source Platform validation run `47463678249`: **SUCCESS**. All steps passed, including 738 tests (0 failures), the 129-file Development Preview validation suite, accommodation, public registration, WhatsApp retry/concurrency, permission and identity regressions, and promotion-readiness checks.

### Development Preview deployment proof
- Preview deployment controller repository commit: `52bac934058fdce1d4db37282f67b864a0f781eb` (only the exact-SHA trigger comment changed; this is the Preview controller repository, not Platform `main`).
- Development Preview deployment run `47463933859`: **SUCCESS** for both build and deploy. Build checked out and deployed exact Platform `develop` SHA `db11b5f1ae2eac2a514dfee9f381e749c0cb988c`, passed `npm run check`, `npm run check:development-preview`, canonical conference opening tests, Development Supabase identity guard, and fail-closed Reservations JS/CSS checksum guard.
- Pages artifact `15907747992` was downloaded and inspected. Its `development-preview-sources.json` reports exact Platform SHA `db11b5f1ae2eac2a514dfee9f381e749c0cb988c` and the embedded JS/CSS hashes exactly match the Reservations CI artifact and Platform artifact policy.
- Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/

### Safety boundary and remaining acceptance
- Platform `main` remained at `0852a88018a99b53c01ffa94ee8face805114dbb`; comparison shows Platform `develop` is 6 commits ahead, 0 behind. No Platform `main` or Production promotion occurred.
- No Supabase migrations, Edge Function deployments, or Production data changes occurred in this round.
- Manual visual acceptance in browser/device remains pending. Do not describe automated CI or Pages deployment as user visual acceptance.


## 2026-12-05 — Communications center UX separation: exact-SHA integration and Preview publication

### Reservations source and test corrections
- Reservations UI source: `6c85ce528fc4601588e52141715cc605b0192e00`. Separated the accommodation message preparation/review workflow from all-message monitoring; added focused `accommodation.updated` review mode; clarified staged messages are not sent automatically; improved empty-state explanation; removed duplicate metric and clarified exceptional cases.
- Initial CI surfaced stale test expectations for the new `purposeFilter` and staged-message copy. Updated the test expectations to the current component contract without removing or weakening tests. A subsequent regex escaping defect in one test was identified from CI logs and corrected.
- Reservations CI and develop validation for source `6c85ce528fc4601588e52141715cc605b0192e00` completed successfully and published artifact `15909227082`.

### Platform artifact integration
- Initial artifact preflight rejected extra metadata fields in `approvedIntegrations`; corrected the policy entry to the exact supported `{artifactId, sourceCommit}` shape, preserving fail-closed artifact identity and single-approval semantics.
- Platform integration commit: `edc4b6a0410f9929d5719802145d44e1a90d6664`.
- Platform validation run `47467255710`: **SUCCESS**, all steps passed.

### Development Preview publication and artifact verification
- Preview controller commit `54c7804f1a8f9382705b52c4a5781d48a81b7d05` changed only the exact Platform SHA trigger comment in the separate Development Preview controller repository.
- Development Preview run `47467481510`: **SUCCESS**, both build and deploy jobs passed.
- Pages artifact `15909829908`, outer SHA-256 `a65e42d5d56bda15a5a999dd71f304124bb5b331c9d7f90beeb0901b9a443474`, was downloaded and its inner tar inspected. `development-preview-sources.json` reports Platform `develop` SHA `edc4b6a0410f9929d5719802145d44e1a90d6664`; published Reservations JS SHA-256 `fe289f0f6b77002455cec1e68f4467f3e62439d868d0ebb7147d4c43589689ba`; CSS SHA-256 `f05256feb91fea58dbff3d0e2c51001dda86ac2e9b511a9f6e90074bfc7f97e9`. Both embedded files match the downloaded published assets.
- Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/ . Manual visual acceptance on the user's devices remains pending.

### Production boundary
- No Platform `main` update, Production Pages deployment, Production Supabase migration, Edge Function deployment, or Production data change occurred.


## 2026-12-05 — Inline accommodation-message review UI: Platform integration and Preview deployment
- Reservations source correction: `fedf17fd02f28f4d783fdaecaceecbedfab48ccc` fixed malformed JSX around the compact split-pane conditional after CI caught the render syntax defect. No tests or guards were removed.
- UX target retained: RTL two-pane workspace with preview on the right and message queue on the left; per-row approve/send-now actions visible next to status; details remain optional. Direct row action targets that specific intent rather than whichever message is selected in preview.
- Platform develop HEAD: `60f6b1c6ccf18876b249e12559453e5e632fffb6`; Platform main HEAD remains `0852a88018a99b53c01ffa94ee8face805114dbb`.
- Preview controller commit: `010893d89bd1928be813f064f04ec46aacce9a2a` changed the exact-SHA trigger comment to start a fresh scheduled/triggered validation and Pages deployment for current Platform develop.
- Preview run `47469299951`: SUCCESS at 2026-12-05T02:45:21Z. Deploy log explicitly reports Platform develop SHA `60f6b1c6ccf18876b249e12559453e5e632fffb6`, creates Pages deployment, and reports success. Artifact `15911355157` (`github-pages`) is present, unexpired, 5,048,411 bytes.
- Manual visual acceptance is pending; user should inspect the deployed screen and provide a screenshot/feedback. No Platform main, Production Pages, Production Supabase, migration, Edge Function, or production-data changes.


## 2026-12-05 — Conference navigation scroll root fix, branch sync, and CI closure
- Platform develop code baseline before documentation updates: 44a668da12140549b6cead9d5272ea0abfd62a5a; Production main: f9ae583bbf7e693d1eb19d6f565ef2d970a8eb9d. Develop was 16 ahead / 0 behind after ancestry sync.
- Reservations source develop: e89dafd6e962e756a930fba860e40e5ecdd65b91; exact artifact integration and Reservations CI/develop validation were already successful. No Reservations source change was required in this round.
- Root cause: module entry did not reset the shared document scroll when returning to the same Conference tab; additionally, openConferenceWorkspace() focused its container without preventScroll, which could move the viewport after reset.
- Fixes on Platform develop: reset scroll on actual module activation only; focus the Conference workspace with preventScroll:true; retain existing tab semantics (reset on a real tab change, preserve position on same-tab rerender).
- Added regressions for Reservations → Conference same-tab return and Conference workspace focus without viewport movement. Updated index/Service Worker asset revisions and matching asset-contract tests so cached clients load the changed runtime.
- Branch ancestry was restored through PR #54, main → develop, with zero changed files. Merge commit fbcadac00328cfa2de87fa887a998ff1c86d8da3; main was not modified. This allowed the existing promotion-readiness guard to pass without weakening it.
- Final Platform validation run 47543506279: SUCCESS, all workflow steps passed. Platform regression step: 740 tests, 0 failures. Development Preview validation: 129 platform test files, 0 failures. WhatsApp retry/concurrency, accommodation, public registration, identity, permissions, artifact/cache boundary, and promotion readiness all passed.
- Conference canonical people flow run 47543307848: SUCCESS. The focused workspace-focus test passed in the full Platform regression suite.
- Application version remains 3.6.2. No migrations, Edge Function deployments, Supabase changes, Production Pages deployment, or Platform main changes occurred.
- Development Preview run 47543714118: SUCCESS for build and deploy; deploy log reports exact Platform develop SHA 8c2dce8363c40ddb16d8bd470c5039c8232e749a. Published Pages artifact 15942073068 was downloaded and inspected; development-preview-sources.json matches that SHA, and index.html plus service-worker.js contain the new runtime asset revisions. Preview URL: https://ramyawny37.github.io/conference-management-system-development-preview/ . Manual browser/mobile visual acceptance remains pending.


## 2026-12-05 — Deleted-booking Conference link regression fixed and promoted
- The live link function projected all event bookings regardless of lifecycle. Deleted bookings could be recreated as active Conference participations on standalone-event linking.
- Added migration 20261205190000_reservations_link_excludes_deleted_bookings.sql to the canonical function, filtering its projection loop to active/apologized lifecycle states only. Existing helper, stable UUID operation identity, scope relink guard, and dependent scope re-key logic remain intact. No person/booking/payment history is deleted.
- Added Platform regression test and the sixth incremental entry in the controlled 3.6.2 Production package. Application version remains 3.6.2.
- Applied to Development Supabase successfully; then merged PR #57 to main (merge SHA 870e3711058cb5106dbe25ee5eddcf740d0dd0e5) after CI/Promotion readiness passed.
- Development Preview run 47547019227 SUCCESS, exact Platform SHA 32266df21b23d2e23c3f2c73d8c7c5ba60cc9edb, artifact 15943627681 inspected and provenance confirmed.
- Applied the same migration to Production Supabase; recorded version 20261205172008. Read-back shows the same function fingerprint in Development and Production, with deleted filter, stable operation identity, canonical helper, and scope guard all present.
- Post-fix Production check: three previously deleted test people remain absent. Active bookings 0005 and 0006 retain participation. Rami's old deleted booking 0001 shares his Person identity with active booking 0006, so retaining Rami's participation is expected.
- Reservations integration run 47546877384 SUCCESS; PR validation run 47546882898 SUCCESS. PR #58 then synchronized main ancestry into develop with zero file changes (merge SHA 1df6b1dc4a8fc76741870be69bba145377297f60).
- No Edge Function deployment or application version bump; release remains 3.6.2.


## 2026-12-05 — Guardian/child late-link projection root fix (develop only)
- Added canonical migration 20261205200000_reservations_late_link_guardian_children.sql. The late standalone-event link now projects event_guardian_children after existing booking projection.
- Child-dependent gets a Conference Participation with the exact guardian relation and no booking/payment. Child-paid links only when its booking is active/apologized; deleted paid child booking remains excluded. Relationship assignment uses audited set_conference_participation_guardian with deterministic UUIDv5 operation IDs.
- Missing guardian participation, missing paid-child participation, or conflicting guardian identity fails closed and rolls back the full link transaction.
- Added regression test and seventh entry to controlled 3.6.2 incremental manifest/generator. No version bump.
- Development migration successfully applied after correcting an overbroad precondition. No Production/main change. Real event data is not present in Development, so end-to-end live family UI test remains pending; CI and exact-SHA Preview must pass before promotion.


## 2026-12-10 / 2026-12-11 — 3.6.4 promotion, house-cancel fix and accommodation UI round
- Release 3.6.4 promoted: 18 migrations applied to Production sequentially, both Edge Functions deployed (hashes equal to Development), Production counts verified before and after, `main` fast-forwarded and then kept equal to `develop`. Backup branch `backup/main-before-3-6-4-20261210` points at the previous `main`.
- Root-cause fix for cancelling a conference house: the server refused whenever any room assignment existed and the client showed a generic "occupancies" message. Migration 20261211000000 releases the house's empty rooms atomically and refuses only for housed guests; the client message now names the real reason. Applied to Development, then Production on the owner's instruction (data counts identical before/after). A 3.6.5 bump made in error was reverted at the owner's request; the version stays 3.6.4 and the migration is recorded in the 3.6.4 package.
- Front end: mobile ring/hero restored to the blue card; AC dialog uses day lists and opens above the keyboard; house/room picker has foldable floors, whole-floor selection and internal scrolling; PWA remembers and restores the last route; accommodation floors fold with rooms inside, floor header shows occupied/total beds. A room-card fold was tried and reverted at the owner's request.
- Validation each time: node --check, full test suite compared to the 159-failure baseline (no new failures), non-promotion readiness check, Preview deployed from the exact `develop` SHA. Final `main` = `develop` = `ecd67a42`, version 3.6.4.

## 2026-12-11 — bed-kind counts, accommodation speed and filters, transfer to main
- Added informational upper-bunk and pull-out floor bed counts per room (migration `20261211130000_room_bed_kind_counts.sql`, applied to Development, then to Production on the owner's instruction with before/after counts identical). Marks show on the room card as icon plus number only when a count is set.
- Houses page: dashboard per selected house, room-type filters, floor folding. Room card: closure "from day" now belongs to the closed-room switch and is saved only when closed.
- Speed: in-place refresh after mutations, parallel accommodation/AC/finance loading, live watch of other users and the house directory, background lease release, no duplicate snapshot reload. Child companion: guardian chosen before save counts. Person filter grouped into foldable sections.
- Validation: node --check, full suite equal to the 159-failure baseline, non-promotion readiness check, CI green, Preview deployed from the exact SHA. `main` = `develop` = `f5130043`, version 3.6.4.


## 2026-12-14 / 2026-12-15 — accommodation family rules, Reservations filters and phone views (all on `main`)
- One family rule and one over-limit rule for accommodation (child without a bed needs any active adult of the same family in the room; child with a bed may be anywhere if the guardian stays). Migrations `20261215010000` and `20261215020000` applied to Development then Production on the owner's instruction; function pin 386 / digest `d9c719fa7bdd0b608a5dbd8b7c322ea2`, Production counts unchanged before/after.
- Accommodation UI: whole-room move is one atomic save, room suggestions and empty-room family helper, occupied-rooms-only report with real PDF save/share (isolated hidden page, one section and page at a time), guests card shows adults / children with and without a bed.
- Reservations: participants filters (multi-select, gender, church, merged place spellings, housing), dedicated housing column, phone cards showing every field, inquiry screen with the same people order (shared `orderParticipantRows`) and over-limit badge, scroll position restored after closing a guest file.
- Filter dropdown root cause: multi-select panels sat inside a `<label>`; fixed by moving them out and reusing the hidden-input checkbox pattern. Lesson: find the structural cause before adding styles.
- Production incident analysis (2026-12-15 21:30): two new names in one room save failed with `FAMILY_GUARDIAN_DRAFT_ASSIGNMENT_INVALID` (single guardian draft per save) followed by `RESOURCE_LEASE_NOT_OWNED` on the retry; the client now refuses the second new name clearly. The notification realtime channel looped on `CLOSED` (stack overflow); it now ignores repeated close events of a handled channel.
- Open: village/church spelling clean-up in central people data (needs owner decision and a backup first); several new names in one save (see Known limitation).

## 2026-12-15 (late) — plan saved, implementation waiting
- Finding: names added from accommodation create a conference participation without a Reservations booking, so they do not appear in the participants list (4 of today's placements; 54 of 208 placed people on Production have no booking). Not data loss.
- Owner decisions: automatic booking for new names (single type automatic, else chosen before save), primary/over-limit chosen as in the manual form, temporary clear values for missing mandatory fields, several new names per save.
- Blocker found: `reservations.participants` requires phone (7-20 chars), age 1-120, governorate, and a service sector from a fixed list; the accommodation new-name dialog does not collect them.
- Status: nothing changed in code or database. Waiting for the owner's go-ahead. See PROJECT_CURRENT_STATE.md (Planned, NOT started).

## 2026-12-16 — live sync root cause (conference screens)
- Reservations participants list now refreshes itself in the background (30 s, on return to the tab, on platform notifications); no loading state, failures ignored, unchanged data not re-rendered. Opt-in per screen (`useReservationsData(source, eventId, true)`).
- Report print opens inside the app (a new window restarted the installed app); report column picker uses the hidden-input checkbox rows; popover menus stay inside the screen and the clipping container.
- Root cause of "accommodation changed on another device only shows after refresh": the conference change watch (`pollConferenceChanges`) stopped itself at its first poll whenever the Reservations module had not selected a conference (`selectedConferenceId` empty). It now stops only when a different conference is explicitly selected. Regression test in `tests/platform-conference-change-watch.test.js` fails on the old code.


## 2026-12-16 - Registration notifications clear for every employee
- Cause: the existing trigger marked a decided request as read only for the person who decided it, so other employees' bells (for example 90 on one employee account) kept decided requests as unread forever.
- Fix (DB function only, migration 20261216010000): when a request becomes approved, rejected or waitlisted, its submitted and member-added notifications are marked read for all recipients. Verified on Dev in a rolled-back test (2 unread for 2 users became 0).
- One-time cleanup of existing unread notifications of already-decided requests: needs a backup table first; Production only after the owner's go-ahead.
