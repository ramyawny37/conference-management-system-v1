begin;

-- Tighten the canonical late-link family projection: only an active guardian
-- booking authorizes projecting its dependent children. Use the actual device
-- argument passed to the canonical link function for audited participation RPCs.
do $patch$
declare
  v_definition text;
  v_device_token text := 'v_device_id';
  v_device_replacement text := 'p_device_id';
  v_family_anchor text := E'    where relation.event_id=v_event_id\n      and relation.scope_partition_id=v_new_partition\n      and (relation.child_role=''child_dependent'' or exists (';
  v_family_replacement text := E'    where relation.event_id=v_event_id\n'
    || E'      and relation.scope_partition_id=v_new_partition\n'
    || E'      and exists (\n'
    || E'        select 1\n'
    || E'        from reservations.bookings guardian_booking\n'
    || E'        join reservations.participants guardian_participant\n'
    || E'          on guardian_participant.id=guardian_booking.participant_id\n'
    || E'        where guardian_booking.event_id=v_event_id\n'
    || E'          and guardian_booking.lifecycle_status=''active''\n'
    || E'          and guardian_participant.person_id=relation.guardian_person_id\n'
    || E'      )\n'
    || E'      and (relation.child_role=''child_dependent'' or exists (';
begin
  select pg_get_functiondef(
    'reservations_private.link_standalone_event_to_conference(uuid,jsonb)'::regprocedure
  ) into v_definition;

  if v_definition is null
     or position(v_family_anchor in v_definition)=0
     or position(v_family_replacement in v_definition)>0
     or position(v_device_token in v_definition)=0
     or position('set_conference_participation_guardian' in v_definition)=0 then
    raise exception 'RESERVATIONS_GUARDIAN_ACTIVE_PARENT_PATCH_PRECONDITION_FAILED'
      using errcode='55000';
  end if;

  v_definition:=replace(v_definition,v_family_anchor,v_family_replacement);
  v_definition:=replace(v_definition,v_device_token,v_device_replacement);

  if position(v_family_replacement in v_definition)=0
     or position(v_device_token in v_definition)>0
     or position('guardian_booking.lifecycle_status=''active''' in v_definition)=0
     or position('set_conference_participation_guardian' in v_definition)=0 then
    raise exception 'RESERVATIONS_GUARDIAN_ACTIVE_PARENT_PATCH_POSTCONDITION_FAILED'
      using errcode='55000';
  end if;

  execute v_definition;
end
$patch$;

commit;
