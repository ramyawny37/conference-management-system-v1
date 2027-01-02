(function(global){
  'use strict';
  /* Transfer screen: pick the source and destination stores, add items with quantities, save.
     Saving creates the document and posts it; cost moves with the stock on the server. */
  var F=global.WarehouseFormat,arr=F.arr,today=F.today,dateText=F.day,quantity=F.quantity;
  var K=global.WarehouseEntryKit,value=K.value,byId=K.byId,active=K.active,unitLabel=K.unitLabel,bindPicker=K.bindPicker;

  var entry=null,lineSequence=0;

  function reset(sourceId){
    entry={sourceId:sourceId||'',destinationId:'',itemQuery:'',lines:[],documentDate:today(),notes:'',pending:null,success:null,focusLine:null};
  }

  /* ---------- numbers ---------- */
  function available(context,itemId){
    var balance=arr(context.balances).find(function(row){return String(row.item_id)===String(itemId);});
    return Number(balance&&balance.quantity_on_hand||0);
  }
  function requestedBase(context,line){return Number(line.quantity||0)*K.unitFactor(context,line.itemId,line.unitId);}
  function overBalance(context,line){return requestedBase(context,line)>available(context,line.itemId);}

  /* ---------- lines ---------- */
  function addItem(context,itemId){
    var existing=entry.lines.find(function(line){return String(line.itemId)===String(itemId);});
    if(existing){existing.quantity=Number(existing.quantity||0)+1;entry.focusLine=existing.id;}
    else{
      var line={id:++lineSequence,itemId:String(itemId),unitId:value(byId(context.items,itemId),['base_unit_id','baseUnitId'],''),quantity:1,notes:'',showNote:false};
      entry.lines.push(line);entry.focusLine=line.id;
    }
    entry.itemQuery='';entry.success=null;
  }
  function itemMatches(context,query){
    var needle=String(query||'').trim().toLowerCase();
    if(!needle)return [];
    return active(context.items).filter(function(item){return [item.name,item.sku,item.barcode,item.code,item.item_code].join(' ').toLowerCase().indexOf(needle)>-1;}).slice(0,8);
  }

  /* ---------- html ---------- */
  function storeSelect(deps,context,name,selected,placeholder,locked,excluded){
    var options=active(context.stores).filter(function(store){return String(store.id)!==String(excluded||'');}).map(function(store){return '<option value="'+deps.esc(store.id)+'"'+(String(store.id)===String(selected)?' selected':'')+'>'+deps.esc(store.name)+'</option>';}).join('');
    return '<select name="'+name+'" data-wh-transfer-'+name+' aria-label="'+deps.esc(placeholder)+'" required'+(locked?' disabled':'')+'><option value="">'+deps.esc(placeholder)+'</option>'+options+'</select>';
  }
  function storesCard(deps,context,locked){
    return '<section class="warehouse-panel warehouse-entry-party"><h3><span class="warehouse-entry-step">1</span> المخزنين</h3><div class="warehouse-entry-stores">'+
      '<label class="warehouse-field"><span>من مخزن</span>'+storeSelect(deps,context,'source',entry.sourceId,'اختر مخزن المصدر',locked,'')+'</label>'+
      '<button type="button" class="warehouse-entry-swap" data-wh-transfer-swap aria-label="تبديل المخزنين"'+(locked?' disabled':'')+'>'+deps.icon('transfer')+'</button>'+
      '<label class="warehouse-field"><span>إلى مخزن</span>'+storeSelect(deps,context,'destination',entry.destinationId,'اختر مخزن الوجهة',locked,entry.sourceId)+'</label></div></section>';
  }
  function itemResultsHtml(deps,context){
    if(!String(entry.itemQuery||'').trim())return '';
    var rows=itemMatches(context,entry.itemQuery);
    if(!rows.length)return '<p class="warehouse-entry-noresult">لا يوجد صنف بهذا الاسم أو الكود.</p>';
    return '<ul role="listbox">'+rows.map(function(item,index){
      var base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],'')),stock=available(context,item.id),added=entry.lines.some(function(line){return String(line.itemId)===String(item.id);});
      return '<li><button type="button" role="option" data-wh-transfer-pick="'+deps.esc(item.id)+'"'+(index===0?' class="active"':'')+'><span><b>'+deps.esc(item.name)+'</b><small>'+deps.esc([item.sku,item.barcode].filter(Boolean).join(' · '))+'</small></span><em class="'+(stock>0?'is-ok':'is-empty')+'">الرصيد في المصدر '+deps.esc(stock)+' '+deps.esc(base)+'</em><i>'+(added?'مضاف · زوّد واحد':'إضافة')+'</i></button></li>';
    }).join('')+'</ul>';
  }
  function unitOptions(deps,context,line){
    return K.itemUnits(context,line.itemId).map(function(unit){return '<option value="'+deps.esc(unit.id)+'"'+(String(unit.id)===String(line.unitId)?' selected':'')+'>'+deps.esc(unit.symbol||unit.name)+'</option>';}).join('');
  }
  function lineHtml(deps,context,line,index,locked){
    var item=byId(context.items,line.itemId),factor=K.unitFactor(context,line.itemId,line.unitId),base=unitLabel(context,value(item,['base_unit_id','baseUnitId'],'')),off=locked?' disabled':'',stock=available(context,line.itemId);
    var info='<div class="warehouse-entry-line-info"><span>الرصيد في المصدر: <b>'+deps.esc(stock)+' '+deps.esc(base)+'</b></span><span>الوحدة المختارة تعادل: <b>'+deps.esc(factor)+' '+deps.esc(base)+'</b></span></div>';
    return '<section class="warehouse-entry-line" data-wh-transfer-line data-line-id="'+line.id+'"><div class="warehouse-entry-row is-transfer"><span class="warehouse-entry-num">'+(index+1)+'</span><div class="warehouse-entry-name"><b>'+deps.esc(item&&item.name||'صنف غير متاح')+'</b>'+info+'</div>'+
      '<select data-wh-transfer-unit aria-label="الوحدة" required'+off+'>'+unitOptions(deps,context,line)+'</select>'+
      '<div class="warehouse-entry-qty"><button type="button" data-wh-qty="-1" aria-label="أنقص الكمية"'+off+'>−</button><input data-wh-transfer-quantity type="number" min="0.000001" step="any" inputmode="decimal" aria-label="الكمية" value="'+deps.esc(line.quantity)+'" required'+off+'><button type="button" data-wh-qty="1" aria-label="زوّد الكمية"'+off+'>+</button></div>'+
      '<button type="button" class="warehouse-entry-notelink" data-wh-transfer-note-toggle'+off+'>'+(line.notes||line.showNote?'ملاحظة':'+ ملاحظة')+'</button>'+
      '<button type="button" class="warehouse-entry-remove" data-wh-transfer-remove aria-label="إزالة الصنف '+(index+1)+'"'+off+'>×</button></div>'+
      (line.notes||line.showNote?'<input class="warehouse-entry-linenote" data-wh-transfer-note maxlength="500" placeholder="ملاحظة على الصنف" aria-label="ملاحظة على الصنف" value="'+deps.esc(line.notes)+'"'+off+'>':'')+
      '<p class="warehouse-notice error warehouse-entry-over" data-wh-transfer-over'+(overBalance(context,line)?'':' hidden')+'>الكمية أكبر من الرصيد المتاح ('+deps.esc(stock)+' '+deps.esc(base)+') — قلّلها عشان تقدر ترحّل.</p></section>';
  }
  function linesCard(deps,context,locked){
    var rows=entry.lines.map(function(line,index){return lineHtml(deps,context,line,index,locked);}).join('');
    return '<section class="warehouse-panel warehouse-entry-lines"><h3><span class="warehouse-entry-step">2</span> الأصناف <em data-wh-transfer-count>'+quantity(entry.lines.length)+'</em></h3><p>اكتب اسم الصنف أو الكود أو الباركود واضغط Enter. الأرصدة المعروضة هي رصيد المخزن المصدر.</p>'+
      '<div class="warehouse-entry-add"><input type="search" data-wh-transfer-add-search aria-label="ابحث عن صنف لإضافته" placeholder="ابحث عن صنف لإضافته..." autocomplete="off" value="'+deps.esc(entry.itemQuery)+'"'+(locked||!entry.sourceId?' disabled':'')+'><div class="warehouse-entry-results" data-wh-transfer-results>'+itemResultsHtml(deps,context)+'</div></div>'+
      '<div class="warehouse-entry-rows">'+(rows||'<p class="warehouse-entry-empty">'+(entry.sourceId?'لسه ما أضفتش أصناف. ابدأ بالبحث فوق.':'اختر مخزن المصدر الأول.')+'</p>')+'</div></section>';
  }
  function summaryCard(deps,context,locked){
    var source=byId(context.stores,entry.sourceId),destination=byId(context.stores,entry.destinationId),completed=!!entry.success;
    return '<aside class="warehouse-panel warehouse-entry-summary"><h3><span class="warehouse-entry-step">3</span> ملخص التحويل</h3>'+
      '<div class="warehouse-entry-route"><b>'+deps.esc(source&&source.name||'—')+'</b><span aria-hidden="true">←</span><b>'+deps.esc(destination&&destination.name||'—')+'</b></div>'+
      '<div class="warehouse-entry-figure small"><span>عدد الأصناف</span><b data-wh-transfer-item-count>'+quantity(entry.lines.length)+'</b></div>'+
      '<label class="warehouse-field"><span>تاريخ التحويل</span><input type="date" data-wh-transfer-date value="'+deps.esc(entry.documentDate)+'" max="'+deps.esc(today())+'" required'+(locked?' disabled':'')+'></label>'+
      '<label class="warehouse-field"><span>ملاحظات</span><textarea data-wh-transfer-notes rows="2" maxlength="2000" placeholder="اختياري"'+(locked?' disabled':'')+'>'+deps.esc(entry.notes)+'</textarea></label>'+
      (entry.pending?'<p class="warehouse-notice error">تعذر تأكيد اكتمال المحاولة السابقة. اضغط حفظ وترحيل التحويل لإعادة المحاولة الآمنة نفسها.</p>':'')+
      '<button type="button" class="warehouse-entry-save" data-wh-transfer-save data-wh-mutate'+(completed?' disabled':'')+'>'+deps.icon('transfer')+' حفظ وترحيل التحويل</button><small class="warehouse-entry-hint">Ctrl + Enter للحفظ السريع</small></aside>';
  }
  function successCard(deps){
    var done=entry.success;
    if(!done)return '';
    return '<section class="warehouse-panel warehouse-entry-success" role="status"><h3>'+deps.icon('check')+' تم ترحيل التحويل بنجاح.</h3><dl><div>رقم المستند: <b>'+deps.esc(done.documentNumber)+'</b></div><div>من: <b>'+deps.esc(done.source)+'</b></div><div>إلى: <b>'+deps.esc(done.destination)+'</b></div><div>الأصناف: <b>'+deps.esc(done.lineSummary)+'</b></div></dl>'+
      '<div><button type="button" data-wh-transfer-same>تحويل جديد بين نفس المخزنين</button><button type="button" class="warehouse-secondary" data-wh-transfer-new>تحويل جديد</button><button type="button" class="warehouse-edit-button" data-wh-transfer-finish>إنهاء</button></div></section>';
  }
  function documentsSection(deps,context){
    var rows=arr(context.documents).map(function(doc){
      var header=(context.details[doc.id]||{}).header||doc,status=String(header.status||doc.status),reversal=context.reversals[doc.id];
      var from=byId(context.stores,value(header,['source_store_id','sourceStoreId'],'')),to=byId(context.stores,value(header,['destination_store_id','destinationStoreId'],''));
      var create=status==='posted'?'<button type="button" class="warehouse-secondary" data-wh-reversal-create data-id="'+deps.esc(doc.id)+'" data-wh-mutate>طلب عكس</button>':'';
      var actions='<button type="button" class="warehouse-secondary" data-wh-transfer-detail data-id="'+deps.esc(doc.id)+'">تفاصيل</button>'+
        (status==='draft'?'<button type="button" data-wh-transfer-post data-id="'+deps.esc(doc.id)+'" data-rev="'+deps.esc(doc.revision)+'" data-wh-mutate>ترحيل</button><button type="button" class="warehouse-secondary" data-wh-transfer-cancel data-id="'+deps.esc(doc.id)+'" data-rev="'+deps.esc(doc.revision)+'">إلغاء المسودة</button>':reversal||status==='posted'?deps.reversalAction(reversal,create):'');
      return '<li><b class="warehouse-code">'+deps.esc(doc.document_number||'—')+'</b><span>'+deps.esc(from&&from.name||'—')+' ← '+deps.esc(to&&to.name||'—')+' · '+deps.esc(dateText(doc.document_date))+'</span>'+deps.statusBadge(status)+'<span class="warehouse-entry-doc-action">'+actions+'</span></li>';
    }).join('');
    return '<section class="warehouse-panel" data-wh-transfer-documents>'+deps.sectionHeading('آخر التحويلات','يمكن طلب عكس التحويل المرحّل، ويمر بالاعتماد قبل التنفيذ.')+(rows?'<ul class="warehouse-entry-docs">'+rows+'</ul>':deps.empty())+'<section data-wh-transfer-detail-panel></section></section>';
  }
  function body(deps,context){
    var locked=!!(entry.pending||entry.success);
    return deps.heading('التحويلات بين المخازن','اختار المخزن المصدر والوجهة، وأضف الأصناف والكميات. التكلفة بتتنقل لوحدها.')+
      '<div class="warehouse-entry-layout"><div class="warehouse-entry-main">'+storesCard(deps,context,locked)+linesCard(deps,context,locked)+successCard(deps)+'</div>'+summaryCard(deps,context,locked)+'</div>'+documentsSection(deps,context);
  }

  /* ---------- save ---------- */
  function validation(context){
    if(!entry.sourceId)return 'اختر مخزن المصدر.';
    if(!entry.destinationId)return 'اختر مخزن الوجهة.';
    if(entry.sourceId===entry.destinationId)return 'يجب اختيار مخزنين مختلفين للتحويل.';
    if(!entry.lines.length)return 'أضف صنفًا واحدًا على الأقل.';
    if(!entry.documentDate)return 'حدد تاريخ التحويل.';
    for(var i=0;i<entry.lines.length;i++){
      var line=entry.lines[i];
      if(!line.unitId)return 'اختر وحدة لكل صنف.';
      if(!(Number(line.quantity)>0))return 'الكمية لازم تكون أكبر من صفر.';
      if(overBalance(context,line))return 'فيه صنف كميته أكبر من الرصيد المتاح في المخزن المصدر.';
    }
    return '';
  }
  function payload(){
    return {sourceStoreId:entry.sourceId,destinationStoreId:entry.destinationId,documentDate:entry.documentDate,notes:String(entry.notes||'').trim()||null,
      lines:entry.lines.map(function(line){return {itemId:line.itemId,unitId:line.unitId,quantity:Number(line.quantity),notes:String(line.notes||'').trim()||null};})};
  }
  function isDeterministicError(error){
    return /^(WAREHOUSE_(NEGATIVE_STOCK_PROHIBITED|TRANSFER_STORES_MUST_DIFFER|STORE_INACTIVE|ITEM_INACTIVE|ITEM_UNIT_NOT_CONFIGURED|ITEM_UNIT_INACTIVE|DOCUMENT_LINES_REQUIRED)|MODULE_PERMISSION_REQUIRED|DEVICE_AUTHORIZATION_REQUIRED)/.test(String(error&&error.code||''));
  }
  function save(deps,context){
    var problem=validation(context);
    if(problem){deps.feedback(problem,false);return;}
    if(!entry.pending){
      var source=byId(context.stores,entry.sourceId),destination=byId(context.stores,entry.destinationId),names=entry.lines.map(function(line){var item=byId(context.items,line.itemId);return (item&&item.name||'صنف')+' × '+line.quantity;});
      entry.pending={payload:payload(),createOperationId:global.crypto.randomUUID(),postOperationId:global.crypto.randomUUID(),documentId:null,documentNumber:'',revision:null,posted:false,source:source&&source.name||'—',destination:destination&&destination.name||'—',lineSummary:names.join('، ')};
    }
    var pending=entry.pending;
    deps.setBusy(true);
    var created=pending.documentId?Promise.resolve({documentId:pending.documentId,documentNumber:pending.documentNumber,revision:pending.revision}):deps.invoke('create_transfer_draft',{p_operation_id:pending.createOperationId,p_payload:pending.payload});
    created.then(function(draft){
      pending.documentId=draft.documentId;pending.documentNumber=draft.documentNumber;pending.revision=Number(draft.revision);
      return pending.posted?null:deps.invoke('post_transfer',{p_operation_id:pending.postOperationId,p_document_id:pending.documentId,p_expected_revision:pending.revision}).then(function(){pending.posted=true;});
    }).then(function(){
      entry.success={documentNumber:pending.documentNumber,source:pending.source,destination:pending.destination,lineSummary:pending.lineSummary};
      entry.pending=null;
      return Promise.all([loadBalances(deps,entry.sourceId,null,[]),refreshDocuments(deps,context)]).then(function(result){context.balances=result[0];deps.setBusy(false);render(deps,context);});
    }).catch(function(error){
      deps.setBusy(false);
      if(isDeterministicError(error))entry.pending=null;
      render(deps,context);deps.feedback(deps.warehouseError(error),false);
    });
  }

  /* ---------- binding ---------- */
  function refreshLine(node,context,line){
    var section=node.querySelector('[data-wh-transfer-line][data-line-id="'+line.id+'"]'),over=section&&section.querySelector('[data-wh-transfer-over]');
    if(over)over.hidden=!overBalance(context,line);
  }
  function bindLine(node,deps,context,section){
    var line=entry.lines.find(function(item){return String(item.id)===String(section.dataset.lineId);});
    if(!line)return;
    section.querySelector('[data-wh-transfer-remove]').onclick=function(){entry.lines=entry.lines.filter(function(item){return item!==line;});render(deps,context);};
    var unit=section.querySelector('[data-wh-transfer-unit]'),amount=section.querySelector('[data-wh-transfer-quantity]');
    unit.onchange=function(){line.unitId=unit.value;render(deps,context);};
    amount.oninput=function(){line.quantity=Number(amount.value||0);refreshLine(node,context,line);};
    Array.prototype.forEach.call(section.querySelectorAll('[data-wh-qty]'),function(button){
      button.onclick=function(){line.quantity=Math.max(0,Number(line.quantity||0)+Number(button.dataset.whQty));amount.value=line.quantity;refreshLine(node,context,line);};
    });
    section.querySelector('[data-wh-transfer-note-toggle]').onclick=function(){line.showNote=true;render(deps,context);};
    var note=section.querySelector('[data-wh-transfer-note]');if(note)note.oninput=function(){line.notes=note.value;};
  }
  function bind(node,deps,context){
    var source=node.querySelector('[data-wh-transfer-source]'),destination=node.querySelector('[data-wh-transfer-destination]');
    if(source)source.onchange=function(){
      entry.sourceId=source.value;if(entry.destinationId===entry.sourceId)entry.destinationId='';entry.success=null;
      if(!entry.sourceId){context.balances=[];render(deps,context);return;}
      deps.setBusy(true);
      loadBalances(deps,entry.sourceId,null,[]).then(function(rows){context.balances=rows;deps.setBusy(false);render(deps,context);},function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    };
    if(destination)destination.onchange=function(){entry.destinationId=destination.value;entry.success=null;render(deps,context);};
    var swap=node.querySelector('[data-wh-transfer-swap]');
    if(swap)swap.onclick=function(){
      var next=entry.destinationId,previous=entry.sourceId;
      if(!next){deps.feedback('اختر مخزن الوجهة الأول عشان تقدر تبدّل.',false);return;}
      entry.sourceId=next;entry.destinationId=previous;entry.success=null;
      deps.setBusy(true);
      loadBalances(deps,entry.sourceId,null,[]).then(function(rows){context.balances=rows;deps.setBusy(false);render(deps,context);},function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    };
    var adder=node.querySelector('[data-wh-transfer-add-search]');
    if(adder){
      var results=node.querySelector('[data-wh-transfer-results]');
      adder.oninput=function(){entry.itemQuery=adder.value;results.innerHTML=itemResultsHtml(deps,context);};
      bindPicker(adder,results,'[data-wh-transfer-pick]',function(id){addItem(context,id);render(deps,context);});
    }
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-transfer-line]'),function(section){bindLine(node,deps,context,section);});
    var date=node.querySelector('[data-wh-transfer-date]');if(date)date.onchange=function(){entry.documentDate=date.value;};
    var notes=node.querySelector('[data-wh-transfer-notes]');if(notes)notes.oninput=function(){entry.notes=notes.value;};
    var saveButton=node.querySelector('[data-wh-transfer-save]');if(saveButton)saveButton.onclick=function(){save(deps,context);};
    node.onkeydown=function(event){
      if(!(event.ctrlKey||event.metaKey)||event.key!=='Enter')return;
      var button=node.querySelector('[data-wh-transfer-save]');
      if(button&&!button.disabled){event.preventDefault();button.click();}
    };
    var same=node.querySelector('[data-wh-transfer-same]');if(same)same.onclick=function(){var from=entry.sourceId,to=entry.destinationId;reset(from);entry.destinationId=to;render(deps,context);};
    var fresh=node.querySelector('[data-wh-transfer-new]');if(fresh)fresh.onclick=function(){reset(context.currentStoreId||'');render(deps,context);};
    var finish=node.querySelector('[data-wh-transfer-finish]');if(finish)finish.onclick=function(){reset(context.currentStoreId||'');deps.navigate('');};
    bindDocuments(node,deps,context);
    if(entry.focusLine!=null){
      var target=node.querySelector('[data-wh-transfer-line][data-line-id="'+entry.focusLine+'"] [data-wh-transfer-quantity]');
      entry.focusLine=null;if(target){target.focus();if(target.select)target.select();}
    }
  }

  /* ---------- recent documents (details, draft post/cancel, reversal) ---------- */
  function detailHtml(deps,context,detail){
    var header=detail.header||{},lines=arr(detail.lines),from=byId(context.stores,value(header,['source_store_id','sourceStoreId'],'')),to=byId(context.stores,value(header,['destination_store_id','destinationStoreId'],''));
    var rows=lines.map(function(line){
      var item=byId(context.items,value(line,['item_id','itemId'],''));
      return '<tr><td><strong>'+deps.esc(item&&item.name||'صنف غير متاح')+'</strong><small>'+deps.esc(item&&item.sku||'')+'</small></td><td>'+deps.esc(K.quantityDisplay(context,line))+'</td><td>'+deps.esc(value(line,['notes'],'—')||'—')+'</td></tr>';
    }).join('');
    return '<section class="warehouse-panel warehouse-detail">'+deps.sectionHeading('تفاصيل '+value(header,['document_number'],''),'المراجعة '+value(header,['revision'],''),deps.statusBadge(header.status))+
      '<dl><div>تاريخ المستند: <b>'+deps.esc(dateText(value(header,['document_date'],'')))+'</b></div><div>من: <b>'+deps.esc(from&&from.name||'—')+'</b></div><div>إلى: <b>'+deps.esc(to&&to.name||'—')+'</b></div>'+(header.notes?'<div>الملاحظات: <b>'+deps.esc(header.notes)+'</b></div>':'')+'</dl>'+
      (lines.length?deps.table(['الصنف','الكمية','ملاحظات'],rows):deps.empty())+'</section>';
  }
  function bindDocuments(node,deps,context){
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-transfer-detail]'),function(button){
      button.onclick=function(){
        deps.invoke('get_document',{p_document_id:button.dataset.id}).then(function(detail){node.querySelector('[data-wh-transfer-detail-panel]').innerHTML=detailHtml(deps,context,detail);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
      };
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-transfer-post]'),function(button){
      button.onclick=function(){deps.mutate('post_transfer',{p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev)},'transfers').catch(function(){});};
    });
    Array.prototype.forEach.call(node.querySelectorAll('[data-wh-transfer-cancel]'),function(button){
      button.onclick=function(){
        deps.askReason({title:'إلغاء المسودة',label:'سبب إلغاء المسودة',confirm:'إلغاء المسودة'}).then(function(reason){
          if(reason)deps.mutate('cancel_document_draft',{p_document_kind:'transfer',p_document_id:button.dataset.id,p_expected_revision:Number(button.dataset.rev),p_reason:reason},'transfers').catch(function(){});
        });
      };
    });
    deps.bindReversalActions(node,'transfers');
  }

  /* ---------- load / render ---------- */
  function render(deps,context){
    deps.render('transfers',body(deps,context));
    bind(global.document.getElementById('warehouseWorkspace'),deps,context);
  }
  function loadBalances(deps,storeId,before,collected){
    return deps.invoke('list_balances',{p_store_id:storeId,p_before_item_id:before,p_limit:100}).then(function(result){
      var page=arr(result),all=collected.concat(page);
      return page.length===100?loadBalances(deps,storeId,page[page.length-1].item_id,all):all;
    });
  }
  function refreshDocuments(deps,context){
    return Promise.all([deps.invoke('list_documents',{p_document_kind:'transfer',p_store_id:null,p_status:null,p_before_created_at:null,p_before_id:null,p_limit:20}),deps.invoke('list_reversal_requests',{p_status:null,p_before_created_at:null,p_before_id:null,p_limit:100})]).then(function(result){
      context.documents=arr(result[0]);context.reversals=deps.reversalMap(result[1]);context.details={};
      return Promise.all(context.documents.map(function(doc){return deps.invoke('get_document',{p_document_id:doc.id}).then(function(detail){context.details[doc.id]=detail;},function(){});}));
    });
  }
  function transfers(deps){
    var context={currentStoreId:null,stores:[],items:[],units:[],itemUnits:[],balances:[],documents:[],details:{},reversals:{}};
    try{context.currentStoreId=global.WarehouseCurrentStoreContext.getCurrentWarehouseStoreId();}
    catch(error){if(!error||error.code!=='WAREHOUSE_CURRENT_STORE_REQUIRED')throw error;}
    if(!entry)reset(context.currentStoreId||'');else entry.success=null;
    return Promise.all([deps.invoke('discover_stores',{p_include_inactive:false}),deps.invoke('list_item_master',{})]).then(function(result){
      context.stores=arr(result[0]);context.items=arr(result[1]&&result[1].items);context.units=arr(result[1]&&result[1].units);context.itemUnits=arr(result[1]&&result[1].itemUnits);
      deps.state.stores=context.stores;deps.state.master=result[1]||deps.state.master;
      if(entry.sourceId&&!byId(context.stores,entry.sourceId))entry.sourceId='';
      return Promise.all([entry.sourceId?loadBalances(deps,entry.sourceId,null,[]):[],refreshDocuments(deps,context)]);
    }).then(function(result){context.balances=arr(result[0]);render(deps,context);});
  }

  global.WarehouseTransferEntry=Object.freeze({transfers:transfers});
})(window);
