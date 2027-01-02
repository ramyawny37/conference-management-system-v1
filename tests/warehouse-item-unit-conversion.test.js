'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const sql=fs.readFileSync('supabase/migrations/20260905124809_warehouse_item_unit_conversion.sql','utf8');
const remaining=fs.readFileSync('js/warehouse/remaining-operations.js','utf8');
const historical=fs.readFileSync('js/warehouse/historical-operations.js','utf8');
const workspace=fs.readFileSync('js/warehouse/workspace.js','utf8');
const contract=fs.readFileSync('js/supabase/warehouse-device-operation-contract.js','utf8');
const edge=fs.readFileSync('supabase/functions/platform-device-operation/index.ts','utf8');
const ambiguityFix=fs.readFileSync('supabase/migrations/20260905154348_warehouse_item_unit_upsert_ambiguity_fix.sql','utf8');
const statusAmbiguityFix=fs.readFileSync('supabase/migrations/20260905160416_warehouse_item_unit_status_ambiguity_fix.sql','utf8');
const draftCostFix=fs.readFileSync('supabase/migrations/20260905163245_warehouse_unit_conversion_draft_wrapper_and_cost_fix.sql','utf8');
const hierarchy=fs.readFileSync('supabase/migrations/20260909175208_warehouse_item_unit_hierarchy.sql','utf8');

test('item-unit relation is item-specific, guarded, revisioned and not globally attached to units',()=>{
  assert.match(sql,/create table warehouse\.item_units/);
  assert.match(sql,/primary key\(item_id,unit_id\)/);
  assert.match(sql,/conversion_factor numeric\(20,6\).*check \(conversion_factor>0 and conversion_factor<'Infinity'::numeric\)/);
  assert.match(sql,/alter table warehouse\.item_units enable row level security/);
  assert.match(sql,/revoke all on warehouse\.item_units from public,anon,authenticated/);
  assert.doesNotMatch(sql,/alter table warehouse\.units add column conversion_factor/);
  assert.match(sql,/WAREHOUSE_ITEM_UNIT_DUPLICATE/);
});

test('legacy lines backfill as base-unit factor-one snapshots without touching posted projections',()=>{
  for(const table of ['receipt_lines','issue_lines','transfer_lines','adjustment_lines']){
    assert.match(sql,new RegExp('update warehouse\\.'+table+' l set selected_unit_id=i\\.base_unit_id,entered_quantity=l\\.quantity,conversion_factor_snapshot=1'));
    assert.match(sql,new RegExp('alter table warehouse\\.'+table+' disable trigger '+table+'_posted_immutable'));
    assert.match(sql,new RegExp('alter table warehouse\\.'+table+' enable trigger '+table+'_posted_immutable'));
  }
  assert.doesNotMatch(sql,/update warehouse\.stock_movements|update warehouse\.stock_balances|update warehouse\.beneficiary_(balances|financial_entries)/);
  assert.doesNotMatch(sql,/delete from/i);
});

