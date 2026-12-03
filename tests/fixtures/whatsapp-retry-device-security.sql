-- Appended to the disposable fixture setup WITHOUT its scope mock.
-- Exercises the actual dispatcher, session and event permission functions.
update platform.profiles set account_status='approved',approved_at=now() where user_id='a0000000-0000-4000-8000-000000000001';
insert into platform.devices(id,secret_hash) values('a0000000-0000-4000-8000-000000000006',repeat('a',64));
insert into platform.user_device_authorizations(id,user_id,device_id,status,approved_at)
values('a0000000-0000-4000-8000-000000000007','a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000006','approved',now());
insert into platform.device_key_bindings(id,user_id,device_id,device_authorization_id,public_key_jwk,public_key_thumbprint,algorithm,migration_source)
values('a0000000-0000-4000-8000-000000000008','a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000006','a0000000-0000-4000-8000-000000000007','{"kty":"EC","crv":"P-256","x":"fixture","y":"fixture"}',repeat('a',64),'ECDSA_P256_SHA256','native_device_enrollment');
insert into platform_private.device_session_challenges(id,user_id,device_id,device_authorization_id,binding_id,public_key_thumbprint,purpose,origin,nonce,signing_payload,signing_payload_hash,expires_at)
values('a0000000-0000-4000-8000-000000000009','a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000006','a0000000-0000-4000-8000-000000000007','a0000000-0000-4000-8000-000000000008',repeat('a',64),'PLATFORM_DEVICE_SESSION_ESTABLISH','https://ramyawny37.github.io',repeat('a',43),'fixture',decode(repeat('a',64),'hex'),statement_timestamp()+interval '2 minutes');
insert into platform_private.device_sessions(id,user_id,device_id,device_authorization_id,binding_id,public_key_thumbprint,token_hash,purpose,expires_at,challenge_id)
values('a0000000-0000-4000-8000-00000000000a','a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-000000000006','a0000000-0000-4000-8000-000000000007','a0000000-0000-4000-8000-000000000008',repeat('a',64),decode(repeat('a',64),'hex'),'PLATFORM_DEVICE_SESSION',statement_timestamp()+interval '5 minutes','a0000000-0000-4000-8000-000000000009');
update platform_private.device_session_challenges set consumed_at=now(),session_id='a0000000-0000-4000-8000-00000000000a';
insert into platform.permissions(code,domain,allowed_scope_mode,allowed_resource_type)
values('reservations.communication.send','reservations','resource','event');
select set_config('request.jwt.claim.sub','a0000000-0000-4000-8000-000000000001',true);
update platform.notification_channel_deliveries set status='failed',attempt_count=5,last_error_code='131000' where id='a0000000-0000-4000-8000-000000000005';
do $$declare args jsonb:=jsonb_build_object('p_delivery_id','a0000000-0000-4000-8000-000000000005','p_expected_cycle',1,'p_operation_id',gen_random_uuid());result jsonb;
begin
 begin
  perform platform.execute_device_operation('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-00000000000a',decode(repeat('a',64),'hex'),'reservations','retry_communication_delivery',args);
  raise exception 'missing send permission accepted';
 exception when insufficient_privilege then
  perform pg_temp.check_true(sqlerrm='MODULE_PERMISSION_REQUIRED','real communication permission required');
 end;
 insert into platform.permission_grants(id,user_id,permission_id,scope_type,resource_type,resource_id)
 select gen_random_uuid(),'a0000000-0000-4000-8000-000000000001',id,'resource','event','a0000000-0000-4000-8000-000000000002' from platform.permissions where code='reservations.communication.send';
 result:=platform.execute_device_operation('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-00000000000a',decode(repeat('a',64),'hex'),'reservations','retry_communication_delivery',args);
 perform pg_temp.check_true(result->>'retryCycle'='2','authorized device operation reaches canonical retry');
 update platform_private.device_sessions set revoked_at=now() where id='a0000000-0000-4000-8000-00000000000a';
 begin
  perform platform.execute_device_operation('a0000000-0000-4000-8000-000000000001','a0000000-0000-4000-8000-00000000000a',decode(repeat('a',64),'hex'),'reservations','retry_communication_delivery',args);
  raise exception 'revoked session idempotent replay accepted';
 exception when insufficient_privilege then
  perform pg_temp.check_true(sqlerrm='DEVICE_SESSION_INVALID','revoked session rejected even for operation replay');
 end;
end $$;
