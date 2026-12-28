(function(global){
  'use strict';
  var viewState={partyId:'',statement:null,settling:false,pending:null};
  function arr(value){return Array.isArray(value)?value:[];}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function number(value){return Number(value||0).toLocaleString('ar-EG',{maximumFractionDigits:3});}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function remainingOf(line){return Math.max(0,Number(line.lineTotal||0)-Number(line.paid||0));}
  function statusOf(line){var total=Number(line.lineTotal||0),paid=Number(line.paid||0);if(total<=0)return {key:'none',label:'بدون مبلغ'};if(paid>=total)return {key:'paid',label:'مسدد'};if(paid>0)return {key:'partial',label:'مسدد جزئيًا'};return {key:'unpaid',label:'غير مسدد'};}
  function payableDocs(statement){return arr(statement.documents).filter(function(doc){return doc.status==='posted'&&arr(doc.lines).some(function(line){return remainingOf(line)>0;});});}
  function tabs(active){return '<nav class="warehouse-account-tabs" data-wh-noprint><button type="button" class="warehouse-secondary'+(active==='beneficiaries'?' active':'')+'" data-wh-account-tab="beneficiaries">المستفيدون</button> <button type="button" class="warehouse-secondary'+(active==='suppliers'?' active':'')+'" data-wh-account-tab="suppliers">الموردون</button></nav>';}
  function bindTabs(deps){Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-account-tab]'),function(button){button.onclick=function(){if(button.getAttribute('data-wh-account-tab')==='suppliers')accounts(deps);else global.WarehouseBeneficiaryAccounts.load(deps);};});}
  function accounts(deps){
    viewState.partyId='';viewState.statement=null;viewState.settling=false;viewState.pending=null;
    return deps.invoke('list_supplier_balances',{}).then(function(rows){
      rows=arr(rows);var total=rows.reduce(function(sum,row){return sum+Number(row.remaining||0);},0);
      var trs=rows.map(function(row){return '<tr><td><b>'+deps.esc(row.name)+'</b></td><td dir="ltr">'+deps.esc(row.phone||'—')+'</td><td>'+money(row.purchased)+'</td><td>'+money(row.paid)+'</td><td>'+money(row.remaining)+'</td><td>'+deps.esc(row.unpaidLines)+'</td><td><button type="button" class="warehouse-secondary" data-wh-supplier-open="'+deps.esc(row.partyId)+'">كشف الحساب</button></td></tr>';}).join('');
      deps.render('accounts',deps.heading('حسابات الموردين','ما استلمناه من كل مورد وما سددناه له وما تبقى له.')+tabs('suppliers')+'<section class="warehouse-panel"><p>إجمالي المتبقي للموردين: <strong>'+money(total)+'</strong></p></section>'+(rows.length?deps.table(['المورد','الهاتف','إجمالي المشتريات','المسدد','المتبقي له','أصناف غير مسددة بالكامل',''],trs):deps.empty()));
      bindTabs(deps);
      Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-supplier-open]'),function(button){button.onclick=function(){openStatement(deps,button.getAttribute('data-wh-supplier-open'));};});
    }).catch(function(error){deps.render('accounts',deps.heading('حسابات الموردين','')+tabs('suppliers'));bindTabs(deps);deps.feedback(deps.warehouseError(error),false);});
  }
  function openStatement(deps,partyId){
    viewState.partyId=partyId;viewState.settling=false;viewState.pending=null;
    return deps.invoke('get_supplier_statement',{p_party_id:partyId}).then(function(statement){viewState.statement=statement;renderStatement(deps);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
  }
  function docTable(deps,doc){
    var rows=arr(doc.lines).map(function(line){var status=statusOf(line);return '<tr><td>'+deps.esc(line.itemName)+'</td><td>'+number(line.quantity)+' '+deps.esc(line.unitName||'')+'</td><td>'+money(line.unitCost)+'</td><td>'+money(line.lineTotal)+'</td><td>'+money(line.paid)+'</td><td><b>'+money(remainingOf(line))+'</b></td><td><span class="warehouse-account-status '+status.key+'">'+status.label+'</span></td></tr>';}).join('');
    return '<section class="warehouse-panel"><h3>'+deps.esc(doc.documentNumber)+' · '+deps.esc(doc.documentDate)+(doc.status==='reversed'?' · <em>ملغى بالعكس</em>':'')+'</h3>'+deps.table(['الصنف','الكمية','التكلفة','الإجمالي','المسدد','المتبقي','الحالة'],rows)+'</section>';
  }
  function paymentsTable(deps,statement){
    var payments=arr(statement.payments);if(!payments.length)return '';
    var rows=payments.map(function(pay){var items=arr(pay.allocations).map(function(a){return deps.esc(a.itemName)+' ('+deps.esc(a.documentNumber)+'): '+money(a.amount);}).join('<br>');var action=pay.status==='posted'?'<button type="button" class="warehouse-secondary" data-wh-supplier-pay-cancel="'+deps.esc(pay.paymentId)+'" data-wh-noprint>إلغاء السداد</button>':'<em>ملغى: '+deps.esc(pay.cancelReason||'')+'</em>';return '<tr><td>'+deps.esc(pay.paymentDate)+'</td><td>'+money(pay.totalAmount)+'</td><td>'+items+'</td><td>'+deps.esc(pay.notes||'')+'</td><td>'+action+'</td></tr>';}).join('');
    return '<section class="warehouse-panel"><h3>عمليات السداد</h3>'+deps.table(['التاريخ','المبلغ','الأصناف المسددة','ملاحظات',''],rows)+'</section>';
  }
  function settlementPanel(deps,statement){
    var docs=payableDocs(statement);
    if(!docs.length)return '<section class="warehouse-panel" data-wh-noprint><p>لا توجد أصناف متبقٍ سدادها.</p></section>';
    var body=docs.map(function(doc){
      var lines=arr(doc.lines).filter(function(line){return remainingOf(line)>0;}),docRemaining=lines.reduce(function(sum,line){return sum+remainingOf(line);},0);
      var trs=lines.map(function(line){var rem=remainingOf(line);return '<tr><td><input type="checkbox" data-wh-supplier-pick="'+deps.esc(line.lineId)+'" aria-label="اختيار الصنف"></td><td>'+deps.esc(line.itemName)+'</td><td>'+money(rem)+'</td><td><input type="number" min="0" max="'+rem+'" step="any" data-wh-supplier-amount="'+deps.esc(line.lineId)+'" data-max="'+rem+'" data-doc="'+deps.esc(doc.documentId)+'" disabled></td></tr>';}).join('');
      return '<div class="warehouse-supplier-doc" data-wh-supplier-doc="'+deps.esc(doc.documentId)+'"><h4>'+deps.esc(doc.documentNumber)+' · '+deps.esc(doc.documentDate)+' · المتبقي '+money(docRemaining)+'</h4><div class="warehouse-account-actions"><button type="button" class="warehouse-secondary" data-wh-supplier-all="'+deps.esc(doc.documentId)+'">سداد كل المتبقي على المستند</button> <input type="number" min="0" max="'+docRemaining+'" step="any" placeholder="أو مبلغ يوزَّع على أصناف المستند بالترتيب" data-wh-supplier-spread-amount="'+deps.esc(doc.documentId)+'"> <button type="button" class="warehouse-secondary" data-wh-supplier-spread="'+deps.esc(doc.documentId)+'">وزّع المبلغ</button></div>'+deps.table(['','الصنف','المتبقي','المبلغ المسدد الآن'],trs)+'</div>';
    }).join('');
    return '<section class="warehouse-panel" data-wh-noprint><h3>تسجيل سداد للمورد</h3><p>سدّد المستند كله أو وزّع مبلغًا عليه، أو اختر أصنافًا بعينها وحدد مبلغ كل صنف.</p>'+body+'<div class="warehouse-form-grid">'+deps.field('تاريخ السداد','<input type="date" data-wh-supplier-date max="'+today()+'" value="'+today()+'">',true)+deps.field('ملاحظات','<input data-wh-supplier-notes maxlength="2000">',false)+'</div><p>إجمالي السداد: <strong data-wh-supplier-total>'+money(0)+'</strong></p><button type="button" data-wh-supplier-save data-wh-mutate>حفظ السداد</button></section>';
  }
  function renderStatement(deps){
    var st=viewState.statement,totals=st.totals||{},hasRemaining=payableDocs(st).length>0;
    var kpis='<section class="warehouse-stats"><article><span>إجمالي المشتريات</span><b>'+money(totals.purchased)+'</b></article><article><span>المسدد</span><b>'+money(totals.paid)+'</b></article><article><span>المتبقي للمورد</span><b>'+money(totals.remaining)+'</b></article></section>';
    var actions='<div class="warehouse-account-actions" data-wh-noprint><button type="button" class="warehouse-secondary" data-wh-supplier-back>رجوع للقائمة</button> '+(hasRemaining?'<button type="button" data-wh-supplier-settle-open>تسجيل سداد</button> ':'')+'<button type="button" class="warehouse-secondary" data-wh-supplier-print>طباعة كشف الحساب</button></div>';
    var docs=arr(st.documents).map(function(doc){return docTable(deps,doc);}).join('')||deps.empty();
    deps.render('accounts',deps.heading('كشف حساب مورد: '+(st.party&&st.party.name||''),'تفاصيل ما استلمناه من المورد وما سددناه عن كل صنف.')+actions+kpis+docs+paymentsTable(deps,st)+(viewState.settling?settlementPanel(deps,st):''));
    bindStatement(deps);
  }
  function q(sel){return global.document.querySelector(sel);}
  function qa(sel){return Array.prototype.slice.call(global.document.querySelectorAll(sel));}
  function amountInput(id){return q('[data-wh-supplier-amount="'+id+'"]');}
  function refreshTotal(){var total=0;qa('[data-wh-supplier-pick]').forEach(function(box){var input=amountInput(box.getAttribute('data-wh-supplier-pick'));input.disabled=!box.checked;if(box.checked)total+=Number(input.value||0);});var node=q('[data-wh-supplier-total]');if(node)node.textContent=money(total);}
  function setLine(id,amount){var box=q('[data-wh-supplier-pick="'+id+'"]'),input=amountInput(id);box.checked=amount>0;input.disabled=!(amount>0);input.value=amount>0?String(amount):'';}
  function docLineIds(docId){return qa('[data-wh-supplier-amount]').filter(function(input){return input.getAttribute('data-doc')===docId;});}
  function round2(n){return Math.round(n*100)/100;}
  function payload(){
    var allocations=[];qa('[data-wh-supplier-pick]').forEach(function(box){if(!box.checked)return;var id=box.getAttribute('data-wh-supplier-pick');allocations.push({receiptLineId:id,amount:Number(amountInput(id).value)});});
    var notes=String(q('[data-wh-supplier-notes]').value||'').trim(),p={supplierPartyId:viewState.partyId,paymentDate:q('[data-wh-supplier-date]').value||today(),allocations:allocations};if(notes)p.notes=notes;return p;
  }
  function save(deps){
    var p=payload();
    if(!p.allocations.length){deps.feedback('اختر صنفًا واحدًا على الأقل أو سدّد مستندًا.',false);return;}
    for(var i=0;i<p.allocations.length;i++){var a=p.allocations[i],max=Number(amountInput(a.receiptLineId).getAttribute('data-max'));if(!(a.amount>0)){deps.feedback('أدخل مبلغًا أكبر من صفر لكل صنف مختار.',false);return;}if(a.amount>max){deps.feedback('مبلغ السداد أكبر من المتبقي على أحد الأصناف.',false);return;}}
    var key=JSON.stringify(p);if(!viewState.pending||viewState.pending.key!==key)viewState.pending={key:key,operationId:global.crypto.randomUUID()};
    deps.setBusy(true);
    deps.invoke('record_supplier_payment',{p_operation_id:viewState.pending.operationId,p_payload:p}).then(function(){deps.setBusy(false);viewState.pending=null;return openStatement(deps,viewState.partyId).then(function(){deps.feedback('تم تسجيل السداد.',true);});}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
  }
  function cancelPayment(deps,paymentId){
    deps.askReason({title:'إلغاء سداد المورد',label:'سبب الإلغاء',confirm:'إلغاء السداد'}).then(function(reason){
      if(!reason)return;
      deps.setBusy(true);
      return deps.invoke('cancel_supplier_payment',{p_operation_id:global.crypto.randomUUID(),p_payment_id:paymentId,p_reason:reason}).then(function(){deps.setBusy(false);return openStatement(deps,viewState.partyId).then(function(){deps.feedback('تم إلغاء السداد.',true);});}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    });
  }
  function bindStatement(deps){
    var back=q('[data-wh-supplier-back]');if(back)back.onclick=function(){accounts(deps);};
    var print=q('[data-wh-supplier-print]');if(print)print.onclick=function(){global.print();};
    var open=q('[data-wh-supplier-settle-open]');if(open)open.onclick=function(){viewState.settling=true;renderStatement(deps);var f=q('[data-wh-supplier-save]');if(f&&f.scrollIntoView)f.scrollIntoView({block:'center'});};
    qa('[data-wh-supplier-pick]').forEach(function(box){box.onchange=function(){var input=amountInput(box.getAttribute('data-wh-supplier-pick'));if(box.checked&&!input.value)input.value=input.getAttribute('data-max');if(!box.checked)input.value='';refreshTotal();};});
    qa('[data-wh-supplier-amount]').forEach(function(input){input.oninput=refreshTotal;});
    qa('[data-wh-supplier-all]').forEach(function(button){button.onclick=function(){docLineIds(button.getAttribute('data-wh-supplier-all')).forEach(function(input){setLine(input.getAttribute('data-wh-supplier-amount'),Number(input.getAttribute('data-max')));});refreshTotal();};});
    qa('[data-wh-supplier-spread]').forEach(function(button){button.onclick=function(){var docId=button.getAttribute('data-wh-supplier-spread'),box=q('[data-wh-supplier-spread-amount="'+docId+'"]'),left=Number(box&&box.value);var inputs=docLineIds(docId),cap=inputs.reduce(function(s,i){return s+Number(i.getAttribute('data-max'));},0);if(!(left>0)){deps.feedback('أدخل مبلغًا أكبر من صفر لتوزيعه.',false);return;}if(left>cap+0.000001){deps.feedback('المبلغ أكبر من المتبقي على المستند.',false);return;}inputs.forEach(function(input){var take=round2(Math.min(left,Number(input.getAttribute('data-max'))));left=round2(left-take);setLine(input.getAttribute('data-wh-supplier-amount'),take);});refreshTotal();};});
    var s=q('[data-wh-supplier-save]');if(s)s.onclick=function(){save(deps);};
    qa('[data-wh-supplier-pay-cancel]').forEach(function(button){button.onclick=function(){cancelPayment(deps,button.getAttribute('data-wh-supplier-pay-cancel'));};});
  }
  global.WarehouseSupplierAccounts=Object.freeze({load:accounts,statusOf:statusOf,remainingOf:remainingOf});
})(window);