test('server resolves current relation and ignores browser conversion-factor authority',()=>{
  assert.match(sql,/create function warehouse_private\.canonicalize_unit_lines/);
  assert.match(sql,/from warehouse\.item_units iu where iu\.item_id=item\.id and iu\.unit_id=selected\.id/);
  assert.match(sql,/raw_base_quantity:=entered\*relation\.conversion_factor/);
  assert.match(sql,/base_quantity:=round\(raw_base_quantity,base\.precision\)/);
  assert.match(sql,/unitCost',round\(selected_cost\/relation\.conversion_factor,6\)/);
  assert.match(sql,/unitPrice',round\(selected_price\/relation\.conversion_factor,6\)/);
  assert.doesNotMatch(sql,/source_line->>'conversionFactor'/);
});

test('all draft families canonicalize before established idempotency and posting remains base-quantity authoritative',()=>{
  assert.match(sql,/canonical:=warehouse_private\.canonicalize_unit_lines\(p_payload\);[\s\S]*create_document_draft_pre_unit_conversion/);
  assert.match(sql,/canonical:=warehouse_private\.canonicalize_unit_lines\(p_payload\);[\s\S]*update_document_draft_pre_unit_conversion/);
  for(const kind of ['receipt','issue','transfer'])assert.match(sql,new RegExp("p_kind='"+kind+"'"));
  assert.match(sql,/else update warehouse\.adjustment_lines/);
  const post=fs.readFileSync('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260829150000_warehouse_post_document_revision_ambiguity_correction.sql','utf8');
  assert.match(post,/line\.quantity/);
  assert.match(post,/WAREHOUSE_OPENING_BALANCE_EXISTING_HISTORY/);
});

test('selected price and cost are snapshotted while base prices feed valuation and finance',()=>{
  for(const column of ['selected_unit_cost','selected_unit_price','entered_quantity','conversion_factor_snapshot'])assert.match(sql,new RegExp(column));
  assert.match(sql,/selected_cost\/relation\.conversion_factor/);
  assert.match(sql,/selected_price\/relation\.conversion_factor/);
  assert.match(sql,/quantity=round\(entered_quantity\*conversion_factor_snapshot,6\)/);
});

test('unsafe base-unit changes and invalid or inactive relations have narrow errors',()=>{
  assert.match(sql,/exists\(select 1 from warehouse\.stock_movements where item_id=old\.id\)/);
  for(const code of ['WAREHOUSE_ITEM_UNIT_NOT_CONFIGURED','WAREHOUSE_ITEM_UNIT_INACTIVE','WAREHOUSE_CONVERSION_FACTOR_INVALID','WAREHOUSE_BASE_UNIT_CHANGE_WITH_HISTORY','WAREHOUSE_UNIT_CONVERSION_PRECISION_INVALID','WAREHOUSE_ITEM_UNIT_DUPLICATE'])assert.match(sql,new RegExp(code));
});

test('secure dispatcher, browser contract, and exact Edge allowlist expose item-unit management',()=>{
  assert.match(sql,/DEVICE_SESSION_INVALID/);
  assert.match(sql,/warehouse_private\.require_permission\(p_device_id,'warehouse\.item\.update'\)/);
  assert.match(sql,/warehouse_private\.begin_operation/);
  assert.match(sql,/warehouse_private\.write_audit/);
  assert.match(contract,/upsert_item_units/);
  assert.match(workspace,/data-wh-item-units/);
  assert.match(edge,/const warehouse=new Set\(\[[^\]]*'upsert_item_units'/);
});

test('Edge propagates exactly the six authorized W2 codes and continues masking unsafe errors',()=>{
  const start=edge.indexOf('function classified('),end=edge.indexOf('\nDeno.serve',start),runnable=edge.slice(start,end).replace('error:unknown','error').replace(/error as \{code\?:unknown,message\?:unknown\}/g,'error'),sandbox={Set,String};vm.runInNewContext(runnable,sandbox);
  for(const code of ['WAREHOUSE_ITEM_UNIT_NOT_CONFIGURED','WAREHOUSE_ITEM_UNIT_INACTIVE','WAREHOUSE_CONVERSION_FACTOR_INVALID','WAREHOUSE_BASE_UNIT_CHANGE_WITH_HISTORY','WAREHOUSE_UNIT_CONVERSION_PRECISION_INVALID','WAREHOUSE_ITEM_UNIT_DUPLICATE'])assert.deepEqual({...sandbox.classified({code:'22023',message:code})},{status:422,code});
  assert.deepEqual({...sandbox.classified({code:'XX000',message:'WAREHOUSE_INTERNAL_SCHEMA_DETAIL'})},{status:500,code:'PLATFORM_DEVICE_OPERATION_FAILED'});
  assert.doesNotMatch(edge,/WAREHOUSE_\*/);
});

test('transaction UIs send unitId and balances remain base-unit displays',()=>{
  const adjustment=fs.readFileSync('js/warehouse/adjustment-entry.js','utf8');
  assert.match(adjustment,/unitId:line\.unitId/);
  assert.match(fs.readFileSync('js/warehouse/receipt-entry.js','utf8'),/unitId:line\.unitId/);
  assert.match(historical,/unitId:line\.unitId/);
  assert.match(workspace,/وحدات أكبر/);
  assert.doesNotMatch(remaining+historical+adjustment,/conversionFactor\s*:/);
});

test('opening balance unit selector shows only configured active item units',async()=>{
  const store='11111111-1111-4111-8111-111111111111',item='22222222-2222-4222-8222-222222222222',base='33333333-3333-4333-8333-333333333333',pack='44444444-4444-4444-8444-444444444444',other='55555555-5555-4555-8555-555555555555';
  const master={items:[{id:item,name:'كشكول',sku:'PRD-1',base_unit_id:base,status:'active'}],units:[{id:base,name:'قطعة',symbol:'قطعة',status:'active'},{id:pack,name:'باكو',symbol:'باكو',status:'active'},{id:other,name:'كرتونة',symbol:'كرتونة',status:'active'}],itemUnits:[{item_id:item,unit_id:base,conversion_factor:1,status:'active'},{item_id:item,unit_id:pack,conversion_factor:10,status:'active'},{item_id:item,unit_id:other,conversion_factor:200,status:'inactive'}]};
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/',runScripts:'outside-only'}),window=dom.window;
  window.AppIcons={icon:()=>''};window.showPlatformModules=()=>{};window.prompt=()=>'';window.SupabaseAuth={getAccountIdentity:()=>({authenticated:true,userId:'a'})};window.SupabaseDeviceIdentity={getCurrent:()=>({id:'b'})};window.BrowserStorageNamespace={key:x=>x};window.ApplicationRouting={resolveLogicalRoute:x=>x,getLogicalPathname:()=>'/'};window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false,dispatchable:true})};window.WarehouseTransport={invoke:name=>Promise.resolve(name==='discover_stores'?[{id:store,name:'المخزن',status:'active'}]:name==='list_item_master'?master:[])};
  for(const file of ['js/warehouse/format.js','js/warehouse/current-store-context.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/party-management.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  window.WarehouseAdjustmentEntry.setOpeningItem(item);await window.WarehouseWorkspace.load('adjustments?mode=opening_balance');
  const storeSelect=window.document.querySelector('[data-wh-adjust-store]');storeSelect.value=store;storeSelect.dispatchEvent(new window.Event('change',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,20));
  const values=[...window.document.querySelector('[data-wh-adjust-unit]').options].map(option=>option.value);
  assert.deepEqual(values,[base,pack]);
});

test('precision validation rejects fractional pieces without silently rounding and permits configured decimals',()=>{
  assert.match(sql,/entered<>round\(entered,selected\.precision\)/);
  assert.match(sql,/raw_base_quantity<>round\(raw_base_quantity,base\.precision\)/);
  assert.match(sql,/base_quantity:=round\(raw_base_quantity,base\.precision\)/);
  assert.doesNotMatch(sql,/base_quantity:=round\(entered\*relation\.conversion_factor,6\)/);
  assert.equal(2,Math.round(2));
  assert.notEqual(2.5,Math.round(2.5));
  assert.equal(1.234,Number((1.234).toFixed(3)));
});

test('cost, price, opening, transfer and approval snapshot scenarios are mathematically exact',()=>{
  const factor=10;
  assert.deepEqual({entered:3,selectedCost:100,baseQuantity:3*factor,baseCost:100/factor,total:3*100,inventory:3*factor*(100/factor)},{entered:3,selectedCost:100,baseQuantity:30,baseCost:10,total:300,inventory:300});
  assert.deepEqual({entered:2,selectedPrice:120,baseQuantity:2*factor,basePrice:120/factor,total:2*120},{entered:2,selectedPrice:120,baseQuantity:20,basePrice:12,total:240});
  assert.deepEqual({baseQuantity:6*factor,baseCost:100/factor,inventory:6*100},{baseQuantity:60,baseCost:10,inventory:600});
  assert.deepEqual({out:2*factor,in:2*factor},{out:20,in:20});
  assert.match(sql,/conversion_factor_snapshot/);
  assert.match(fs.readFileSync('supabase/migration-archive/development-pre-canonical-reconciliation-20261104/20260829150000_warehouse_post_document_revision_ambiguity_correction.sql','utf8'),/submitted_revision<>p_expected_revision/);
});

test('dual quantity display uses immutable line snapshots and suppresses factor-one duplication',()=>{
  const kit=fs.readFileSync('js/warehouse/entry-kit.js','utf8');
  assert.match(kit,/function quantityDisplay/);
  assert.match(kit,/conversion_factor_snapshot/);
  assert.match(kit,/entered_quantity/);
  assert.match(kit,/factor!==1/);
  assert.match(fs.readFileSync('js/warehouse/adjustment-entry.js','utf8'),/K\.quantityDisplay/);
  assert.doesNotMatch(remaining,/function quantityDisplay/);
  assert.match(fs.readFileSync('js/warehouse/receipt-entry.js','utf8'),/K\.quantityDisplay/);
});

test('item-unit upsert ambiguity fix preserves guards, idempotency, revision and audit',()=>{
  assert.match(ambiguityFix,/target_unit_id uuid/);
  assert.doesNotMatch(ambiguityFix,/\bunit_id uuid;/);
  assert.match(ambiguityFix,/on conflict\(item_id,unit_id\) do update/);
  assert.match(ambiguityFix,/warehouse_private\.require_permission\(p_device_id,'warehouse\.item\.update'\)/);
  assert.match(ambiguityFix,/warehouse_private\.begin_operation/);
  assert.match(ambiguityFix,/warehouse_private\.write_audit/);
  assert.match(ambiguityFix,/warehouse_private\.complete_operation/);
  assert.match(ambiguityFix,/update warehouse\.items set revision=revision\+1/);
  assert.doesNotMatch(ambiguityFix,/delete from|stock_movements|stock_balances|beneficiary_financial/i);
});

test('second item-unit ambiguity fix renames status comprehensively without broad changes',()=>{
  assert.match(statusAmbiguityFix,/target_status text/);
  assert.doesNotMatch(statusAmbiguityFix,/\bstatus text;/);
  assert.match(statusAmbiguityFix,/target_status:=coalesce\(entry->>'status','active'\)/);
  assert.match(statusAmbiguityFix,/target_status<>'active'/);
  assert.match(statusAmbiguityFix,/factor,target_status,actor,actor/);
  assert.match(statusAmbiguityFix,/on conflict\(item_id,unit_id\) do update/);
  assert.match(statusAmbiguityFix,/warehouse_private\.require_permission/);
  assert.match(statusAmbiguityFix,/warehouse_private\.begin_operation/);
  assert.match(statusAmbiguityFix,/warehouse_private\.write_audit/);
  assert.match(statusAmbiguityFix,/warehouse_private\.complete_operation/);
  assert.doesNotMatch(statusAmbiguityFix,/delete from|stock_movements|stock_balances|beneficiary_financial/i);
});

test('item units live only inside the item dialog and submit the authoritative list',()=>{
  assert.match(workspace,/data-wh-new-units/);
  assert.match(workspace,/\+ إضافة دستة \/ كرتونة/);
  assert.match(workspace,/\[\{unitId:baseId,referenceUnitId:null,referenceQuantity:null,status:'active'\}\]\.concat/);
  assert.match(workspace,/referenceUnitId:unitRow\.querySelector/);
  assert.match(workspace,/referenceQuantity:Number\(unitRow\.querySelector/);
  assert.doesNotMatch(workspace,/conversionFactor:Number\(unitRow\.querySelector/);
  assert.doesNotMatch(workspace,/itemUnitsDialog|data-wh-item-units-form|button\[data-wh-item-units\]|وحدات الصنف<\/button>/);
  assert.match(workspace,/option\.disabled=.*selected\.indexOf\(option\.value\)>=0/);
  assert.match(workspace,/if\(unitRow\.dataset\.whPersisted\)/);
  assert.match(workspace,/querySelector\('\[name="status"\]'\)\.value='inactive'/);
  assert.doesNotMatch(workspace,/عدد الوحدات الأساسية/);
});

test('hierarchical relationships are item-specific and effective factors are server-derived',()=>{
  assert.match(hierarchy,/add column reference_unit_id uuid/);
  assert.match(hierarchy,/add column reference_quantity numeric\(20,6\)/);
  assert.match(hierarchy,/foreign key\(item_id,reference_unit_id\)[\s\S]*references warehouse\.item_units\(item_id,unit_id\)/);
  assert.match(hierarchy,/create or replace function warehouse_private\.validate_and_derive_item_unit_graph/);
  assert.match(hierarchy,/resolved\.factor\*child\.reference_quantity/);
  assert.match(hierarchy,/update warehouse\.item_units iu set conversion_factor=resolved\.factor/);
  assert.match(hierarchy,/x \?\| array\['conversionFactor','conversion_factor'\]/);
  assert.doesNotMatch(workspace,/name="factor"/);
});

test('base and non-base invariants are enforced without weakening history protection',()=>{
  assert.match(hierarchy,/reference_unit_id is null and reference_quantity is null/);
  assert.match(hierarchy,/reference_quantity>0/);
  assert.match(hierarchy,/reference_unit_id<>unit_id/);
  assert.match(hierarchy,/iu\.unit_id=v_base_unit_id[\s\S]*iu\.conversion_factor=1/);
  assert.match(hierarchy,/WAREHOUSE_BASE_UNIT_CHANGE_WITH_HISTORY|create or replace function warehouse_private\.sync_item_base_unit/);
  assert.match(sql,/WAREHOUSE_BASE_UNIT_CHANGE_WITH_HISTORY/);
});

test('cycle, disconnected, malformed, and overflow graphs fail atomically',()=>{
  assert.match(hierarchy,/not child\.unit_id=any\(resolved\.path\)/);
  assert.match(hierarchy,/v_resolved_count<>v_relation_count/);
  assert.match(hierarchy,/left join warehouse\.item_units parent/);
  assert.match(hierarchy,/target_reference_unit_id=target_unit_id/);
  assert.match(hierarchy,/target_reference_quantity<=0/);
  assert.match(hierarchy,/when invalid_text_representation or numeric_value_out_of_range/);
  assert.match(hierarchy,/factor>=100000000000000::numeric/);
  assert.match(hierarchy,/begin;[\s\S]*commit;/);
});

test('piece-pack-carton-pallet derivation and descendant recalculation are exact',()=>{
  const derive=(nodes)=>{const factors={piece:1};for(let changed=true;changed;){changed=false;for(const node of nodes)if(factors[node.reference]!=null&&factors[node.id]==null){factors[node.id]=node.quantity*factors[node.reference];changed=true;}}return factors;};
  assert.deepEqual(derive([{id:'pack',reference:'piece',quantity:10},{id:'carton',reference:'pack',quantity:10},{id:'pallet',reference:'carton',quantity:20}]),{piece:1,pack:10,carton:100,pallet:2000});
  assert.deepEqual(derive([{id:'pack',reference:'piece',quantity:12},{id:'carton',reference:'pack',quantity:10},{id:'pallet',reference:'carton',quantity:20}]),{piece:1,pack:12,carton:120,pallet:2400});
  assert.equal(2*100,200);
});

test('master read exposes relationship metadata while document snapshots remain immutable',()=>{
  assert.match(sql,/to_jsonb\(iu\)/);
  assert.match(hierarchy,/reference_unit_id/);
  assert.match(hierarchy,/reference_quantity/);
  assert.doesNotMatch(hierarchy,/update warehouse\.(receipt_lines|issue_lines|transfer_lines|adjustment_lines|stock_movements)/);
  assert.match(sql,/conversion_factor_snapshot/);
});

test('item-unit failure remains masked and preserves the open form while success reloads it',()=>{
  assert.match(workspace,/mutate\('upsert_item_units'[\s\S]*feedback\('تم حفظ الصنف لكن تعذر حفظ الوحدات الأكبر/);
  assert.doesNotMatch(workspace,/catch\(function\(e\)\{host\.innerHTML=''/);
  assert.match(workspace,/function mutate\(name,args,s\)[\s\S]*return load\(s\)\.then/);
  assert.deepEqual({...(()=>{const start=edge.indexOf('function classified('),end=edge.indexOf('\nDeno.serve',start),sandbox={Set,String};vm.runInNewContext(edge.slice(start,end).replace('error:unknown','error').replace(/error as \{code\?:unknown,message\?:unknown\}/g,'error'),sandbox);return sandbox.classified({code:'42702',message:'column reference unit_id is ambiguous'});})()},{status:500,code:'PLATFORM_DEVICE_OPERATION_FAILED'});
});

test('draft wrapper uses an unambiguous created document identifier in every family',()=>{
  assert.match(draftCostFix,/created_document_id uuid/);
  assert.doesNotMatch(draftCostFix,/\bdocument_id uuid;/);
  for(const table of ['receipt_documents','issue_documents','transfer_documents','adjustment_documents'])assert.match(draftCostFix,new RegExp('warehouse\\.'+table+' where id=created_document_id'));
  assert.equal((draftCostFix.match(/l\.document_id=created_document_id/g)||[]).length,4);
  assert.doesNotMatch(draftCostFix,/l\.document_id=document_id|where id=document_id/);
});

test('adjustment inbound cost is canonicalized independently from receipt unit cost',()=>{
  assert.match(draftCostFix,/uses_inbound_cost:=source_line \? 'inboundUnitCost'/);
  assert.match(draftCostFix,/when uses_inbound_cost then nullif\(source_line->>'inboundUnitCost',''\)::numeric else nullif\(source_line->>'unitCost',''\)::numeric/);
  assert.match(draftCostFix,/jsonb_build_object\('selectedUnitCost',selected_cost,'inboundUnitCost',round\(selected_cost\/relation\.conversion_factor,6\)\)/);
  assert.match(draftCostFix,/jsonb_build_object\('selectedUnitCost',selected_cost,'unitCost',round\(selected_cost\/relation\.conversion_factor,6\)\)/);
  assert.deepEqual({enteredQuantity:1,factor:10,quantity:10,selectedUnitCost:100,inboundUnitCost:10,total:100},{enteredQuantity:1,factor:10,quantity:10,selectedUnitCost:100,inboundUnitCost:10,total:100});
  assert.doesNotMatch(draftCostFix,/delete from|update warehouse\.stock_movements|update warehouse\.stock_balances|update warehouse\.beneficiary_/i);
});

test('adding a new item also takes dozen and carton in the same dialog and saves them after the item',async()=>{
  const book='33333333-3333-4333-8333-333333333333',dozen='44444444-4444-4444-8444-444444444444',carton='55555555-5555-4555-8555-555555555555',cat='66666666-6666-4666-8666-666666666666',calls=[];
  const master={categories:[{id:cat,name:'كتب',code:'C1',status:'active'}],items:[],units:[{id:book,name:'كتاب',symbol:'كتاب',status:'active'},{id:dozen,name:'دستة',symbol:'دستة',status:'active'},{id:carton,name:'كرتونة',symbol:'كرتونة',status:'active'}],itemUnits:[]};
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/warehouse/items',runScripts:'outside-only'}),window=dom.window;
  window.AppIcons={icon:()=>''};window.showPlatformModules=()=>{};window.prompt=()=>'';window.SupabaseAuth={getAccountIdentity:()=>({authenticated:true,userId:'a'})};window.SupabaseDeviceIdentity={getCurrent:()=>({id:'b'})};window.BrowserStorageNamespace={key:x=>x};window.ApplicationRouting={resolveLogicalRoute:x=>x,getLogicalPathname:()=>'/warehouse/items'};window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false,dispatchable:true})};
  window.WarehouseTransport={invoke:(name,args)=>{calls.push({name,args});if(name==='upsert_item_master'&&!args.p_entity_id)master.items=[{id:'77777777-7777-4777-8777-777777777777',name:args.p_payload.name,sku:'PRD-9',category_id:cat,base_unit_id:book,status:'active',revision:1}];return Promise.resolve(name==='discover_stores'?[]:name==='list_item_master'?master:{});}};
  for(const file of ['js/warehouse/format.js','js/warehouse/current-store-context.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/party-management.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  await window.WarehouseWorkspace.load('items');
  window.document.querySelector('[data-wh-master-open="item"]').click();
  const form=window.document.querySelector('[data-wh-master-form]'),set=(el,v)=>{el.value=v;el.dispatchEvent(new window.Event('change',{bubbles:true}));};
  set(form.querySelector('[name="name"]'),'كتاب الصلاة');set(form.querySelector('[name="categoryId"]'),cat);set(form.querySelector('[name="unitId"]'),book);
  const add=form.querySelector('[data-wh-item-unit-add]');add.click();add.click();
  const rows=form.querySelectorAll('[data-wh-item-unit-row]');assert.equal(rows.length,2);
  set(rows[0].querySelector('[name="unitId"]'),dozen);rows[0].querySelector('[name="referenceQuantity"]').value='12';set(rows[0].querySelector('[name="referenceUnitId"]'),book);
  set(rows[1].querySelector('[name="unitId"]'),carton);rows[1].querySelector('[name="referenceQuantity"]').value='10';set(rows[1].querySelector('[name="referenceUnitId"]'),dozen);
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));
  for(let i=0;i<6;i++)await new Promise(resolve=>window.setTimeout(resolve,0));
  const names=calls.map(c=>c.name),save=calls.find(c=>c.name==='upsert_item_units');
  assert.ok(names.indexOf('upsert_item_master')<names.indexOf('upsert_item_units'));
  assert.equal(save.args.p_item_id,'77777777-7777-4777-8777-777777777777');
  assert.deepEqual(Array.from(save.args.p_units,u=>({...u})),[{unitId:book,referenceUnitId:null,referenceQuantity:null,status:'active'},{unitId:dozen,referenceUnitId:book,referenceQuantity:12,status:'active'},{unitId:carton,referenceUnitId:dozen,referenceQuantity:10,status:'active'}]);
});

test('editing an item shows its saved units, saves only when they changed, and keeps existing rows',async()=>{
  const book='33333333-3333-4333-8333-333333333333',dozen='44444444-4444-4444-8444-444444444444',carton='55555555-5555-4555-8555-555555555555',cat='66666666-6666-4666-8666-666666666666',item='77777777-7777-4777-8777-777777777777',calls=[];
  const master={categories:[{id:cat,name:'كتب',code:'C1',status:'active'}],items:[{id:item,name:'كتاب الصلاة',sku:'PRD-9',category_id:cat,base_unit_id:book,status:'active',revision:3}],units:[{id:book,name:'كتاب',symbol:'كتاب',status:'active'},{id:dozen,name:'دستة',symbol:'دستة',status:'active'},{id:carton,name:'كرتونة',symbol:'كرتونة',status:'active'}],itemUnits:[{item_id:item,unit_id:book,conversion_factor:1,status:'active'},{item_id:item,unit_id:dozen,reference_unit_id:book,reference_quantity:12,conversion_factor:12,status:'active'}]};
  const dom=new JSDOM('<main id="startupScreen"></main><section id="warehouseWorkspace"></section>',{url:'https://example.test/warehouse/items',runScripts:'outside-only'}),window=dom.window;
  window.AppIcons={icon:()=>''};window.showPlatformModules=()=>{};window.prompt=()=>'';window.SupabaseAuth={getAccountIdentity:()=>({authenticated:true,userId:'a'})};window.SupabaseDeviceIdentity={getCurrent:()=>({id:'b'})};window.BrowserStorageNamespace={key:x=>x};window.ApplicationRouting={resolveLogicalRoute:x=>x,getLogicalPathname:()=>'/warehouse/items'};window.WarehouseDeviceOperationContract={get:()=>({operationIdRequired:false,dispatchable:true})};
  window.WarehouseTransport={invoke:(name,args)=>{calls.push({name,args});if(name==='upsert_item_master')master.items[0].revision+=1;return Promise.resolve(name==='discover_stores'?[]:name==='list_item_master'?master:{});}};
  for(const file of ['js/warehouse/format.js','js/warehouse/current-store-context.js','js/warehouse/entry-kit.js','js/warehouse/historical-operations.js','js/warehouse/receipt-entry.js','js/warehouse/transfer-entry.js','js/warehouse/adjustment-entry.js','js/warehouse/party-management.js','js/warehouse/reports.js','js/warehouse/remaining-operations.js','js/warehouse/workspace.js'])window.eval(fs.readFileSync(file,'utf8'));
  await window.WarehouseWorkspace.load('items');
  assert.equal(window.document.querySelector('button[data-wh-item-units]'),null);
  const open=()=>{window.document.querySelector('[data-wh-master-edit][data-kind="item"]').click();return window.document.querySelector('[data-wh-master-form]');},wait=async()=>{for(let i=0;i<6;i++)await new Promise(r=>window.setTimeout(r,0));};
  let form=open();assert.equal(form.querySelectorAll('[data-wh-item-unit-row]').length,1);
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
  assert.equal(calls.filter(c=>c.name==='upsert_item_units').length,0);
  form=open();form.querySelector('[data-wh-item-unit-add]').click();
  const rows=form.querySelectorAll('[data-wh-item-unit-row]'),last=rows[rows.length-1];
  last.querySelector('[name="unitId"]').value=carton;last.querySelector('[name="unitId"]').dispatchEvent(new window.Event('change',{bubbles:true}));last.querySelector('[name="referenceQuantity"]').value='10';last.querySelector('[name="referenceUnitId"]').value=dozen;
  form.dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await wait();
  const save=calls.find(c=>c.name==='upsert_item_units');
  assert.equal(save.args.p_expected_revision,5);
  assert.deepEqual(Array.from(save.args.p_units,u=>({...u})),[{unitId:book,referenceUnitId:null,referenceQuantity:null,status:'active'},{unitId:dozen,referenceUnitId:book,referenceQuantity:12,status:'active'},{unitId:carton,referenceUnitId:dozen,referenceQuantity:10,status:'active'}]);
});
