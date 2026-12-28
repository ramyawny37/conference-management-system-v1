(function(global){
  'use strict';
  var viewState={partyId:'',statement:null,settling:false,pending:null};
  function arr(value){return Array.isArray(value)?value:[];}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function number(value){return Number(value||0).toLocaleString('ar-EG',{maximumFractionDigits:3});}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
  function remainingOf(line){return Number(line.lineTotal||0)-Number(line.paidAtIssue||0)-Number(line.paidLater||0);}
  function statusOf(line){var total=Number(line.lineTotal||0),paid=Number(line.paidAtIssue||0)+Number(line.paidLater||0);if(total<=0)return {key:'none',label:'بدون مبلغ'};if(paid>=total)return {key:'paid',label:'مدفوع'};if(paid>0)return {key:'partial',label:'مدفوع جزئيًا'};return {key:'unpaid',label:'غير مدفوع'};}
  function payableLines(statement){var rows=[];arr(statement.documents).forEach(function(doc){if(doc.status!=='posted')return;arr(doc.lines).forEach(function(line){if(remainingOf(line)>0)rows.push({doc:doc,line:line});});});return rows;}

  function tabsBar(){return '<nav class="warehouse-account-tabs" data-wh-noprint><button type="button" class="warehouse-secondary active" data-wh-account-tab="beneficiaries">المستفيدون</button> <button type="button" class="warehouse-secondary" data-wh-account-tab="suppliers">الموردون</button></nav>';}
  function listBody(deps,rows){
    var total=rows.reduce(function(sum,row){return sum+Number(row.balance||0);},0);
    var trs=rows.map(function(row){return '<tr><td><b>'+deps.esc(row.name)+'</b></td><td dir="ltr">'+deps.esc(row.phone||'—')+'</td><td>'+money(row.balance)+'</td><td>'+deps.esc(row.unpaidLines)+'</td><td><button type="button" class="warehouse-secondary" data-wh-account-open="'+deps.esc(row.partyId)+'">كشف الحساب</button></td></tr>';}).join('');
    return deps.heading('حسابات المستفيدين','ما أخذه كل مستفيد من المخازن وما دفعه وما تبقى عليه.')+tabsBar()+'<section class="warehouse-panel"><p>إجمالي المتبقي على كل المستفيدين: <strong>'+money(total)+'</strong></p></section>'+(rows.length?deps.table(['المستفيد','الهاتف','المتبقي عليه','أصناف غير مسددة بالكامل',''],trs):deps.empty());
  }
  function accounts(deps){
    viewState.partyId='';viewState.statement=null;viewState.settling=false;
    return deps.invoke('list_beneficiary_balances',{}).then(function(rows){rows=arr(rows);deps.render('accounts',listBody(deps,rows));Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-account-tab="suppliers"]'),function(button){button.onclick=function(){global.WarehouseSupplierAccounts.load(deps);};});Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-account-open]'),function(button){button.onclick=function(){openStatement(deps,button.getAttribute('data-wh-account-open'));};});});
  }
  function openStatement(deps,partyId){
    viewState.partyId=partyId;viewState.settling=false;viewState.pending=null;
    return deps.invoke('get_beneficiary_statement',{p_party_id:partyId}).then(function(statement){viewState.statement=statement;renderStatement(deps);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
  }
  function linesTable(deps,doc){
    var rows=arr(doc.lines).map(function(line){var status=statusOf(line);return '<tr><td>'+deps.esc(line.itemName)+'</td><td>'+number(line.quantity)+' '+deps.esc(line.unitName||'')+'</td><td>'+money(line.unitPrice)+'</td><td>'+money(line.lineTotal)+'</td><td>'+money(line.paidAtIssue)+'</td><td>'+money(line.paidLater)+'</td><td><b>'+money(remainingOf(line))+'</b></td><td><span class="warehouse-account-status '+status.key+'">'+status.label+'</span></td></tr>';}).join('');
    return '<section class="warehouse-panel"><h3>'+deps.esc(doc.documentNumber)+' · '+deps.esc(doc.documentDate)+(doc.status==='reversed'?' · <em>ملغى بالعكس</em>':'')+'</h3>'+deps.table(['الصنف','الكمية','السعر','الإجمالي','مدفوع وقت الصرف','مدفوع لاحقًا','المتبقي','الحالة'],rows)+'</section>';
  }
  function paymentsTable(deps,statement){
    var payments=arr(statement.payments);if(!payments.length)return '';
    var rows=payments.map(function(pay){var items=arr(pay.allocations).map(function(a){return deps.esc(a.itemName)+' ('+deps.esc(a.documentNumber)+'): '+money(a.amount);}).join('<br>');var action=pay.status==='posted'?'<input data-wh-pay-cancel-reason="'+deps.esc(pay.paymentId)+'" placeholder="سبب الإلغاء" maxlength="500" data-wh-noprint> <button type="button" class="warehouse-secondary" data-wh-pay-cancel="'+deps.esc(pay.paymentId)+'" data-wh-noprint>إلغاء السداد</button>':'<em>ملغى: '+deps.esc(pay.cancelReason||'')+'</em>';return '<tr><td>'+deps.esc(pay.paymentDate)+'</td><td>'+money(pay.totalAmount)+'</td><td>'+items+'</td><td>'+deps.esc(pay.notes||'')+'</td><td>'+action+'</td></tr>';}).join('');
    return '<section class="warehouse-panel"><h3>عمليات السداد اللاحقة</h3>'+deps.table(['التاريخ','المبلغ','الأصناف المسددة','ملاحظات',''],rows)+'</section>';
  }
  function settlementPanel(deps,statement){
    var rows=payableLines(statement);
    if(!rows.length)return '<section class="warehouse-panel" data-wh-noprint><p>لا توجد أصناف متبقٍ عليها مبالغ.</p></section>';
    var trs=rows.map(function(row){var rem=remainingOf(row.line);return '<tr><td><input type="checkbox" data-wh-settle-pick="'+deps.esc(row.line.lineId)+'" aria-label="اختيار الصنف"></td><td>'+deps.esc(row.line.itemName)+'</td><td>'+deps.esc(row.doc.documentNumber)+'</td><td>'+money(rem)+'</td><td><input type="number" min="0" max="'+rem+'" step="any" data-wh-settle-amount="'+deps.esc(row.line.lineId)+'" data-max="'+rem+'" disabled></td></tr>';}).join('');
    return '<section class="warehouse-panel" data-wh-noprint><h3>تسجيل سداد</h3><p>اختر الأصناف المسددة وأدخل المبلغ المدفوع لكل صنف على حدة.</p>'+deps.table(['','الصنف','المستند','المتبقي','المبلغ المسدد الآن'],trs)+'<div class="warehouse-form-grid">'+deps.field('تاريخ السداد','<input type="date" data-wh-settle-date max="'+today()+'" value="'+today()+'">',true)+deps.field('ملاحظات','<input data-wh-settle-notes maxlength="2000">',false)+'</div><p>إجمالي السداد: <strong data-wh-settle-total>'+money(0)+'</strong></p><button type="button" data-wh-settle-save data-wh-mutate>حفظ السداد</button></section>';
  }
  function renderStatement(deps){
    var st=viewState.statement,totals=st.totals||{},hasRemaining=payableLines(st).length>0;
    var kpis='<section class="warehouse-stats"><article><span>إجمالي ما أخذه</span><b>'+money(totals.charged)+'</b></article><article><span>مدفوع وقت الصرف</span><b>'+money(totals.paidAtIssue)+'</b></article><article><span>مدفوع لاحقًا</span><b>'+money(totals.paidLater)+'</b></article><article><span>المتبقي عليه</span><b>'+money(totals.remaining)+'</b></article></section>';
    var actions='<div class="warehouse-account-actions" data-wh-noprint><button type="button" class="warehouse-secondary" data-wh-account-back>رجوع للقائمة</button> '+(hasRemaining?'<button type="button" data-wh-settle-open>تسجيل سداد</button> ':'')+'<button type="button" class="warehouse-secondary" data-wh-account-print>طباعة كشف الحساب</button></div>';
    var docs=arr(st.documents).map(function(doc){return linesTable(deps,doc);}).join('')||deps.empty();
    deps.render('accounts',deps.heading('كشف حساب: '+(st.party&&st.party.name||''),'تفاصيل ما أخذه المستفيد وما دفعه عن كل صنف.')+actions+kpis+docs+paymentsTable(deps,st)+(viewState.settling?settlementPanel(deps,st):''));
    bindStatement(deps);
  }
  function settlementPayload(deps){
    var allocations=[];Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-settle-pick]'),function(box){if(!box.checked)return;var id=box.getAttribute('data-wh-settle-pick'),input=global.document.querySelector('[data-wh-settle-amount="'+id+'"]');allocations.push({issueLineId:id,amount:Number(input&&input.value)});});
    var notes=String(global.document.querySelector('[data-wh-settle-notes]').value||'').trim();
    var payload={beneficiaryPartyId:viewState.partyId,paymentDate:global.document.querySelector('[data-wh-settle-date]').value||today(),allocations:allocations};if(notes)payload.notes=notes;return payload;
  }
  function refreshSettleTotal(){
    var total=0;Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-settle-pick]'),function(box){var id=box.getAttribute('data-wh-settle-pick'),input=global.document.querySelector('[data-wh-settle-amount="'+id+'"]');input.disabled=!box.checked;if(box.checked)total+=Number(input.value||0);});
    var node=global.document.querySelector('[data-wh-settle-total]');if(node)node.textContent=money(total);
  }
  function saveSettlement(deps){
    var payload=settlementPayload(deps);
    if(!payload.allocations.length){deps.feedback('اختر صنفًا واحدًا على الأقل.',false);return;}
    for(var i=0;i<payload.allocations.length;i++){var a=payload.allocations[i],input=global.document.querySelector('[data-wh-settle-amount="'+a.issueLineId+'"]'),max=Number(input.getAttribute('data-max'));if(!(a.amount>0)){deps.feedback('أدخل مبلغًا أكبر من صفر لكل صنف مختار.',false);return;}if(a.amount>max){deps.feedback('مبلغ السداد أكبر من المتبقي على أحد الأصناف.',false);return;}}
    var key=JSON.stringify(payload);if(!viewState.pending||viewState.pending.key!==key)viewState.pending={key:key,operationId:global.crypto.randomUUID()};
    deps.setBusy(true);
    deps.invoke('record_beneficiary_payment',{p_operation_id:viewState.pending.operationId,p_payload:payload}).then(function(){deps.setBusy(false);viewState.pending=null;return openStatement(deps,viewState.partyId).then(function(){deps.feedback('تم تسجيل السداد.',true);});}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
  }
  function cancelPayment(deps,paymentId){
    var input=global.document.querySelector('[data-wh-pay-cancel-reason="'+paymentId+'"]'),reason=String(input&&input.value||'').trim();
    if(reason.length<3){deps.feedback('اكتب سبب الإلغاء (٣ أحرف على الأقل).',false);return;}
    deps.setBusy(true);
    deps.invoke('cancel_beneficiary_payment',{p_operation_id:global.crypto.randomUUID(),p_payment_id:paymentId,p_reason:reason}).then(function(){deps.setBusy(false);return openStatement(deps,viewState.partyId).then(function(){deps.feedback('تم إلغاء السداد.',true);});}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
  }
  function bindStatement(deps){
    var doc=global.document;
    var back=doc.querySelector('[data-wh-account-back]');if(back)back.onclick=function(){accounts(deps);};
    var print=doc.querySelector('[data-wh-account-print]');if(print)print.onclick=function(){global.print();};
    var open=doc.querySelector('[data-wh-settle-open]');if(open)open.onclick=function(){viewState.settling=true;renderStatement(deps);var form=global.document.querySelector('[data-wh-settle-save]');if(form&&form.scrollIntoView)form.scrollIntoView({block:'center'});};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-settle-pick]'),function(box){box.onchange=function(){var id=box.getAttribute('data-wh-settle-pick'),input=doc.querySelector('[data-wh-settle-amount="'+id+'"]');if(box.checked&&!input.value)input.value=input.getAttribute('data-max');if(!box.checked)input.value='';refreshSettleTotal();};});
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-settle-amount]'),function(input){input.oninput=refreshSettleTotal;});
    var save=doc.querySelector('[data-wh-settle-save]');if(save)save.onclick=function(){saveSettlement(deps);};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-pay-cancel]'),function(button){button.onclick=function(){cancelPayment(deps,button.getAttribute('data-wh-pay-cancel'));};});
  }
  global.WarehouseBeneficiaryAccounts=Object.freeze({load:accounts,statusOf:statusOf,remainingOf:remainingOf});
})(window);
