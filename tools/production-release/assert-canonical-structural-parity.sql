-- Read-only exact structural parity gate for a clean, disposable Supabase-compatible target.
-- Structural fingerprints captured from current Development after the canonical WhatsApp delivery milestones and platform_private.communication_delivery_retry_eligible Gupshup 4003 reviewed manual-retry policy, customer communication rendering, on-demand accommodation preparation, current-workspace dedupe, deleted-booking filtering, guardian-child late-link projection, cross-device public-registration recovery, booking follow-up URL routing, and the 130472 manual-only retry eligibility change. The reviewed function changes are: platform_private.render_current_communication_draft (booking/payment/accommodation follow-up requestReference), public.public_registration_gateway (cross-device recovery RPC shape), reservations.public_registration_recover_family (identity-only cross-device recovery), and platform_private.communication_delivery_retry_eligible (130472 is eligible only for explicit manual retry). Function count remains 347; digest was recomputed directly from Development. No data is read or copied.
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
    ('relations',104::bigint,'cf051d68e58f200c5bd6ce9b633e7caf'),
    ('columns',1342::bigint,'61f2aebbf49406673e44adbda220267c'),
    ('functions',352::bigint,'0c34e86f09390ddc4e9d1c5a7945e369'),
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
