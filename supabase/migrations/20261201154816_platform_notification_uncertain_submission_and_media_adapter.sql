begin;

-- A claimed WhatsApp delivery is no longer retryable until the provider outcome is known.
-- This prevents a worker crash or lost HTTP response from causing duplicate sends.
alter table platform.notification_channel_deliveries
  drop constraint if exists notification_channel_deliveries_status_check;

alter table platform.notification_channel_deliveries
  add constraint notification_channel_deliveries_status_check
  check (status = any (array['pending'::text,'sent'::text,'delivered'::text,'read'::text,'failed'::text,'submission_uncertain'::text,'expired'::text,'cancelled'::text]));

create or replace function platform_private.hold_uncertain_whatsapp_submission()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
begin
  if new.channel='whatsapp'
     and new.lease_token is not null
     and old.lease_token is null
     and old.status in('pending','failed') then
    new.status:='submission_uncertain';
    new.next_attempt_at:=null;
  elsif new.channel='whatsapp'
     and new.status='failed'
     and new.last_error_code='META_WHATSAPP_SUBMISSION_UNCERTAIN' then
    new.status:='submission_uncertain';
    new.next_attempt_at:=null;
  end if;
  return new;
end
$function$;

revoke all on function platform_private.hold_uncertain_whatsapp_submission() from public,anon,authenticated,service_role;

drop trigger if exists notification_whatsapp_uncertain_submission_hold on platform.notification_channel_deliveries;
create trigger notification_whatsapp_uncertain_submission_hold
before update on platform.notification_channel_deliveries
for each row execute function platform_private.hold_uncertain_whatsapp_submission();

commit;
