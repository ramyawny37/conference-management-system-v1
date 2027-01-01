const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=p=>fs.readFileSync(p,'utf8');
const migration=read('supabase/migrations/20261227100000_warehouse_beneficiary_account.sql');
const dispatch=read('supabase/migrations/20261227110000_warehouse_beneficiary_account_dispatch.sql');
const gateway=read('supabase/functions/platform-device-operation/index.ts');
const contract=read('js/supabase/warehouse-device-operation-contract.js');
const accounts=read('js/warehouse/beneficiary-accounts.js');
const issue=read('js/warehouse/historical-operations.js');
const OPS=['record_beneficiary_payment','cancel_beneficiary_payment','get_beneficiary_statement','list_beneficiary_balances'];

test('payment is stored per issue line, never as a lump sum split across lines',()=>{
  assert.match(migration,/add column line_total numeric generated always as/);
  assert.match(migration,/add column paid_amount numeric not null default 0/);
  assert.match(migration,/check \(paid_amount>=0 and paid_amount<=line_total\)/);
  assert.match(migration,/beneficiary_payment_allocations[\s\S]*unique\(payment_id,issue_line_id\)/);
  assert.match(migration,/WAREHOUSE_PAYMENT_EXCEEDS_REMAINING/);
  assert.match(migration,/WAREHOUSE_REVERSAL_BLOCKED_BY_PAYMENTS/);
  assert.doesNotMatch(migration,/PAID_NOW_INVALID/);
});
test('create and update share one line-terms helper and no new wrapper layer is added',()=>{
  assert.match(migration,/function warehouse_private\.apply_issue_line_terms/);
  assert.equal((migration.match(/perform warehouse_private\.apply_issue_line_terms/g)||[]).length,2);
  assert.doesNotMatch(migration,/_v2|_new\b|_wrapper/);
});
test('new operations are reachable only through dispatcher, gateway allowlist and contract',()=>{
  for(const op of OPS){
    assert.ok(dispatch.includes("when ''"+op+"'' then"),op+' dispatcher');
    assert.ok(gateway.includes("'"+op+"'"),op+' gateway');
    assert.ok(contract.includes("['"+op+"',"),op+' contract');
  }
  assert.match(migration,/revoke all on function warehouse\.record_beneficiary_payment/);
  assert.match(gateway,/WAREHOUSE_PAYMENT_EXCEEDS_REMAINING/);
});
test('Issue screen sends a paid amount per line and no document-level lump sum',()=>{
  assert.match(issue,/paidAmount:issueActual\(context,line\)===0\?0:Number\(line\.paidAmount\|\|0\)/);
  assert.doesNotMatch(issue,/paidNow:Number\(issueState/);
  assert.doesNotMatch(issue,/data-wh-paid-now/);
  assert.match(issue,/data-wh-issue-paid\b/);
});
test('account screen status and remaining are computed per line',()=>{
  const win={};vm.runInNewContext(require('fs').readFileSync('js/warehouse/format.js','utf8')+'\n'+read('js/warehouse/account-views.js')+'\n'+accounts,{window:win});
  const api=win.WarehouseBeneficiaryAccounts;
  assert.equal(api.remainingOf({lineTotal:100,paidAtIssue:30,paidLater:20}),50);
  assert.equal(api.statusOf({lineTotal:100,paidAtIssue:0,paidLater:0}).key,'unpaid');
  assert.equal(api.statusOf({lineTotal:100,paidAtIssue:30,paidLater:0}).key,'partial');
  assert.equal(api.statusOf({lineTotal:100,paidAtIssue:30,paidLater:70}).key,'paid');
  assert.equal(api.statusOf({lineTotal:0,paidAtIssue:0,paidLater:0}).key,'none');
});

test('the home crumb in every Warehouse screen is a working link to the Warehouse dashboard',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(workspace,/<span role="link" tabindex="0" data-wh-home>/);
  assert.match(workspace,/data-wh-home[\s\S]{0,300}navigate\(''\)/);
  assert.doesNotMatch(workspace,/showPlatformModules/);
});

