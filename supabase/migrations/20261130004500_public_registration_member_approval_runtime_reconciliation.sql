-- Reconcile the already-applied Development adult-phone migration with the canonical
-- approve_public_registration_member definition. The historical applied statement
-- briefly referenced v_phone before assignment; current source validates m.phone.
begin;

do $reconcile$
declare
  fn oid := 'reservations_private.approve_public_registration_member(uuid,uuid,uuid,uuid,text,uuid,text)'::regprocedure;
  def text;
  stale text := 'if m.role=''adult'' and char_length(v_phone) not between 7 and 20 then raise exception ''PUBLIC_REGISTRATION_ADULT_PHONE_REQUIRED'' using errcode=''22023'';end if;';
begin
  select pg_get_functiondef(fn) into def;
  if position(stale in def) > 0 then
    execute replace(def, stale, '');
  end if;
end
$reconcile$;

revoke all on function reservations_private.approve_public_registration_member(uuid,uuid,uuid,uuid,text,uuid,text)
  from public, anon, authenticated, service_role;

commit;
