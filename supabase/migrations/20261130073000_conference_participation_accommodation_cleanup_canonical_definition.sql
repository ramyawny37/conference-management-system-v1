begin;

-- Canonical owner contract: apology preserves consumed stay history; deletion removes every occupancy before participation deletion.
CREATE OR REPLACE FUNCTION platform_private.cleanup_conference_accommodation_for_participation(p_participation_id uuid, p_actor_user_id uuid, p_device_authorization_id uuid, p_authority_context jsonb, p_cause text, p_operation_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  item public.conference_accommodation_occupancies%rowtype;
  first_changed uuid; effective_day integer; conference_start date; conference_days integer;
begin
  if p_cause not in('accommodation_removed','participation_apologized','participation_deleted') then
    raise exception 'PARTICIPATION_ACCOMMODATION_CLEANUP_CAUSE_INVALID' using errcode='22023';
  end if;
  select c.start_date,(c.end_date-c.start_date+1)::integer into conference_start,conference_days
  from public.conference_participations p join public.conferences c on c.id=p.conference_id
  where p.id=p_participation_id;
  if conference_start is null then return null; end if;
  effective_day:=greatest(1,least(conference_days+1,(current_date-conference_start+1)::integer));
  for item in
    select * from public.conference_accommodation_occupancies
    where participation_id=p_participation_id order by room_id,arrival_day,id for update
  loop
    if p_cause in('accommodation_removed','participation_deleted') then
      delete from public.conference_accommodation_occupancies where id=item.id;
    elsif item.arrival_day>=effective_day then
      delete from public.conference_accommodation_occupancies where id=item.id;
    elsif coalesce(item.leave_day,conference_days+1)>effective_day then
      update public.conference_accommodation_occupancies
      set leave_day=effective_day,revision=revision+1,updated_at=statement_timestamp(),updated_by=p_actor_user_id
      where id=item.id;
    else
      continue;
    end if;
    first_changed:=coalesce(first_changed,item.id);
    insert into platform.audit_events(
      actor_user_id,actor_device_authorization_id,domain,module,action,entity_type,entity_id,
      scope_type,old_values,new_values,metadata,operation_id,source)
    values(p_actor_user_id,p_device_authorization_id,'platform','conference',
      'conference.accommodation.participation_cleanup','accommodation_occupancy',item.id,'platform',
      to_jsonb(item),null,jsonb_build_object('conferenceId',item.conference_id,
      'participationId',p_participation_id,'occupancyId',item.id,'previousRoomId',item.room_id,
      'effectiveDay',effective_day,'cause',p_cause,'administrativeCorrection',p_cause='accommodation_removed',
      'permissionKey',case when p_cause='accommodation_removed' then 'conference.accommodation.manage' else 'conference.people.manage' end,
      'authoritySource',p_authority_context->>'authoritySource','grantId',p_authority_context->'grantId'),
      p_operation_id,'rpc');
  end loop;
  return first_changed;
end $function$
;

do $verify$
declare x text:=pg_get_functiondef('platform_private.cleanup_conference_accommodation_for_participation(uuid,uuid,uuid,jsonb,text,uuid)'::regprocedure);
begin
 if position('if p_cause in(''accommodation_removed'',''participation_deleted'') then' in x)=0
    or position('elsif item.arrival_day>=effective_day then' in x)=0
    or position('participation_apologized' in x)=0
    or position('conference.accommodation.participation_cleanup' in x)=0 then
   raise exception 'CONFERENCE_PARTICIPATION_ACCOMMODATION_CLEANUP_CANONICAL_DEFINITION_FAILED';
 end if;
end $verify$;

commit;
