\set ON_ERROR_STOP on
begin;

set local session_replication_role=replica;

insert into reservations.events(
  id,name,start_date,end_date,created_by,updated_by,conference_id,scope_type,scope_partition_id
) values(
  '10000000-0000-0000-0000-000000000001','Phase 1 behavioral event',date '2026-12-01',date '2026-12-03',
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003','conference','10000000-0000-0000-0000-000000000003'
);

insert into reservations.booking_types(
  id,event_id,name,code,price,display_order,eligible_attendance_segments,created_by,updated_by,scope_partition_id
) values
  ('10000000-0000-0000-0000-000000000010','10000000-0000-0000-0000-000000000001','Type A','TYPE-A',100,0,array['full'],
   '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003'),
  ('10000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','Type B','TYPE-B',150,1,array['full'],
   '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003');

insert into reservations.participants(
  id,full_name,phone,age,governorate,service_sector,created_by,updated_by,scope_partition_id,person_id
) values(
  '10000000-0000-0000-0000-000000000020','Phase One Fixture','01000000000',30,'Cairo','administration',
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002',
  '10000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000021'
);

insert into reservations.bookings(
  id,booking_number,participant_id,event_id,booking_type_id,booking_type_name_snapshot,price_snapshot,
  attendance_segments_snapshot,created_by,updated_by,scope_partition_id
) values(
  '10000000-0000-0000-0000-000000000030','RES-2026-9001','10000000-0000-0000-0000-000000000020',
  '10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000010','Type A',100,array['full'],
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003'
);

insert into reservations.payments(
  id,booking_id,amount,payment_date,payment_method,created_by,created_by_device_id,scope_partition_id
) values(
  '10000000-0000-0000-0000-000000000040','10000000-0000-0000-0000-000000000030',100,date '2026-11-30','cash',
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000003'
);

insert into public.conference_participations(id,conference_id,person_id,created_by,updated_by)
values('10000000-0000-0000-0000-000000000050','10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000021','10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');

