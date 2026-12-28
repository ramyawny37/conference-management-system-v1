begin;

-- "Notes report": remembers which notes the team has already read, per event.
-- A note is identified by a stable key such as booking:<id> or payment-void:<id>; the note text itself is never copied here.
create table reservations.note_reads (
  event_id uuid not null references reservations.events(id) on delete cascade,
  note_key text not null check (note_key ~ '^[a-z-]{3,30}:[0-9a-f-]{36}$'),
  read_at timestamptz not null default now(),
  read_by_device uuid,
  primary key (event_id, note_key)
);
alter table reservations.note_reads enable row level security;
revoke all on reservations.note_reads from anon, authenticated;

create function reservations_private.list_note_reads(p_device_id uuid, p_args jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $fn$
declare v_event uuid := nullif(p_args->>'p_event_id','')::uuid;
begin
  if v_event is null then raise exception 'RESERVATIONS_READ_ARGUMENTS_INVALID' using errcode='22023'; end if;
  perform reservations_private.resolve_event_scope(p_device_id, v_event, 'reservations.reports.view');
  return coalesce((select jsonb_agg(r.note_key order by r.note_key) from reservations.note_reads r where r.event_id = v_event), '[]'::jsonb);
end $fn$;

create function reservations_private.set_note_read(p_device_id uuid, p_args jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_event uuid := nullif(p_args->>'p_event_id','')::uuid; v_key text := p_args->>'p_note_key'; v_read boolean;
begin
  if v_event is null or v_key is null or jsonb_typeof(p_args->'p_read') <> 'boolean' then
    raise exception 'RESERVATIONS_READ_ARGUMENTS_INVALID' using errcode='22023';
  end if;
  v_read := (p_args->>'p_read')::boolean;
  perform reservations_private.resolve_event_scope(p_device_id, v_event, 'reservations.reports.view');
  if v_read then
    insert into reservations.note_reads(event_id, note_key, read_by_device) values (v_event, v_key, p_device_id)
    on conflict (event_id, note_key) do nothing;
  else
    delete from reservations.note_reads where event_id = v_event and note_key = v_key;
  end if;
  return jsonb_build_object('noteKey', v_key, 'read', v_read);
end $fn$;
revoke all on function reservations_private.list_note_reads(uuid,jsonb), reservations_private.set_note_read(uuid,jsonb) from public, anon, authenticated;

commit;
