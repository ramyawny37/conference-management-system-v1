(function(global){
  'use strict';
  var F=global.WarehouseFormat,money=F.money,number=F.quantity;
  /* Beneficiary accounts: what each beneficiary took from the stores, paid at issue, paid later and still owes. */
  global.WarehouseBeneficiaryAccounts=global.WarehouseAccountViews.party({
    tab:'beneficiaries',otherTab:'suppliers',loadOther:function(deps){global.WarehouseSupplierAccounts.load(deps);},
    rpc:{list:'list_beneficiary_balances',statement:'get_beneficiary_statement',record:'record_beneficiary_payment',cancel:'cancel_beneficiary_payment'},
    texts:{listTitle:'حسابات المستفيدين',listText:'ما أخذه كل مستفيد من المخازن وما دفعه وما تبقى عليه.',personLabel:'المستفيدين',statementTitle:'كشف حساب: ',statementText:'تفاصيل ما أخذه المستفيد وما دفعه عن كل صنف.',paymentsTitle:'عمليات السداد اللاحقة',payTitle:'سداد من مستفيد',cancelTitle:'إلغاء سداد المستفيد',noRemaining:'لا توجد مبالغ متبقية على هذا المستفيد.'},
    labels:{paid:'مدفوع',partial:'مدفوع جزئيًا',unpaid:'غير مدفوع'},
    paid:function(line){return Number(line.paidAtIssue||0)+Number(line.paidLater||0);},
    mapRow:function(row){return {id:row.partyId,name:row.name,phone:row.phone,remaining:Number(row.balance||0),unpaidLines:row.unpaidLines};},
    payload:function(statement,partyId,allocations,date,notes){var payload={beneficiaryPartyId:statement.party.id||partyId,paymentDate:date,allocations:allocations.map(function(a){return {issueLineId:a.id,amount:a.amount};})};if(notes)payload.notes=notes;return payload;},
    kpis:function(totals){return [['info','receipt','إجمالي ما أخذه',totals.charged],['success','checkCircle','مدفوع وقت الصرف',totals.paidAtIssue],['success','money','مدفوع لاحقًا',totals.paidLater],['danger','alert','المتبقي عليه',totals.remaining]];},
    columns:[['الصنف',function(line,deps){return deps.esc(line.itemName);}],['الكمية',function(line,deps){return number(line.quantity)+' '+deps.esc(line.unitName||'');}],['السعر',function(line){return money(line.unitPrice);}],['الإجمالي',function(line){return money(line.lineTotal);}],['مدفوع وقت الصرف',function(line){return money(line.paidAtIssue);}],['مدفوع لاحقًا',function(line){return money(line.paidLater);}],['المتبقي',function(line,deps,remaining){return '<b>'+money(remaining)+'</b>';}]]
  });
})(window);
