do $migration$
declare
  v_def text;
  v_marker constant text := '  res:=p_resolutions->m.member_key::text; choice:=res->>''decision''; pid:=nullif(res->>''personId'','''')::uuid;';
begin
  v_def := pg_get_functiondef('reservations_private.decide_public_registration_family_request(uuid,uuid,uuid,bigint,text,jsonb,text)'::regprocedure);
  if position('PUBLIC_REGISTRATION_GUARDIAN_NOT_APPROVED' in v_def)=0 then
    if position(v_marker in v_def)=0 then raise exception 'FAMILY_DECISION_MARKER_MISSING'; end if;
    v_def := replace(v_def, v_marker, v_marker || E'\n' ||
      E'  if choice in(''reject'',''waitlist'') then\n' ||
      E'   update reservations.public_registration_request_members set review_state=case when choice=''reject'' then ''rejected'' else ''waitlisted'' end,decided_at=statement_timestamp(),decision_reason=nullif(btrim(coalesce(p_reason,'''')),'''') where id=m.id;\n' ||
      E'   continue;\n' ||
      E'  end if;\n' ||
      E'  if m.guardian_member_key is not null and not exists(select 1 from reservations.public_registration_request_members g where g.request_id=r.id and g.member_key=m.guardian_member_key and g.review_state=''approved'') then raise exception ''PUBLIC_REGISTRATION_GUARDIAN_NOT_APPROVED'' using errcode=''22023''; end if;');
    execute v_def;
  end if;
end
$migration$;
