begin;

-- A late standalone-event link must project the event-scoped guardian/child
-- relationship as well as its bookings. Dependent children intentionally have
-- no booking; paid children are linked only when their booking is not deleted.
do $patch$
declare
  v_definition text;
  v_declaration_anchor text := '  v_actor uuid; v_result jsonb; v_booking_id uuid;';
  v_declaration_replacement text := '  v_actor uuid; v_result jsonb; v_booking_id uuid;'
    || E'\n  v_family reservations.event_guardian_children%rowtype;'
    || E'\n  v_guardian_participation public.conference_participations%rowtype;'
    || E'\n  v_child_participation public.conference_participations%rowtype;';
  v_loop_anchor text := E'  select * into v_new_event from reservations.events where id=v_event_id;';
  v_family_projection text := E'  -- Project explicit event-scoped family relationships after booking projection.\n'
    || E'  -- child_dependent has no booking by contract; child_paid must have a live booking.\n'
    || E'  for v_family in\n'
    || E'    select relation.*\n'
    || E'    from reservations.event_guardian_children relation\n'
    || E'    where relation.event_id=v_event_id\n'
    || E'      and relation.scope_partition_id=v_new_partition\n'
    || E'      and (relation.child_role=''child_dependent'' or exists (\n'
    || E'        select 1 from reservations.bookings child_booking\n'
    || E'        where child_booking.id=relation.child_booking_id\n'
    || E'          and child_booking.event_id=v_event_id\n'
    || E'          and child_booking.lifecycle_status in (''active'',''apologized'')\n'
    || E'      ))\n'
    || E'    order by relation.id\n'
    || E'  loop\n'
    || E'    select * into v_guardian_participation\n'
    || E'    from public.conference_participations\n'
    || E'    where conference_id=v_conference_id and person_id=v_family.guardian_person_id;\n'
    || E'    if not found or v_guardian_participation.status<>''active''\n'
    || E'       or v_guardian_participation.guardian_participation_id is not null then\n'
    || E'      raise exception ''RESERVATIONS_LINK_GUARDIAN_PARTICIPATION_REQUIRED'' using errcode=''23514'';\n'
    || E'    end if;\n'
    || E'    select * into v_child_participation\n'
    || E'    from public.conference_participations\n'
    || E'    where conference_id=v_conference_id and person_id=v_family.child_person_id;\n'
    || E'    if not found and v_family.child_role=''child_dependent'' then\n'
    || E'      perform public.create_conference_participation(\n'
    || E'        v_device_id,\n'
    || E'        extensions.uuid_generate_v5(v_operation_id,''guardian-child-participation:''||v_family.id::text),\n'
    || E'        v_conference_id,v_family.child_person_id\n'
    || E'      );\n'
    || E'      select * into v_child_participation from public.conference_participations\n'
    || E'      where conference_id=v_conference_id and person_id=v_family.child_person_id;\n'
    || E'    end if;\n'
    || E'    if v_child_participation.id is null then\n'
    || E'      raise exception ''RESERVATIONS_LINK_CHILD_PARTICIPATION_REQUIRED'' using errcode=''23514'';\n'
    || E'    end if;\n'
    || E'    if v_child_participation.guardian_participation_id is null then\n'
    || E'      perform public.set_conference_participation_guardian(\n'
    || E'        v_device_id,\n'
    || E'        extensions.uuid_generate_v5(v_operation_id,''guardian-child-link:''||v_family.id::text),\n'
    || E'        v_child_participation.id,v_child_participation.revision,v_guardian_participation.id\n'
    || E'      );\n'
    || E'    elsif v_child_participation.guardian_participation_id is distinct from v_guardian_participation.id then\n'
    || E'      raise exception ''RESERVATIONS_LINK_CHILD_GUARDIAN_CONFLICT'' using errcode=''23514'';\n'
    || E'    end if;\n'
    || E'  end loop;\n';
begin
  select pg_get_functiondef(
    'reservations_private.link_standalone_event_to_conference(uuid,jsonb)'::regprocedure
  ) into v_definition;

  if v_definition is null
     or position(v_declaration_anchor in v_definition)=0
     or position(v_loop_anchor in v_definition)=0
     or position('reservations.event_guardian_children' in v_definition)>0
     or position('lifecycle_status in (''active'',''apologized'')' in v_definition)=0
     or position('extensions.uuid_generate_v5(v_operation_id,v_booking_id::text)' in v_definition)=0 then
    raise exception 'RESERVATIONS_LATE_LINK_GUARDIAN_CHILD_PRECONDITION_FAILED' using errcode='55000';
  end if;

  v_definition:=replace(v_definition,v_declaration_anchor,v_declaration_replacement);
  v_definition:=replace(v_definition,v_loop_anchor,v_family_projection||v_loop_anchor);

  if position('for v_family in' in v_definition)=0
     or position('RESERVATIONS_LINK_GUARDIAN_PARTICIPATION_REQUIRED' in v_definition)=0
     or position('set_conference_participation_guardian' in v_definition)=0 then
    raise exception 'RESERVATIONS_LATE_LINK_GUARDIAN_CHILD_POSTCONDITION_FAILED' using errcode='55000';
  end if;

  execute v_definition;
end
$patch$;

commit;
