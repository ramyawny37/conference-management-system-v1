begin;
drop function if exists reservations_private.list_public_registration_requests(uuid,uuid,text,integer);
create function reservations_private.list_public_registration_requests(p_device_id uuid,p_event_id uuid,p_state text,p_search text,p_limit integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_context jsonb;v_actor uuid;v_limit integer:=coalesce(p_limit,100);v_search text:=nullif(btrim(coalesce(p_search,'')),'');v_phone_search text:=platform_private.person_phone_key(p_search);
begin
 if p_event_id is null or v_limit<1 or v_limit>500 or length(coalesce(v_search,''))>100 or (p_state is not null and p_state not in('unread','submitted','under_review','approved','rejected','waitlisted')) then raise exception 'PUBLIC_REGISTRATION_ADMIN_ARGUMENT_INVALID' using errcode='22023';end if;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.booking.create');v_actor:=(v_context->>'actorUserId')::uuid;
 if v_actor is null then raise exception 'PUBLIC_REGISTRATION_ADMIN_ACTOR_REQUIRED' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('requestId',r.id,'reference',r.request_reference,'state',r.state,'revision',r.revision,'fullName',r.submitted_full_name,'phone',r.submitted_phone,'bookingTypeId',r.booking_type_id,'bookingTypeName',bt.name,'submittedAt',r.submitted_at,'updatedAt',r.updated_at) order by r.submitted_at,r.id),'[]'::jsonb)
 from (select request.* from reservations.public_registration_requests request
   where request.event_id=p_event_id and request.source='public'
    and (v_search is null or position(lower(v_search) in lower(coalesce(request.submitted_full_name,'')))>0 or position(lower(v_search) in lower(coalesce(request.request_reference,'')))>0 or (v_phone_search<>'' and position(v_phone_search in platform_private.person_phone_key(request.submitted_phone))>0))
    and (p_state is null or (p_state<>'unread' and request.state=p_state) or (p_state='unread' and exists(select 1 from platform.notification_events e join platform.notification_recipients nr on nr.notification_event_id=e.id where nr.user_id=v_actor and nr.read_at is null and e.event_type='reservations.public_registration.submitted' and e.module_key='reservations' and e.resource_type='public_registration_request' and e.resource_id=request.id::text and platform_private.notification_user_is_authorized(v_actor,e.module_key,e.scope_type,e.scope_id))))
   order by request.submitted_at,request.id limit v_limit) r
 join reservations.booking_types bt on bt.id=r.booking_type_id and bt.event_id=r.event_id);
end $$;
revoke all on function reservations_private.list_public_registration_requests(uuid,uuid,text,text,integer) from public,anon,authenticated,service_role;
do $patch$
declare v_oid oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;v_def text;
v_old text:=E'    when \'list_public_registration_requests\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_event_id\',\'p_state\',\'p_limit\']);\n      return reservations_private.list_public_registration_requests(v_session.device_id,(p_args->>\'p_event_id\')::uuid,nullif(p_args->>\'p_state\',\'\'),(p_args->>\'p_limit\')::integer);';
v_new text:=E'    when \'list_public_registration_requests\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_event_id\',\'p_state\',\'p_limit\'],array[\'p_search\']);\n      return reservations_private.list_public_registration_requests(v_session.device_id,(p_args->>\'p_event_id\')::uuid,nullif(p_args->>\'p_state\',\'\'),nullif(p_args->>\'p_search\',\'\'),(p_args->>\'p_limit\')::integer);';
begin select pg_get_functiondef(v_oid) into v_def;if position(v_old in v_def)=0 then raise exception 'PUBLIC_REGISTRATION_REQUEST_SEARCH_DISPATCH_ANCHOR_MISMATCH';end if;execute replace(v_def,v_old,v_new);end $patch$;
commit;
