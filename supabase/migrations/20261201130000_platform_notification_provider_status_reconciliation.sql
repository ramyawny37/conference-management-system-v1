begin;

-- Provider acceptance is not delivery. Preserve distinct sent, delivered and read milestones.
alter table platform.notification_channel_deliveries
  add column if not exists sent_at timestamptz,
  add column if not exists read_at timestamptz;

alter table platform.notification_channel_deliveries
  drop constraint if exists notification_channel_deliveries_status_check;

alter table platform.notification_channel_deliveries
  add constraint notification_channel_deliveries_status_check
  check (status = any (array['pending'::text,'sent'::text,'delivered'::text,'read'::text,'failed'::text,'expired'::text,'cancelled'::text]));

create or replace function platform_private.stamp_whatsapp_send_acceptance()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
begin
  if new.channel='whatsapp' then
    -- A late HTTP response must never downgrade a provider-confirmed terminal
    -- state, including when the webhook arrived before mark_external.
    if old.status in('cancelled','expired') then
      new.status:=old.status;
    elsif old.status='read' then
      new.status:='read';
    elsif old.status='delivered' and new.status<>'read' then
      new.status:='delivered';
    end if;

    if new.status='sent' and old.status is distinct from 'sent' then
      new.sent_at:=coalesce(new.sent_at,statement_timestamp());
      -- HTTP acceptance is not proof of delivery. Only a signed provider receipt
      -- may populate delivered_at.
      if old.delivered_at is null then new.delivered_at:=null; end if;
    end if;
  end if;
  return new;
end
$function$;

revoke all on function platform_private.stamp_whatsapp_send_acceptance() from public,anon,authenticated,service_role;

drop trigger if exists notification_whatsapp_send_acceptance_stamp on platform.notification_channel_deliveries;
create trigger notification_whatsapp_send_acceptance_stamp
before update of status on platform.notification_channel_deliveries
for each row execute function platform_private.stamp_whatsapp_send_acceptance();

create or replace function platform_private.reconcile_notification_provider_receipt()
returns trigger
language plpgsql
security definer
set search_path=''
as $function$
declare
  latest_status text;
  latest_error text;
  sent_time timestamptz;
  delivered_time timestamptz;
  read_time timestamptz;
begin
  select r.provider_status,r.error_code
    into latest_status,latest_error
  from platform.notification_delivery_provider_receipts r
  where r.delivery_id=new.delivery_id
  order by coalesce(r.provider_timestamp,r.created_at) desc,
    case r.provider_status when 'read' then 4 when 'delivered' then 3 when 'sent' then 2 when 'failed' then 1 else 0 end desc,
    r.created_at desc,r.id desc
  limit 1;

  select
    min(coalesce(r.provider_timestamp,r.created_at)) filter(where r.provider_status in('sent','delivered','read')),
    min(coalesce(r.provider_timestamp,r.created_at)) filter(where r.provider_status in('delivered','read')),
    min(coalesce(r.provider_timestamp,r.created_at)) filter(where r.provider_status='read')
  into sent_time,delivered_time,read_time
  from platform.notification_delivery_provider_receipts r
  where r.delivery_id=new.delivery_id;

  update platform.notification_channel_deliveries d
  set status=case
        when d.status in('cancelled','expired','read') then d.status
        when d.status='delivered' and latest_status<>'read' then 'delivered'
        else latest_status
      end,
      sent_at=coalesce(d.sent_at,sent_time),
      delivered_at=coalesce(d.delivered_at,delivered_time),
      read_at=coalesce(d.read_at,read_time),
      last_error_code=case
        when latest_status='failed' and d.status not in('cancelled','expired','delivered','read') then coalesce(latest_error,'WHATSAPP_PROVIDER_FAILED')
        when latest_status in('sent','delivered','read') then null
        else d.last_error_code
      end
  where d.id=new.delivery_id and d.channel='whatsapp';

  return new;
end
$function$;

revoke all on function platform_private.reconcile_notification_provider_receipt() from public,anon,authenticated,service_role;

drop trigger if exists notification_provider_receipt_reconcile on platform.notification_delivery_provider_receipts;
create trigger notification_provider_receipt_reconcile
after insert on platform.notification_delivery_provider_receipts
for each row execute function platform_private.reconcile_notification_provider_receipt();

commit;
