begin;

-- Gupshup error 4003 is a deterministic provider rejection, so it must never
-- enter the automatic retry schedule. It may, however, be retried manually
-- after an administrator has reviewed and corrected the provider/template
-- configuration. Keep all unknown errors and permanent Meta rejections
-- fail-closed.
create or replace function platform_private.communication_delivery_retry_eligible(d platform.notification_channel_deliveries)
returns boolean language sql stable set search_path='' as $$
 select coalesce(
  d.channel='whatsapp'
  and d.status='failed'
  and d.next_attempt_at is null
  and (d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
  and (
   substring(coalesce(d.last_error_code,'') from '^([0-9]+)')='4003'
   or platform_private.whatsapp_retry_delay(d.last_error_code,d.attempt_count) is not null
  )
  and (
   left(coalesce(d.last_error_code,''),6)<>'131049'
   or statement_timestamp()>=greatest(
    d.last_attempt_at,
    (select max(greatest(r.created_at,r.provider_timestamp))
     from platform.notification_delivery_provider_receipts r
     where r.delivery_id=d.id and r.provider_status='failed'
      and (r.retry_cycle=d.retry_cycle or r.retry_cycle is null))
   )+platform_private.whatsapp_retry_delay(d.last_error_code,d.attempt_count)
  ),
 false)
$$;

revoke all on function platform_private.communication_delivery_retry_eligible(platform.notification_channel_deliveries)
 from public,anon,authenticated,service_role;

commit;