test('a new item offers opening balance, and the opening screen can list every active item',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  const operations=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
  assert.match(workspace,/offerOpeningBalance\(payload\.name\)/);
  assert.match(workspace,/setOpeningItem\(saved\.id\)/);
  assert.match(workspace,/navigate\('adjustments\?mode=opening_balance'\)/);
  assert.match(operations,/setOpeningItem:function/);
  assert.match(operations,/data-wh-fill-items/);
  assert.match(operations,/lineEditor\(deps,mode,opening&&pendingOpeningItem\?/);
});

test('the items screen can add many items in one table, saving each through the same item operation',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(workspace,/data-wh-items-bulk/);
  assert.match(workspace,/function openBulkItems\(node\)/);
  assert.match(workspace,/invoke\('upsert_item_master',\{p_entity_kind:'item',p_entity_id:null,p_expected_revision:0/);
  assert.match(workspace,/اختر التصنيف والوحدة/);
});

test('categories can sit under a parent category and items show the full category path',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  assert.match(workspace,/function parentCategoryField\(row\)/);
  assert.match(workspace,/function categoryPath\(x\)/);
  assert.match(workspace,/data-category-parent/);
  assert.doesNotMatch(workspace,/payload=\{name:d\.name,description:d\.description\|\|'',parentId:'',status/);
});

test('opening balance lines preselect the item base unit and the form buttons have room',()=>{
  const operations=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
  const css=fs.readFileSync('style.css','utf8');
  assert.match(operations,/var baseUnit=String\(value\(itemMeta\(deps,itemSelect\.value\),\['base_unit_id','baseUnitId'\],''\)\)/);
  assert.match(css,/\.warehouse-form-actions button\{padding-inline:18px\}/);
});

test('the balances table shows the calculation time in readable form',()=>{
  const operations=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
  assert.match(operations,/readableTimestamp\(value\(row,\['calculated_at','calculatedAt'\],''\)\)/);
});

test('beneficiary account actions look like buttons and payment opens in one dialog',()=>{
  const accounts=fs.readFileSync('js/warehouse/beneficiary-accounts.js','utf8');
  const css=fs.readFileSync('style.css','utf8');
  assert.match(accounts,/WarehouseAccountViews\.party/);
  assert.match(css,/\.warehouse-account-actions button,\[data-wh-pay-cancel\]\{/);
});

test('on phones the many-items table becomes cards and empty conversion notes are hidden',()=>{
  const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
  const css=fs.readFileSync('style.css','utf8');
  assert.match(workspace,/data-label="سعر الصرف"/);
  assert.match(css,/\[data-wh-bulk-items\] td\[data-label\]:before\{content:attr\(data-label\)/);
  assert.match(css,/\.warehouse-operation-line \.warehouse-notice:empty\{display:none\}/);
});

test('in transfers the unit list follows the chosen item, including added lines',()=>{
  const ops=read('js/warehouse/remaining-operations.js');
  assert.match(ops,/function syncLineUnit\(deps,row\)/);
  assert.match(ops,/form\.onchange=function\(event\)\{var row=event\.target\.closest[\s\S]*?syncLineUnit\(deps,row\)/);
});

test('the approvals table shows Arabic kinds and a readable date, never a raw id',()=>{
  const ops=read('js/warehouse/remaining-operations.js');
  assert.match(ops,/function requestKindLabel/);
  assert.match(ops,/function documentKindLabel/);
  const row=ops.slice(ops.indexOf('function approvals(deps)'));
  assert.match(row,/readableTimestamp\(value\(request,\['submitted_at','created_at'\]/);
  assert.doesNotMatch(row,/requester_user_id/);
});

test('reasons are asked in an in-page dialog, never a browser prompt box',()=>{
  for(const f of ['workspace','historical-operations','remaining-operations','party-management','beneficiary-accounts'])assert.doesNotMatch(read('js/warehouse/'+f+'.js'),/\bprompt\(|\bconfirm\(|\balert\(/);
  const ws=read('js/warehouse/workspace.js');
  assert.match(ws,/function askReason\(options\)/);
  assert.match(ws,/askReason:askReason/);
  assert.match(ws,/role="dialog" aria-modal="true"/);
  assert.match(ws,/text\.length<3/);
});
test('a refused reversal gets an honest message instead of try again',()=>{
  assert.match(read('js/warehouse/workspace.js'),/تعذر تنفيذ العكس\. قد يكون السبب وجود حركات أحدث/);
});
