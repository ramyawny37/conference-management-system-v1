-- Canonical booking edit contract:
-- changing an individual's booking type recaptures that type's current commercial price.
-- Existing payment rows remain immutable; balances are derived from the new price and existing payments.
begin;

do $migration$
declare
  d text;
  old_text text := 'booking_type_id=v_type.id,booking_type_name_snapshot=v_type.name,notes=';
  new_text text := 'booking_type_id=v_type.id,booking_type_name_snapshot=v_type.name,price_snapshot=v_type.price,notes=';
begin
  d:=pg_get_functiondef('reservations_private.mutate_scoped(uuid,text,jsonb)'::regprocedure);
  if position(new_text in d)=0 then
    if position(old_text in d)=0 then
      raise exception 'RESERVATIONS_BOOKING_TYPE_REPRICE_CONTRACT_DRIFT';
    end if;
    d:=replace(d,old_text,new_text);
    execute d;
  end if;
end
$migration$;

revoke all on function reservations_private.mutate_scoped(uuid,text,jsonb)
  from public,anon,authenticated,service_role;

commit;
