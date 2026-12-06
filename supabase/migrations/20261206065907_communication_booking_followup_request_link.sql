begin;

-- Route booking-originated customer updates to their linked public-registration
-- request. requestReference is only a lookup hint; it is never an authorization
-- credential. The page resolves local tracking or requires identity recovery.

do $patch$
declare
  v_definition text;
  v_old_declaration text := $old$  v_booking_status text;$old$;
  v_new_declaration text := $new$  v_booking_status text;
  v_request_reference text;
  v_request_match_count integer;$new$;
  v_old_target text := $old$    v_target:='./public-registration.html?event='||c.public_id::text;
    v_booking_status:=case$old$;
  v_new_target text := $new$    select count(distinct request.id)
      into v_request_match_count
      from reservations.public_registration_requests request
      where request.event_id=b.event_id
        and request.state='approved'
        and (
          request.booking_id=b.id
          or exists (
            select 1
            from reservations.public_registration_request_members request_member
            where request_member.request_id=request.id
              and request_member.booking_id=b.id
              and request_member.review_state='approved'
          )
        );

    if v_request_match_count>1 then
      raise exception 'COMMUNICATION_PUBLIC_FOLLOWUP_AMBIGUOUS' using errcode='P0002';
    elsif v_request_match_count=1 then
      select request.request_reference
        into v_request_reference
        from reservations.public_registration_requests request
        where request.event_id=b.event_id
          and request.state='approved'
          and (
            request.booking_id=b.id
            or exists (
              select 1
              from reservations.public_registration_request_members request_member
              where request_member.request_id=request.id
                and request_member.booking_id=b.id
                and request_member.review_state='approved'
            )
          )
        limit 1;

      if v_request_reference is null then
        raise exception 'COMMUNICATION_PUBLIC_FOLLOWUP_REFERENCE_MISSING' using errcode='P0002';
      end if;
      v_target:='./public-registration.html?event='||c.public_id::text||'&requestReference='||v_request_reference;
    else
      -- Legacy/manual bookings without a public-registration request retain
      -- the event-level destination; never expose a booking UUID as a token.
      v_target:='./public-registration.html?event='||c.public_id::text;
    end if;

    v_booking_status:=case$new$;
begin
  v_definition:=pg_get_functiondef('platform_private.render_current_communication_draft(text,text,text,jsonb)'::regprocedure);

  if position(v_old_declaration in v_definition)=0
     or position(v_new_declaration in v_definition)>0
     or position(v_old_target in v_definition)=0
     or position(v_new_target in v_definition)>0 then
    raise exception 'COMMUNICATION_BOOKING_FOLLOWUP_RENDERER_SOURCE_DRIFT';
  end if;

  v_definition:=replace(v_definition,v_old_declaration,v_new_declaration);
  v_definition:=replace(v_definition,v_old_target,v_new_target);
  execute v_definition;

  if position('requestReference=' in pg_get_functiondef('platform_private.render_current_communication_draft(text,text,text,jsonb)'::regprocedure))=0
     or position('COMMUNICATION_PUBLIC_FOLLOWUP_AMBIGUOUS' in pg_get_functiondef('platform_private.render_current_communication_draft(text,text,text,jsonb)'::regprocedure))=0 then
    raise exception 'COMMUNICATION_BOOKING_FOLLOWUP_RENDERER_POSTCONDITION_FAILED';
  end if;
end
$patch$;

commit;
