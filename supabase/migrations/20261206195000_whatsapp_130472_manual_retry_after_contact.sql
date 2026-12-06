begin;

-- Meta 130472 is a marketing-message experiment exclusion, not an invalid
-- WhatsApp number. Never schedule it automatically. Allow one explicit,
-- administrator-initiated retry after the recipient has started a conversation
-- with the business number; the UI explains this prerequisite before the action.
create or replace function platform_private.communication_delivery_retry_eligible(d platform.notification_channel_deliveries)
returns boolean language sql stable set search_path='' as $$
 select coalesce(
  d.channel='whatsapp'
  and d.status='failed'
  and d.next_attempt_at is null
  and (d.lease_expires_at is null or d.lease_expires_at<=statement_timestamp())
  and (
   substring(coalesce(d.last_error_code,'') from '^([0-9]+)') in('4003','130472')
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
