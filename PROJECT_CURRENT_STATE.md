# Project Current State — Conference Management System

Last verified handoff: 2026-12-05 (Africa/Cairo)
Repository: `ramyawny37/conference-management-system-v1`

## Canonical source-control state
- Work remains `develop` first. Do not modify `main` or Production until the controlled-promotion gates are fully green.
- Current verified Platform `develop` HEAD: `806e0611264b49f21790cf6f2a6ddc88f8ac43f8`.
- `806e0611...` is the workflow-generated `release: record proven canonical clean bootstrap` commit. It changes only `tools/production-release/canonical-clean-bootstrap.sql` and `canonical-clean-bootstrap-evidence.json`.
- The application/test SHA that proved this bootstrap is `5249d901be1f867c8ba20b0c3bf7cc6eefebf9ce`.
- `main` and Supabase Production were not touched in this round.
- Supabase Development: `gppwltrifgfxrkzvvxoe`. Supabase Production: `mpezfbvcdfxpgflehuot` (promotion target only; no write in this round).

## 3.6.1 release direction
- Target release: 3.6.1, using controlled promotion only after exact-source CI, Development Preview, database/release checks, and remaining acceptance gates pass.
- One canonical implementation only: no legacy or parallel communication/release paths, no workaround migrations, and no weakening tests or security guards.
- Current major scope includes public registration, reservations lifecycle, event-scoped financial reporting, accommodation, notifications, and Unified Messaging with WhatsApp first. SMS remains deferred by product decision.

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
1. Treat `806e0611...` as the current Development source baseline produced by the proven bootstrap run.
2. Verify the Development Preview source/deployment against the current baseline and run any required downstream exact-SHA checks.
3. Reconcile Development migration/Edge Function/release-package evidence needed for 3.6.1; do not apply a migration merely to make migration history look aligned.
4. Complete remaining operational acceptance for current registration, messaging, accommodation, and reporting behavior.
5. Only after all gates are green, prepare controlled fast-forward/promotion to `main`, apply the reviewed Production migration delta, deploy the reviewed Edge Function delta, and verify post-promotion parity. Production remains untouched until that point.

## Product and architecture rules
- Arabic SPA; one canonical implementation only.
- Each event is standalone in people, bookings, accounts, payments/refunds, accommodation, transport, dashboards, reports, and communication scope.
- Apology remains visible for history but excluded from active operational counts/accommodation; deletion removes event operations while preserving central identity and required financial history.
- Participant list must not auto-open the first preview; row click opens preview and preview has a close action. New participant numbering uses the last available sequence position.
- Public registration approval moves the accepted booking into normal participant/reservation operations; request tracking uses “تم الحجز” for the booked state.
- Completion requires root-cause correction, regression coverage, successful CI for the exact source, matching Development Preview, Development database/release verification, and controlled Production promotion. Deployment success alone is not operational acceptance.
