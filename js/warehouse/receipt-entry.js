(function(global){
  'use strict';
  /* Receipt screen: pick the supplier, add items with quantity and cost, optionally pay the supplier now, save.
     Saving creates the document and posts it; a payment made now is recorded against the posted lines (supplier account). */
  var F=global.WarehouseFormat,arr=F.arr,money=F.money,today=F.today,dateText=F.day,quantity=F.quantity;
  var K=global.WarehouseEntryKit,value=K.value,byId=K.byId,active=K.active,unitLabel=K.unitLabel,bindPicker=K.bindPicker;

  var entry=null,lineSequence=0;

  function reset(supplierId){
    entry={supplierId:supplierId||'',supplierQuery:'',itemQuery:'',lines:[],documentDate:today(),notes:'',payMode:'later',partAmount:'',pending:null,success:null,focusLine:null};
  }

  /* ---------- numbers ---------- */
  function lineTotal(line){return Number(line.quantity||0)*Number(line.unitCost||0);}
  function total(){return entry.lines.reduce(function(sum,line){return sum+lineTotal(line);},0);}
  function paidNow(){
    var amount=total();
    if(entry.payMode==='full')return amount;
    if(entry.payMode==='part')return Math.min(Math.max(Number(entry.partAmount||0),0),amount);
    return 0;
  }
  function owed(context,supplierId){return Number(context.owed[supplierId]||0);}
  function available(context,itemId){
    var balance=arr(context.balances).find(function(row){return String(row.item_id)===String(itemId);});
    return Number(balance&&balance.quantity_on_hand||0);
  }
  /* Suggested cost per selected unit: the item's current average cost (per base unit) times the unit factor. */
  function suggestedCost(context,itemId,unitId){
    var balance=arr(context.balances).find(function(row){return String(row.item_id)===String(itemId);});
    return Number(balance&&balance.weighted_average_unit_cost||0)*K.unitFactor(context,itemId,unitId);
  }

  /* ---------- lines ---------- */
  function addItem(context,itemId){
    var existing=entry.lines.find(function(line){return String(line.itemId)===String(itemId);});
    if(existing){existing.quantity=Number(existing.quantity||0)+1;entry.focusLine=existing.id;}
    else{
      var unitId=value(byId(context.items,itemId),['base_unit_id','baseUnitId'],''),line={id:++lineSequence,itemId:String(itemId),unitId:unitId,quantity:1,unitCost:suggestedCost(context,itemId,unitId)};
      entry.lines.push(line);entry.focusLine=line.id;
    }
    entry.itemQuery='';entry.success=null;
  }
  function itemMatches(context,query){
    var needle=String(query||'').trim().toLowerCase();
    if(!needle)return [];
    return active(context.items).filter(function(item){return [item.name,item.sku,item.barcode,item.code,item.item_code].join(' ').toLowerCase().indexOf(needle)>-1;}).slice(0,8);
  }
  function supplierMatches(context,query,open){
    var needle=String(query||'').trim().toLowerCase();
    if(!open&&!needle)return [];
    return active(context.suppliers).filter(function(row){return !needle||[row.name,row.phone].join(' ').toLowerCase().indexOf(needle)>-1;}).slice(0,8);
  }

  /* ---------- html ---------- */
  function supplierResultsHtml(deps,context,open){
    var rows=supplierMatches(context,entry.supplierQuery,open);
    if(!rows.length)return open||entry.supplierQuery?'<p class="warehouse-entry-noresult">لا يوجد مورد بهذا الاسم. جرّب «مورد جديد».</p>':'';
    return '<ul role="listbox">'+rows.map(function(row,index){
      var due=owed(context,row.id);
      return '<li><button type="button" role="option" data-wh-supplier-pick="'+deps.esc(row.id)+'"'+(index===0?' class="active"':'')+'><span><b>'+deps.esc(row.name)+'</b><small dir="ltr">'+deps.esc(row.phone||'')+'</small></span><em>'+(due>0?'مستحق له '+money(due):'')+'</em><i>اختيار</i></button></li>';
    }).join('')+'</ul>';
  }
  function itemResultsHtml(deps,context){
    if(!String(entry.itemQuery||'').trim())return '';
    var rows=itemMatches(context,entry.itemQuery);
    if(!rows.length)return '<p class="warehouse-entry-noresult">لا يوجد صنف بهذا الاسم أو الكود.</p>';
    return '<ul role="listbox">'+rows.map(function(item,index){
      var base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],'')),added=entry.lines.some(function(line){return String(line.itemId)===String(item.id);});
      return '<li><button type="button" role="option" data-wh-receipt-pick="'+deps.esc(item.id)+'"'+(index===0?' class="active"':'')+'><span><b>'+deps.esc(item.name)+'</b><small>'+deps.esc([item.sku,item.barcode].filter(Boolean).join(' · '))+'</small></span><em>الرصيد '+deps.esc(available(context,item.id))+' '+deps.esc(base)+'</em><i>'+(added?'مضاف · زوّد واحد':'إضافة')+'</i></button></li>';
    }).join('')+'</ul>';
  }
  function unitOptions(deps,context,line){
    return K.itemUnits(context,line.itemId).map(function(unit){return '<option value="'+deps.esc(unit.id)+'"'+(String(unit.id)===String(line.unitId)?' selected':'')+'>'+deps.esc(unit.symbol||unit.name)+'</option>';}).join('');
  }
  function lineHtml(deps,context,line,index,locked){
    var item=byId(context.items,line.itemId),factor=K.unitFactor(context,line.itemId,line.unitId),base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],'')),off=locked?' disabled':'';
    var info='<div class="warehouse-entry-line-info"><span>الرصيد الحالي: <b>'+deps.esc(available(context,line.itemId))+' '+deps.esc(base)+'</b></span><span>الوحدة المختارة تعادل: <b>'+deps.esc(factor)+' '+deps.esc(base)+'</b></span></div>';
    return '<section class="warehouse-entry-line" data-wh-receipt-line data-line-id="'+line.id+'"><div class="warehouse-entry-row is-receipt"><span class="warehouse-entry-num">'+(index+1)+'</span><div class="warehouse-entry-name"><b>'+deps.esc(item&&item.name||'صنف غير متاح')+'</b>'+info+'</div>'+
      '<select data-wh-receipt-unit aria-label="الوحدة" required'+off+'>'+unitOptions(deps,context,line)+'</select>'+
      '<div class="warehouse-entry-qty"><button type="button" data-wh-qty="-1" aria-label="أنقص الكمية"'+off+'>−</button><input data-wh-receipt-quantity type="number" min="0.000001" step="any" inputmode="decimal" aria-label="الكمية" value="'+deps.esc(line.quantity)+'" required'+off+'><button type="button" data-wh-qty="1" aria-label="زوّد الكمية"'+off+'>+</button></div>'+
      '<label class="warehouse-entry-price"><small>تكلفة الوحدة</small><input data-wh-receipt-cost type="number" min="0" step="any" inputmode="decimal" aria-label="تكلفة الوحدة" value="'+deps.esc(line.unitCost)+'" required'+off+'></label>'+
      '<b class="warehouse-entry-total" data-wh-receipt-line-total>'+money(lineTotal(line))+'</b><button type="button" class="warehouse-entry-remove" data-wh-receipt-remove aria-label="إزالة الصنف '+(index+1)+'"'+off+'>×</button></div></section>';
  }
  function supplierCard(deps,context,locked){
    var supplier=byId(context.suppliers,entry.supplierId),newButton=context.canQuickCreate&&!locked?'<button type="button" class="warehouse-secondary warehouse-entry-newperson" data-wh-new-supplier>'+deps.icon('plus')+' مورد جديد</button>':'';
    var who=supplier
      ?'<div class="warehouse-entry-chosen"><i class="warehouse-entry-avatar" aria-hidden="true">'+deps.esc(String(supplier.name||'؟').trim().charAt(0))+'</i><div><b>'+deps.esc(supplier.name||'')+'</b><small dir="ltr">'+deps.esc(supplier.phone||'')+'</small></div><span class="warehouse-entry-owed is-payable">مستحق له قبل كده <strong data-wh-supplier-owed>'+money(owed(context,supplier.id))+'</strong></span>'+(locked?'':'<button type="button" class="warehouse-secondary" data-wh-supplier-change>تغيير</button>')+'</div>'
      :'<div class="warehouse-entry-find"><input type="search" data-wh-supplier-search aria-label="ابحث عن المورد" placeholder="ابحث بالاسم أو الهاتف" autocomplete="off" value="'+deps.esc(entry.supplierQuery)+'"><div class="warehouse-entry-results" data-wh-supplier-results>'+supplierResultsHtml(deps,context,false)+'</div></div>';
    return '<section class="warehouse-panel warehouse-entry-party"><h3><span class="warehouse-entry-step">1</span> المورد</h3><div class="warehouse-entry-who">'+who+newButton+'</div></section>';
  }
  function linesCard(deps,context,locked){
    var rows=entry.lines.map(function(line,index){return lineHtml(deps,context,line,index,locked);}).join('');
    return '<section class="warehouse-panel warehouse-entry-lines"><h3><span class="warehouse-entry-step">2</span> الأصناف <em data-wh-receipt-count>'+quantity(entry.lines.length)+'</em></h3><p>اكتب اسم الصنف أو الكود أو الباركود واضغط Enter. Tab ينقلك للكمية.</p>'+
      '<div class="warehouse-entry-add"><input type="search" data-wh-receipt-add-search aria-label="ابحث عن صنف لإضافته" placeholder="ابحث عن صنف لإضافته..." autocomplete="off" value="'+deps.esc(entry.itemQuery)+'"'+(locked?' disabled':'')+'><div class="warehouse-entry-results" data-wh-receipt-results>'+itemResultsHtml(deps,context)+'</div></div>'+
      '<div class="warehouse-entry-rows">'+(rows||'<p class="warehouse-entry-empty">لسه ما أضفتش أصناف. ابدأ بالبحث فوق.</p>')+'</div></section>';
  }
  function summaryCard(deps,context,locked){
    var amount=total(),paid=paidNow(),remaining=amount-paid,due=owed(context,entry.supplierId),completed=!!entry.success,storeMissing=!context.currentStoreId;
    var modes=[['full','دفع كامل'],['part','جزء'],['later','آجل']].map(function(mode){
      return '<button type="button" class="'+(entry.payMode===mode[0]?'active':'')+'" aria-pressed="'+(entry.payMode===mode[0])+'" data-wh-receipt-pay-mode="'+mode[0]+'"'+(locked?' disabled':'')+'>'+mode[1]+'</button>';
    }).join('');
    return '<aside class="warehouse-panel warehouse-entry-summary"><h3><span class="warehouse-entry-step">3</span> ملخص الاستلام</h3>'+
      '<div class="warehouse-entry-figure small"><span>عدد الأصناف</span><b data-wh-receipt-item-count>'+quantity(entry.lines.length)+'</b></div>'+
      '<div class="warehouse-entry-figure"><span>إجمالي التكلفة</span><strong data-wh-receipt-total>'+money(amount)+'</strong></div>'+
      '<label class="warehouse-field"><span>تاريخ الاستلام</span><input type="date" data-wh-receipt-date value="'+deps.esc(entry.documentDate)+'" max="'+deps.esc(today())+'" required'+(locked?' disabled':'')+'></label>'+
      '<label class="warehouse-field"><span>ملاحظات</span><textarea data-wh-receipt-notes rows="2" maxlength="2000" placeholder="اختياري"'+(locked?' disabled':'')+'>'+deps.esc(entry.notes)+'</textarea></label>'+
      '<div class="warehouse-pill-tabs" role="group" aria-label="سداد المورد">'+modes+'</div>'+
      (entry.payMode==='part'?'<label class="warehouse-field"><span>المبلغ المدفوع الآن</span><input data-wh-receipt-part type="number" min="0" step="any" inputmode="decimal" value="'+deps.esc(entry.partAmount)+'"'+(locked?' disabled':'')+'></label>':'')+
      '<div class="warehouse-entry-figure small"><span>المدفوع الآن</span><b data-wh-receipt-paid>'+money(paid)+'</b></div>'+
      '<div class="warehouse-entry-remaining is-payable"><span>هيتضاف على المورد</span><b data-wh-receipt-remaining>'+money(remaining)+'</b></div>'+
      '<div class="warehouse-entry-figure small"><span>مستحق له بعد العملية</span><b data-wh-receipt-balance>'+money(due+remaining)+'</b></div>'+
      (storeMissing?'<p class="warehouse-notice error">يرجى اختيار المخزن الحالي أولًا.</p>':'')+
      (entry.pending?'<p class="warehouse-notice error">تعذر تأكيد اكتمال المحاولة السابقة. اضغط حفظ الاستلام لإعادة المحاولة الآمنة نفسها.</p>':'')+
      '<button type="button" class="warehouse-entry-save" data-wh-receipt-save data-wh-mutate'+(storeMissing||completed?' disabled':'')+'>'+deps.icon('packageOpen')+' حفظ الاستلام</button><small class="warehouse-entry-hint">Ctrl + Enter للحفظ السريع</small></aside>';
  }
  function successCard(deps){
    var done=entry.success;
    if(!done)return '';
    return '<section class="warehouse-panel warehouse-entry-success" role="status"><h3>'+deps.icon('check')+' تم تسجيل الاستلام بنجاح.</h3><dl><div>رقم المستند: <b>'+deps.esc(done.documentNumber)+'</b></div><div>المورد: <b>'+deps.esc(done.supplier)+'</b></div><div>المخزن: <b>'+deps.esc(done.store)+'</b></div><div>الأصناف: <b>'+deps.esc(done.lineSummary)+'</b></div><div>إجمالي التكلفة: <b>'+money(done.total)+'</b></div><div>المدفوع الآن: <b>'+money(done.paid)+'</b></div><div>المتبقي للمورد: <b>'+money(done.total-done.paid)+'</b></div></dl>'+
      (done.paymentError?'<p class="warehouse-notice error">الاستلام اتسجل، لكن السداد ما اتسجلش: '+deps.esc(done.paymentError)+' تقدر تسدد من «حسابات المستفيدين والموردين».</p>':'')+
      '<div><button type="button" data-wh-receipt-same>استلام جديد لنفس المورد</button><button type="button" class="warehouse-secondary" data-wh-receipt-new>استلام جديد</button><button type="button" class="warehouse-edit-button" data-wh-receipt-finish>إنهاء</button></div></section>';
  }
  function documentsSection(deps,context){
    var rows=arr(context.documents).map(function(doc){
      var header=(context.details[doc.id]||{}).header||doc,status=String(header.status||doc.status),reversal=context.reversals[doc.id];
      var create=status==='posted'?'<button type="button" class="warehouse-secondary" data-wh-reversal-create data-id="'+deps.esc(doc.id)+'" data-wh-mutate>طلب عكس</button>':'';
      var actions='<button type="button" class="warehouse-secondary" data-wh-receipt-detail data-id="'+deps.esc(doc.id)+'">تفاصيل</button>'+
        (status==='draft'?'<button type="button" data-wh-receipt-post data-id="'+deps.esc(doc.id)+'" data-rev="'+deps.esc(doc.revision)+'" data-wh-mutate>ترحيل</button><button type="button" class="warehouse-secondary" data-wh-receipt-cancel data-id="'+deps.esc(doc.id)+'" data-rev="'+deps.esc(doc.revision)+'">إلغاء المسودة</button>':reversal||status==='posted'?deps.reversalAction(reversal,create):'');
      return '<li><b class="warehouse-code">'+deps.esc(doc.document_number||'—')+'</b><span>'+deps.esc(header.supplier_name_snapshot||'')+' · '+deps.esc(dateText(doc.document_date))+'</span>'+deps.statusBadge(status)+'<span class="warehouse-entry-doc-action">'+actions+'</span></li>';
    }).join('');
    return '<section class="warehouse-panel" data-wh-receipt-documents>'+deps.sectionHeading('آخر مستندات الاستلام','يمكن طلب عكس المستند المرحّل، ويمر بالاعتماد قبل التنفيذ.')+(rows?'<ul class="warehouse-entry-docs">'+rows+'</ul>':deps.empty())+'<section data-wh-receipt-detail-panel></section></section>';
  }
  function body(deps,context){
    var locked=!!(entry.pending||entry.success);
    return deps.heading('الاستلام','اختر المورد، اكتب اسم الصنف، وحدد الكمية والتكلفة. الإجمالي بيتحسب لوحده.',deps.storeChip())+
      '<div class="warehouse-entry-layout"><div class="warehouse-entry-main">'+supplierCard(deps,context,locked)+linesCard(deps,context,locked)+successCard(deps)+'</div>'+summaryCard(deps,context,locked)+'</div>'+documentsSection(deps,context);
  }

  /* ---------- save ---------- */
  function validation(context){
    if(!context.currentStoreId)return 'يرجى اختيار المخزن الحالي أولًا.';
    if(!entry.supplierId)return 'اختر المورد أولًا.';
    if(!entry.lines.length)return 'أضف صنفًا واحدًا على الأقل.';
    if(!entry.documentDate)return 'حدد تاريخ الاستلام.';
    for(var i=0;i<entry.lines.length;i++){
      var line=entry.lines[i];
      if(!line.unitId)return 'اختر وحدة لكل صنف.';
      if(!(Number(line.quantity)>0))return 'الكمية لازم تكون أكبر من صفر.';
      if(!(Number(line.unitCost)>0))return 'اكتب تكلفة الوحدة لكل صنف.';
    }
    if(entry.payMode==='part'&&!(Number(entry.partAmount)>0&&Number(entry.partAmount)<=total()))return 'المبلغ المدفوع لازم يكون أكبر من صفر وأقل من أو يساوي الإجمالي.';
    return '';
  }
  function payload(context){
    return {supplierPartyId:entry.supplierId,destinationStoreId:context.currentStoreId,documentDate:entry.documentDate,notes:String(entry.notes||'').trim()||null,
      lines:entry.lines.map(function(line){return {itemId:line.itemId,unitId:line.unitId,quantity:Number(line.quantity),unitCost:Number(line.unitCost)};})};
  }
  function isDeterministicError(error){
    return /^(WAREHOUSE_(PARTY_INACTIVE|PARTY_ROLE_MISMATCH|INBOUND_COST_REQUIRED|CURRENT_STORE_REQUIRED|STORE_INACTIVE|ITEM_INACTIVE|ITEM_UNIT_NOT_CONFIGURED|ITEM_UNIT_INACTIVE)|MODULE_PERMISSION_REQUIRED|DEVICE_AUTHORIZATION_REQUIRED)/.test(String(error&&error.code||''));
  }
  /* Spread the amount over the document's lines, in order, never above what each line still owes. */
  function allocations(lines,amount){
    var left=amount,result=[];
    lines.forEach(function(line){
      var room=Number(line.lineTotal)-Number(line.paid||0),part=Math.min(left,room);
      if(part>0){result.push({receiptLineId:line.lineId,amount:Math.round(part*1e6)/1e6});left-=part;}
    });
    return result;
  }
  function pay(deps,pending){
    if(!(pending.paidAmount>0))return Promise.resolve(0);
    return deps.invoke('get_supplier_statement',{p_party_id:pending.payload.supplierPartyId}).then(function(statement){
      var document=arr(statement&&statement.documents).find(function(row){return String(row.documentId)===String(pending.documentId);});
      var spread=allocations(arr(document&&document.lines),pending.paidAmount);
      if(!spread.length)throw {code:'WAREHOUSE_PAYMENT_LINE_NOT_PAYABLE'};
      return deps.invoke('record_supplier_payment',{p_operation_id:pending.payOperationId,p_payload:{supplierPartyId:pending.payload.supplierPartyId,allocations:spread}});
    }).then(function(){return pending.paidAmount;});
  }
  function save(deps,context){
    var problem=validation(context);
    if(problem){deps.feedback(problem,false);return;}
    if(!entry.pending){
      var supplier=byId(context.suppliers,entry.supplierId),store=byId(deps.state.stores,context.currentStoreId),names=entry.lines.map(function(line){var item=byId(context.items,line.itemId);return (item&&item.name||'صنف')+' × '+line.quantity;});
      entry.pending={payload:payload(context),paidAmount:paidNow(),total:total(),createOperationId:global.crypto.randomUUID(),postOperationId:global.crypto.randomUUID(),payOperationId:global.crypto.randomUUID(),documentId:null,documentNumber:'',revision:null,posted:false,supplier:supplier&&supplier.name||'',store:store&&store.name||'—',lineSummary:names.join('، ')};
    }
    var pending=entry.pending;
    deps.setBusy(true);
    var created=pending.documentId?Promise.resolve({documentId:pending.documentId,documentNumber:pending.documentNumber,revision:pending.revision}):deps.invoke('create_receipt_draft',{p_operation_id:pending.createOperationId,p_payload:pending.payload});
    created.then(function(draft){
      pending.documentId=draft.documentId;pending.documentNumber=draft.documentNumber;pending.revision=Number(draft.revision);
      return pending.posted?null:deps.invoke('post_receipt',{p_operation_id:pending.postOperationId,p_document_id:pending.documentId,p_expected_revision:pending.revision}).then(function(){pending.posted=true;});
    }).then(function(){
      /* The receipt is posted from here on: a failed payment is reported, not retried with the whole receipt. */
      return pay(deps,pending).then(function(paid){return {paid:paid,paymentError:''};},function(error){return {paid:0,paymentError:deps.warehouseError(error)};});
    }).then(function(outcome){
      entry.success={documentNumber:pending.documentNumber,supplier:pending.supplier,store:pending.store,lineSummary:pending.lineSummary,total:pending.total,paid:outcome.paid,paymentError:outcome.paymentError};
      context.owed[pending.payload.supplierPartyId]=owed(context,pending.payload.supplierPartyId)+pending.total-outcome.paid;
      entry.pending=null;
      return refreshDocuments(deps,context).then(function(){deps.setBusy(false);render(deps,context);});
    }).catch(function(error){
      deps.setBusy(false);
      if(isDeterministicError(error))entry.pending=null;
      render(deps,context);deps.feedback(deps.warehouseError(error),false);
    });
  }

  /* ---------- binding ---------- */
  function refreshTotals(node,context){
    var amount=total(),paid=paidNow();
    node.querySelector('[data-wh-receipt-total]').textContent=money(amount);
    node.querySelector('[data-wh-receipt-paid]').textContent=money(paid);
    node.querySelector('[data-wh-receipt-remaining]').textContent=money(amount-paid);
    node.querySelector('[data-wh-receipt-balance]').textContent=money(owed(context,entry.supplierId)+amount-paid);
    node.querySelector('[data-wh-receipt-item-count]').textContent=quantity(entry.lines.length);
    entry.lines.forEach(function(line){
      var section=node.querySelector('[data-wh-receipt-line][data-line-id="'+line.id+'"] [data-wh-receipt-line-total]');
      if(section)section.textContent=money(lineTotal(line));
    });
  }
  function bindLine(node,deps,context,section){
    var line=entry.lines.find(function(item){return String(item.id)===String(section.dataset.lineId);});
    if(!line)return;
    section.querySelector('[data-wh-receipt-remove]').onclick=function(){entry.lines=entry.lines.filter(function(item){return item!==line;});render(deps,context);};
    var unit=section.querySelector('[data-wh-receipt-unit]'),amount=section.querySelector('[data-wh-receipt-quantity]'),cost=section.querySelector('[data-wh-receipt-cost]');
    unit.onchange=function(){line.unitId=unit.value;line.unitCost=suggestedCost(context,line.itemId,line.unitId);render(deps,context);};
    amount.oninput=function(){line.quantity=Number(amount.value||0);refreshTotals(node,context);};
    cost.oninput=function(){line.unitCost=Number(cost.value||0);refreshTotals(node,context);};
    Array.prototype.forEach.call(section.querySelectorAll('[data-wh-qty]'),function(button){
      button.onclick=function(){line.quantity=Math.max(0,Number(line.quantity||0)+Number(button.dataset.whQty));amount.value=line.quantity;refreshTotals(node,context);};
    });
  }
  function bind(node,deps,context){
    var supplierSearch=node.querySelector('[data-wh-supplier-search]');
    if(supplierSearch){
      var supplierResults=node.querySelector('[data-wh-supplier-results]');
      supplierSearch.oninput=function(){entry.supplierQuery=supplierSearch.value;supplierResults.innerHTML=supplierResultsHtml(deps,context,true);};
      supplierSearch.onfocus=function(){supplierResults.innerHTML=supplierResultsHtml(deps,context,true);};
      supplierSearch.onblur=function(){global.setTimeout(function(){if(global.document.activeElement!==supplierSearch)supplierResults.innerHTML='';},200);};
      bindPicker(supplierSearch,supplierResults,'[data-wh-supplier-pick]',function(id){entry.supplierId=id;entry.supplierQuery='';entry.success=null;render(deps,context);});
    }
    var newSupplier=node.querySelector('[data-wh-new-supplier]');
    if(newSupplier)newSupplier.onclick=function(){
      K.quickAddParty(deps,{role:'supplier',node:node,onCreated:function(result){
        if(!arr(context.suppliers).some(function(row){return row.id===result.partyId;}))context.suppliers.push({id:result.partyId,name:result.name,phone:result.phone,status:'active',roles:['supplier']});
        entry.supplierId=result.partyId;entry.success=null;render(deps,context);
      }});
    };
    var change=node.querySelector('[data-wh-supplier-change]');
    if(change)change.onclick=function(){entry.supplierId='';entry.success=null;render(deps,context);};
    var adder=node.querySelector('[data-wh-receipt-add-search]');
    if(adder){
      var results=node.querySelector('[data-wh-receipt-results]');
      adder.oninput=function(){entry.itemQuery=adder.value;results.innerHTML=itemResultsHtml(deps,context);};
      bindPicker(adder,results,'[data-wh-receipt-pick]',function(id){addItem(context,id);render(deps,context);});
    }
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-receipt-line]'),function(section){bindLine(node,deps,context,section);});
    var date=node.querySelector('[data-wh-receipt-date]');if(date)date.onchange=function(){entry.documentDate=date.value;};
    var notes=node.querySelector('[data-wh-receipt-notes]');if(notes)notes.oninput=function(){entry.notes=notes.value;};
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-receipt-pay-mode]'),function(button){button.onclick=function(){entry.payMode=button.dataset.whReceiptPayMode;render(deps,context);};});
    var part=node.querySelector('[data-wh-receipt-part]');if(part)part.oninput=function(){entry.partAmount=part.value;refreshTotals(node,context);};
    var saveButton=node.querySelector('[data-wh-receipt-save]');if(saveButton)saveButton.onclick=function(){save(deps,context);};
    node.onkeydown=function(event){
      if(!(event.ctrlKey||event.metaKey)||event.key!=='Enter')return;
      var button=node.querySelector('[data-wh-receipt-save]');
      if(button&&!button.disabled){event.preventDefault();button.click();}
    };
    var same=node.querySelector('[data-wh-receipt-same]');if(same)same.onclick=function(){reset(entry.supplierId);render(deps,context);};
    var fresh=node.querySelector('[data-wh-receipt-new]');if(fresh)fresh.onclick=function(){reset('');render(deps,context);};
    var finish=node.querySelector('[data-wh-receipt-finish]');if(finish)finish.onclick=function(){reset('');deps.navigate('');};
    bindDocuments(node,deps,context);
    if(entry.focusLine!=null){
      var target=node.querySelector('[data-wh-receipt-line][data-line-id="'+entry.focusLine+'"] [data-wh-receipt-quantity]');
      entry.focusLine=null;if(target){target.focus();if(target.select)target.select();}
    }
  }

  /* ---------- recent documents (details, draft post/cancel, reversal) ---------- */
  function detailHtml(deps,context,detail){
    var header=detail.header||{},lines=arr(detail.lines),store=byId(context.stores,value(header,['destination_store_id','destinationStoreId'],'')),sum=0;
    var rows=lines.map(function(line){
      var item=byId(context.items,value(line,['item_id','itemId'],'')),cost=Number(value(line,['selected_unit_cost','unit_cost'],0)),lineValue=Number(value(line,['entered_quantity'],line.quantity))*cost;
      sum+=lineValue;
      return '<tr><td><strong>'+deps.esc(item&&item.name||'صنف غير متاح')+'</strong><small>'+deps.esc(item&&item.sku||'')+'</small></td><td>'+deps.esc(K.quantityDisplay(context,line))+'</td><td>'+money(cost)+'</td><td>'+money(lineValue)+'</td></tr>';
    }).join('');
    return '<section class="warehouse-panel warehouse-detail">'+deps.sectionHeading('تفاصيل '+value(header,['document_number'],''),'المراجعة '+value(header,['revision'],''),deps.statusBadge(header.status))+
      '<dl><div>تاريخ المستند: <b>'+deps.esc(dateText(value(header,['document_date'],'')))+'</b></div><div>مخزن الاستلام: <b>'+deps.esc(store&&store.name||'—')+'</b></div><div>المورد: <b>'+deps.esc(value(header,['supplier_name_snapshot'],'—'))+'</b></div>'+(header.notes?'<div>الملاحظات: <b>'+deps.esc(header.notes)+'</b></div>':'')+'</dl>'+
      (lines.length?deps.table(['الصنف','الكمية','تكلفة الوحدة','قيمة السطر'],rows):deps.empty())+'<p><strong>إجمالي المستند: '+money(sum)+'</strong></p></section>';
  }
  function bindDocuments(node,deps,context){
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-receipt-detail]'),function(button){
      button.onclick=function(){
        deps.invoke('get_document',{p_document_id:button.dataset.id}).then(function(detail){node.querySelector('[data-wh-receipt-detail-panel]').innerHTML=detailHtml(deps,context,detail);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
      };
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-receipt-post]'),function(button){
      button.onclick=function(){deps.mutate('post_receipt',{p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev)},'receipts').catch(function(){});};
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-receipt-cancel]'),function(button){
      button.onclick=function(){
        deps.askReason({title:'إلغاء المسودة',label:'سبب إلغاء المسودة',confirm:'إلغاء المسودة'}).then(function(reason){
          if(reason)deps.mutate('cancel_document_draft',{p_document_kind:'receipt',p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev),p_reason:reason},'receipts').catch(function(){});
        });
      };
    });
    deps.bindReversalActions(node,'receipts');
  }

  /* ---------- load / render ---------- */
  function render(deps,context){
    deps.render('receipts',body(deps,context));
    bind(global.document.getElementById('warehouseWorkspace'),deps,context);
  }
  function loadBalances(deps,storeId,before,collected){
    return deps.invoke('list_balances',{p_store_id:storeId,p_before_item_id:before,p_limit:100}).then(function(result){
      var page=arr(result),all=collected.concat(page);
      return page.length===100?loadBalances(deps,storeId,page[page.length-1].item_id,all):all;
    });
  }
  /* The latest documents with their header details (supplier name snapshot) and the reversal requests. */
  function refreshDocuments(deps,context){
    return Promise.all([deps.invoke('list_documents',{p_document_kind:'receipt',p_store_id:null,p_status:null,p_before_created_at:null,p_before_id:null,p_limit:20}),deps.invoke('list_reversal_requests',{p_status:null,p_before_created_at:null,p_before_id:null,p_limit:100})]).then(function(result){
      context.documents=arr(result[0]);context.reversals=deps.reversalMap(result[1]);context.details={};
      return Promise.all(context.documents.map(function(doc){return deps.invoke('get_document',{p_document_id:doc.id}).then(function(detail){context.details[doc.id]=detail;},function(){});}));
    });
  }
  function owedBySupplier(deps){
    return deps.invoke('list_supplier_balances',{}).then(function(rows){
      var map={};arr(rows).forEach(function(row){map[row.partyId]=Number(row.remaining||0);});return map;
    },function(){return {};});
  }
  function receipts(deps){
    if(!entry)reset('');else entry.success=null;
    var context={currentStoreId:null,suppliers:[],stores:[],items:[],units:[],itemUnits:[],balances:[],owed:{},documents:[],details:{},reversals:{},canQuickCreate:false};
    try{context.currentStoreId=global.WarehouseCurrentStoreContext.getCurrentWarehouseStoreId();}
    catch(error){if(!error||error.code!=='WAREHOUSE_CURRENT_STORE_REQUIRED')throw error;}
    var requests=[deps.invoke('discover_parties',{p_role:'supplier',p_include_inactive:false}),deps.invoke('discover_stores',{p_include_inactive:false}),deps.invoke('list_item_master',{}),owedBySupplier(deps),K.canQuickCreate(deps)];
    if(context.currentStoreId)requests.push(loadBalances(deps,context.currentStoreId,null,[]));
    return Promise.all(requests).then(function(result){
      context.suppliers=arr(result[0]);context.stores=arr(result[1]);context.items=arr(result[2]&&result[2].items);context.units=arr(result[2]&&result[2].units);context.itemUnits=arr(result[2]&&result[2].itemUnits);
      context.owed=result[3];context.canQuickCreate=!!result[4];context.balances=arr(result[5]);
      deps.state.stores=context.stores;deps.state.master=result[2]||deps.state.master;
      return refreshDocuments(deps,context);
    }).then(function(){render(deps,context);});
  }

  global.WarehouseReceiptEntry=Object.freeze({receipts:receipts});
})(window);
