begin;
create or replace function platform_private.communication_source_snapshot(p_source_type text,p_source_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare payload jsonb;revision_value bigint;
begin
 if p_source_type='public_registration_request' then select r.revision,jsonb_build_object('state',r.state,'decisionReason',r.decision_reason,'submittedPhone',r.submitted_phone,'bookingTypeId',r.booking_type_id) into revision_value,payload from reservations.public_registration_requests r where r.id=p_source_id::uuid;
 elsif p_source_type='event_invitation' then select greatest(e.revision,c.revision),jsonb_build_object('eventName',e.name,'startDate',e.start_date,'endDate',e.end_date,'location',e.location,'publicId',c.public_id,'inviteImagePath',c.invite_image_path,'channelRevision',c.revision) into revision_value,payload from reservations.events e join reservations.public_registration_channels c on c.event_id=e.id where e.id=p_source_id::uuid;
 elsif p_source_type in('booking','booking_type') then select b.revision,jsonb_build_object('bookingTypeId',b.booking_type_id,'bookingTypeName',b.booking_type_name_snapshot,'price',b.price_snapshot,'lifecycleStatus',b.lifecycle_status) into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 elsif p_source_type='payment_state' then select b.revision,jsonb_build_object('lifecycleStatus',b.lifecycle_status,'paymentState',(select jsonb_build_object('count',count(*),'amount',coalesce(sum(p.amount) filter(where p.status='active'),0),'latestChange',greatest(max(p.created_at),max(p.voided_at))) from reservations.payments p where p.booking_id=b.id)) into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 elsif p_source_type='accommodation' then
  select greatest(b.revision,coalesce(cp.revision,0),coalesce(o.revision,0)),jsonb_build_object('conferenceId',e.conference_id,'participationId',cp.id,'participationStatus',cp.status,'occupancyId',o.id,'roomId',o.room_id,'occupancyRevision',o.revision)
  into revision_value,payload from reservations.bookings b join reservations.events e on e.id=b.event_id join reservations.participants rp on rp.id=b.participant_id
  left join public.conference_participations cp on cp.conference_id=e.conference_id and cp.person_id=rp.person_id
  left join lateral (select x.id,x.room_id,x.revision from public.conference_accommodation_occupancies x where x.conference_id=e.conference_id and x.participation_id=cp.id order by x.arrival_day desc,x.id limit 1) o on true where b.id=p_source_id::uuid;
 else raise exception 'COMMUNICATION_SOURCE_TYPE_UNSUPPORTED' using errcode='22023';end if;
 if payload is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('revision',greatest(coalesce(revision_value,1),1),'fingerprint',encode(extensions.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex'),'dependencies',payload);
end $function$;
revoke all on function platform_private.communication_source_snapshot(text,text) from public,anon,authenticated,service_role;

create or replace function platform_private.prepare_accommodation_communications(p_device_id uuid,p_operation_id uuid,p_event_id uuid,p_booking_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_context jsonb;v_event reservations.events%rowtype;v_channel reservations.public_registration_channels%rowtype;v_booking reservations.bookings%rowtype;v_participant reservations.participants%rowtype;v_snapshot jsonb;v_draft jsonb;v_phone text;v_last_fingerprint text;v_notification_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_dedupe text;v_results jsonb:='[]'::jsonb;v_status text;v_staged int:=0;v_up_to_date int:=0;v_not_accommodated int:=0;v_invalid_phone int:=0;v_public_unavailable int:=0;v_total int:=0;rec record;
begin
 if p_operation_id is null or p_event_id is null then raise exception 'COMMUNICATION_ACCOMMODATION_ARGUMENT_INVALID' using errcode='22023';end if;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.manage');select * into v_event from reservations.events where id=(v_context->>'eventId')::uuid;
 if v_event.conference_id is null or v_event.scope_type<>'conference' then raise exception 'COMMUNICATION_ACCOMMODATION_CONFERENCE_REQUIRED' using errcode='22023';end if;
 if platform_private.communication_policy_mode(v_event.id,'accommodation.updated')='off' then raise exception 'COMMUNICATION_ACCOMMODATION_POLICY_OFF' using errcode='22023';end if;
 if platform_private.communication_policy_mode(v_event.id,'accommodation.updated')='auto' then raise exception 'COMMUNICATION_ACCOMMODATION_REVIEW_REQUIRED' using errcode='22023';end if;
 select * into v_channel from reservations.public_registration_channels where event_id=v_event.id;
 for rec in select b.id booking_id from reservations.bookings b where b.event_id=v_event.id and b.lifecycle_status='active' and b.deleted_at is null and(p_booking_id is null or b.id=p_booking_id) order by b.created_at,b.id loop
  v_total:=v_total+1;v_status:=null;v_phone:=null;v_last_fingerprint:=null;v_intent_id:=null;select * into v_booking from reservations.bookings where id=rec.booking_id;select * into v_participant from reservations.participants where id=v_booking.participant_id;v_snapshot:=platform_private.communication_source_snapshot('accommodation',v_booking.id::text);
  if coalesce(v_snapshot->'dependencies'->>'occupancyId','')='' then v_status:='not_accommodated';v_not_accommodated:=v_not_accommodated+1;
  elsif v_channel.public_id is null or not coalesce(v_channel.show_accommodation,false) then v_status:='public_followup_unavailable';v_public_unavailable:=v_public_unavailable+1;
  else
   begin v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);exception when sqlstate '22023' then v_phone:=null;end;
   if v_phone is null then v_status:='invalid_phone';v_invalid_phone:=v_invalid_phone+1;
   else
    select i.dependency_fingerprint into v_last_fingerprint from platform.communication_intents i join platform.notification_channel_deliveries d on d.notification_event_id=i.notification_event_id and d.destination_id=i.destination_id and d.channel=i.intended_channel where i.event_id=v_event.id and i.source_aggregate_type='accommodation' and i.source_aggregate_id=v_booking.id::text and i.message_purpose='accommodation.updated' and d.status in('sent','delivered','read') order by coalesce(d.read_at,d.delivered_at,d.sent_at,d.created_at) desc,d.id desc limit 1;
    if v_last_fingerprint=v_snapshot->>'fingerprint' then v_status:='up_to_date';v_up_to_date:=v_up_to_date+1;
    else
     v_draft:=platform_private.render_current_communication_draft('accommodation',v_booking.id::text,'accommodation.updated','{}'::jsonb);v_dedupe:='communication-accommodation:'||p_operation_id::text||':'||v_booking.id::text||':whatsapp';
     insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key) values('reservations.accommodation_candidate','reservations','booking',v_booking.id::text,'event',v_event.id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe) on conflict(dedupe_key) do nothing returning id into v_notification_event_id;
     if v_notification_event_id is null then select id into v_notification_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
     insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_notification_event_id,'phone',v_phone) on conflict do nothing;select id into v_destination_id from platform.notification_destinations where notification_event_id=v_notification_event_id and destination_kind='phone' and destination=v_phone;
     v_intent_id:=platform_private.create_staged_communication_intent(v_notification_event_id,v_event.id,'accommodation',v_booking.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text||':'||v_booking.id::text,v_destination_id,v_phone,'whatsapp','accommodation.updated',v_draft);v_status:='staged';v_staged:=v_staged+1;
    end if;
   end if;
  end if;
  v_results:=v_results||jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('bookingId',v_booking.id,'participantName',v_participant.full_name,'status',v_status,'communicationIntentId',v_intent_id)));
 end loop;
 if p_booking_id is not null and v_total=0 then raise exception 'RESERVATIONS_BOOKING_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('eventId',v_event.id,'mode',case when p_booking_id is null then 'bulk' else 'individual' end,'summary',jsonb_build_object('total',v_total,'staged',v_staged,'upToDate',v_up_to_date,'notAccommodated',v_not_accommodated,'invalidPhone',v_invalid_phone,'publicFollowupUnavailable',v_public_unavailable),'results',v_results);
end $function$;
revoke all on function platform_private.prepare_accommodation_communications(uuid,uuid,uuid,uuid) from public,anon,authenticated,service_role;
do $route$ declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;n text;anchor text:=E'    when \'list_communication_intents\' then';injection text:=E'    when \'prepare_accommodation_communications\' then\n      perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_event_id\',\'p_booking_id\']);\n      return platform_private.prepare_accommodation_communications(v_session.device_id,(p_args->>\'p_operation_id\')::uuid,(p_args->>\'p_event_id\')::uuid,nullif(p_args->>\'p_booking_id\',\'\')::uuid);\n    when \'list_communication_intents\' then';begin select pg_get_functiondef(o) into d;if position('prepare_accommodation_communications' in d)>0 then return;end if;if position(anchor in d)=0 then raise exception 'COMMUNICATION_ACCOMMODATION_DISPATCH_ANCHOR_MISMATCH';end if;n:=replace(d,anchor,injection);execute n;end $route$;
do $verify$ declare d text:=pg_get_functiondef('platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure);begin if position('prepare_accommodation_communications' in d)=0 then raise exception 'COMMUNICATION_ACCOMMODATION_DISPATCH_MISSING';end if;end $verify$;
commit;
