(function(global){
  'use strict';
  var F=global.WarehouseFormat,money=F.money,number=F.quantity;
  /* Supplier accounts: what was received from each supplier, what was paid to them and what is still owed. */
  global.WarehouseSupplierAccounts=global.WarehouseAccountViews.party({
    tab:'suppliers',otherTab:'beneficiaries',withTotals:true,loadOther:function(deps){global.WarehouseBeneficiaryAccounts.load(deps);},
    rpc:{list:'list_supplier_balances',statement:'get_supplier_statement',record:'record_supplier_payment',cancel:'cancel_supplier_payment'},
    texts:{listTitle:'حسابات الموردين',listText:'ما استلمناه من كل مورد وما سددناه له وما تبقى له.',personLabel:'الموردين',statementTitle:'كشف حساب مورد: ',statementText:'تفاصيل ما استلمناه من المورد وما سددناه عن كل صنف.',paymentsTitle:'عمليات السداد',payTitle:'سداد لمورد',cancelTitle:'إلغاء سداد المورد',noRemaining:'لا توجد مبالغ متبقية لهذا المورد.'},
    labels:{paid:'مسدد',partial:'مسدد جزئيًا',unpaid:'غير مسدد'},
    paid:function(line){return Number(line.paid||0);},
    mapRow:function(row){return {id:row.partyId,name:row.name,phone:row.phone,total:Number(row.purchased||0),paid:Number(row.paid||0),remaining:Number(row.remaining||0),unpaidLines:row.unpaidLines};},
    payload:function(statement,partyId,allocations,date,notes){var payload={supplierPartyId:partyId,paymentDate:date,allocations:allocations.map(function(a){return {receiptLineId:a.id,amount:a.amount};})};if(notes)payload.notes=notes;return payload;},
    kpis:function(totals){return [['info','receipt','إجمالي المشتريات',totals.purchased],['success','checkCircle','المسدد',totals.paid],['danger','money','المتبقي للمورد',totals.remaining]];},
    columns:[['الصنف',function(line,deps){return deps.esc(line.itemName);}],['الكمية',function(line,deps){return number(line.quantity)+' '+deps.esc(line.unitName||'');}],['التكلفة',function(line){return money(line.unitCost);}],['الإجمالي',function(line){return money(line.lineTotal);}],['المسدد',function(line){return money(line.paid);}],['المتبقي',function(line,deps,remaining){return '<b>'+money(remaining)+'</b>';}]]
  });
})(window);
