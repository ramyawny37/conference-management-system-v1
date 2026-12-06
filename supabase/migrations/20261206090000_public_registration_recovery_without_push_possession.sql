begin;

-- Cross-device recovery uses the existing three-field identity match.
-- Push subscription possession is deliberately not an authentication factor.
-- Rate limiting, exact-match ambiguity rejection, row locking, and the
-- replacement tracking-secret digest remain mandatory.

drop function reservations.public_registration_recover_family(uuid,text,text,date,text,text,text,bytea,bytea);

create function reservations.public_registration_recover_family(
 p_public_id uuid,
 p_full_name text,
 p_phone text,
 p_date_of_birth date,
 p_new_tracking_secret_digest bytea,
 p_fingerprint_digest bytea
) returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
 v_channel reservations.public_registration_channels%rowtype;
 v_request reservations.public_registration_requests%rowtype;
 v_matches integer;
begin
 if nullif(btrim(p_full_name),'') is null or char_length(btrim(p_full_name))>200
    or nullif(btrim(p_phone),'') is null or p_date_of_birth is null
    or p_new_tracking_secret_digest is null or octet_length(p_new_tracking_secret_digest)<>32
    or p_fingerprint_digest is null or octet_length(p_fingerprint_digest)<>32
 then raise exception 'PUBLIC_REGISTRATION_RECOVERY_INVALID' using errcode='22023'; end if;

 select * into v_channel
 from reservations.public_registration_channels
 where public_id=p_public_id and enabled
 for key share;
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

 update reservations.public_registration_requests
 set tracking_secret_digest=p_new_tracking_secret_digest,updated_at=statement_timestamp()
 where id=v_request.id;

 return jsonb_build_object('reference',v_request.request_reference,'state',v_request.state,'eventId',v_request.event_id);
end
$function$;

revoke all on function reservations.public_registration_recover_family(uuid,text,text,date,bytea,bytea) from public,anon,authenticated,service_role;

do $patch$
declare
 s text;
 v_old_keys text := 'array[''auth'',''dateOfBirth'',''endpoint'',''fingerprintDigest'',''fullName'',''newTrackingSecretDigest'',''p256dh'',''phone'',''publicId'']';
 v_new_keys text := 'array[''dateOfBirth'',''fingerprintDigest'',''fullName'',''newTrackingSecretDigest'',''phone'',''publicId'']';
 v_old_call text := 'return reservations.public_registration_recover_family((p_args->>''publicId'')::uuid,p_args->>''fullName'',p_args->>''phone'',(p_args->>''dateOfBirth'')::date,p_args->>''endpoint'',p_args->>''p256dh'',p_args->>''auth'',decode(replace(p_args->>''newTrackingSecretDigest'',chr(92)||''x'',''''),''hex''),decode(replace(p_args->>''fingerprintDigest'',chr(92)||''x'',''''),''hex''));';
 v_new_call text := 'return reservations.public_registration_recover_family((p_args->>''publicId'')::uuid,p_args->>''fullName'',p_args->>''phone'',(p_args->>''dateOfBirth'')::date,decode(replace(p_args->>''newTrackingSecretDigest'',chr(92)||''x'',''''),''hex''),decode(replace(p_args->>''fingerprintDigest'',chr(92)||''x'',''''),''hex''));';
begin
 s:=pg_get_functiondef('public.public_registration_gateway(text,jsonb)'::regprocedure);
 if position(v_old_keys in s)=0 or position(v_old_call in s)=0 then
   raise exception 'PUBLIC_REGISTRATION_RECOVERY_GATEWAY_SOURCE_DRIFT';
 end if;
 s:=replace(s,v_old_keys,v_new_keys);
 s:=replace(s,v_old_call,v_new_call);
 execute s;
end
$patch$;

do $guard$
declare
 v_recovery text:=pg_get_functiondef('reservations.public_registration_recover_family(uuid,text,text,date,bytea,bytea)'::regprocedure);
 v_gateway text:=pg_get_functiondef('public.public_registration_gateway(text,jsonb)'::regprocedure);
 v_recover_start integer;
 v_recover_end integer;
 v_recover_branch text;
begin
 v_recover_start:=position('elsif p_operation=''recover_family''' in v_gateway);
 v_recover_end:=position('elsif p_operation=''submit_family''' in v_gateway);
 if v_recover_start=0 or v_recover_end<=v_recover_start then
   raise exception 'PUBLIC_REGISTRATION_RECOVERY_GATEWAY_BRANCH_MISSING';
 end if;
 v_recover_branch:=substring(v_gateway from v_recover_start for v_recover_end-v_recover_start);
 if position('public_registration_rate_limit' in v_recovery)=0
    or position('person_name_key' in v_recovery)=0
    or position('person_phone_key' in v_recovery)=0
    or position('PUBLIC_REGISTRATION_RECOVERY_POSSESSION_REQUIRED' in v_recovery)>0
    or position('''endpoint''' in v_recover_branch)>0
    or position('''p256dh''' in v_recover_branch)>0
    or position('''auth''' in v_recover_branch)>0
 then raise exception 'PUBLIC_REGISTRATION_RECOVERY_CROSS_DEVICE_CUTOVER_FAILED'; end if;
end
$guard$;

commit;
