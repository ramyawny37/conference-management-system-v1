-- Air conditioning is switched on and off by hand per room, per conference. Each room assignment keeps its own
-- operating periods (start day, optional end day). A period without an end runs to the end of the conference.
-- Pricing stays in the accounts configuration; this is the operational record the accounts and reports read.
alter table public.conference_room_assignments
  add column if not exists ac_periods jsonb not null default '[]'::jsonb;
alter table public.conference_room_assignments drop constraint if exists conference_room_assignments_ac_periods_check;
alter table public.conference_room_assignments add constraint conference_room_assignments_ac_periods_check
  check (jsonb_typeof(ac_periods)='array');

create or replace function platform_private.set_room_air_conditioning_periods(p_conference uuid,p_room uuid,p_periods jsonb,p_expected bigint,p_actor uuid)
returns public.conference_room_assignments
language plpgsql security definer set search_path='' as $$
declare v_duration integer; v_item jsonb; v_start integer; v_end integer; v_prev_end integer:=0; v_open boolean:=false; v_clean jsonb:='[]'::jsonb; v_assignment public.conference_room_assignments%rowtype;
begin
  if p_periods is null or jsonb_typeof(p_periods)<>'array' or jsonb_array_length(p_periods)>60 then raise exception 'ACCOMMODATION_AC_PERIODS_INVALID' using errcode='22023'; end if;
  v_duration:=platform_private.conference_accommodation_duration(p_conference);
  select * into v_assignment from public.conference_room_assignments where conference_id=p_conference and room_id=p_room for update;
  if not found then raise exception 'ROOM_ASSIGNMENT_NOT_FOUND' using errcode='P0002'; end if;
  if v_assignment.revision<>p_expected then raise exception 'ROOM_ASSIGNMENT_REVISION_CONFLICT' using errcode='40001'; end if;
  for v_item in select value from jsonb_array_elements(p_periods) order by (value->>'startDay')::integer loop
    perform platform_private.require_exact_jsonb_keys(v_item,array['startDay','endDay']);
    if jsonb_typeof(v_item->'startDay') is distinct from 'number' or (v_item->'endDay' is not null and jsonb_typeof(v_item->'endDay') not in('number','null')) then raise exception 'ACCOMMODATION_AC_PERIODS_INVALID' using errcode='22023'; end if;
    v_start:=(v_item->>'startDay')::integer; v_end:=nullif(v_item->>'endDay','')::integer;
    if v_open or v_start<1 or v_start>v_duration or v_start<=v_prev_end or (v_end is not null and (v_end<v_start or v_end>v_duration)) then raise exception 'ACCOMMODATION_AC_PERIODS_INVALID' using errcode='22023'; end if;
    if v_end is null then v_open:=true; else v_prev_end:=v_end; end if;
    v_clean:=v_clean||jsonb_build_array(jsonb_build_object('startDay',v_start,'endDay',v_end));
  end loop;
  update public.conference_room_assignments set ac_periods=v_clean,revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor where id=v_assignment.id returning * into v_assignment;
  return v_assignment;
end $$;
revoke all on function platform_private.set_room_air_conditioning_periods(uuid,uuid,jsonb,bigint,uuid) from public,anon,authenticated,service_role;

do $patch$
declare d text; branch text;
begin
  d:=pg_get_functiondef('public.get_conference_accommodation(uuid,uuid)'::regprocedure);
  if position('''isClosed'',ra.is_closed,''closedDay'',ra.closed_day' in d)=0 then raise exception 'AC_PATCH_GET_ANCHOR_MISSING'; end if;
  execute replace(d,'''isClosed'',ra.is_closed,''closedDay'',ra.closed_day','''isClosed'',ra.is_closed,''closedDay'',ra.closed_day,''acPeriods'',ra.ac_periods');

  d:=pg_get_functiondef('public.mutate_conference_accommodation_operations(uuid,uuid,uuid,text,jsonb)'::regprocedure);
  if position('p_operation not in(''set_arrival'',''set_room_key'',''add_guardian_child'')' in d)=0
     or position('when p_operation=''set_room_key'' then ''conference.accommodation.room_key_updated'' else' in d)=0
     or position('if p_operation=''add_guardian_child'' then return public.add_conference_guardian_child_accommodation(p_device,p_operation_id,p_conference,p_args); end if;' in d)=0
  then raise exception 'AC_PATCH_OPERATIONS_ANCHOR_MISSING'; end if;
  d:=replace(d,'p_operation not in(''set_arrival'',''set_room_key'',''add_guardian_child'')','p_operation not in(''set_arrival'',''set_room_key'',''add_guardian_child'',''set_room_air_conditioning'')');
  d:=replace(d,'when p_operation=''set_room_key'' then ''conference.accommodation.room_key_updated'' else','when p_operation=''set_room_key'' then ''conference.accommodation.room_key_updated'' when p_operation=''set_room_air_conditioning'' then ''conference.accommodation.air_conditioning_updated'' else');
  branch:='if p_operation=''set_room_air_conditioning'' then
  perform platform_private.require_exact_jsonb_keys(p_args,array[''roomId'',''expectedRevision'',''periods'']);
  select * into assignment from public.conference_room_assignments where conference_id=p_conference and public.conference_room_assignments.room_id=(p_args->>''roomId'')::uuid;
  if not found then raise exception ''ROOM_ASSIGNMENT_NOT_FOUND'' using errcode=''P0002'';end if;
  old_values:=jsonb_build_object(''acPeriods'',assignment.ac_periods,''revision'',assignment.revision);
  assignment:=platform_private.set_room_air_conditioning_periods(p_conference,(p_args->>''roomId'')::uuid,p_args->''periods'',(p_args->>''expectedRevision'')::bigint,actor);
  result:=jsonb_build_object(''status'',''success'',''roomId'',assignment.room_id,''roomAssignmentId'',assignment.id,''revision'',assignment.revision,''acPeriods'',assignment.ac_periods);
  insert into platform.audit_events(actor_user_id,actor_device_authorization_id,domain,module,action,entity_type,entity_id,scope_type,scope_id,old_values,new_values,metadata,operation_id,source) values(actor,authz,''platform'',''conference'',''conference.accommodation.air_conditioning_updated'',''conference_room_assignment'',assignment.id,''conference'',p_conference,old_values,result,jsonb_build_object(''conferenceId'',p_conference,''roomId'',assignment.room_id,''permissionKey'',''conference.accommodation.manage'',''authoritySource'',ctx->>''authoritySource'',''grantId'',ctx->''grantId''),p_operation_id,''rpc'');
  return result;
 end if; ';
  d:=replace(d,'if p_operation=''add_guardian_child'' then return public.add_conference_guardian_child_accommodation(p_device,p_operation_id,p_conference,p_args); end if;',branch||'if p_operation=''add_guardian_child'' then return public.add_conference_guardian_child_accommodation(p_device,p_operation_id,p_conference,p_args); end if;');
  execute d;
end $patch$;
