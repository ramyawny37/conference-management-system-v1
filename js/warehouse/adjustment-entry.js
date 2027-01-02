(function(global){
  'use strict';
  /* Adjustments screen: one page for the four types (adjustment, damage/loss, correction, opening balance).
     Saving creates the draft and then sends it for approval (opening balance is posted directly). */
  var F=global.WarehouseFormat,arr=F.arr,today=F.today,dateText=F.day,quantity=F.quantity;
  var K=global.WarehouseEntryKit,value=K.value,byId=K.byId,active=K.active,unitLabel=K.unitLabel,bindPicker=K.bindPicker;

  var MODES={
    adjustment:{label:'تسوية',hint:'زيادة أو نقص بعد الجرد · تحتاج اعتماد',direction:null,approval:true,noun:'التسوية'},
    damage_loss:{label:'تلف وفقد',hint:'خصم فقط بدون تكلفة · تحتاج اعتماد',direction:'out',approval:true,noun:'التلف'},
    correction:{label:'تصحيح',hint:'تصحيح خطأ سابق · تحتاج اعتماد',direction:null,approval:true,noun:'التصحيح'},
    opening_balance:{label:'رصيد افتتاحي',hint:'إضافة فقط · بدون اعتماد',direction:'in',approval:false,noun:'الرصيد الافتتاحي'}
  };
  var mode='adjustment',openingItem='',entry=null,lineSequence=0;

  function reset(storeId){
    entry={storeId:storeId||'',itemQuery:'',lines:[],documentDate:today(),reason:'',notes:'',pending:null,success:null,focusLine:null};
  }
  function setMode(next){if(MODES[next])mode=next;}
  function setOpeningItem(itemId){openingItem=String(itemId||'');}
  function lineDirection(line){return MODES[mode].direction||line.direction;}

  /* ---------- numbers ---------- */
  function balanceRow(context,itemId){return arr(context.balances).find(function(row){return String(row.item_id)===String(itemId);});}
  function available(context,itemId){var row=balanceRow(context,itemId);return Number(row&&row.quantity_on_hand||0);}
  function suggestedCost(context,itemId,unitId){
    var row=balanceRow(context,itemId);
    return Number(row&&row.weighted_average_unit_cost||0)*K.unitFactor(context,itemId,unitId);
  }
  function changeBase(context,line){return (lineDirection(line)==='in'?1:-1)*Number(line.quantity||0)*K.unitFactor(context,line.itemId,line.unitId);}
  function balanceAfter(context,line){return available(context,line.itemId)+changeBase(context,line);}
  function overBalance(context,line){return lineDirection(line)==='out'&&balanceAfter(context,line)<0;}

  /* ---------- lines ---------- */
  function addItem(context,itemId,blankQuantity){
    var existing=entry.lines.find(function(line){return String(line.itemId)===String(itemId);});
    if(existing){existing.quantity=Number(existing.quantity||0)+1;entry.focusLine=existing.id;}
    else{
      var unitId=value(byId(context.items,itemId),['base_unit_id','baseUnitId'],''),line={id:++lineSequence,itemId:String(itemId),unitId:unitId,quantity:blankQuantity?'':1,direction:MODES[mode].direction||'in',unitCost:'',notes:'',showNote:false};
      line.unitCost=suggestedCost(context,itemId,unitId)||'';
      entry.lines.push(line);entry.focusLine=line.id;
    }
    entry.itemQuery='';entry.success=null;
  }
  function addAllItems(context){
    active(context.items).forEach(function(item){if(!entry.lines.some(function(line){return String(line.itemId)===String(item.id);}))addItem(context,item.id,true);});
    entry.focusLine=null;
  }
  /* An item sent from the items page is added once a store is chosen on the opening balance screen. */
  function applyOpeningItem(context){
    if(!openingItem||mode!=='opening_balance'||!entry.storeId)return;
    if(byId(context.items,openingItem)&&!entry.lines.some(function(line){return String(line.itemId)===openingItem;}))addItem(context,openingItem,true);
    openingItem='';
  }
  function itemMatches(context,query){
    var needle=String(query||'').trim().toLowerCase();
    if(!needle)return [];
    return active(context.items).filter(function(item){return [item.name,item.sku,item.barcode,item.code,item.item_code].join(' ').toLowerCase().indexOf(needle)>-1;}).slice(0,8);
  }

  /* ---------- html ---------- */
  function typeCard(deps,context,locked){
    var chips=Object.keys(MODES).map(function(key){
      return '<button type="button" class="warehouse-entry-type'+(key===mode?' active':'')+'" data-wh-adjust-mode="'+key+'" aria-pressed="'+(key===mode)+'"'+(locked?' disabled':'')+'><b>'+deps.esc(MODES[key].label)+'</b><small>'+deps.esc(MODES[key].hint)+'</small></button>';
    }).join('');
    var stores=active(context.stores).map(function(store){return '<option value="'+deps.esc(store.id)+'"'+(String(store.id)===String(entry.storeId)?' selected':'')+'>'+deps.esc(store.name)+'</option>';}).join('');
    return '<section class="warehouse-panel warehouse-entry-party"><h3><span class="warehouse-entry-step">1</span> نوع العملية والمخزن</h3><div class="warehouse-entry-types" role="group" aria-label="نوع العملية">'+chips+'</div>'+
      (mode==='opening_balance'?'<div class="warehouse-notice">يمكن تسجيل الرصيد الافتتاحي للصنف فقط قبل وجود أي حركة مخزنية سابقة له داخل هذا المخزن.</div>':'')+
      '<label class="warehouse-field"><span>المخزن</span><select data-wh-adjust-store aria-label="المخزن" required'+(locked?' disabled':'')+'><option value="">اختر المخزن</option>'+stores+'</select></label></section>';
  }
  function itemResultsHtml(deps,context){
    if(!String(entry.itemQuery||'').trim())return '';
    var rows=itemMatches(context,entry.itemQuery);
    if(!rows.length)return '<p class="warehouse-entry-noresult">لا يوجد صنف بهذا الاسم أو الكود.</p>';
    return '<ul role="listbox">'+rows.map(function(item,index){
      var base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],'')),stock=available(context,item.id),added=entry.lines.some(function(line){return String(line.itemId)===String(item.id);});
      return '<li><button type="button" role="option" data-wh-adjust-pick="'+deps.esc(item.id)+'"'+(index===0?' class="active"':'')+'><span><b>'+deps.esc(item.name)+'</b><small>'+deps.esc([item.sku,item.barcode].filter(Boolean).join(' · '))+'</small></span><em class="'+(stock>0?'is-ok':'is-empty')+'">الرصيد الحالي '+deps.esc(stock)+' '+deps.esc(base)+'</em><i>'+(added?'مضاف · زوّد واحد':'إضافة')+'</i></button></li>';
    }).join('')+'</ul>';
  }
  function unitOptions(deps,context,line){
    return K.itemUnits(context,line.itemId).map(function(unit){return '<option value="'+deps.esc(unit.id)+'"'+(String(unit.id)===String(line.unitId)?' selected':'')+'>'+deps.esc(unit.symbol||unit.name)+'</option>';}).join('');
  }
  function directionControl(line,locked){
    var fixed=MODES[mode].direction,current=lineDirection(line);
    if(fixed)return '<span class="warehouse-entry-dir is-fixed '+current+'">'+(current==='in'?'＋ إضافة':'− خصم')+'</span>';
    return '<div class="warehouse-entry-dir" role="group" aria-label="الاتجاه"><button type="button" data-wh-adjust-dir="in" class="'+(current==='in'?'active in':'')+'"'+(locked?' disabled':'')+'>＋ إضافة</button><button type="button" data-wh-adjust-dir="out" class="'+(current==='out'?'active out':'')+'"'+(locked?' disabled':'')+'>− خصم</button></div>';
  }
  function afterText(deps,context,line){
    var item=byId(context.items,line.itemId),base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],''));
    return 'الرصيد الحالي: <b>'+deps.esc(available(context,line.itemId))+' '+deps.esc(base)+'</b> ← بعدها: <b>'+deps.esc(balanceAfter(context,line))+' '+deps.esc(base)+'</b>';
  }
  function lineHtml(deps,context,line,index,locked){
    var item=byId(context.items,line.itemId),off=locked?' disabled':'',incoming=lineDirection(line)==='in';
    var cost=incoming?'<input data-wh-adjust-cost type="number" min="0" step="any" inputmode="decimal" aria-label="تكلفة الوحدة" placeholder="تكلفة الوحدة" value="'+deps.esc(line.unitCost)+'" required'+off+'>':'<span class="warehouse-entry-nocost"></span>';
    return '<section class="warehouse-entry-line" data-wh-adjust-line data-line-id="'+line.id+'"><div class="warehouse-entry-row is-adjust"><span class="warehouse-entry-num">'+(index+1)+'</span><div class="warehouse-entry-name"><b>'+deps.esc(item&&item.name||'صنف غير متاح')+'</b><div class="warehouse-entry-line-info"><span data-wh-adjust-after>'+afterText(deps,context,line)+'</span></div></div>'+
      directionControl(line,locked)+
      '<select data-wh-adjust-unit aria-label="الوحدة" required'+off+'>'+unitOptions(deps,context,line)+'</select>'+
      '<div class="warehouse-entry-qty"><button type="button" data-wh-qty="-1" aria-label="أنقص الكمية"'+off+'>−</button><input data-wh-adjust-quantity type="number" min="0.000001" step="any" inputmode="decimal" aria-label="الكمية" value="'+deps.esc(line.quantity)+'" required'+off+'><button type="button" data-wh-qty="1" aria-label="زوّد الكمية"'+off+'>+</button></div>'+
      cost+
      '<button type="button" class="warehouse-entry-notelink" data-wh-adjust-note-toggle'+off+'>'+(line.notes||line.showNote?'ملاحظة':'+ ملاحظة')+'</button>'+
      '<button type="button" class="warehouse-entry-remove" data-wh-adjust-remove aria-label="إزالة الصنف '+(index+1)+'"'+off+'>×</button></div>'+
      (line.notes||line.showNote?'<input class="warehouse-entry-linenote" data-wh-adjust-note maxlength="500" placeholder="ملاحظة على الصنف" aria-label="ملاحظة على الصنف" value="'+deps.esc(line.notes)+'"'+off+'>':'')+
      '<p class="warehouse-notice error warehouse-entry-over" data-wh-adjust-over'+(overBalance(context,line)?'':' hidden')+'>الخصم أكبر من الرصيد المتاح — قلّل الكمية.</p></section>';
  }
  function linesCard(deps,context,locked){
    var rows=entry.lines.map(function(line,index){return lineHtml(deps,context,line,index,locked);}).join('');
    return '<section class="warehouse-panel warehouse-entry-lines"><h3><span class="warehouse-entry-step">2</span> الأصناف <em data-wh-adjust-count>'+quantity(entry.lines.length)+'</em></h3><p>اكتب اسم الصنف أو الكود أو الباركود واضغط Enter. الرصيد المعروض هو رصيد المخزن المختار.</p>'+
      '<div class="warehouse-entry-add"><input type="search" data-wh-adjust-add-search aria-label="ابحث عن صنف لإضافته" placeholder="ابحث عن صنف لإضافته..." autocomplete="off" value="'+deps.esc(entry.itemQuery)+'"'+(locked||!entry.storeId?' disabled':'')+'><div class="warehouse-entry-results" data-wh-adjust-results>'+itemResultsHtml(deps,context)+'</div>'+(mode==='opening_balance'?'<button type="button" class="warehouse-secondary" data-wh-adjust-fill-all'+(locked||!entry.storeId?' disabled':'')+'>تعبئة بكل الأصناف</button>':'')+'</div>'+
      '<div class="warehouse-entry-rows">'+(rows||'<p class="warehouse-entry-empty">'+(entry.storeId?'لسه ما أضفتش أصناف. ابدأ بالبحث فوق.':'اختر المخزن الأول.')+'</p>')+'</div></section>';
  }
  function pathHtml(){
    var steps=MODES[mode].approval?['حفظ','اعتماد','ترحيل']:['حفظ','ترحيل'];
    return '<ol class="warehouse-entry-path" aria-label="مراحل المستند">'+steps.map(function(step,index){return '<li'+(index===0?' class="current"':'')+'>'+step+'</li>';}).join('')+'</ol>';
  }
  function summaryCard(deps,context,locked){
    var store=byId(context.stores,entry.storeId),needsReason=MODES[mode].approval,label=MODES[mode].approval?'حفظ وإرسال للاعتماد':'حفظ وترحيل';
    return '<aside class="warehouse-panel warehouse-entry-summary"><h3><span class="warehouse-entry-step">3</span> ملخص '+deps.esc(MODES[mode].noun)+'</h3>'+
      '<div class="warehouse-entry-figure small"><span>المخزن</span><b>'+deps.esc(store&&store.name||'—')+'</b></div>'+
      '<div class="warehouse-entry-figure small"><span>عدد الأصناف</span><b data-wh-adjust-item-count>'+quantity(entry.lines.length)+'</b></div>'+
      '<label class="warehouse-field"><span>التاريخ</span><input type="date" data-wh-adjust-date value="'+deps.esc(entry.documentDate)+'" max="'+deps.esc(today())+'" required'+(locked?' disabled':'')+'></label>'+
      (needsReason?'<label class="warehouse-field"><span>السبب <em>*</em></span><input data-wh-adjust-reason maxlength="500" placeholder="مثال: فرق جرد شهر يناير" value="'+deps.esc(entry.reason)+'" required'+(locked?' disabled':'')+'></label>':'')+
      '<label class="warehouse-field"><span>ملاحظات</span><textarea data-wh-adjust-notes rows="2" maxlength="2000" placeholder="اختياري"'+(locked?' disabled':'')+'>'+deps.esc(entry.notes)+'</textarea></label>'+pathHtml()+
      (entry.pending?'<p class="warehouse-notice error">تعذر تأكيد اكتمال المحاولة السابقة. اضغط الزر لإعادة المحاولة الآمنة نفسها.</p>':'')+
      '<button type="button" class="warehouse-entry-save" data-wh-adjust-save data-wh-mutate'+(entry.success?' disabled':'')+'>'+deps.icon('check')+' '+label+'</button><button type="button" class="warehouse-secondary warehouse-entry-draft" data-wh-adjust-draft data-wh-mutate'+(entry.success?' disabled':'')+'>حفظ كمسودة فقط</button><small class="warehouse-entry-hint">Ctrl + Enter للحفظ السريع</small></aside>';
  }
  function successCard(deps){
    var done=entry.success;
    if(!done)return '';
    return '<section class="warehouse-panel warehouse-entry-success" role="status"><h3>'+deps.icon('check')+' '+deps.esc(done.message)+'</h3><dl><div>رقم المستند: <b>'+deps.esc(done.documentNumber)+'</b></div><div>المخزن: <b>'+deps.esc(done.store)+'</b></div><div>الأصناف: <b>'+deps.esc(done.lineSummary)+'</b></div></dl>'+
      '<div><button type="button" data-wh-adjust-new>عملية جديدة</button><button type="button" class="warehouse-edit-button" data-wh-adjust-finish>إنهاء</button></div></section>';
  }
  function documentActions(deps,doc){
    var status=String(doc.status||'draft'),kind=value(doc,['document_kind','adjustment_kind'],mode),approval=String(value(doc,['approval_status','approvalStatus'],'not_submitted')),data=' data-id="'+deps.esc(doc.id)+'" data-rev="'+deps.esc(doc.revision)+'"';
    var actions='<button type="button" class="warehouse-secondary" data-wh-adjust-detail data-id="'+deps.esc(doc.id)+'">تفاصيل</button>';
    if(status!=='draft')return actions;
    var post='<button type="button" data-wh-adjust-action="post_adjustment"'+data+' data-wh-mutate>ترحيل</button>',submit='<button type="button" data-wh-adjust-action="submit_adjustment_for_approval"'+data+' data-wh-mutate>إرسال للاعتماد</button>',cancel='<button type="button" class="warehouse-secondary" data-wh-adjust-cancel data-kind="'+deps.esc(kind)+'"'+data+'>إلغاء المسودة</button>';
    if(kind==='opening_balance')return actions+post+cancel;
    if(approval==='approved')return actions+post;
    if(approval==='rejected')return actions+submit;
    return approval==='not_submitted'?actions+submit+cancel:actions;
  }
  function documentsSection(deps,context){
    var rows=arr(context.documents).map(function(doc){
      var store=byId(context.stores,value(doc,['store_id','storeId'],'')),lines=arr((context.details[doc.id]||{}).lines),kind=value(doc,['document_kind','adjustment_kind'],mode),approval=String(value(doc,['approval_status','approvalStatus'],'not_submitted'));
      var summary=!lines.length?'':lines.length===1?(byId(context.items,value(lines[0],['item_id','itemId'],''))||{}).name+' × '+K.quantityDisplay(context,lines[0]):lines.length+' أصناف';
      return '<li><b class="warehouse-code">'+deps.esc(doc.document_number||'—')+'</b><span>'+deps.esc(store&&store.name||'—')+' · '+deps.esc(dateText(doc.document_date))+(summary?' · '+deps.esc(summary):'')+'</span>'+deps.statusBadge(doc.status)+(kind!=='opening_balance'&&approval!=='not_submitted'?deps.statusBadge(approval):'')+'<span class="warehouse-entry-doc-action">'+documentActions(deps,doc)+'</span></li>';
    }).join('');
    return '<section class="warehouse-panel" data-wh-adjust-documents>'+deps.sectionHeading('آخر مستندات '+MODES[mode].label,'الحفظ والاعتماد والترحيل مراحل منفصلة، والاعتماد من صفحة طلبات الاعتماد.')+(rows?'<ul class="warehouse-entry-docs">'+rows+'</ul>':deps.empty())+'<section data-wh-adjust-detail-panel></section></section>';
  }
  function body(deps,context){
    var locked=!!(entry.pending||entry.success);
    return deps.heading('الجرد والتسويات','اختار نوع العملية والمخزن، وأضف الأصناف. بعد الحفظ بتتبعت للاعتماد ثم الترحيل.')+
      '<div class="warehouse-entry-layout"><div class="warehouse-entry-main">'+typeCard(deps,context,locked)+linesCard(deps,context,locked)+successCard(deps)+'</div>'+summaryCard(deps,context,locked)+'</div>'+documentsSection(deps,context);
  }

  /* ---------- save ---------- */
  function validation(context){
    if(!entry.storeId)return 'اختر المخزن.';
    if(!entry.lines.length)return 'أضف صنفًا واحدًا على الأقل.';
    if(!entry.documentDate)return 'حدد التاريخ.';
    if(MODES[mode].approval&&!String(entry.reason||'').trim())return 'اكتب السبب.';
    for(var i=0;i<entry.lines.length;i++){
      var line=entry.lines[i];
      if(!line.unitId)return 'اختر وحدة لكل صنف.';
      if(!(Number(line.quantity)>0))return 'الكمية لازم تكون أكبر من صفر.';
      if(lineDirection(line)==='in'&&(line.unitCost===''||line.unitCost==null||!(Number(line.unitCost)>=0)))return 'اكتب تكلفة الوحدة لكل صنف مضاف.';
      if(overBalance(context,line))return 'فيه صنف خصمه أكبر من الرصيد المتاح في المخزن.';
    }
    return '';
  }
  function payload(){
    return {storeId:entry.storeId,documentDate:entry.documentDate,reason:MODES[mode].approval?String(entry.reason).trim():null,notes:String(entry.notes||'').trim()||null,
      lines:entry.lines.map(function(line){
        var direction=lineDirection(line),item={itemId:line.itemId,unitId:line.unitId,quantity:Number(line.quantity),direction:direction,notes:String(line.notes||'').trim()||null};
        if(direction==='in')item.inboundUnitCost=Number(line.unitCost);
        return item;
      })};
  }
  function isDeterministicError(error){
    return /^(WAREHOUSE_(NEGATIVE_STOCK_PROHIBITED|STORE_INACTIVE|ITEM_INACTIVE|ITEM_UNIT_NOT_CONFIGURED|ITEM_UNIT_INACTIVE|DOCUMENT_LINES_REQUIRED|INBOUND_COST_REQUIRED|OPENING_BALANCE_(INBOUND_ONLY|EXISTING_HISTORY))|MODULE_PERMISSION_REQUIRED|DEVICE_AUTHORIZATION_REQUIRED)/.test(String(error&&error.code||''));
  }
  function save(deps,context,draftOnly){
    var problem=validation(context);
    if(problem){deps.feedback(problem,false);return;}
    if(!entry.pending){
      var store=byId(context.stores,entry.storeId),names=entry.lines.map(function(line){var item=byId(context.items,line.itemId);return (item&&item.name||'صنف')+' × '+line.quantity;});
      entry.pending={mode:mode,payload:payload(),createOperationId:global.crypto.randomUUID(),nextOperationId:global.crypto.randomUUID(),documentId:null,documentNumber:'',revision:null,advanced:!!draftOnly,advancedAtStart:!!draftOnly,store:store&&store.name||'—',lineSummary:names.join('، ')};
    }
    var pending=entry.pending,approval=MODES[pending.mode].approval,nextName=approval?'submit_adjustment_for_approval':'post_adjustment';
    deps.setBusy(true);
    var created=pending.documentId?Promise.resolve({documentId:pending.documentId,documentNumber:pending.documentNumber,revision:pending.revision}):deps.invoke('create_adjustment_draft',{p_operation_id:pending.createOperationId,p_adjustment_kind:pending.mode,p_payload:pending.payload});
    created.then(function(draft){
      pending.documentId=draft.documentId;pending.documentNumber=draft.documentNumber;pending.revision=Number(draft.revision);
      return pending.advanced?null:deps.invoke(nextName,{p_operation_id:pending.nextOperationId,p_document_id:pending.documentId,p_expected_revision:pending.revision}).then(function(){pending.advanced=true;});
    }).then(function(){
      entry.success={documentNumber:pending.documentNumber,store:pending.store,lineSummary:pending.lineSummary,message:pending.advancedAtStart?'تم حفظ المسودة. ارسلها للاعتماد أو رحّلها من القائمة تحت.':approval?'تم حفظ المستند وإرساله للاعتماد.':'تم حفظ الرصيد الافتتاحي وترحيله.'};
      entry.pending=null;
      return Promise.all([loadBalances(deps,entry.storeId,null,[]),refreshDocuments(deps,context)]).then(function(result){context.balances=result[0];deps.setBusy(false);render(deps,context);});
    }).catch(function(error){
      deps.setBusy(false);
      if(isDeterministicError(error))entry.pending=null;
      render(deps,context);deps.feedback(deps.warehouseError(error),false);
    });
  }

  /* ---------- binding ---------- */
  function refreshLine(node,deps,context,line){
    var section=node.querySelector('[data-wh-adjust-line][data-line-id="'+line.id+'"]');
    if(!section)return;
    section.querySelector('[data-wh-adjust-after]').innerHTML=afterText(deps,context,line);
    section.querySelector('[data-wh-adjust-over]').hidden=!overBalance(context,line);
  }
  function bindLine(node,deps,context,section){
    var line=entry.lines.find(function(item){return String(item.id)===String(section.dataset.lineId);});
    if(!line)return;
    section.querySelector('[data-wh-adjust-remove]').onclick=function(){entry.lines=entry.lines.filter(function(item){return item!==line;});render(deps,context);};
    var unit=section.querySelector('[data-wh-adjust-unit]'),amount=section.querySelector('[data-wh-adjust-quantity]'),cost=section.querySelector('[data-wh-adjust-cost]');
    unit.onchange=function(){line.unitId=unit.value;if(lineDirection(line)==='in')line.unitCost=suggestedCost(context,line.itemId,line.unitId)||'';render(deps,context);};
    amount.oninput=function(){line.quantity=Number(amount.value||0);refreshLine(node,deps,context,line);};
    if(cost)cost.oninput=function(){line.unitCost=cost.value;};
    Array.prototype.forEach.call(section.querySelectorAll('[data-wh-qty]'),function(button){
      button.onclick=function(){line.quantity=Math.max(0,Number(line.quantity||0)+Number(button.dataset.whQty));amount.value=line.quantity;refreshLine(node,deps,context,line);};
    });
    Array.prototype.forEach.call(section.querySelectorAll('[data-wh-adjust-dir]'),function(button){
      button.onclick=function(){
        line.direction=button.dataset.whAdjustDir;
        if(line.direction==='in'&&line.unitCost==='')line.unitCost=suggestedCost(context,line.itemId,line.unitId)||'';
        render(deps,context);
      };
    });
    section.querySelector('[data-wh-adjust-note-toggle]').onclick=function(){line.showNote=true;render(deps,context);};
    var note=section.querySelector('[data-wh-adjust-note]');if(note)note.oninput=function(){line.notes=note.value;};
  }
  function bind(node,deps,context){
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-adjust-mode]'),function(button){
      button.onclick=function(){if(button.dataset.whAdjustMode!==mode)deps.navigate('adjustments?mode='+button.dataset.whAdjustMode);};
    });
    var store=node.querySelector('[data-wh-adjust-store]');
    if(store)store.onchange=function(){
      entry.storeId=store.value;entry.lines=[];entry.success=null;
      if(!entry.storeId){context.balances=[];render(deps,context);return;}
      deps.setBusy(true);
      loadBalances(deps,entry.storeId,null,[]).then(function(rows){context.balances=rows;applyOpeningItem(context);deps.setBusy(false);render(deps,context);},function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    };
    var adder=node.querySelector('[data-wh-adjust-add-search]');
    if(adder){
      var results=node.querySelector('[data-wh-adjust-results]');
      adder.oninput=function(){entry.itemQuery=adder.value;results.innerHTML=itemResultsHtml(deps,context);};
      bindPicker(adder,results,'[data-wh-adjust-pick]',function(id){addItem(context,id);render(deps,context);});
    }
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-adjust-line]'),function(section){bindLine(node,deps,context,section);});
    var date=node.querySelector('[data-wh-adjust-date]');if(date)date.onchange=function(){entry.documentDate=date.value;};
    var reason=node.querySelector('[data-wh-adjust-reason]');if(reason)reason.oninput=function(){entry.reason=reason.value;};
    var notes=node.querySelector('[data-wh-adjust-notes]');if(notes)notes.oninput=function(){entry.notes=notes.value;};
    var saveButton=node.querySelector('[data-wh-adjust-save]');if(saveButton)saveButton.onclick=function(){save(deps,context,false);};
    var draftButton=node.querySelector('[data-wh-adjust-draft]');if(draftButton)draftButton.onclick=function(){save(deps,context,true);};
    var fillAll=node.querySelector('[data-wh-adjust-fill-all]');if(fillAll)fillAll.onclick=function(){addAllItems(context);render(deps,context);};
    node.onkeydown=function(event){
      if(!(event.ctrlKey||event.metaKey)||event.key!=='Enter')return;
      var button=node.querySelector('[data-wh-adjust-save]');
      if(button&&!button.disabled){event.preventDefault();button.click();}
    };
    var fresh=node.querySelector('[data-wh-adjust-new]');if(fresh)fresh.onclick=function(){reset(entry.storeId);render(deps,context);};
    var finish=node.querySelector('[data-wh-adjust-finish]');if(finish)finish.onclick=function(){reset(context.currentStoreId||'');deps.navigate('');};
    bindDocuments(node,deps,context);
    if(entry.focusLine!=null){
      var target=node.querySelector('[data-wh-adjust-line][data-line-id="'+entry.focusLine+'"] [data-wh-adjust-quantity]');
      entry.focusLine=null;if(target){target.focus();if(target.select)target.select();}
    }
  }

  /* ---------- recent documents (details, submit, post, cancel draft) ---------- */
  function detailHtml(deps,context,detail){
    var header=detail.document||detail.header||detail,lines=arr(detail.lines||header.lines),store=byId(context.stores,value(header,['store_id','storeId'],'')),kind=value(header,['document_kind','adjustment_kind'],mode);
    var rows=lines.map(function(line){
      var item=byId(context.items,value(line,['item_id','itemId'],'')),cost=Number(value(line,['inbound_unit_cost','unit_cost'],0)),direction=value(line,['direction'],'');
      return '<tr><td><strong>'+deps.esc(item&&item.name||'صنف غير متاح')+'</strong><small>'+deps.esc(item&&item.sku||'')+'</small></td><td>'+deps.esc(direction==='in'?'إضافة':direction==='out'?'خصم':'—')+'</td><td>'+deps.esc(K.quantityDisplay(context,line))+'</td><td>'+deps.esc(direction==='in'?cost:'—')+'</td><td>'+deps.esc(value(line,['notes'],'—')||'—')+'</td></tr>';
    }).join('');
    return '<section class="warehouse-panel warehouse-detail">'+deps.sectionHeading('تفاصيل '+value(header,['document_number','id'],''),'المراجعة '+value(header,['revision'],''),deps.statusBadge(header.status))+
      '<dl><div>تاريخ المستند: <b>'+deps.esc(dateText(value(header,['document_date'],'')))+'</b></div><div>المخزن: <b>'+deps.esc(store&&store.name||'—')+'</b></div>'+(value(header,['reason'],'')?'<div>السبب: <b>'+deps.esc(header.reason)+'</b></div>':'')+(kind!=='opening_balance'&&header.approval_status?'<div>الاعتماد: '+deps.statusBadge(header.approval_status)+'</div>':'')+(header.notes?'<div>الملاحظات: <b>'+deps.esc(header.notes)+'</b></div>':'')+'</dl>'+
      (lines.length?deps.table(['الصنف','الاتجاه','الكمية','تكلفة الوحدة','ملاحظات'],rows):deps.empty())+'</section>';
  }
  function bindDocuments(node,deps,context){
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-adjust-detail]'),function(button){
      button.onclick=function(){
        deps.invoke('get_document',{p_document_id:button.dataset.id}).then(function(detail){node.querySelector('[data-wh-adjust-detail-panel]').innerHTML=detailHtml(deps,context,detail);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
      };
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-adjust-action]'),function(button){
      button.onclick=function(){deps.mutate(button.dataset.whAdjustAction,{p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev)},'adjustments').catch(function(){});};
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-adjust-cancel]'),function(button){
      button.onclick=function(){
        deps.askReason({title:'إلغاء المسودة',label:'سبب إلغاء المسودة',confirm:'إلغاء المسودة'}).then(function(reason){
          if(reason)deps.mutate('cancel_document_draft',{p_document_kind:button.dataset.kind,p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev),p_reason:reason},'adjustments').catch(function(){});
        });
      };
    });
  }

  /* ---------- load / render ---------- */
  function render(deps,context){
    deps.render('adjustments',body(deps,context));
    bind(global.document.getElementById('warehouseWorkspace'),deps,context);
  }
  function loadBalances(deps,storeId,before,collected){
    return deps.invoke('list_balances',{p_store_id:storeId,p_before_item_id:before,p_limit:100}).then(function(result){
      var page=arr(result),all=collected.concat(page);
      return page.length===100?loadBalances(deps,storeId,page[page.length-1].item_id,all):all;
    });
  }
  function refreshDocuments(deps,context){
    return deps.invoke('list_documents',{p_document_kind:mode,p_store_id:null,p_status:null,p_before_created_at:null,p_before_id:null,p_limit:20}).then(function(result){
      context.documents=arr(result);context.details={};
      return Promise.all(context.documents.map(function(doc){return deps.invoke('get_document',{p_document_id:doc.id}).then(function(detail){context.details[doc.id]=detail;},function(){});}));
    });
  }
  function adjustments(deps){
    var context={currentStoreId:null,stores:[],items:[],units:[],itemUnits:[],balances:[],documents:[],details:{}};
    try{context.currentStoreId=global.WarehouseCurrentStoreContext.getCurrentWarehouseStoreId();}
    catch(error){if(!error||error.code!=='WAREHOUSE_CURRENT_STORE_REQUIRED')throw error;}
    if(!entry)reset(context.currentStoreId||'');else entry.success=null;
    return Promise.all([deps.invoke('discover_stores',{p_include_inactive:false}),deps.invoke('list_item_master',{})]).then(function(result){
      context.stores=arr(result[0]);context.items=arr(result[1]&&result[1].items);context.units=arr(result[1]&&result[1].units);context.itemUnits=arr(result[1]&&result[1].itemUnits);
      deps.state.stores=context.stores;deps.state.master=result[1]||deps.state.master;
      if(entry.storeId&&!byId(context.stores,entry.storeId))entry.storeId='';
      return Promise.all([entry.storeId?loadBalances(deps,entry.storeId,null,[]):[],refreshDocuments(deps,context)]);
    }).then(function(result){
      context.balances=arr(result[0]);
      applyOpeningItem(context);
      render(deps,context);
    });
  }

  global.WarehouseAdjustmentEntry=Object.freeze({adjustments:adjustments,setMode:setMode,setOpeningItem:setOpeningItem});
})(window);
