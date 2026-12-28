(function(global){
  'use strict';
  var viewState={partyId:'',statement:null};
  function arr(value){return Array.isArray(value)?value:[];}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function number(value){return Number(value||0).toLocaleString('ar-EG',{maximumFractionDigits:3});}
  function remainingOf(line){return Math.max(0,Number(line.lineTotal||0)-Number(line.paid||0));}
  function statusOf(line){var total=Number(line.lineTotal||0),paid=Number(line.paid||0);if(total<=0)return {key:'none',label:'بدون مبلغ'};if(paid>=total)return {key:'paid',label:'مسدد'};if(paid>0)return {key:'partial',label:'مسدد جزئيًا'};return {key:'unpaid',label:'غير مسدد'};}
  function payDialog(deps,statement){
    var lines=[];arr(statement.documents).slice().sort(function(x,y){return String(x.documentDate).localeCompare(String(y.documentDate))||String(x.documentNumber).localeCompare(String(y.documentNumber));}).forEach(function(doc){if(doc.status!=='posted')return;arr(doc.lines).forEach(function(line){var rem=remainingOf(line);if(rem>0)lines.push({id:line.lineId,label:line.itemName+' — '+doc.documentNumber,remaining:rem});});});
    if(!lines.length){deps.feedback('لا توجد مبالغ متبقية لهذا المورد.',false);return;}
    global.WarehouseAccountViews.payDialog(deps,{title:'سداد لمورد',partyName:statement.party&&statement.party.name||'',lines:lines,onSave:function(allocations,date,notes){
      var payload={supplierPartyId:viewState.partyId,paymentDate:date,allocations:allocations.map(function(a){return {receiptLineId:a.id,amount:a.amount};})};if(notes)payload.notes=notes;
      deps.setBusy(true);
      deps.invoke('record_supplier_payment',{p_operation_id:global.crypto.randomUUID(),p_payload:payload}).then(function(){deps.setBusy(false);return viewState.statement?openStatement(deps,viewState.partyId):accounts(deps);}).then(function(){deps.feedback('تم تسجيل السداد.',true);}).catch(function(error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);});
    }});
  }
  function accounts(deps){
    viewState.partyId='';viewState.statement=null;
    return deps.invoke('list_supplier_balances',{}).then(function(rows){
      global.WarehouseAccountViews.list(deps,{tab:'suppliers',title:'حسابات الموردين',text:'ما استلمناه من كل مورد وما سددناه له وما تبقى له.',personLabel:'الموردين',withTotals:true,rows:arr(rows).map(function(row){return {id:row.partyId,name:row.name,phone:row.phone,total:Number(row.purchased||0),paid:Number(row.paid||0),remaining:Number(row.remaining||0),unpaidLines:row.unpaidLines};}),
        onTab:function(tab){if(tab==='beneficiaries')global.WarehouseBeneficiaryAccounts.load(deps);},
        onOpen:function(id){openStatement(deps,id);},
        onPay:function(id){deps.invoke('get_supplier_statement',{p_party_id:id}).then(function(statement){viewState.partyId=id;payDialog(deps,statement);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});}});
    }).catch(function(error){deps.render('accounts',deps.heading('حسابات الموردين',''));deps.feedback(deps.warehouseError(error),false);});
  }
  function openStatement(deps,partyId){
    viewState.partyId=partyId;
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
  function renderStatement(deps){
    var st=viewState.statement,totals=st.totals||{},hasRemaining=arr(st.documents).some(function(doc){return doc.status==='posted'&&arr(doc.lines).some(function(line){return remainingOf(line)>0;});});
    var kpis='<section class="warehouse-stats"><article class="warehouse-stat info"><i>'+deps.icon('receipt')+'</i><div><span>إجمالي المشتريات</span><strong>'+money(totals.purchased)+'</strong></div></article><article class="warehouse-stat success"><i>'+deps.icon('checkCircle')+'</i><div><span>المسدد</span><strong>'+money(totals.paid)+'</strong></div></article><article class="warehouse-stat danger"><i>'+deps.icon('money')+'</i><div><span>المتبقي للمورد</span><strong>'+money(totals.remaining)+'</strong></div></article></section>';
    var actions='<div class="warehouse-account-actions" data-wh-noprint><button type="button" class="warehouse-secondary" data-wh-supplier-back>رجوع للقائمة</button> '+(hasRemaining?'<button type="button" data-wh-supplier-settle-open>سداد</button> ':'')+'<button type="button" class="warehouse-secondary" data-wh-supplier-print>طباعة كشف الحساب</button></div>';
    var docs=arr(st.documents).map(function(doc){return docTable(deps,doc);}).join('')||deps.empty();
    deps.render('accounts',deps.heading('كشف حساب مورد: '+(st.party&&st.party.name||''),'تفاصيل ما استلمناه من المورد وما سددناه عن كل صنف.')+actions+kpis+docs+paymentsTable(deps,st));
    bindStatement(deps);
  }
  function q(sel){return global.document.querySelector(sel);}
  function qa(sel){return Array.prototype.slice.call(global.document.querySelectorAll(sel));}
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
    var open=q('[data-wh-supplier-settle-open]');if(open)open.onclick=function(){payDialog(deps,viewState.statement);};
    qa('[data-wh-supplier-pay-cancel]').forEach(function(button){button.onclick=function(){cancelPayment(deps,button.getAttribute('data-wh-supplier-pay-cancel'));};});
  }
  global.WarehouseSupplierAccounts=Object.freeze({load:accounts,statusOf:statusOf,remainingOf:remainingOf});
})(window);
