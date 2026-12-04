begin;

-- Late standalone -> conference linking must re-key every event-scoped dependent
-- atomically. These foreign keys stay enforced, but are deferred inside the
-- relink transaction so parent and child partition keys can move together.
alter table reservations.event_guardian_children
  alter constraint event_guardian_children_event_fk deferrable initially immediate,
  alter constraint event_guardian_children_booking_fk deferrable initially immediate;

alter table reservations.person_credit_accounts
  alter constraint person_credit_accounts_event_fk deferrable initially immediate;

alter table reservations.person_credit_entries
  alter constraint person_credit_entries_event_account_fk deferrable initially immediate,
  alter constraint person_credit_entries_event_fk deferrable initially immediate;

alter table reservations.refund_disbursements
  alter constraint refund_disbursements_event_booking_fk deferrable initially immediate,
  alter constraint refund_disbursements_settlement_booking_fk deferrable initially immediate;

do $$
declare
  v_definition text;
  v_anchor text := E'  update reservations.booking_number_counters set scope_partition_id=v_new_partition where scope_partition_id=v_old_partition;';
  v_replacement text := E'  update reservations.booking_number_counters set scope_partition_id=v_new_partition where scope_partition_id=v_old_partition;\n'
    || E'  update reservations.event_guardian_children set scope_partition_id=v_new_partition where event_id=v_event_id and scope_partition_id=v_old_partition;\n'
    || E'  update reservations.booking_cancellation_settlements s set scope_partition_id=v_new_partition where s.scope_partition_id=v_old_partition and exists(select 1 from reservations.bookings b where b.id=s.booking_id and b.event_id=v_event_id);\n'
    || E'  update reservations.person_credit_accounts set scope_partition_id=v_new_partition where event_id=v_event_id and scope_partition_id=v_old_partition;\n'
    || E'  update reservations.person_credit_entries set scope_partition_id=v_new_partition where event_id=v_event_id and scope_partition_id=v_old_partition;\n'
    || E'  update reservations.refund_disbursements set scope_partition_id=v_new_partition where event_id=v_event_id and scope_partition_id=v_old_partition;';
begin
  select pg_get_functiondef(
    'reservations_private.link_standalone_event_to_conference(uuid,jsonb)'::regprocedure
  ) into v_definition;

  if v_definition is null
     or position(v_anchor in v_definition)=0
     or position('update reservations.event_guardian_children set scope_partition_id=v_new_partition' in v_definition)>0 then
    raise exception 'RESERVATIONS_LATE_LINK_DEPENDENT_REKEY_PRECONDITION_FAILED' using errcode='55000';
  end if;

  execute replace(v_definition,v_anchor,v_replacement);
end $$;

commit;
