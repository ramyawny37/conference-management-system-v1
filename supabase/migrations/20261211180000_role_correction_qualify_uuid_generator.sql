begin;
-- Converting a dependent child to a booked member failed with "function does not exist" (42883):
-- the role-correction function runs with an empty search_path but called uuid_generate_v5 unqualified.
do $fix$
declare
  o oid := 'reservations_private.correct_approved_public_registration_member_role(uuid,jsonb)'::regprocedure;
  d text;
  fixed text;
begin
  select pg_get_functiondef(o) into d;
  fixed := regexp_replace(d, '(?<![.\w])uuid_generate_v5\(', 'extensions.uuid_generate_v5(', 'g');
  if fixed = d then
    if position('extensions.uuid_generate_v5(' in d) > 0 then return; end if;
    raise exception 'ROLE_CORRECTION_UUID_GENERATOR_ANCHOR_MISMATCH';
  end if;
  execute fixed;
end $fix$;
commit;
