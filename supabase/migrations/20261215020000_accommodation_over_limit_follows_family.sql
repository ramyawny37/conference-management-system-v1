-- A dependant (child or family member) is shown as "بعد الحد" in the accommodation card when the
-- guardian or the family head has an active over-limit booking in this conference, not only
-- when the person's own booking is over the limit. Read-only JSON projection; no data changes.
begin;

do $migration$
declare
  v_oid oid := 'public.get_conference_accommodation(uuid,uuid)'::regprocedure;
  v_def text := pg_get_functiondef('public.get_conference_accommodation(uuid,uuid)'::regprocedure);
  v_anchor text := 'intake_participant.person_id=p.person_id';
  v_replacement text := 'intake_participant.person_id in (select p.person_id union select family_member.person_id from public.conference_participations family_member where family_member.conference_id=p_conference and family_member.id in (p.guardian_participation_id,p.family_root_participation_id))';
begin
  if position(v_replacement in v_def) > 0 then return; end if;
  if (length(v_def)-length(replace(v_def,v_anchor,'')))/length(v_anchor) <> 1 then
    raise exception 'OVER_LIMIT_FAMILY_PATCH_ANCHOR_MISMATCH';
  end if;
  execute replace(v_def,v_anchor,v_replacement);
end
$migration$;

commit;