insert into public.conference_accommodation_rooms(id,floor_id,room_number,base_capacity,created_by,updated_by)
values
 ('10000000-0000-0000-0000-000000000203','10000000-0000-0000-0000-000000000060','203',4,
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002'),
 ('10000000-0000-0000-0000-000000000305','10000000-0000-0000-0000-000000000060','305',4,
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002');

insert into public.conference_accommodation_occupancies(
  id,conference_id,room_id,participation_id,created_by,updated_by
) values(
  '10000000-0000-0000-0000-000000000070','10000000-0000-0000-0000-000000000003',
  '10000000-0000-0000-0000-000000000203','10000000-0000-0000-0000-000000000050',
  '10000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000002'
);

insert into platform.notification_events(
  id,event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key
) select
  ('20000000-0000-0000-0000-00000000000'||n)::uuid,'phase1.behavioral','reservations','booking',
  '10000000-0000-0000-0000-000000000030','event','10000000-0000-0000-0000-000000000001',
  'Phase 1 test','Phase 1 test','./','phase1-behavioral-'||n
from generate_series(1,4) n;

insert into platform.notification_destinations(id,notification_event_id,destination_kind,destination)
select ('30000000-0000-0000-0000-00000000000'||n)::uuid,
       ('20000000-0000-0000-0000-00000000000'||n)::uuid,'phone','+201000000000'
from generate_series(1,4) n;

set local session_replication_role=origin;

-- Room 203 -> 305.
select platform_private.create_staged_communication_intent(
  '20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
  'accommodation','10000000-0000-0000-0000-000000000030',
  (platform_private.communication_source_snapshot('accommodation','10000000-0000-0000-0000-000000000030')->>'revision')::bigint,
  platform_private.communication_source_snapshot('accommodation','10000000-0000-0000-0000-000000000030')->>'fingerprint','phase1-room',
  '30000000-0000-0000-0000-000000000001','+201000000000','whatsapp','booking.room','{}'
);
set local session_replication_role=replica;
update public.conference_accommodation_occupancies
set room_id='10000000-0000-0000-0000-000000000305',revision=revision+1
where id='10000000-0000-0000-0000-000000000070';
set local session_replication_role=origin;
select platform_private.transition_communication_intent(
  (select id from platform.communication_intents where operation_identity='phase1-room'),1,'approve',null
);

-- Payment correction A -> B.
select platform_private.create_staged_communication_intent(
  '20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',
  'payment_state','10000000-0000-0000-0000-000000000030',
  (platform_private.communication_source_snapshot('payment_state','10000000-0000-0000-0000-000000000030')->>'revision')::bigint,
  platform_private.communication_source_snapshot('payment_state','10000000-0000-0000-0000-000000000030')->>'fingerprint','phase1-payment',
  '30000000-0000-0000-0000-000000000002','+201000000000','whatsapp','booking.payment','{}'
);
set local session_replication_role=replica;
update reservations.payments set amount=75 where id='10000000-0000-0000-0000-000000000040';
set local session_replication_role=origin;
select platform_private.transition_communication_intent(
  (select id from platform.communication_intents where operation_identity='phase1-payment'),1,'approve',null
);

-- Canonical booking source changes from type A to type B.
select platform_private.create_staged_communication_intent(
  '20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001',
  'booking_type','10000000-0000-0000-0000-000000000030',
  (platform_private.communication_source_snapshot('booking_type','10000000-0000-0000-0000-000000000030')->>'revision')::bigint,
  platform_private.communication_source_snapshot('booking_type','10000000-0000-0000-0000-000000000030')->>'fingerprint','phase1-booking-type',
  '30000000-0000-0000-0000-000000000003','+201000000000','whatsapp','booking.type','{}'
);
set local session_replication_role=replica;
update reservations.bookings
set booking_type_id='10000000-0000-0000-0000-000000000011',booking_type_name_snapshot='Type B',
    price_snapshot=150,revision=revision+1
where id='10000000-0000-0000-0000-000000000030';
set local session_replication_role=origin;
select platform_private.transition_communication_intent(
  (select id from platform.communication_intents where operation_identity='phase1-booking-type'),1,'approve',null
);

-- Unchanged source is allowed to become ready.
select platform_private.create_staged_communication_intent(
  '20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001',
  'booking','10000000-0000-0000-0000-000000000030',
  (platform_private.communication_source_snapshot('booking','10000000-0000-0000-0000-000000000030')->>'revision')::bigint,
  platform_private.communication_source_snapshot('booking','10000000-0000-0000-0000-000000000030')->>'fingerprint','phase1-unchanged',
  '30000000-0000-0000-0000-000000000004','+201000000000','whatsapp','booking.unchanged','{}'
);
select platform_private.transition_communication_intent(
  (select id from platform.communication_intents where operation_identity='phase1-unchanged'),1,'approve',null
);

do $assertions$
begin
  if (select review_state from platform.communication_intents where operation_identity='phase1-room')<>'stale' then
    raise exception 'ROOM_STALE_GUARD_FAILED';
  end if;
  if (select review_state from platform.communication_intents where operation_identity='phase1-payment')<>'stale' then
    raise exception 'PAYMENT_STALE_GUARD_FAILED';
  end if;
  if (select review_state from platform.communication_intents where operation_identity='phase1-booking-type')<>'stale' then
    raise exception 'BOOKING_TYPE_STALE_GUARD_FAILED';
  end if;
  if (select review_state from platform.communication_intents where operation_identity='phase1-unchanged')<>'ready' then
    raise exception 'UNCHANGED_SOURCE_READY_FAILED';
  end if;
  if exists(
    select 1 from platform.notification_channel_deliveries d
    where d.notification_event_id in(
      '20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002',
      '20000000-0000-0000-0000-000000000003'
    ) and d.channel in('whatsapp','sms')
  ) then raise exception 'STALE_EXTERNAL_DELIVERY_CREATED'; end if;
  if (select count(*) from platform.notification_channel_deliveries d
      where d.notification_event_id='20000000-0000-0000-0000-000000000004'
        and d.destination_id='30000000-0000-0000-0000-000000000004'
        and d.channel='whatsapp' and d.status='pending' and d.attempt_count=0 and d.lease_token is null)<>1 then
    raise exception 'READY_EXTERNAL_DELIVERY_NOT_QUEUED';
  end if;
end
$assertions$;

select operation_identity,review_state
from platform.communication_intents
where operation_identity like 'phase1-%'
order by operation_identity;

rollback;

-- Business-action staging must consume the canonical snapshot contract.
do $$
declare v_def text;
begin
 select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='platform_private' and p.proname='stage_reservations_business_communication';
 if v_def is null or position('v_snapshot->>''revision''' in v_def)=0 or position('v_snapshot->>''fingerprint''' in v_def)=0 then raise exception 'COMMUNICATION_BUSINESS_SNAPSHOT_CONTRACT_INVALID'; end if;
 if position('notification_channel_deliveries' in v_def)>0 then raise exception 'COMMUNICATION_BUSINESS_STAGER_MUST_NOT_DELIVER'; end if;
end $$;
