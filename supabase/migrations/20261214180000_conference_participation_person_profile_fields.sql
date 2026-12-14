do $migration$
declare
  v_def text;
  v_marker constant text := '''gender'',person.gender,''dateOfBirth'',person.date_of_birth,''church'',person.church)';
begin
  v_def := pg_get_functiondef('public.list_conference_participations(uuid,uuid)'::regprocedure);
  if position('''serviceSector'',person.service_sector' in v_def)=0 then
    if position(v_marker in v_def)=0 then raise exception 'PARTICIPATION_PERSON_MARKER_MISSING'; end if;
    v_def := replace(v_def, v_marker,
      '''gender'',person.gender,''dateOfBirth'',person.date_of_birth,''church'',person.church,''governorate'',person.governorate,''cityOrVillage'',person.city_or_village,''serviceSector'',person.service_sector,''serviceSectorOther'',person.service_sector_other)');
    execute v_def;
  end if;
end
$migration$;
