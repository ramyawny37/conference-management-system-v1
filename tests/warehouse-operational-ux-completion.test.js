const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const migration=fs.readFileSync('supabase/migrations/20260905111848_warehouse_draft_cancellation.sql','utf8');
const openingBalanceMigration=fs.readFileSync('supabase/migrations/20260905114731_opening_balance_reason_normalization.sql','utf8');
const historical=fs.readFileSync('js/warehouse/historical-operations.js','utf8');
const receiptEntry=fs.readFileSync('js/warehouse/receipt-entry.js','utf8');
const remaining=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
const adjustment=fs.readFileSync('js/warehouse/adjustment-entry.js','utf8');
const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
const contract=fs.readFileSync('js/supabase/warehouse-device-operation-contract.js','utf8');
const edge=fs.readFileSync('supabase/functions/platform-device-operation/index.ts','utf8');

test('draft cancellation is guarded, revision-safe, audited and replay-safe',()=>{
  assert.match(migration,/create function warehouse\.cancel_document_draft/);
  assert.match(migration,/warehouse_private\.require_permission/);
  assert.match(migration,/warehouse_private\.begin_operation/);
  assert.match(migration,/p_expected_revision/);
  assert.match(migration,/revision=revision\+1/);
  assert.match(migration,/document\.draft_cancelled/);
  assert.match(migration,/warehouse_private\.complete_operation/);
  assert.match(migration,/approval<>'not_submitted'/);
  assert.match(migration,/status='draft' and revision=p_expected_revision/);
});

test('cancellation is non-delete and cannot mutate stock or finance',()=>{
  const body=migration.match(/create function warehouse\.cancel_document_draft[\s\S]*?end;\n\$\$;/)[0];
  assert.doesNotMatch(body,/delete\s+from/i);
  assert.doesNotMatch(body,/insert\s+into\s+warehouse\.stock_movements/i);
  assert.doesNotMatch(body,/update\s+warehouse\.stock_balances/i);
  assert.doesNotMatch(body,/warehouse\.party_financial_ledger/i);
  assert.match(body,/'stockMovement',false,'financialMutation',false/);
});

test('all draft document families gain only the cancelled lifecycle state',()=>{
  for(const table of ['receipt_documents','issue_documents','transfer_documents','adjustment_documents'])assert.match(migration,new RegExp("'"+table+"'"));
  assert.match(migration,/status in \(''draft'',''posted'',''reversed'',''cancelled''\)/);
  assert.match(migration,/status in \(''draft'',''cancelled''\) and posted_at is null and reversed_at is null/);
  assert.doesNotMatch(migration,/status='cancelled'.*(posted_at|reversed_at)\s*=\s*statement_timestamp/s);
});

test('cancellation is exposed only through the guarded operation path',()=>{
  assert.match(contract,/cancel_document_draft/);
  assert.match(edge,/cancel_document_draft/);
  assert.match(receiptEntry,/deps\.mutate\('cancel_document_draft'/);
  assert.match(adjustment,/deps\.mutate\('cancel_document_draft'/);
  assert.doesNotMatch(historical,/\.from\(['"]warehouse\./);
  assert.doesNotMatch(remaining,/\.from\(['"]warehouse\./);
});

test('Edge classifier exposes only the four approved cancellation business errors',()=>{
  for(const code of ['WAREHOUSE_CANCELLATION_ARGUMENTS_REQUIRED','WAREHOUSE_CANCELLATION_REASON_REQUIRED','WAREHOUSE_DOCUMENT_STATE_INVALID','WAREHOUSE_CANCELLATION_APPROVAL_STATE_INVALID'])assert.match(edge,new RegExp("safeWarehouseBusiness=new Set\\(\\[[^\\]]*'"+code+"'"));
  assert.match(edge,/safeWarehouseBusiness\.has\(application\).*sqlState\.startsWith\('22'\)/);
  assert.doesNotMatch(edge,/safeWarehouseBusiness[^;]*WAREHOUSE_\*/);
});

test('cancelled UI is labelled and read-only while draft actions remain explicit',()=>{
  assert.match(workspace,/cancelled:'ملغاة'/);
  assert.match(receiptEntry,/status==='draft'.*data-wh-receipt-cancel/);
  assert.match(adjustment,/status!=='draft'.*data-wh-adjust-cancel/s);
  assert.match(receiptEntry,/status==='posted'.*data-wh-reversal-create/);
  assert.match(adjustment,/status!=='draft'.*submit_adjustment_for_approval/s);
});

test('receipt summaries and complete readable details use loaded data',()=>{
  assert.match(receiptEntry,/item&&item\.name.*' × '/);
  for(const label of ['تاريخ المستند','مخزن الاستلام','المورد','الصنف','قيمة السطر','إجمالي المستند'])assert.match(receiptEntry,new RegExp(label));
});

test('opening balance supports save-only and guarded create then post',()=>{
  assert.match(adjustment,/حفظ كمسودة فقط/);
  assert.match(adjustment,/حفظ وترحيل/);
  assert.match(adjustment,/createOperationId:global\.crypto\.randomUUID\(\),nextOperationId:global\.crypto\.randomUUID\(\)/);
  assert.match(adjustment,/invoke\('create_adjustment_draft'[\s\S]*invoke\(nextName/);
  assert.match(adjustment,/approval\?'submit_adjustment_for_approval':'post_adjustment'/);
  assert.match(workspace,/WAREHOUSE_OPENING_BALANCE_EXISTING_HISTORY/);
});

test('timestamps and issue completion summary are operationally readable',()=>{
  assert.match(fs.readFileSync('js/warehouse/format.js','utf8'),/Intl\.DateTimeFormat\('ar-EG'/);
  assert.match(remaining,/readableTimestamp\(value\(row,\['occurred_at'/);
  for(const label of ['رقم المستند','المستفيد','المخزن','الأصناف','المدفوع الآن','المتبقي'])assert.match(historical,new RegExp(label));
  assert.match(historical,/lineSummary:payload\.lines\.map/);
});

test('opening balance reason is normalized before idempotency, insert and audit',()=>{
  const normalization=openingBalanceMigration.indexOf("if p_kind='opening_balance' then");
  const idempotency=openingBalanceMigration.indexOf('warehouse_private.begin_operation');
  const insertion=openingBalanceMigration.indexOf('insert into warehouse.adjustment_documents');
  const audit=openingBalanceMigration.indexOf('warehouse_private.write_audit');
  assert.ok(normalization>-1&&normalization<idempotency&&idempotency<insertion&&insertion<audit);
  assert.match(openingBalanceMigration,/jsonb_set\([\s\S]*?\{reason\}[\s\S]*?coalesce\(nullif\(btrim\(p_payload->>'reason'\),''\),'رصيد افتتاحي'\)/);
  assert.match(openingBalanceMigration,/adjustment_documents[\s\S]*?p_payload->>'reason'/);
  assert.match(openingBalanceMigration,/write_audit[\s\S]*?p_payload->>'reason'/);
});

test('reason normalization is narrowly scoped and does not rewrite warehouse data',()=>{
  assert.match(openingBalanceMigration,/if p_kind='opening_balance' then/);
  assert.doesNotMatch(openingBalanceMigration,/alter\s+table|drop\s+constraint|update\s+warehouse\.stock_balances|insert\s+into\s+warehouse\.stock_movements|delete\s+from/i);
  assert.match(adjustment,/needsReason\?'<label class="warehouse-field"><span>السبب/);
  assert.match(adjustment,/approval:false,noun:'الرصيد الافتتاحي'/);
});
