begin;

-- Backfill only WhatsApp deliveries that were actually accepted by the provider and
-- already have a canonical customer conversation. Failed/cancelled/pending work is
-- intentionally excluded. Existing timeline rows win through all canonical identities.
insert into platform.customer_conversation_messages (
  conversation_id,direction,channel,provider,provider_message_id,message_type,body,
  content_metadata,communication_intent_id,notification_delivery_id,business_context,
  delivery_status,provider_timestamp,created_at
)
select
  c.id,
  'outbound',
  'whatsapp',
  'gupshup',
  d.provider_message_id,
  case when i.message_purpose='customer.service.freeform' then 'text' else 'template' end,
  nullif(i.draft_render_data->>'body',''),
  jsonb_build_object('backfilled',true,'messagePurpose',i.message_purpose),
  i.id,
  d.id,
  jsonb_strip_nulls(jsonb_build_object('eventId',i.event_id,'messagePurpose',i.message_purpose)),
  d.status,
  coalesce(d.sent_at,d.created_at),
  coalesce(d.sent_at,d.created_at)
from platform.communication_intents i
join platform.notification_channel_deliveries d
  on d.destination_id=i.destination_id
 and d.status in ('sent','delivered','read')
join platform.customer_conversations c
  on c.channel='whatsapp'
 and pg_catalog.regexp_replace(c.normalized_destination,'[^0-9]','','g')
     =pg_catalog.regexp_replace(i.normalized_destination,'[^0-9]','','g')
where i.intended_channel='whatsapp'
  and d.provider_message_id is not null
  and not exists (
    select 1 from platform.customer_conversation_messages m
    where m.communication_intent_id=i.id
       or m.notification_delivery_id=d.id
       or (m.provider='gupshup' and m.provider_message_id=d.provider_message_id)
  )
on conflict do nothing;

update platform.customer_conversations c
set last_message_at=x.last_message_at
from (
  select conversation_id,max(created_at) last_message_at
  from platform.customer_conversation_messages
  group by conversation_id
) x
where c.id=x.conversation_id
  and x.last_message_at>c.last_message_at;

commit;