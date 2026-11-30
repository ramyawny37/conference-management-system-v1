begin;

do $reconcile$
declare
  v_definition text;
  v_rewritten text;
begin
  v_definition:=pg_get_functiondef('reservations_private.cancel_booking_scoped(uuid,jsonb)'::regprocedure);
  if position('person_id uuid; credit_balance numeric(18,2); conference_id uuid;' in v_definition)=0
     or position('where participation.conference_id=conference_id and participation.person_id=person_id' in v_definition)=0
     or position('changed.conference_id=conference_id' in v_definition)=0 then
    raise exception 'RESERVATIONS_CANCEL_BOOKING_CONFERENCE_SCOPE_CONTRACT_DRIFT';
  end if;

  v_rewritten:=replace(v_definition,
    'person_id uuid; credit_balance numeric(18,2); conference_id uuid;',
    'person_id uuid; credit_balance numeric(18,2); v_conference_id uuid;');
  v_rewritten:=replace(v_rewritten,
    'select event.conference_id into conference_id from reservations.events event',
    'select event.conference_id into v_conference_id from reservations.events event');
  v_rewritten:=replace(v_rewritten,'if conference_id is not null then','if v_conference_id is not null then');
  v_rewritten:=replace(v_rewritten,
    'where participation.conference_id=conference_id and participation.person_id=person_id',
    'where participation.conference_id=v_conference_id and participation.person_id=person_id');
  v_rewritten:=replace(v_rewritten,
    'changed.conference_id=conference_id',
    'changed.conference_id=v_conference_id');

  if position(' conference_id uuid;' in v_rewritten)>0
     or position('participation.conference_id=conference_id' in v_rewritten)>0
     or position('changed.conference_id=conference_id' in v_rewritten)>0
     or position('v_conference_id uuid;' in v_rewritten)=0 then
    raise exception 'RESERVATIONS_CANCEL_BOOKING_CONFERENCE_SCOPE_RECONCILIATION_FAILED';
  end if;
  execute v_rewritten;
end
$reconcile$;

commit;
