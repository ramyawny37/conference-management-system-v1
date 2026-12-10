-- A room's fixed features live in the central house directory: whether it has air conditioning and whether its
-- bathroom is inside or outside. Existing rooms keep today's behaviour (air conditioning available, bathroom unset).
-- The accommodation page shows the air conditioning control only for rooms that have air conditioning.
alter table public.conference_accommodation_rooms
  add column if not exists has_air_conditioning boolean not null default true,
  add column if not exists bathroom_type text;
alter table public.conference_accommodation_rooms drop constraint if exists conference_accommodation_rooms_bathroom_type_ck;
alter table public.conference_accommodation_rooms add constraint conference_accommodation_rooms_bathroom_type_ck
  check (bathroom_type is null or bathroom_type in ('internal','external'));

do $patch$
declare d text;
begin
  d:=pg_get_functiondef('public.list_conference_houses(uuid)'::regprocedure);
  if position('''extraBedCapacity'',r.extra_bed_capacity,' in d)=0 then raise exception 'ROOM_FEATURES_PATCH_LIST_ANCHOR_MISSING'; end if;
  execute replace(d,'''extraBedCapacity'',r.extra_bed_capacity,','''extraBedCapacity'',r.extra_bed_capacity,''hasAirConditioning'',r.has_air_conditioning,''bathroomType'',r.bathroom_type,');

  d:=pg_get_functiondef('public.get_conference_accommodation(uuid,uuid)'::regprocedure);
  if position('''baseCapacity'',r.base_capacity,' in d)=0 then raise exception 'ROOM_FEATURES_PATCH_GET_ANCHOR_MISSING'; end if;
  execute replace(d,'''baseCapacity'',r.base_capacity,','''baseCapacity'',r.base_capacity,''hasAirConditioning'',r.has_air_conditioning,''bathroomType'',r.bathroom_type,');

  d:=pg_get_functiondef('public.mutate_conference_house_directory(uuid,uuid,text,jsonb)'::regprocedure);
  if position('extra_bed_capacity,notes,position,created_by,updated_by) values(parent_id,' in d)=0
     or position('nullif(btrim(p_args->>''notes''),''''),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;' in d)=0
     or position('notes=nullif(btrim(p_args->>''notes''),''''),position=coalesce' in d)=0
  then raise exception 'ROOM_FEATURES_PATCH_MUTATE_ANCHOR_MISSING'; end if;
  d:=replace(d,'extra_bed_capacity,notes,position,created_by,updated_by) values(parent_id,','extra_bed_capacity,notes,has_air_conditioning,bathroom_type,position,created_by,updated_by) values(parent_id,');
  d:=replace(d,'nullif(btrim(p_args->>''notes''),''''),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;','nullif(btrim(p_args->>''notes''),''''),coalesce((p_args->>''hasAirConditioning'')::boolean,true),nullif(p_args->>''bathroomType'',''''),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;');
  d:=replace(d,'notes=nullif(btrim(p_args->>''notes''),''''),position=coalesce','notes=nullif(btrim(p_args->>''notes''),''''),has_air_conditioning=coalesce((p_args->>''hasAirConditioning'')::boolean,has_air_conditioning),bathroom_type=case when p_args ? ''bathroomType'' then nullif(p_args->>''bathroomType'','''') else bathroom_type end,position=coalesce');
  execute d;

  d:=pg_get_functiondef('platform_private.set_room_air_conditioning_periods(uuid,uuid,jsonb,bigint,uuid)'::regprocedure);
  if position('if v_assignment.revision<>p_expected then raise exception ''ROOM_ASSIGNMENT_REVISION_CONFLICT'' using errcode=''40001''; end if;' in d)=0 then raise exception 'ROOM_FEATURES_PATCH_AC_ANCHOR_MISSING'; end if;
  execute replace(d,'if v_assignment.revision<>p_expected then raise exception ''ROOM_ASSIGNMENT_REVISION_CONFLICT'' using errcode=''40001''; end if;','if v_assignment.revision<>p_expected then raise exception ''ROOM_ASSIGNMENT_REVISION_CONFLICT'' using errcode=''40001''; end if;
  if jsonb_array_length(p_periods)>0 and exists(select 1 from public.conference_accommodation_rooms where id=p_room and not has_air_conditioning) then raise exception ''ROOM_HAS_NO_AIR_CONDITIONING'' using errcode=''22023''; end if;');
end $patch$;
