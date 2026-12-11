-- Rooms can record, for accommodation staff only, how many of their beds are upper bunk beds and how many are
-- pull-out floor beds. The counts are informational: they do not change room capacity or occupancy rules.
alter table public.conference_accommodation_rooms
  add column if not exists upper_bed_count integer not null default 0,
  add column if not exists floor_bed_count integer not null default 0;
alter table public.conference_accommodation_rooms drop constraint if exists conference_accommodation_rooms_bed_kind_counts_ck;
alter table public.conference_accommodation_rooms add constraint conference_accommodation_rooms_bed_kind_counts_ck
  check (upper_bed_count between 0 and 50 and floor_bed_count between 0 and 50);

do $patch$
declare d text;
begin
  d:=pg_get_functiondef('public.list_conference_houses(uuid)'::regprocedure);
  if position('''bathroomType'',r.bathroom_type,' in d)=0 then raise exception 'BED_KIND_PATCH_LIST_ANCHOR_MISSING'; end if;
  execute replace(d,'''bathroomType'',r.bathroom_type,','''bathroomType'',r.bathroom_type,''upperBedCount'',r.upper_bed_count,''floorBedCount'',r.floor_bed_count,');

  d:=pg_get_functiondef('public.get_conference_accommodation(uuid,uuid)'::regprocedure);
  if position('''bathroomType'',r.bathroom_type,' in d)=0 then raise exception 'BED_KIND_PATCH_GET_ANCHOR_MISSING'; end if;
  execute replace(d,'''bathroomType'',r.bathroom_type,','''bathroomType'',r.bathroom_type,''upperBedCount'',r.upper_bed_count,''floorBedCount'',r.floor_bed_count,');

  d:=pg_get_functiondef('public.mutate_conference_house_directory(uuid,uuid,text,jsonb)'::regprocedure);
  if position('has_air_conditioning,bathroom_type,position,created_by,updated_by) values(parent_id,' in d)=0
     or position('nullif(p_args->>''bathroomType'',''''),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;' in d)=0
     or position('else bathroom_type end,position=coalesce' in d)=0
  then raise exception 'BED_KIND_PATCH_MUTATE_ANCHOR_MISSING'; end if;
  d:=replace(d,'has_air_conditioning,bathroom_type,position,created_by,updated_by) values(parent_id,','has_air_conditioning,bathroom_type,upper_bed_count,floor_bed_count,position,created_by,updated_by) values(parent_id,');
  d:=replace(d,'nullif(p_args->>''bathroomType'',''''),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;','nullif(p_args->>''bathroomType'',''''),coalesce((p_args->>''upperBedCount'')::integer,0),coalesce((p_args->>''floorBedCount'')::integer,0),coalesce((p_args->>''position'')::integer,0),actor,actor) returning id into entity_id;');
  d:=replace(d,'else bathroom_type end,position=coalesce','else bathroom_type end,upper_bed_count=coalesce((p_args->>''upperBedCount'')::integer,upper_bed_count),floor_bed_count=coalesce((p_args->>''floorBedCount'')::integer,floor_bed_count),position=coalesce');
  execute d;
end $patch$;
