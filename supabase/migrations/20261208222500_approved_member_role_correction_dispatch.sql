begin;
do $route$ declare o oid:='platform.execute_device_operation(uuid,uuid,bytea,text,text,jsonb)'::regprocedure;d text;anchor text;inserted text;
begin
 select pg_get_functiondef(o) into d;
 if position('correct_public_registration_member_role' in d)>0 then return;end if;
 anchor:=E'    when \'update_participant_booking\' then perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_booking_id\',\'p_expected_revision\',\'p_booking_type_id\',\'p_full_name\',\'p_phone\',\'p_age\',\'p_church\',\'p_governorate\',\'p_city_or_village\',\'p_service_sector\',\'p_service_sector_other\',\'p_notes\'],array[\'p_gender\',\'p_date_of_birth\',\'p_person_update_revision\']);';
 inserted:=anchor||E'\n    when \'correct_public_registration_member_role\' then perform platform_private.require_exact_jsonb_keys(p_args,array[\'p_operation_id\',\'p_member_id\',\'p_role\',\'p_guardian_member_key\',\'p_booking_type_id\']);';
 if position(anchor in d)=0 then raise exception 'PUBLIC_REGISTRATION_ROLE_CORRECTION_DISPATCH_ANCHOR_MISMATCH';end if;
 execute replace(d,anchor,inserted);
end $route$;
commit;