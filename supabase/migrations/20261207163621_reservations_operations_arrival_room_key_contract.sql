do $$
declare
  definition text;
begin
  select pg_get_functiondef('reservations_private.read_scoped(uuid,text,jsonb)'::regprocedure)
  into definition;

  if position('''arrived'',o.arrived_at is not null' in definition)=0 then
    definition:=replace(
      definition,
      '''arrivedAt'',o.arrived_at,',
      '''arrivedAt'',o.arrived_at,''arrived'',o.arrived_at is not null,'
    );
  end if;

  if position('''keyDelivered'',ra.key_holder_occupancy_id is not null' in definition)=0 then
    definition:=replace(
      definition,
      '''keyHolderOccupancyId'',ra.key_holder_occupancy_id,',
      '''keyHolderOccupancyId'',ra.key_holder_occupancy_id,''keyHolderParticipationId'',khcp.id,''keyHolderPersonId'',khcp.person_id,''keyDelivered'',ra.key_holder_occupancy_id is not null,'
    );
  end if;

  if position('''arrived'',o.arrived_at is not null' in definition)=0
     or position('''keyHolderPersonId'',khcp.person_id' in definition)=0
     or position('''keyDelivered'',ra.key_holder_occupancy_id is not null' in definition)=0 then
    raise exception 'RESERVATIONS_OPERATIONS_CONTRACT_PATCH_INCOMPLETE';
  end if;

  execute definition;
end
$$;

comment on function reservations_private.read_scoped(uuid,text,jsonb) is
'Canonical Reservations read contract. Accommodation arrival derives from occupancy.arrived_at; room-key custody derives from the current room assignment holder occupancy.';
