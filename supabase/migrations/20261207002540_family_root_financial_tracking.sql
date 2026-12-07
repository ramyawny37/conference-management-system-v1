begin;

alter table public.conference_participations
  add column if not exists family_root_participation_id uuid;

create index if not exists conference_participations_family_root_idx
  on public.conference_participations(conference_id,family_root_participation_id)
  where family_root_participation_id is not null;

do $$ begin
 if not exists(select 1 from pg_constraint where conname='conference_participations_family_root_not_self') then
  alter table public.conference_participations add constraint conference_participations_family_root_not_self
   check(family_root_participation_id is null or family_root_participation_id<>id);
 end if;
 if not exists(select 1 from pg_constraint where conname='conference_participations_family_root_same_conference_fkey') then
  alter table public.conference_participations add constraint conference_participations_family_root_same_conference_fkey
   foreign key(family_root_participation_id,conference_id)
   references public.conference_participations(id,conference_id) on delete restrict;
 end if;
end $$;

CREATE OR REPLACE FUNCTION platform_private.enforce_conference_participation_family_root()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_root public.conference_participations%rowtype;
begin
 if tg_op='UPDATE' and new.family_root_participation_id is not distinct from old.family_root_participation_id then return new; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('conference-family-root:'||new.conference_id::text,0));
 if new.family_root_participation_id is null then return new; end if;
 if new.family_root_participation_id=new.id then raise exception 'CONFERENCE_FAMILY_ROOT_SELF_REFERENCE' using errcode='23514'; end if;
 select * into v_root from public.conference_participations where id=new.family_root_participation_id and conference_id=new.conference_id for update;
 if not found then raise exception 'CONFERENCE_FAMILY_ROOT_SAME_CONFERENCE_REQUIRED' using errcode='23503'; end if;
 if v_root.family_root_participation_id is not null then raise exception 'CONFERENCE_FAMILY_ROOT_ONE_LEVEL_REQUIRED' using errcode='23514'; end if;
 return new;
end $function$;


drop trigger if exists conference_participation_family_root_one_level on public.conference_participations;
create trigger conference_participation_family_root_one_level
before insert or update of family_root_participation_id on public.conference_participations
for each row execute function platform_private.enforce_conference_participation_family_root();

