begin;
drop trigger if exists notification_outbox_dispatch on platform.notification_outbox;
drop function if exists platform_private.dispatch_staged_notification();

alter table platform.notification_outbox
  add column if not exists dispatch_attempt_count integer not null default 0,
  add column if not exists last_dispatch_attempt_at timestamptz,
  add column if not exists last_dispatch_error text;

create or replace function platform.dispatch_notification_outbox(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path=''
as $function$
declare
  v_row platform.notification_outbox%rowtype;
  v_dispatched integer := 0;
  v_failed integer := 0;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'PLATFORM_NOTIFICATION_BACKEND_REQUIRED' using errcode='42501';
  end if;

  for v_row in
    select o.*
    from platform.notification_outbox o
    where o.dispatched_at is null
      and (
        o.last_dispatch_attempt_at is null
        or o.last_dispatch_attempt_at <= statement_timestamp()
          - make_interval(secs => least(1800, 30 * (2 ^ least(o.dispatch_attempt_count, 6))))
      )
    order by o.created_at, o.id
    for update skip locked
    limit least(greatest(coalesce(p_limit,100),1),100)
  loop
    begin
      perform platform_private.enqueue_notification_core(
        v_row.event_type,v_row.module_key,v_row.resource_type,v_row.resource_id,
        v_row.scope_type,v_row.scope_id,v_row.title,v_row.body,v_row.target_url,v_row.dedupe_key
      );
      update platform.notification_outbox
      set dispatched_at=statement_timestamp(),
          dispatch_attempt_count=dispatch_attempt_count+1,
          last_dispatch_attempt_at=statement_timestamp(),
          last_dispatch_error=null
      where id=v_row.id;
      v_dispatched:=v_dispatched+1;
    exception when others then
      update platform.notification_outbox
      set dispatch_attempt_count=dispatch_attempt_count+1,
          last_dispatch_attempt_at=statement_timestamp(),
          last_dispatch_error=left(sqlstate||':'||sqlerrm,1000)
      where id=v_row.id;
      v_failed:=v_failed+1;
    end;
  end loop;

  return jsonb_build_object('dispatched',v_dispatched,'failed',v_failed);
end
$function$;

revoke all on function platform.dispatch_notification_outbox(integer) from public,anon,authenticated;
grant execute on function platform.dispatch_notification_outbox(integer) to service_role;

do $guard$
begin
  if exists (
    select 1 from pg_trigger
    where tgrelid='platform.notification_outbox'::regclass
      and tgname='notification_outbox_dispatch'
      and not tgisinternal
  ) then
    raise exception 'PLATFORM_NOTIFICATION_OUTBOX_ASYNC_CUTOVER_FAILED';
  end if;
end
$guard$;
commit;
