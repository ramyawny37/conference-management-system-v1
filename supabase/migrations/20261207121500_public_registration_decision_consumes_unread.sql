begin;

create or replace function reservations_private.mark_public_registration_submission_read_after_decision()
returns trigger
language plpgsql
security definer
set search_path=''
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
    and recipient.user_id=new.decided_by
    and recipient.read_at is null
    and event.event_type='reservations.public_registration.submitted'
    and event.module_key='reservations'
    and event.resource_type='public_registration_request'
    and event.resource_id=new.id::text
    and platform_private.notification_user_is_authorized(
      new.decided_by,event.module_key,event.scope_type,event.scope_id
    );

  return new;
end
$function$;

revoke all on function reservations_private.mark_public_registration_submission_read_after_decision() from public,anon,authenticated,service_role;

drop trigger if exists trg_public_registration_submission_read_after_decision
on reservations.public_registration_requests;

create trigger trg_public_registration_submission_read_after_decision
after update of state on reservations.public_registration_requests
for each row
when (old.state is distinct from new.state)
execute function reservations_private.mark_public_registration_submission_read_after_decision();

update platform.notification_recipients recipient
set read_at=coalesce(
  recipient.read_at,
  request.decided_at,
  request.updated_at,
  statement_timestamp()
)
from platform.notification_events event,
     reservations.public_registration_requests request
where recipient.notification_event_id=event.id
  and recipient.read_at is null
  and request.decided_by is not null
  and recipient.user_id=request.decided_by
  and request.state in ('approved','rejected','waitlisted')
  and event.event_type='reservations.public_registration.submitted'
  and event.module_key='reservations'
  and event.resource_type='public_registration_request'
  and event.resource_id=request.id::text
  and platform_private.notification_user_is_authorized(
    recipient.user_id,event.module_key,event.scope_type,event.scope_id
  );

commit;
