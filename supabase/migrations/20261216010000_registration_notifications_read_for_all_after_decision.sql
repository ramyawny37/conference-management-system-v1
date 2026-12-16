-- When a public registration request is decided (approved, rejected or waitlisted) its notifications
-- are handled for EVERY staff recipient, not only for the person who decided. Before this, the other
-- employees' bells kept the decided request as unread forever. Function body only; no table changes.
begin;

create or replace function reservations_private.mark_public_registration_submission_read_after_decision()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
begin
  if new.decided_by is null
     or new.state not in ('approved','rejected','waitlisted')
     or (tg_op='UPDATE' and old.state is not distinct from new.state) then
    return new;
  end if;

  update platform.notification_recipients recipient
  set read_at=coalesce(recipient.read_at,statement_timestamp())
  from platform.notification_events event
  where recipient.notification_event_id=event.id
    and recipient.read_at is null
    and event.event_type in ('reservations.public_registration.submitted','reservations.public_registration.member_added')
    and event.module_key='reservations'
    and event.resource_type='public_registration_request'
    and event.resource_id=new.id::text;

  return new;
end
$function$;

commit;
