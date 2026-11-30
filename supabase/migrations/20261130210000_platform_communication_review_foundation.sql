begin;

insert into platform.permissions(code,domain,description,is_system,status,allowed_scope_mode,allowed_resource_type,sensitive_mutation)
values
 ('reservations.communication.view','reservations','View event communication review records.',false,'active','both','event',false),
 ('reservations.communication.manage','reservations','Edit, postpone, cancel, and regenerate event communication drafts.',false,'active','both','event',true),
 ('reservations.communication.send','reservations','Approve an event communication draft for future transport.',false,'active','both','event',true),
 ('reservations.communication.configure','reservations','Configure event communication policy.',false,'active','both','event',true)
on conflict(code) do update set domain=excluded.domain,description=excluded.description,status='active',allowed_scope_mode='both',allowed_resource_type='event',sensitive_mutation=excluded.sensitive_mutation;

create table platform.communication_event_policies(
 event_id uuid primary key references reservations.events(id) on delete cascade,
 enabled boolean not null default false,review_required boolean not null default true,auto_send boolean not null default false,
 policy_version integer not null default 1 check(policy_version>=1),message_policy jsonb not null default '{}'::jsonb check(jsonb_typeof(message_policy)='object'),
 created_at timestamptz not null default statement_timestamp(),updated_at timestamptz not null default statement_timestamp(),
 created_by uuid references platform.profiles(user_id) on delete restrict,updated_by uuid references platform.profiles(user_id) on delete restrict,
 check(review_required and not auto_send)
);
alter table platform.communication_event_policies enable row level security;alter table platform.communication_event_policies force row level security;
revoke all on table platform.communication_event_policies from public,anon,authenticated,service_role;

create table platform.communication_intents(
 id uuid primary key default extensions.gen_random_uuid(),event_id uuid not null references reservations.events(id) on delete restrict,
 notification_event_id uuid not null references platform.notification_events(id) on delete restrict,destination_id uuid references platform.notification_destinations(id) on delete restrict,
 source_aggregate_type text not null check(source_aggregate_type~'^[a-z][a-z0-9_.-]{2,80}$'),source_aggregate_id text not null check(char_length(source_aggregate_id) between 1 and 200),
 source_revision bigint not null check(source_revision>=1),dependency_fingerprint text not null check(dependency_fingerprint~'^[0-9a-f]{64}$'),
 operation_identity text not null check(char_length(operation_identity) between 1 and 240),normalized_destination text not null check(char_length(normalized_destination) between 3 and 320),
 intended_channel text not null check(intended_channel in('whatsapp','sms','email')),message_purpose text not null check(message_purpose~'^[a-z][a-z0-9_.-]{2,80}$'),
 draft_render_data jsonb not null check(jsonb_typeof(draft_render_data)='object'),review_state text not null default 'pending_review' check(review_state in('pending_review','postponed','stale','ready','cancelled')),
 scheduled_for timestamptz,policy_version integer not null default 1 check(policy_version>=1),review_revision bigint not null default 1 check(review_revision>=1),
 created_by uuid references platform.profiles(user_id) on delete restrict,updated_by uuid references platform.profiles(user_id) on delete restrict,reviewed_by uuid references platform.profiles(user_id) on delete restrict,
 created_at timestamptz not null default statement_timestamp(),updated_at timestamptz not null default statement_timestamp(),reviewed_at timestamptz,cancelled_at timestamptz,cancellation_reason text,
 unique(notification_event_id,normalized_destination,intended_channel,policy_version),unique(operation_identity,normalized_destination,intended_channel,policy_version),
 check((review_state='postponed')=(scheduled_for is not null)),check((review_state='cancelled')=(cancelled_at is not null)),check(cancellation_reason is null or char_length(cancellation_reason) between 1 and 240)
);
create index communication_intents_event_review_idx on platform.communication_intents(event_id,review_state,scheduled_for,created_at);
create index communication_intents_source_idx on platform.communication_intents(source_aggregate_type,source_aggregate_id);
alter table platform.communication_intents enable row level security;alter table platform.communication_intents force row level security;
revoke all on table platform.communication_intents from public,anon,authenticated,service_role;

