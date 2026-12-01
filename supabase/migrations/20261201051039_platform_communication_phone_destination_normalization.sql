create or replace function platform_private.normalize_communication_phone_destination(p_value text)
returns text language plpgsql immutable parallel safe set search_path='' as $function$
declare v_value text;
begin
 v_value:=pg_catalog.translate(pg_catalog.btrim(coalesce(p_value,'')),'٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹','01234567890123456789');
 v_value:=pg_catalog.regexp_replace(v_value,'[[:space:]()\-]','','g');
 if v_value ~ '^00[0-9]+$' then v_value:='+'||pg_catalog.substr(v_value,3);
 elsif v_value ~ '^01[0125][0-9]{8}$' then v_value:='+20'||pg_catalog.substr(v_value,2);
 elsif v_value ~ '^20[0-9]{10}$' then v_value:='+'||v_value; end if;
 if v_value !~ '^\+[1-9][0-9]{7,14}$' then raise exception 'COMMUNICATION_PHONE_DESTINATION_INVALID' using errcode='22023';end if;
 return v_value;
end $function$;
revoke all on function platform_private.normalize_communication_phone_destination(text) from public,anon,authenticated;
grant execute on function platform_private.normalize_communication_phone_destination(text) to service_role;

create or replace function platform_private.stage_public_registration_invitation(p_device_id uuid,p_operation_id uuid,p_event_id uuid,p_phone text,p_custom_message text default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare v_context jsonb;v_event reservations.events%rowtype;v_channel reservations.public_registration_channels%rowtype;v_snapshot jsonb;v_draft jsonb;v_notification_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_phone text;v_dedupe text;
begin
 if p_operation_id is null or p_event_id is null or char_length(coalesce(p_custom_message,''))>1000 then raise exception 'COMMUNICATION_INVITATION_ARGUMENT_INVALID' using errcode='22023';end if;
 begin v_phone:=platform_private.normalize_communication_phone_destination(p_phone);exception when sqlstate '22023' then raise exception 'COMMUNICATION_INVITATION_ARGUMENT_INVALID' using errcode='22023';end;
 v_context:=reservations_private.resolve_event_scope(p_device_id,p_event_id,'reservations.communication.manage');
 select * into v_event from reservations.events where id=(v_context->>'eventId')::uuid;
 select * into v_channel from reservations.public_registration_channels where event_id=v_event.id;
 if v_event.id is null or v_channel.public_id is null then raise exception 'PUBLIC_REGISTRATION_NOT_CONFIGURED' using errcode='22023';end if;
 v_snapshot:=platform_private.communication_source_snapshot('event_invitation',v_event.id::text);
 v_draft:=platform_private.render_current_communication_draft('event_invitation',v_event.id::text,'invitation.manual',jsonb_strip_nulls(jsonb_build_object('customMessage',nullif(btrim(coalesce(p_custom_message,'')),''),'inviteImagePath',v_channel.invite_image_path)));
 v_dedupe:='communication-invitation:'||p_operation_id::text||':whatsapp';
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key) values('reservations.invitation_candidate','reservations','event',v_event.id::text,'event',v_event.id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe) on conflict(dedupe_key) do nothing returning id into v_notification_event_id;
 if v_notification_event_id is null then select id into v_notification_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_notification_event_id,'phone',v_phone) on conflict do nothing;
 select id into v_destination_id from platform.notification_destinations where notification_event_id=v_notification_event_id and destination_kind='phone' and destination=v_phone;
 v_intent_id:=platform_private.create_staged_communication_intent(v_notification_event_id,v_event.id,'event_invitation',v_event.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,v_destination_id,v_phone,'whatsapp','invitation.manual',v_draft);
 return jsonb_build_object('communicationIntentId',v_intent_id);
end $function$;