CREATE OR REPLACE FUNCTION reservations_private.sync_public_registration_family_participations(p_event_id uuid, p_actor uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_conference_id uuid;v_count integer:=0;
begin
 if p_event_id is null or p_actor is null then raise exception 'PUBLIC_REGISTRATION_FAMILY_SYNC_ARGUMENT_INVALID' using errcode='22023'; end if;
 select e.conference_id into v_conference_id from reservations.events e where e.id=p_event_id;
 if v_conference_id is null then return 0; end if;
 with desired as (
  select member_cp.id member_participation_id,case when member.member_key=root.member_key then null::uuid else root_cp.id end family_root_id
  from reservations.public_registration_requests request
  join reservations.public_registration_request_members member on member.request_id=request.id and member.review_state='approved' and member.resolved_person_id is not null
  join reservations.public_registration_request_members root on root.request_id=request.id and root.ordinal=0 and root.review_state='approved' and root.resolved_person_id is not null
  join public.conference_participations member_cp on member_cp.conference_id=v_conference_id and member_cp.person_id=member.resolved_person_id
  join public.conference_participations root_cp on root_cp.conference_id=v_conference_id and root_cp.person_id=root.resolved_person_id
  where request.event_id=p_event_id
 ), changed as (
  update public.conference_participations cp set family_root_participation_id=desired.family_root_id,revision=cp.revision+1,updated_at=statement_timestamp(),updated_by=p_actor
  from desired where cp.id=desired.member_participation_id and cp.family_root_participation_id is distinct from desired.family_root_id returning cp.id
 ) select count(*) into v_count from changed;
 return v_count;
end $function$;


CREATE OR REPLACE FUNCTION reservations_private.sync_public_registration_family_member_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_event_id uuid;v_actor uuid;
begin
 if new.review_state<>'approved' or new.resolved_person_id is null then return new; end if;
 if tg_op='UPDATE' and old.review_state='approved' and old.resolved_person_id is not distinct from new.resolved_person_id and old.booking_id is not distinct from new.booking_id then return new; end if;
 select r.event_id,coalesce(new.decided_by,r.decided_by) into v_event_id,v_actor from reservations.public_registration_requests r where r.id=new.request_id;
 if v_event_id is not null and v_actor is not null then perform reservations_private.sync_public_registration_family_participations(v_event_id,v_actor); end if;
 return new;
end $function$;


drop trigger if exists public_registration_family_root_projection on reservations.public_registration_request_members;
create trigger public_registration_family_root_projection
after insert or update of review_state,resolved_person_id,booking_id on reservations.public_registration_request_members
for each row execute function reservations_private.sync_public_registration_family_member_trigger();

CREATE OR REPLACE FUNCTION reservations_private.sync_family_after_conference_participation_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_event record;
begin
 for v_event in select e.id from reservations.events e where e.conference_id=new.conference_id and exists(select 1 from reservations.public_registration_requests r where r.event_id=e.id) loop
  perform reservations_private.sync_public_registration_family_participations(v_event.id,new.created_by);
 end loop;
 return new;
end $function$;


drop trigger if exists conference_participation_family_projection on public.conference_participations;
create trigger conference_participation_family_projection
after insert on public.conference_participations
for each row execute function reservations_private.sync_family_after_conference_participation_insert();

CREATE OR REPLACE FUNCTION reservations_private.public_registration_family_status_members_json(p_request_id uuid, p_show_payment boolean, p_show_accommodation boolean)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
with request_row as (select r.id,r.event_id from reservations.public_registration_requests r where r.id=p_request_id),
root_row as (select m.member_key,m.full_name,m.booking_id from reservations.public_registration_request_members m where m.request_id=p_request_id and m.ordinal=0 limit 1),
rows as (
 select m.ordinal,m.id,jsonb_strip_nulls(jsonb_build_object(
  'memberKey',m.member_key,'ordinal',m.ordinal,'role',m.role,'guardianMemberKey',m.guardian_member_key,'bookingTypeId',m.booking_type_id,
  'fullName',m.full_name,'phone',m.phone,'gender',m.gender,'dateOfBirth',m.date_of_birth,'church',m.church,'governorate',m.governorate,
  'cityOrVillage',m.city_or_village,'serviceSector',m.service_sector,'serviceSectorOther',m.service_sector_other,'notes',m.notes,
  'resolvedPersonId',m.resolved_person_id,'bookingId',m.booking_id,'reviewState',m.review_state,'submittedAt',m.submitted_at,'decidedAt',m.decided_at,'decisionReason',m.decision_reason,
  'familyRootMemberKey',root.member_key,'familyRootBookingId',root.booking_id,'familyRootFullName',root.full_name,'guardianFullName',guardian.full_name,
  'financial',case when p_show_payment and b.id is not null then jsonb_build_object('price',b.price_snapshot,'paid',coalesce(pay.paid,0),'remaining',greatest(b.price_snapshot-coalesce(pay.paid,0),0),'overpaid',greatest(coalesce(pay.paid,0)-b.price_snapshot,0)) end,
  'accommodation',case when p_show_accommodation and m.resolved_person_id is not null then jsonb_build_object('assigned',occ.id is not null,'houseName',house.name,'floorName',floor.name,'roomNumber',room.room_number) end
 )) item
 from reservations.public_registration_request_members m
 cross join request_row req cross join root_row root
 left join reservations.public_registration_request_members guardian on guardian.request_id=m.request_id and guardian.member_key=m.guardian_member_key
 left join reservations.bookings_operational b on b.id=m.booking_id and b.event_id=req.event_id
 left join lateral(select sum(p.amount) paid from reservations.payments p where p.booking_id=b.id and p.status='active') pay on true
 left join reservations.events e on e.id=req.event_id
 left join public.conference_participations cp on cp.conference_id=e.conference_id and cp.person_id=m.resolved_person_id
 left join lateral(select o.id,o.room_id from public.conference_accommodation_occupancies o where o.conference_id=e.conference_id and o.participation_id=cp.id order by o.arrival_day desc,o.id limit 1) occ on true
 left join public.conference_accommodation_rooms room on room.id=occ.room_id
 left join public.conference_accommodation_floors floor on floor.id=room.floor_id
 left join public.conference_accommodation_houses house on house.id=floor.house_id
 where m.request_id=p_request_id
)
select coalesce(jsonb_agg(item order by ordinal,id),'[]'::jsonb) from rows
$function$;


CREATE OR REPLACE FUNCTION reservations.public_registration_status_family(p_public_id uuid, p_tracking_secret_digest bytea, p_fingerprint_digest bytea)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_base jsonb;v_request_id uuid;v_channel reservations.public_registration_channels%rowtype;v_members jsonb;v_price numeric:=0;v_paid numeric:=0;
begin
 v_base:=reservations.public_registration_status(p_public_id,p_tracking_secret_digest,p_fingerprint_digest);
 select r.id into v_request_id from reservations.public_registration_requests r join reservations.public_registration_channels c on c.id=r.channel_id where c.public_id=p_public_id and r.tracking_secret_digest=p_tracking_secret_digest;
 select c.* into v_channel from reservations.public_registration_channels c where c.public_id=p_public_id;
 if v_request_id is null then raise exception 'PUBLIC_REGISTRATION_NOT_FOUND' using errcode='P0002';end if;
 v_members:=reservations_private.public_registration_family_status_members_json(v_request_id,v_channel.show_payment_status,v_channel.show_accommodation);
 if v_channel.show_payment_status then
  select coalesce(sum((x->'financial'->>'price')::numeric),0),coalesce(sum((x->'financial'->>'paid')::numeric),0) into v_price,v_paid from jsonb_array_elements(v_members)x where x ? 'financial';
 end if;
 return (v_base-'financial'-'accommodation')||jsonb_build_object(
  'members',v_members,'familyRoot',coalesce((select x from jsonb_array_elements(v_members)x where (x->>'ordinal')::int=0 limit 1),'{}'::jsonb),
  'familyFinancial',case when v_channel.show_payment_status then jsonb_build_object('price',v_price,'paid',v_paid,'remaining',greatest(v_price-v_paid,0),'overpaid',greatest(v_paid-v_price,0)) end,
  'hasPendingMembers',exists(select 1 from reservations.public_registration_request_members m where m.request_id=v_request_id and m.review_state='pending'));
end $function$;


CREATE OR REPLACE FUNCTION public.list_conference_participations(p_actor_device_id uuid, p_conference_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_context jsonb;v_items jsonb;v_total bigint;v_active bigint;v_apologized bigint;
begin
 v_context:=platform_private.require_conference_participation_context(p_actor_device_id,p_conference_id,'conference.people.view',false);
 select count(*),count(*) filter(where participation.status='active'),count(*) filter(where participation.status='apologized'),
  coalesce(jsonb_agg(jsonb_build_object(
   'participationId',participation.id,'conferenceId',participation.conference_id,'personId',participation.person_id,'status',participation.status,'revision',participation.revision,
   'familyRootParticipationId',family_root.id,'familyRootPersonId',family_root_person.id,'familyRootFullName',family_root_person.full_name,'familyRootParticipationStatus',family_root.status,
   'guardianParticipationId',guardian.id,'guardianPersonId',guardian_person.id,'guardianFullName',guardian_person.full_name,'guardianParticipationStatus',guardian.status,
   'createdAt',participation.created_at,'updatedAt',participation.updated_at,'createdBy',participation.created_by,'updatedBy',participation.updated_by,
   'person',jsonb_build_object('personId',person.id,'fullName',person.full_name,'phone',person.phone,'gender',person.gender,'dateOfBirth',person.date_of_birth,'church',person.church),
   'bookings',coalesce(booking_links.items,'[]'::jsonb)) order by participation.created_at,participation.id),'[]'::jsonb)
 into v_total,v_active,v_apologized,v_items
 from public.conference_participations participation
 join platform.people person on person.id=participation.person_id
 left join public.conference_participations family_root on family_root.id=participation.family_root_participation_id
 left join platform.people family_root_person on family_root_person.id=family_root.person_id
 left join public.conference_participations guardian on guardian.id=participation.guardian_participation_id
 left join platform.people guardian_person on guardian_person.id=guardian.person_id
 left join lateral(
  select jsonb_agg(jsonb_build_object('bookingId',booking.id,'bookingNumber',booking.booking_number,'bookingTypeId',booking.booking_type_id,
   'bookingTypeNameSnapshot',booking.booking_type_name_snapshot,'priceSnapshot',booking.price_snapshot,'attendanceSegmentsSnapshot',booking.attendance_segments_snapshot,
   'attendancePeriods',(select coalesce(jsonb_agg(jsonb_build_object('kind',segment.kind,'label',coalesce(period.label,segment.kind)) order by segment.ordinality),'[]'::jsonb)
    from unnest(booking.attendance_segments_snapshot) with ordinality segment(kind,ordinality)
    left join reservations.event_periods period on period.event_id=booking.event_id and period.scope_partition_id=booking.scope_partition_id and period.kind=segment.kind),
   'createdAt',booking.created_at) order by booking.created_at desc,booking.id desc) items
  from reservations.events event
  join reservations.bookings_operational booking on booking.event_id=event.id and booking.scope_partition_id=event.scope_partition_id
  join reservations.participants reservation_participant on reservation_participant.id=booking.participant_id and reservation_participant.scope_partition_id=booking.scope_partition_id
  where event.conference_id=p_conference_id and reservation_participant.person_id=participation.person_id
 ) booking_links on true
 where participation.conference_id=p_conference_id;
 return jsonb_build_object('conferenceId',p_conference_id,'totalCount',v_total,'activeCount',v_active,'apologizedCount',v_apologized,'items',v_items);
end $function$;


CREATE OR REPLACE FUNCTION platform_private.stage_reservations_business_communication(p_operation text, p_operation_id uuid, p_args jsonb, p_result jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_booking_id uuid;v_booking reservations.bookings%rowtype;v_participant reservations.participants%rowtype;v_root_booking_id uuid;v_root_participant reservations.participants%rowtype;
 v_source_type text;v_purpose text;v_snapshot jsonb;v_draft jsonb;v_seed_draft jsonb:='{}'::jsonb;v_event_id uuid;v_destination_id uuid;v_intent_id uuid;v_dedupe text;v_phone text;v_old_booking_type_id uuid;v_payment_amount numeric;
begin
 if p_operation not in('update_participant_booking','record_payment','cancel_booking') then return null;end if;
 if p_operation_id is null then raise exception 'COMMUNICATION_OPERATION_ID_REQUIRED' using errcode='22023';end if;
 v_booking_id:=coalesce(nullif(p_result->>'bookingId','')::uuid,nullif(p_args->>'p_booking_id','')::uuid);if v_booking_id is null then return null;end if;
 select * into v_booking from reservations.bookings where id=v_booking_id;if not found then return null;end if;
 if p_operation='update_participant_booking' then
  select nullif(ae.old_values->>'booking_type_id','')::uuid into v_old_booking_type_id from platform.audit_events ae where ae.operation_id=p_operation_id and ae.action='booking.updated' and ae.entity_type='booking' and ae.entity_id=v_booking.id order by ae.occurred_at desc,ae.id desc limit 1;
  if v_old_booking_type_id is null or v_old_booking_type_id is not distinct from v_booking.booking_type_id then return null;end if;
 end if;
 select * into v_participant from reservations.participants where id=v_booking.participant_id and scope_partition_id=v_booking.scope_partition_id;
 if not found then return null;end if;
 if p_operation='record_payment' then
  v_root_booking_id:=coalesce(nullif(reservations_private.booking_family_context(v_booking.id)->>'rootBookingId','')::uuid,v_booking.id);
  select rp.* into v_root_participant from reservations.bookings rb join reservations.participants rp on rp.id=rb.participant_id and rp.scope_partition_id=rb.scope_partition_id where rb.id=v_root_booking_id and rb.event_id=v_booking.event_id;
  if found and nullif(btrim(v_root_participant.phone),'') is not null then v_phone:=platform_private.normalize_communication_phone_destination(v_root_participant.phone);
  elsif nullif(btrim(v_participant.phone),'') is not null then v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);
  else return null;end if;
 else
  if nullif(btrim(v_participant.phone),'') is null then return null;end if;
  v_phone:=platform_private.normalize_communication_phone_destination(v_participant.phone);
 end if;
 if p_operation='record_payment' then
  v_source_type:='payment_state';v_purpose:='payment.updated';v_payment_amount:=nullif(p_args->>'p_amount','')::numeric;
  if v_payment_amount is null or v_payment_amount<=0 then raise exception 'COMMUNICATION_PAYMENT_OPERATION_AMOUNT_REQUIRED' using errcode='22023';end if;
  v_seed_draft:=jsonb_build_object('paymentAmount',trim(to_char(v_payment_amount,'FM999999999999990D00'))||' جنيه','familyRootBookingId',v_root_booking_id,'paymentBookingId',v_booking.id,'paymentParticipantName',v_participant.full_name);
 elsif p_operation='cancel_booking' then v_source_type:='booking';v_purpose:='booking.apologized';
 else v_source_type:='booking';v_purpose:='booking.updated';end if;
 v_snapshot:=platform_private.communication_source_snapshot(v_source_type,v_booking.id::text);
 if nullif(v_snapshot->>'revision','') is null or nullif(v_snapshot->>'fingerprint','') is null then raise exception 'COMMUNICATION_SOURCE_SNAPSHOT_INVALID' using errcode='40001';end if;
 v_draft:=platform_private.render_current_communication_draft(v_source_type,v_booking.id::text,v_purpose,v_seed_draft);
 v_dedupe:='communication:'||p_operation_id::text||':whatsapp';
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key)
 values('reservations.communication_candidate','reservations','booking',v_booking.id::text,'event',v_booking.event_id::text,v_draft->>'title',v_draft->>'body',v_draft->>'targetUrl',v_dedupe)
 on conflict(dedupe_key) do nothing returning id into v_event_id;
 if v_event_id is null then select id into v_event_id from platform.notification_events where dedupe_key=v_dedupe;end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',v_phone) on conflict do nothing;
 select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=v_phone;
 v_intent_id:=platform_private.create_staged_communication_intent(v_event_id,v_booking.event_id,v_source_type,v_booking.id::text,(v_snapshot->>'revision')::bigint,v_snapshot->>'fingerprint',p_operation_id::text,v_destination_id,v_phone,'whatsapp',v_purpose,v_draft);
 return v_intent_id;
end $function$;


do $$ declare r record; begin
 for r in
  select distinct e.id,e.updated_by
  from reservations.events e
  join reservations.public_registration_requests pr on pr.event_id=e.id
  where e.conference_id is not null and e.updated_by is not null
 loop
  perform reservations_private.sync_public_registration_family_participations(r.id,r.updated_by);
 end loop;
end $$;

revoke all on function platform_private.enforce_conference_participation_family_root() from public,anon,authenticated,service_role;
revoke all on function reservations_private.sync_public_registration_family_participations(uuid,uuid) from public,anon,authenticated,service_role;
revoke all on function reservations_private.sync_public_registration_family_member_trigger() from public,anon,authenticated,service_role;
revoke all on function reservations_private.sync_family_after_conference_participation_insert() from public,anon,authenticated,service_role;
revoke all on function reservations_private.public_registration_family_status_members_json(uuid,boolean,boolean) from public,anon,authenticated,service_role;

commit;
