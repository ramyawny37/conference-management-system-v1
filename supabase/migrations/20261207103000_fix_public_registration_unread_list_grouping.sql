begin;

create or replace function reservations_private.list_public_registration_requests(
 p_device_id uuid,p_event_id uuid,p_state text,p_limit integer
) returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare v_context jsonb;v_actor uuid;v_limit integer:=coalesce(p_limit,100);
begin
 if p_event_id is null or v_limit<1 or v_limit>500 or (p_state is not null and p_state not in('unread','submitted','under_review','approved','rejected','waitlisted')) then
  raise exception 'PUBLIC_REGISTRATION_ADMIN_ARGUMENT_INVALID' using errcode='22023';
 end if;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.booking.create');
 v_actor:=(v_context->>'actorUserId')::uuid;
 if v_actor is null then raise exception 'PUBLIC_REGISTRATION_ADMIN_ACTOR_REQUIRED' using errcode='42501';end if;
 return (
  select coalesce(jsonb_agg(jsonb_build_object(
   'requestId',r.id,'reference',r.request_reference,'state',r.state,'revision',r.revision,
   'fullName',r.submitted_full_name,'phone',r.submitted_phone,'bookingTypeId',r.booking_type_id,
   'bookingTypeName',bt.name,'submittedAt',r.submitted_at,'updatedAt',r.updated_at
  ) order by r.submitted_at,r.id),'[]'::jsonb)
  from (
   select request.*
   from reservations.public_registration_requests request
   where request.event_id=p_event_id
    and (p_state is null
      or (p_state<>'unread' and request.state=p_state)
      or (p_state='unread' and exists(
       select 1 from platform.notification_events e
       join platform.notification_recipients nr on nr.notification_event_id=e.id
       where nr.user_id=v_actor and nr.read_at is null
        and e.event_type='reservations.public_registration.submitted'
        and e.module_key='reservations' and e.resource_type='public_registration_request'
        and e.resource_id=request.id::text
        and platform_private.notification_user_is_authorized(v_actor,e.module_key,e.scope_type,e.scope_id)
      )))
   order by request.submitted_at,request.id limit v_limit
  ) r
  join reservations.booking_types bt on bt.id=r.booking_type_id and bt.event_id=r.event_id
 );
end
$function$;

revoke all on function reservations_private.list_public_registration_requests(uuid,uuid,text,integer) from public,anon,authenticated,service_role;

commit;
