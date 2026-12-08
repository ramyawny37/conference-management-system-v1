begin;
create or replace function reservations_private.sync_public_registration_family_member_trigger()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_actor uuid;
begin
 if tg_op='UPDATE' and old.review_state is not distinct from new.review_state
   and old.resolved_person_id is not distinct from new.resolved_person_id
   and old.booking_id is not distinct from new.booking_id
   and old.role is not distinct from new.role
   and old.guardian_member_key is not distinct from new.guardian_member_key
   and old.booking_type_id is not distinct from new.booking_type_id then return new;end if;
 select coalesce(new.decided_by,r.decided_by) into v_actor from reservations.public_registration_requests r where r.id=new.request_id;
 if v_actor is not null then perform reservations_private.sync_public_registration_family_member(new.id,v_actor);end if;
 return new;
end $function$;
commit;
