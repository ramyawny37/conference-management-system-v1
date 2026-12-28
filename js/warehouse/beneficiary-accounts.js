(function(global){
  'use strict';
  var viewState={partyId:'',statement:null};
  function arr(value){return Array.isArray(value)?value:[];}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function number(value){return Number(value||0).toLocaleString('ar-EG',{maximumFractionDigits:3});}
  function remainingOf(line){return Number(line.lineTotal||0)-Number(line.paidAtIssue||0)-Number(line.paidLater||0);}
  function statusOf(line){var total=Number(line.lineTotal||0),paid=Number(line.paidAtIssue||0)+Number(line.paidLater||0);if(total<=0)return {key:'none',label:'بدون مبلغ'};if(paid>=total)return {key:'paid',label:'مدفوع'};if(paid>0)return {key:'partial',label:'مدفوع جزئيًا'};return {key:'unpaid',label:'غير مدفوع'};}
  function payableLines(statement){var rows=[];arr(statement.documents).forEach(function(doc){if(doc.status!=='posted')return;arr(doc.lines).forEach(function(line){if(remainingOf(line)>0)rows.push({doc:doc,line:line});});});return rows;}

  function sortedOldestFirst(docs){return docs.slice().sort(function(x,y){return String(x.documentDate).localeCompare(String(y.documentDate))||String(x.documentNumber).localeCompare(String(y.documentNumber));});}
  function payDialog(deps,statement){
    var lines=[];sortedOldestFirst(arr(statement.documents)).forEach(function(doc){if(doc.status!=='posted')return;arr(doc.lines).forEach(function(line){var rem=remainingOf(line);if(rem>0)lines.push({id:line.lineId,label:line.itemName+' — '+doc.documentNumber,remaining:rem});});});
    if(!lines.length){deps.feedback('لا توجد مبالغ متبقية على هذا المستفيد.',false);return;}
    global.WarehouseAccountViews.payDialog(deps,{title:'سداد من مستفيد',partyName:statement.party&&statement.party.name||'',lines:lines,onSave:function(allocations,date,notes){
      var payload={beneficiaryPartyId:statement.party.id||viewState.partyId,paymentDate:date,allocations:allocations.map(function(a){return {issueLineId:a.id,amount:a.amount};})};if(notes)payload.notes=notes;
      deps.setBusy(true);
      deps.invoke('record_beneficiary_payment',{p_operation_id:global.crypto.randomUUID(),p_payload:payload}).then(function(){deps.setBusy(false);return refresh(deps).then(function(){deps.feedback('تم تسجيل السداد.',true);});}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    }});
  }
  function refresh(deps){return viewState.statement?openStatement(deps,viewState.partyId):accounts(deps);}
  function accounts(deps){
    viewState.partyId='';viewState.statement=null;
    return deps.invoke('list_beneficiary_balances',{}).then(function(rows){
      global.WarehouseAccountViews.list(deps,{tab:'beneficiaries',title:'حسابات المستفيدين',text:'ما أخذه كل مستفيد من المخازن وما دفعه وما تبقى عليه.',personLabel:'المستفيدين',rows:arr(rows).map(function(row){return {id:row.partyId,name:row.name,phone:row.phone,remaining:Number(row.balance||0),unpaidLines:row.unpaidLines};}),
        onTab:function(tab){if(tab==='suppliers')global.WarehouseSupplierAccounts.load(deps);},
        onOpen:function(id){openStatement(deps,id);},
        onPay:function(id){deps.invoke('get_beneficiary_statement',{p_party_id:id}).then(function(statement){viewState.partyId=id;payDialog(deps,statement);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});}});
    });
  }
  function openStatement(deps,partyId){
    viewState.partyId=partyId;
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
  function renderStatement(deps){
    var st=viewState.statement,totals=st.totals||{},hasRemaining=payableLines(st).length>0;
    var kpis='<section class="warehouse-stats"><article class="warehouse-stat info"><i>'+deps.icon('receipt')+'</i><div><span>إجمالي ما أخذه</span><strong>'+money(totals.charged)+'</strong></div></article><article class="warehouse-stat success"><i>'+deps.icon('checkCircle')+'</i><div><span>مدفوع وقت الصرف</span><strong>'+money(totals.paidAtIssue)+'</strong></div></article><article class="warehouse-stat success"><i>'+deps.icon('money')+'</i><div><span>مدفوع لاحقًا</span><strong>'+money(totals.paidLater)+'</strong></div></article><article class="warehouse-stat danger"><i>'+deps.icon('alert')+'</i><div><span>المتبقي عليه</span><strong>'+money(totals.remaining)+'</strong></div></article></section>';
    var actions='<div class="warehouse-account-actions" data-wh-noprint><button type="button" class="warehouse-secondary" data-wh-account-back>رجوع للقائمة</button> '+(hasRemaining?'<button type="button" data-wh-settle-open>سداد</button> ':'')+'<button type="button" class="warehouse-secondary" data-wh-account-print>طباعة كشف الحساب</button></div>';
    var docs=arr(st.documents).map(function(doc){return linesTable(deps,doc);}).join('')||deps.empty();
    deps.render('accounts',deps.heading('كشف حساب: '+(st.party&&st.party.name||''),'تفاصيل ما أخذه المستفيد وما دفعه عن كل صنف.')+actions+kpis+docs+paymentsTable(deps,st));
    bindStatement(deps);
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
    var open=doc.querySelector('[data-wh-settle-open]');if(open)open.onclick=function(){payDialog(deps,viewState.statement);};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-pay-cancel]'),function(button){button.onclick=function(){cancelPayment(deps,button.getAttribute('data-wh-pay-cancel'));};});
  }
  global.WarehouseBeneficiaryAccounts=Object.freeze({load:accounts,statusOf:statusOf,remainingOf:remainingOf});
})(window);
