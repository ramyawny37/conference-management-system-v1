-- Read-only exact structural parity gate for a clean, disposable Supabase-compatible target.
-- Structural fingerprints captured from current Development after canonical family-root participation projection, family-wide request tracking, payment-to-family-root recipient projection, booking/payment/accommodation follow-up requestReference, Gupshup 4003 reviewed manual-retry policy, and the 130472 manual-only retry eligibility change. Family Root remains separate from guardian semantics. Reviewed functions include platform_private.render_current_communication_draft, public.public_registration_gateway, reservations.public_registration_recover_family, and platform_private.communication_delivery_retry_eligible; 130472 is eligible only for explicit manual retry. Function count is 368 and the digest below was recomputed directly from Development after canonical notification resource-read, bounded unread registration-list aggregation, and the canonical family projection trigger actor correction; no data is read or copied.
-- Current fingerprint also includes the provider-neutral customer conversation tables, conversation-event associations, scoped inbox functions, and billing gateway definitions.
-- Fingerprints are derived from Development and must move with the matching guard assertions.
-- Customer conversation snapshot support changes function digest without changing function count.
-- Room closure columns, module access levels and the house directory read rule (migrations 20261210120000-160000) moved columns to 1393 and functions to 373; room air conditioning periods (20261210200000) add one column (1394) and one function (375).
-- Cards editing permission and conference section/manage capabilities (migrations 20261210170000-190000) change the function digest only.
-- Cancelling a conference house releases its empty room assignments (20261211000000) changes the function digest only.
-- Room bed kind counts (20261211130000) add two columns (1396 -> 1398) and change the function digest.
-- Staff family registration (20261211150000-150100) adds the request source column (1398 -> 1399) and four functions (374 -> 378).
-- Booking intake class (20261212100000-100100) adds intake_limit and two intake_class columns plus the view column (1399 -> 1403) and three functions (378 -> 381).
-- Notification preferences (20261214150000) add one table, three columns and two functions (relations 110, columns 1406, functions 383).
-- Shared child family stay (20261215010000) adds three private helper functions (functions 386).
-- Over-limit mark follows the family (20261215020000) changes one function body only (functions stay 386).
-- 2026-12-27: public registration helper functions (+4) and the warehouse/permission/account-approval function updates are included (functions 390); five unused legacy role-management functions dropped afterwards (functions 385); unused is_system_admin dropped (functions 384).
-- 2026-12-28: supplier account dispatcher branches change the function digest only (functions stay 384).
-- 2026-12-28: notes-report read marks add one table (relations 111, columns 1410) and two functions plus two dispatcher branches (functions 386).
-- Run with psql -X -v ON_ERROR_STOP=1 after the full foundation has been applied.
DO $parity$
DECLARE mismatches text;
BEGIN
  -- pg_get_function_result/identity_arguments render names through the session
  -- search_path. Pin it so the digest is independent from pg_dump session SETs.
  PERFORM pg_catalog.set_config('search_path','public, pg_catalog',true);
  WITH rels AS (
    SELECT concat_ws(':',n.nspname||'.'||c.relname,c.relkind::text,c.relrowsecurity::text) item
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','platform','platform_private','reservations','reservations_private')
      AND c.relkind IN ('r','p','v')
  ), cols AS (
    SELECT concat_ws(':',n.nspname||'.'||c.relname||'.'||a.attname,format_type(a.atttypid,a.atttypmod),a.attnotnull::text) item
    FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname IN ('public','platform','platform_private','reservations','reservations_private')
      AND c.relkind IN ('r','p','v') AND a.attnum>0 AND NOT a.attisdropped
  ), funcs AS (
    SELECT (n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')')||':'||
           md5(concat_ws('|',p.prosrc,l.lanname,p.provolatile,p.prosecdef::text,p.proleakproof::text,p.proisstrict::text,p.proretset::text,p.proparallel,p.prokind,p.procost::text,p.prorows::text,coalesce(array_to_string(p.proconfig,E'\\x1f'),''),pg_get_function_result(p.oid))) item
    FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    JOIN pg_language l ON l.oid=p.prolang
    WHERE n.nspname IN ('public','platform','platform_private','reservations','reservations_private')
  ), policies AS (
    SELECT concat_ws(':',schemaname||'.'||tablename||'.'||policyname,cmd) item
    FROM pg_policies WHERE schemaname IN ('public','platform','platform_private','reservations','reservations_private')
  ), actual AS (
    SELECT 'relations' kind,count(*) objects,md5(coalesce(string_agg(item,E'\n' ORDER BY item),'')) digest FROM rels
    UNION ALL SELECT 'columns',count(*),md5(coalesce(string_agg(item,E'\n' ORDER BY item),'')) FROM cols
    UNION ALL SELECT 'functions',count(*),md5(coalesce(string_agg(item,E'\n' ORDER BY item),'')) FROM funcs
    UNION ALL SELECT 'policies',count(*),md5(coalesce(string_agg(item,E'\n' ORDER BY item),'')) FROM policies
  ), expected(kind,objects,digest) AS (
    VALUES
    ('relations',111::bigint,'0dfa1a95d410ece725ee3f6b89f6750c'),
    ('columns',1410::bigint,'8851c298ddba04c8ac368b25e1825f6e'),
    ('functions',386::bigint,'1490eabc19d6027e3e85ca2c2711d7c5'),
    ('policies',15::bigint,'be7f4626d990e0ef83d30fd648cfd9b5')
  )
  SELECT string_agg(format('%s expected=%s/%s actual=%s/%s',e.kind,e.objects,e.digest,a.objects,a.digest), E'\n')
  INTO mismatches
  FROM expected e LEFT JOIN actual a USING(kind)
  WHERE a.kind IS NULL OR e.objects<>a.objects OR e.digest<>a.digest;
  IF mismatches IS NOT NULL THEN
    RAISE NOTICE 'FUNCTION_SEMANTIC_SCHEMA_DIGESTS: %',(
      SELECT string_agg(format('%s=%s/%s',schema_name,objects,digest),', ' ORDER BY schema_name)
      FROM (
        SELECT n.nspname schema_name,count(*) objects,
          md5(string_agg((n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')')||':'||
            md5(concat_ws('|',p.prosrc,l.lanname,p.provolatile,p.prosecdef::text,p.proleakproof::text,
              p.proisstrict::text,p.proretset::text,p.proparallel,p.prokind,p.procost::text,p.prorows::text,
              coalesce(array_to_string(p.proconfig,E'\\x1f'),''),pg_get_function_result(p.oid))),E'\n'
            ORDER BY (n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||')')||':'||
            md5(concat_ws('|',p.prosrc,l.lanname,p.provolatile,p.prosecdef::text,p.proleakproof::text,
              p.proisstrict::text,p.proretset::text,p.proparallel,p.prokind,p.procost::text,p.prorows::text,
              coalesce(array_to_string(p.proconfig,E'\\x1f'),''),pg_get_function_result(p.oid))))) digest
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace JOIN pg_language l ON l.oid=p.prolang
        WHERE n.nspname IN ('public','platform','platform_private','reservations','reservations_private')
        GROUP BY n.nspname
      ) diagnostics
    );
    RAISE EXCEPTION 'FOUNDATION_STRUCTURAL_PARITY_FAILED: %',mismatches;
  END IF;
  RAISE NOTICE 'FOUNDATION_STRUCTURAL_PARITY_PASS';
