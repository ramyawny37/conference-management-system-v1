begin;

drop function reservations.public_registration_recover_family(uuid,text,text,date,bytea,bytea);

create function reservations.public_registration_recover_family(
 p_public_id uuid,p_full_name text,p_phone text,p_date_of_birth date,
 p_endpoint text,p_p256dh text,p_auth text,p_new_tracking_secret_digest bytea,p_fingerprint_digest bytea
) returns jsonb language plpgsql security definer set search_path='' as $function$
declare
 v_channel reservations.public_registration_channels%rowtype;
 v_request reservations.public_registration_requests%rowtype;
 v_matches integer;
begin
 if nullif(btrim(p_full_name),'') is null or char_length(btrim(p_full_name))>200
    or nullif(btrim(p_phone),'') is null or p_date_of_birth is null
    or char_length(coalesce(p_endpoint,'')) not between 20 and 4096
    or char_length(coalesce(p_p256dh,'')) not between 20 and 512
    or char_length(coalesce(p_auth,'')) not between 8 and 256
    or p_new_tracking_secret_digest is null or octet_length(p_new_tracking_secret_digest)<>32
 then raise exception 'PUBLIC_REGISTRATION_RECOVERY_INVALID' using errcode='22023'; end if;

 select * into v_channel from reservations.public_registration_channels
 where public_id=p_public_id and enabled for key share;
 if not found then raise exception 'PUBLIC_REGISTRATION_NOT_FOUND' using errcode='P0002'; end if;
 perform reservations_private.public_registration_rate_limit(v_channel.id,p_fingerprint_digest,8);

 select count(*) into v_matches
 from reservations.public_registration_requests r
 where r.channel_id=v_channel.id
   and platform_private.person_name_key(r.submitted_full_name)=platform_private.person_name_key(p_full_name)
   and platform_private.person_phone_key(r.submitted_phone)=platform_private.person_phone_key(p_phone)
   and r.submitted_date_of_birth=p_date_of_birth;
 if v_matches<>1 then raise exception 'PUBLIC_REGISTRATION_RECOVERY_NOT_FOUND' using errcode='P0002'; end if;

 select r.* into v_request
 from reservations.public_registration_requests r
 where r.channel_id=v_channel.id
   and platform_private.person_name_key(r.submitted_full_name)=platform_private.person_name_key(p_full_name)
   and platform_private.person_phone_key(r.submitted_phone)=platform_private.person_phone_key(p_phone)
   and r.submitted_date_of_birth=p_date_of_birth
 for update;

 if not exists(
   select 1 from platform.notification_applicant_push_subscriptions s
   where s.request_id=v_request.id and s.active
     and s.endpoint=p_endpoint and s.p256dh=p_p256dh and s.auth_secret=p_auth
 ) then
   raise exception 'PUBLIC_REGISTRATION_RECOVERY_POSSESSION_REQUIRED' using errcode='42501';
 end if;

 update reservations.public_registration_requests
 set tracking_secret_digest=p_new_tracking_secret_digest,updated_at=statement_timestamp()
 where id=v_request.id;

 return jsonb_build_object('reference',v_request.request_reference,'state',v_request.state,'eventId',v_request.event_id);
end
$function$;

revoke all on function reservations.public_registration_recover_family(uuid,text,text,date,text,text,text,bytea,bytea) from public,anon,authenticated,service_role;

do $patch$
declare s text;
begin
 s:=pg_get_functiondef('public.public_registration_gateway(text,jsonb)'::regprocedure);
 s:=replace(s,
   'array[''dateOfBirth'',''fingerprintDigest'',''fullName'',''newTrackingSecretDigest'',''phone'',''publicId'']',
   'array[''auth'',''dateOfBirth'',''endpoint'',''fingerprintDigest'',''fullName'',''newTrackingSecretDigest'',''p256dh'',''phone'',''publicId'']');
 s:=replace(s,
   'p_args->>''fullName'',p_args->>''phone'',(p_args->>''dateOfBirth'')::date,decode(replace(p_args->>''newTrackingSecretDigest'',chr(92)||''x'',''''),''hex''),decode(replace(p_args->>''fingerprintDigest'',chr(92)||''x'',''''),''hex''))',
   'p_args->>''fullName'',p_args->>''phone'',(p_args->>''dateOfBirth'')::date,p_args->>''endpoint'',p_args->>''p256dh'',p_args->>''auth'',decode(replace(p_args->>''newTrackingSecretDigest'',chr(92)||''x'',''''),''hex''),decode(replace(p_args->>''fingerprintDigest'',chr(92)||''x'',''''),''hex''))');
 execute s;
end
$patch$;

do $guard$
declare s text:=pg_get_functiondef('public.public_registration_gateway(text,jsonb)'::regprocedure);
begin
 if position('PUBLIC_REGISTRATION_RECOVERY_POSSESSION_REQUIRED' in pg_get_functiondef('reservations.public_registration_recover_family(uuid,text,text,date,text,text,text,bytea,bytea)'::regprocedure))=0
    or position('''endpoint''' in s)=0 or position('''p256dh''' in s)=0 or position('''auth''' in s)=0
 then raise exception 'PUBLIC_REGISTRATION_RECOVERY_POSSESSION_CUTOVER_FAILED'; end if;
end
$guard$;

commit;
