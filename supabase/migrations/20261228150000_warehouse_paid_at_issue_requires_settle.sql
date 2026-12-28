begin;

-- Money received is one permission: warehouse.account.settle. An employee who may only issue stock can create the issue,
-- but cannot write a "paid now" amount on its lines; the amount is then recorded later by someone who may settle accounts.
-- The check sits right after the paid total is computed, so a refused attempt rolls back the whole draft change.
-- Rollback: re-run the create_issue_draft / update_document_draft_pre_unit_conversion definitions from 20261227100000_warehouse_beneficiary_account.sql.
do $mig$
declare
  def text; guard text;
  create_marker text:='  select coalesce(sum(paid_amount),0) into paid from warehouse.issue_lines where document_id=created_document_id;';
  update_marker text:='    select coalesce(sum(paid_amount),0) into paid from warehouse.issue_lines where document_id=p_document_id;';
begin
  guard:=chr(10)||'  if paid>0 then begin perform warehouse_private.require_permission(p_device_id,''warehouse.account.settle''); exception when others then raise exception ''WAREHOUSE_PAID_AT_ISSUE_REQUIRES_SETTLE'' using errcode=''42501''; end; end if;';

  select pg_get_functiondef('warehouse.create_issue_draft(uuid,uuid,jsonb)'::regprocedure) into def;
  if position('WAREHOUSE_PAID_AT_ISSUE_REQUIRES_SETTLE' in def)=0 then
    if position(create_marker in def)=0 then raise exception 'create_issue_draft marker not found'; end if;
    execute replace(def,create_marker,create_marker||guard);
  end if;

  select pg_get_functiondef('warehouse.update_document_draft_pre_unit_conversion(uuid,uuid,text,uuid,bigint,jsonb)'::regprocedure) into def;
  if position('WAREHOUSE_PAID_AT_ISSUE_REQUIRES_SETTLE' in def)=0 then
    if position(update_marker in def)=0 then raise exception 'update_document_draft marker not found'; end if;
    execute replace(def,update_marker,update_marker||guard);
  end if;
end $mig$;

commit;