END
$parity$;

-- Authorization drift guard. Module-level grants (module.operate / module.read) are honoured by one
-- rule, platform_private.module_level_authorizes. A function that reads platform.permission_grants
-- directly without that rule silently ignores them (the bug fixed by 20261212120000 and 20261212130000).
-- New permission checks must go through public.require_effective_module_permission or
-- platform_private.user_has_module_permission_for. The functions below are administrative on purpose:
-- grant/role/device administration and platform ownership, which must stay explicit.
DO $authorization_guard$
DECLARE offenders text;
BEGIN
  SELECT string_agg(n.nspname||'.'||p.proname,', ' ORDER BY n.nspname,p.proname) INTO offenders
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname IN ('public','platform','platform_private','reservations','reservations_private')
    AND p.prokind='f' AND p.prosrc ~ 'permission_grants' AND p.prosrc !~ 'module_level_authorizes'
    AND (n.nspname||'.'||p.proname) NOT IN (
      'platform.execute_conference_device_operation_phase1c_core','platform.execute_device_operation',
      'platform_private.create_permission_grant','platform_private.module_level_authorizes',
      'platform_private.revoke_permission_grant','platform_private.route_permission_administration',
      'public.create_canonical_conference','public.list_module_permission_grants','public.manage_catalog_module_grant');
  IF offenders IS NOT NULL THEN
    RAISE EXCEPTION 'MODULE_LEVEL_AUTHORIZATION_BYPASS: %',offenders;
  END IF;
  RAISE NOTICE 'MODULE_LEVEL_AUTHORIZATION_GUARD_PASS';
END
$authorization_guard$;
