begin;

create or replace function platform_private.canonical_phone_storage(p_value text)
returns text language plpgsql immutable parallel safe set search_path='' as $$
declare v_digits text:=platform_private.person_phone_key(p_value);
begin
 if v_digits='' then return null; end if;
 if v_digits like '0020%' and length(v_digits)=14 then v_digits:=substr(v_digits,3); end if;
 if v_digits like '20%' and length(v_digits)=12 then v_digits:='0'||substr(v_digits,3); end if;
 if v_digits like '1%' and length(v_digits)=10 then v_digits:='0'||v_digits; end if;
 return v_digits;
end $$;
revoke all on function platform_private.canonical_phone_storage(text) from public,anon,authenticated,service_role;

create or replace function platform_private.normalize_person_phone_storage()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.phone:=platform_private.canonical_phone_storage(new.phone);
 return new;
end $$;
revoke all on function platform_private.normalize_person_phone_storage() from public,anon,authenticated,service_role;

drop trigger if exists people_normalize_phone_storage on platform.people;
create trigger people_normalize_phone_storage before insert or update of phone on platform.people
for each row execute function platform_private.normalize_person_phone_storage();

update platform.people set phone=platform_private.canonical_phone_storage(phone)
where phone is distinct from platform_private.canonical_phone_storage(phone);

create or replace function platform_private.normalize_reservations_participant_phone_storage()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 new.phone:=coalesce(platform_private.canonical_phone_storage(new.phone),'');
 return new;
end $$;
revoke all on function platform_private.normalize_reservations_participant_phone_storage() from public,anon,authenticated,service_role;

drop trigger if exists participants_normalize_phone_storage on reservations.participants;
create trigger participants_normalize_phone_storage before insert or update of phone on reservations.participants
for each row execute function platform_private.normalize_reservations_participant_phone_storage();

update reservations.participants set phone=coalesce(platform_private.canonical_phone_storage(phone),'')
where phone is distinct from coalesce(platform_private.canonical_phone_storage(phone),'');

commit;
-- Release invariant: canonical-clean-bootstrap.sql includes these three functions and both normalization triggers.
-- Semantic invariant: bootstrap function bodies must match Development pg_get_functiondef output.
