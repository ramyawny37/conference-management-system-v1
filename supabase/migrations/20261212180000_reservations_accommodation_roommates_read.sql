begin;
do $$
declare d text; marker text; addition text;
begin
 select pg_get_functiondef('reservations_private.read_scoped(uuid,text,jsonb)'::regprocedure) into d;
 marker:='''keyHolderEligible'',cp.id is not null and cp.guardian_participation_id is null';
 if position(marker in d)=0 then raise exception 'RESERVATIONS_ACCOMMODATION_ROOMMATES_PRECONDITION_FAILED' using errcode='55000'; end if;
 if position('''roommates''' in d)>0 then return; end if;
 addition:=marker||$add$,
    'roommates',(
     select coalesce(jsonb_agg(jsonb_build_object(
      'occupancyId',x.id,'fullName',pp.full_name,'phone',pp.phone,
      'arrived',x.arrived_at is not null,
      'isKeyHolder',x.id=ra.key_holder_occupancy_id,
      'isSelf',x.id=o.id,
      'keyHolderEligible',cp2.guardian_participation_id is null
     ) order by pp.full_name,x.id),'[]'::jsonb)
     from public.conference_accommodation_occupancies x
     join public.conference_participations cp2 on cp2.id=x.participation_id
     join platform.people pp on pp.id=cp2.person_id
     where r.id is not null and x.room_id=r.id and x.conference_id=e.conference_id
       and x.arrival_day<=platform_private.conference_operational_day(e.conference_id)
       and coalesce(x.leave_day,platform_private.conference_accommodation_duration(e.conference_id)+1)>platform_private.conference_operational_day(e.conference_id)
    )$add$;
 d:=replace(d,marker,addition);
 execute d;
end $$;
commit;
