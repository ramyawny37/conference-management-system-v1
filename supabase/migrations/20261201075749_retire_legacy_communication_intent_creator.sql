begin;

do $guard$
declare
  v_legacy regprocedure := to_regprocedure(
    'platform_private.create_communication_intent(uuid,uuid,text,text,text,uuid,text,text,text,jsonb)'
  );
  v_consumers text;
begin
  if v_legacy is null then
    raise exception 'LEGACY_COMMUNICATION_INTENT_CREATOR_MISSING';
  end if;

  select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
  into v_consumers
  from pg_proc p
  where p.prokind='f'
    and p.oid<>v_legacy::oid
    and position('create_communication_intent(' in pg_get_functiondef(p.oid))>0;

  if v_consumers is not null then
    raise exception 'LEGACY_COMMUNICATION_INTENT_CREATOR_STILL_CONSUMED: %',v_consumers;
  end if;
end
$guard$;

drop function platform_private.create_communication_intent(
  uuid,uuid,text,text,text,uuid,text,text,text,jsonb
);

do $verify$
begin
  if to_regprocedure(
    'platform_private.create_communication_intent(uuid,uuid,text,text,text,uuid,text,text,text,jsonb)'
  ) is not null then
    raise exception 'LEGACY_COMMUNICATION_INTENT_CREATOR_PRESENT';
  end if;
  if to_regprocedure(
    'platform_private.create_staged_communication_intent(uuid,uuid,text,text,bigint,text,text,uuid,text,text,text,jsonb)'
  ) is null then
    raise exception 'CANONICAL_STAGED_COMMUNICATION_INTENT_CREATOR_MISSING';
  end if;
end
$verify$;

commit;
