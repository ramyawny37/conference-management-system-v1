-- Report booking pages now carry apologized bookings next to active ones so the participants report can list them.
-- The client keeps every financial and operational report on active bookings only (apologized people travel in a separate bucket).
-- Rollback: run the same replacement in reverse (new text -> old text) on reservations_private.read_scoped.
do $mig$
declare
  v_def text;
  v_old constant text := $q$b.event_id=v_event_id and b.scope_partition_id=v_partition and b.lifecycle_status='active' and (v_after_created_at is null$q$;
  v_new constant text := $q$b.event_id=v_event_id and b.scope_partition_id=v_partition and b.lifecycle_status in ('active','apologized') and (v_after_created_at is null$q$;
begin
  select pg_get_functiondef(p.oid) into v_def
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'reservations_private' and p.proname = 'read_scoped';
  if v_def is null then
    raise exception 'READ_SCOPED_NOT_FOUND';
  end if;
  if (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 1 then
    raise exception 'READ_SCOPED_REPORT_PAGE_FILTER_NOT_UNIQUE';
  end if;
  execute replace(v_def, v_old, v_new);
end
$mig$;