create table platform.communication_intent_versions(
 id uuid primary key default extensions.gen_random_uuid(),intent_id uuid not null references platform.communication_intents(id) on delete cascade,
 review_revision bigint not null check(review_revision>=1),review_state text not null check(review_state in('pending_review','postponed','stale','ready','cancelled')),
 source_revision bigint not null check(source_revision>=1),dependency_fingerprint text not null check(dependency_fingerprint~'^[0-9a-f]{64}$'),draft_render_data jsonb not null check(jsonb_typeof(draft_render_data)='object'),
 changed_by uuid references platform.profiles(user_id) on delete restrict,change_reason text not null check(char_length(change_reason) between 1 and 240),created_at timestamptz not null default statement_timestamp(),unique(intent_id,review_revision)
);
alter table platform.communication_intent_versions enable row level security;alter table platform.communication_intent_versions force row level security;
revoke all on table platform.communication_intent_versions from public,anon,authenticated,service_role;

create or replace function platform_private.communication_source_snapshot(p_source_type text,p_source_id text)
returns jsonb language plpgsql stable security definer set search_path='' as $function$
declare payload jsonb;revision_value bigint;
begin
 if p_source_type='public_registration_request' then
  select r.revision,jsonb_build_object('state',r.state,'decisionReason',r.decision_reason,'submittedPhone',r.submitted_phone,'bookingTypeId',r.booking_type_id) into revision_value,payload from reservations.public_registration_requests r where r.id=p_source_id::uuid;
 elsif p_source_type in('booking','booking_type','payment_state','accommodation') then
  select b.revision,jsonb_build_object('bookingTypeId',b.booking_type_id,'bookingTypeName',b.booking_type_name_snapshot,'price',b.price_snapshot,'lifecycleStatus',b.lifecycle_status,
   'paymentState',(select jsonb_build_object('count',count(*),'amount',coalesce(sum(p.amount) filter(where p.status='active'),0),'latestChange',greatest(max(p.created_at),max(p.voided_at))) from reservations.payments p where p.booking_id=b.id),
   'accommodation',(select coalesce(jsonb_agg(jsonb_build_object('roomId',o.room_id,'revision',o.revision) order by o.room_id),'[]'::jsonb)
    from reservations.participants rp join public.conference_participations cp on cp.person_id=rp.person_id
    join reservations.events re on re.id=b.event_id and re.conference_id=cp.conference_id
    left join public.conference_accommodation_occupancies o on o.participation_id=cp.id where rp.id=b.participant_id))
  into revision_value,payload from reservations.bookings b where b.id=p_source_id::uuid;
 else raise exception 'COMMUNICATION_SOURCE_TYPE_UNSUPPORTED' using errcode='22023';end if;
 if payload is null then raise exception 'COMMUNICATION_SOURCE_NOT_FOUND' using errcode='P0002';end if;
 return jsonb_build_object('revision',revision_value,'fingerprint',encode(extensions.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex'),'dependencies',payload);
end $function$;
revoke all on function platform_private.communication_source_snapshot(text,text) from public,anon,authenticated,service_role;

create or replace function platform_private.create_communication_intent(p_notification_event_id uuid,p_event_id uuid,p_source_type text,p_source_id text,p_operation_identity text,p_destination_id uuid,p_normalized_destination text,p_channel text,p_purpose text,p_draft jsonb)
returns uuid language plpgsql security definer set search_path='' as $function$
declare snapshot jsonb;intent_id uuid;version_value integer;
begin
 if p_channel not in('whatsapp','sms','email') or jsonb_typeof(p_draft)<>'object' then raise exception 'COMMUNICATION_INTENT_INVALID' using errcode='22023';end if;
 snapshot:=platform_private.communication_source_snapshot(p_source_type,p_source_id);select coalesce(policy_version,1) into version_value from platform.communication_event_policies where event_id=p_event_id;version_value:=coalesce(version_value,1);
 insert into platform.communication_intents(event_id,notification_event_id,destination_id,source_aggregate_type,source_aggregate_id,source_revision,dependency_fingerprint,operation_identity,normalized_destination,intended_channel,message_purpose,draft_render_data,policy_version)
 values(p_event_id,p_notification_event_id,p_destination_id,p_source_type,p_source_id,(snapshot->>'revision')::bigint,snapshot->>'fingerprint',p_operation_identity,lower(btrim(p_normalized_destination)),p_channel,p_purpose,p_draft,version_value)
 on conflict(notification_event_id,normalized_destination,intended_channel,policy_version) do nothing returning id into intent_id;
 if intent_id is null then select id into intent_id from platform.communication_intents where notification_event_id=p_notification_event_id and normalized_destination=lower(btrim(p_normalized_destination)) and intended_channel=p_channel and policy_version=version_value;end if;
 insert into platform.communication_intent_versions(intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,change_reason)
 select i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,'created' from platform.communication_intents i where i.id=intent_id on conflict do nothing;
 return intent_id;
end $function$;
revoke all on function platform_private.create_communication_intent(uuid,uuid,text,text,text,uuid,text,text,text,jsonb) from public,anon,authenticated,service_role;

create or replace function platform_private.transition_communication_intent(p_intent_id uuid,p_expected_revision bigint,p_action text,p_actor uuid,p_scheduled_for timestamptz default null,p_draft jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $function$
declare i platform.communication_intents%rowtype;snapshot jsonb;target_state text;next_draft jsonb;
begin
 select * into i from platform.communication_intents where id=p_intent_id for update;if not found then raise exception 'COMMUNICATION_INTENT_NOT_FOUND' using errcode='P0002';end if;
 if i.review_revision<>p_expected_revision then raise exception 'COMMUNICATION_INTENT_REVISION_CONFLICT' using errcode='40001';end if;snapshot:=platform_private.communication_source_snapshot(i.source_aggregate_type,i.source_aggregate_id);
 if p_action='approve' then if i.review_state<>'pending_review' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;if (snapshot->>'revision')::bigint<>i.source_revision or snapshot->>'fingerprint'<>i.dependency_fingerprint then target_state:='stale';else target_state:='ready';end if;
 elsif p_action='postpone' then if i.review_state<>'pending_review' or p_scheduled_for is null or p_scheduled_for<=statement_timestamp() then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='postponed';
 elsif p_action='resume' then if i.review_state<>'postponed' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='pending_review';
 elsif p_action='cancel' then if i.review_state not in('pending_review','postponed','ready','stale') then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='cancelled';
 elsif p_action='regenerate' then if i.review_state<>'stale' or jsonb_typeof(p_draft)<>'object' then raise exception 'COMMUNICATION_REVIEW_TRANSITION_INVALID' using errcode='22023';end if;target_state:='pending_review';
 else raise exception 'COMMUNICATION_REVIEW_ACTION_INVALID' using errcode='22023';end if;
 next_draft:=case when p_action='regenerate' then p_draft else i.draft_render_data end;
 update platform.communication_intents set review_state=target_state,scheduled_for=case when target_state='postponed' then p_scheduled_for else null end,source_revision=case when p_action='regenerate' then (snapshot->>'revision')::bigint else source_revision end,
 dependency_fingerprint=case when p_action='regenerate' then snapshot->>'fingerprint' else dependency_fingerprint end,draft_render_data=next_draft,review_revision=review_revision+1,updated_at=statement_timestamp(),updated_by=p_actor,
 reviewed_at=case when target_state='ready' then statement_timestamp() else reviewed_at end,reviewed_by=case when target_state='ready' then p_actor else reviewed_by end,cancelled_at=case when target_state='cancelled' then statement_timestamp() else null end,cancellation_reason=case when target_state='cancelled' then 'review_cancelled' else null end where id=i.id returning * into i;
 insert into platform.communication_intent_versions(intent_id,review_revision,review_state,source_revision,dependency_fingerprint,draft_render_data,changed_by,change_reason) values(i.id,i.review_revision,i.review_state,i.source_revision,i.dependency_fingerprint,i.draft_render_data,p_actor,p_action);
 return jsonb_build_object('intentId',i.id,'reviewState',i.review_state,'reviewRevision',i.review_revision);
end $function$;
revoke all on function platform_private.transition_communication_intent(uuid,bigint,text,uuid,timestamptz,jsonb) from public,anon,authenticated,service_role;

alter table platform.notification_channel_deliveries drop constraint notification_channel_deliveries_status_check;
alter table platform.notification_channel_deliveries add constraint notification_channel_deliveries_status_check check(status in('pending','sent','failed','expired','cancelled'));
alter table platform.notification_channel_deliveries add column cancelled_at timestamptz,add column cancellation_reason text;
update platform.notification_channel_deliveries set status='cancelled',cancelled_at=statement_timestamp(),cancellation_reason='legacy_pre_communication_review_cutover',lease_token=null,lease_expires_at=null,next_attempt_at=null where channel in('whatsapp','sms') and status in('pending','failed');

create or replace function platform_private.stage_public_registration_decision_notification()
returns trigger language plpgsql security definer set search_path='' as $function$
declare v_event_id uuid;v_title text;v_body text;v_target text;v_dedupe text;v_destination_id uuid;v_public_id uuid;
begin
 if new.state not in('approved','rejected','waitlisted') or new.state is not distinct from old.state then return new;end if;select c.public_id into v_public_id from reservations.public_registration_channels c where c.id=new.channel_id;
 v_title:=case new.state when 'approved' then 'تم اعتماد طلب التسجيل' when 'rejected' then 'تم رفض طلب التسجيل' else 'تم وضع طلب التسجيل في قائمة الانتظار' end;v_body:=case new.state when 'approved' then 'تم اعتماد طلب التسجيل الخاص بك.' when 'rejected' then 'تم رفض طلب التسجيل الخاص بك.' else 'تم وضع طلب التسجيل الخاص بك في قائمة الانتظار.' end;
 v_target:='./public-registration.html?event='||v_public_id::text||'&requestReference='||new.request_reference;v_dedupe:='public-registration-decision:'||new.id::text||':'||new.revision::text;
 insert into platform.notification_events(event_type,module_key,resource_type,resource_id,scope_type,scope_id,title,body,target_url,dedupe_key) values('public_registration.decision','reservations','public_registration_request',new.id::text,'event',new.event_id::text,v_title,v_body,v_target,v_dedupe) on conflict(dedupe_key) do update set dedupe_key=excluded.dedupe_key returning id into v_event_id;
 if nullif(btrim(new.submitted_phone),'') is not null then insert into platform.notification_destinations(notification_event_id,destination_kind,destination) values(v_event_id,'phone',new.submitted_phone) on conflict do nothing;select id into v_destination_id from platform.notification_destinations where notification_event_id=v_event_id and destination_kind='phone' and destination=new.submitted_phone;perform platform_private.create_communication_intent(v_event_id,new.event_id,'public_registration_request',new.id::text,v_dedupe,v_destination_id,new.submitted_phone,'whatsapp','registration.'||new.state,jsonb_build_object('title',v_title,'body',v_body,'targetUrl',v_target));end if;
 insert into platform.notification_destinations(notification_event_id,destination_kind,applicant_push_subscription_id) select v_event_id,'applicant_push_subscription',s.id from platform.notification_applicant_push_subscriptions s where s.request_id=new.id and s.active on conflict do nothing;
 insert into platform.notification_channel_deliveries(notification_event_id,destination_id,channel) select v_event_id,d.id,'web_push' from platform.notification_destinations d where d.notification_event_id=v_event_id and d.destination_kind='applicant_push_subscription' on conflict do nothing;return new;
end $function$;
revoke all on function platform_private.stage_public_registration_decision_notification() from public,anon,authenticated,service_role;

do $verify$ begin
 if to_regclass('platform.notification_external_outbox') is not null then raise exception 'HISTORICAL_NOTIFICATION_EXTERNAL_OUTBOX_PRESENT';end if;
 if exists(select 1 from platform.notification_channel_deliveries where channel in('whatsapp','sms') and status in('pending','failed')) then raise exception 'LEGACY_EXTERNAL_DELIVERY_STILL_SENDABLE';end if;
 if exists(select 1 from platform.communication_event_policies where not review_required or auto_send) then raise exception 'COMMUNICATION_REVIEW_POLICY_UNSAFE';end if;
end $verify$;
commit;
