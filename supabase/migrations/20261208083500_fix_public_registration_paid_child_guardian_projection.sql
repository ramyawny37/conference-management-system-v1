-- Allow the canonical paid-child booking projection to complete its guardian link
-- when create_booking has already created the same conference participation unowned.
begin;

do $reconcile$
declare
  fn oid := 'reservations_private.approve_public_registration_member(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure;
  def text;
  stale text := $$elsif exists(select 1 from public.conference_participations where id=cpart and guardian_participation_id is distinct from gpart)then raise exception 'PUBLIC_REGISTRATION_CHILD_GUARDIAN_CONFLICT' using errcode='40001';end if;$$;
  replacement text := $$elsif exists(select 1 from public.conference_participations where id=cpart and guardian_participation_id is null)then update public.conference_participations set guardian_participation_id=gpart,family_root_participation_id=coalesce(family_root_participation_id,gpart),revision=revision+1,updated_at=statement_timestamp(),updated_by=actor where id=cpart and guardian_participation_id is null;elsif exists(select 1 from public.conference_participations where id=cpart and guardian_participation_id is distinct from gpart)then raise exception 'PUBLIC_REGISTRATION_CHILD_GUARDIAN_CONFLICT' using errcode='40001';end if;$$;
begin
  select pg_get_functiondef(fn) into def;
  if position(replacement in def) > 0 then
    return;
  end if;
  if position(stale in def) = 0 then
    raise exception 'PUBLIC_REGISTRATION_PAID_CHILD_GUARDIAN_RECONCILIATION_DRIFT';
  end if;
  execute replace(def, stale, replacement);
end
$reconcile$;

revoke all on function reservations_private.approve_public_registration_member(uuid,uuid,uuid,uuid,text,uuid,text)
  from public, anon, authenticated, service_role;

commit;

-- Release invariant: canonical-clean-bootstrap.sql must carry this exact guardian projection definition.
