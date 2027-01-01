(function(global){
  'use strict';
  /* Warehouse reports: one model per report, rendered three ways (screen, PDF, Excel).
     Data comes only from the existing read operations; nothing is written except the export-authorization check. */
  var HISTORY_CAP=20000,DOCUMENT_CAP=3000,CONCURRENCY=4;
  var MOVEMENT_LABELS={opening:'رصيد افتتاحي',receipt:'استلام',issue:'صرف',transfer_out:'تحويل صادر',transfer_in:'تحويل وارد',adjustment_in:'تسوية إضافة',adjustment_out:'تسوية خصم',damage:'تلف / فاقد',loss:'فاقد',reversal:'عكس حركة'};
  var ISSUE_TYPES={paid:'مدفوع',subsidized:'مدعم',free:'مجاني',gift:'هدية'};
  var REPORTS=[
    {id:'beneficiary',title:'كشف حساب مستفيد',text:'ما أخذه مستفيد معين وما دفعه وما تبقى عليه',fields:['beneficiary','storeOptional','period','item']},
    {id:'sales',title:'ملخص الصرف والتحصيل',text:'كل المستفيدين: المستحق والمدفوع والمتبقي',fields:['beneficiaryOptional','storeOptional','period','item']},
    {id:'itemMovement',title:'كشف حركة صنف',text:'رصيد أول المدة والوارد والمنصرف ورصيد آخر المدة',fields:['store','itemRequired','period']},
    {id:'storeMovement',title:'حركة المخزن بالأصناف',text:'لكل صنف: رصيد أول المدة والوارد والمنصرف والرصيد',fields:['store','category','period']},
    {id:'issues',title:'تقرير الصرف بالأصناف',text:'ما صُرف من كل صنف وقيمته وما دُفع، مع الهدايا والمجاني',fields:['storeOptional','beneficiaryOptional','period','item','category','issueType']},
    {id:'operations',title:'التحويلات والتسويات والتلف',text:'حركات المخازن غير الاستلام والصرف خلال فترة',fields:['docKind','storeOptional','period','item']},
    {id:'supplier',title:'تقرير مورد',text:'مشتريات واستلامات موردين خلال فترة',fields:['supplierOptional','storeOptional','period','item']},
    {id:'stock',title:'أرصدة المخزون وقيمتها',text:'الكميات والتكلفة والقيمة الحالية لكل مخزن',fields:['storeOptional','category','asOf','positive']}
  ];
  var ui={id:'beneficiary',filters:{},model:null,busy:false};

  function arr(v){return Array.isArray(v)?v:[];}
  function val(o,keys,d){for(var i=0;i<keys.length;i++){if(o&&o[keys[i]]!==undefined&&o[keys[i]]!==null)return o[keys[i]];}return d;}
  function num(v){var n=Number(v);return Number.isFinite(n)?n:0;}
  function round(n){return Math.round(n*1e6)/1e6;}
  function p2(n){return String(n).length<2?'0'+n:String(n);}
  function localDate(value){var d=new Date(value);return Number.isNaN(d.getTime())?'':d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());}
  function today(){return localDate(new Date());}
  function isoEnd(d){return d?new Date(d+'T23:59:59.999').toISOString():null;}
  function inRange(day,f){var d=String(day||'').slice(0,10);return (!f.from||d>=f.from)&&(!f.to||d<=f.to);}
  function fmt(n){return new Intl.NumberFormat('ar-EG',{maximumFractionDigits:2}).format(num(n));}
  function dateText(day){if(!day)return '—';var d=new Date(String(day).slice(0,10)+'T00:00:00');return Number.isNaN(d.getTime())?String(day):new Intl.DateTimeFormat('ar-EG',{dateStyle:'medium'}).format(d);}
  function timeText(value){var d=new Date(value);return Number.isNaN(d.getTime())?'—':new Intl.DateTimeFormat('ar-EG',{dateStyle:'medium',timeStyle:'short'}).format(d);}
  function find(list,id){return arr(list).find(function(x){return String(x.id)===String(id);})||null;}
  function esc(v){return String(v==null?'':v).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}

  function mapLimit(list,limit,work,progress){
    var results=new Array(list.length),next=0,done=0;
    return new Promise(function(resolve,reject){
      if(!list.length){resolve(results);return;}
      function launch(){
        if(next>=list.length)return;
        var index=next++;
        Promise.resolve().then(function(){return work(list[index],index);}).then(function(result){results[index]=result;done++;if(progress)progress(done,list.length);if(done===list.length)resolve(results);else launch();},reject);
      }
      for(var i=0;i<Math.min(limit,list.length);i++)launch();
    });
  }

  function categoryPath(ctx,categoryId){var category=find(ctx.master.categories,categoryId),parent=category&&category.parent_id?find(ctx.master.categories,category.parent_id):(category&&category.parentId?find(ctx.master.categories,category.parentId):null);return category?(parent?parent.name+' › ':'')+category.name:'';}
  function categoryIds(ctx,categoryId){var ids={};if(!categoryId)return null;ids[String(categoryId)]=true;arr(ctx.master.categories).forEach(function(c){if(String(val(c,['parent_id','parentId'],''))===String(categoryId))ids[String(c.id)]=true;});return ids;}
  function itemOf(ctx,id){return find(ctx.master.items,id)||{};}
  function unitName(ctx,item){var unit=find(ctx.master.units,val(item,['base_unit_id','baseUnitId'],''));return unit?(unit.symbol||unit.name||''):'';}
  function storeName(ctx,id){var s=find(ctx.stores,id);return s?s.name:'—';}
  function periodText(f){return f.from||f.to?'الفترة: '+(f.from?'من '+dateText(f.from):'من البداية')+' '+(f.to?'إلى '+dateText(f.to):'إلى اليوم'):'الفترة: كل الفترات';}

  /* ---------- data helpers ---------- */
  function fetchHistory(deps,storeId,itemId,toDay,progress){
    var all=[];
    function page(before){
      return deps.invoke('list_history',{p_store_id:storeId,p_document_id:null,p_item_id:itemId||null,p_document_kind:null,p_from:null,p_to:isoEnd(toDay),p_before_sequence:before,p_limit:100}).then(function(response){
        var rows=arr(response&&response.movements);all=all.concat(rows);if(progress)progress(all.length);
        if(all.length>=HISTORY_CAP)throw Object.assign(new Error('REPORT_TOO_LARGE'),{code:'REPORT_TOO_LARGE'});
        if(rows.length===100)return page(rows[rows.length-1].sequence);
        return all;
      });
    }
    return page(null).then(function(rows){return rows.slice().sort(function(a,b){return num(a.sequence)-num(b.sequence);});});
  }
  function fetchDocuments(deps,kind,storeId,status,stopWhen){
    var all=[];
    function page(cursor){
      return deps.invoke('list_documents',{p_document_kind:kind,p_store_id:storeId||null,p_status:status||null,p_before_created_at:cursor?cursor.created_at:null,p_before_id:cursor?cursor.id:null,p_limit:100}).then(function(rows){
        rows=arr(rows);all=all.concat(rows);
        if(all.length>=DOCUMENT_CAP)throw Object.assign(new Error('REPORT_TOO_LARGE'),{code:'REPORT_TOO_LARGE'});
        if(rows.length===100&&!(stopWhen&&stopWhen(all)))return page(rows[rows.length-1]);
        return all;
      });
    }
    return page(null);
  }
  function documentNumbers(deps,storeId,movements){
    var needed={},missing=0;movements.forEach(function(m){var id=String(m.document_id||'');if(id&&!needed[id]){needed[id]=true;missing++;}});
    var numbers={};if(!missing)return Promise.resolve(numbers);
    return fetchDocuments(deps,null,storeId,null,function(all){all.forEach(function(d){var id=String(d.id);if(needed[id]&&!numbers[id]){numbers[id]=d.document_number;missing--;}});return missing<=0;}).then(function(all){all.forEach(function(d){if(!numbers[String(d.id)])numbers[String(d.id)]=d.document_number;});return numbers;});
  }
  function signed(m){return m.direction==='in'?num(m.quantity):-num(m.quantity);}

  /* ---------- reports ---------- */
  function filtersLine(ctx,f,parts){return parts.filter(Boolean).concat([periodText(f)]);}

  function beneficiaryStatement(ctx,deps,f,progress,partyId){
    return deps.invoke('get_beneficiary_statement',{p_party_id:partyId});
  }
  function statementRows(ctx,statement,f){
    var lines=[],payments=[],reversed=0,lineItem={},lineStore={};
    arr(statement.documents).forEach(function(doc){arr(doc.lines).forEach(function(line){lineItem[String(line.lineId)]=line.itemId;lineStore[String(line.lineId)]=doc.storeId;});});
    arr(statement.documents).forEach(function(doc){
      if(doc.status==='reversed'){reversed++;return;}
      if(!inRange(doc.documentDate,f)||(f.storeId&&String(doc.storeId)!==String(f.storeId)))return;
      arr(doc.lines).forEach(function(line){
        if(f.itemId&&String(line.itemId)!==String(f.itemId))return;
        var total=num(line.lineTotal),atIssue=num(line.paidAtIssue),later=num(line.paidLater);
        lines.push({date:doc.documentDate,number:doc.documentNumber,item:line.itemName,unit:line.unitName||'',quantity:num(line.quantity),price:num(line.unitPrice),kind:ISSUE_TYPES[line.issueType]||line.issueType||'',total:total,atIssue:atIssue,later:later,remaining:round(total-atIssue-later)});
      });
    });
    arr(statement.payments).forEach(function(p){
      if(p.status!=='posted'||!inRange(p.paymentDate,f))return;
      var allocations=arr(p.allocations).filter(function(a){return (!f.itemId||String(lineItem[String(a.lineId)])===String(f.itemId))&&(!f.storeId||String(lineStore[String(a.lineId)])===String(f.storeId));});
      if((f.itemId||f.storeId)&&!allocations.length)return;
      var amount=(f.itemId||f.storeId)?allocations.reduce(function(s,a){return s+num(a.amount);},0):num(p.totalAmount);
      payments.push({date:p.paymentDate,details:allocations.map(function(a){return a.itemName+' ('+a.documentNumber+'): '+fmt(a.amount);}).join('، '),notes:p.notes||'',amount:amount});
    });
    return {lines:lines,payments:payments,reversed:reversed};
  }
  function itemNameById(ctx,id){return itemOf(ctx,id).name||'';}
  function sum(rows,key){return round(rows.reduce(function(s,r){return s+num(r[key]);},0));}

  function runBeneficiary(ctx,deps,f,progress){
    var party=find(ctx.parties,f.partyId);
    return beneficiaryStatement(ctx,deps,f,progress,f.partyId).then(function(statement){
      var rows=statementRows(ctx,statement,f),charged=sum(rows.lines,'total'),atIssue=sum(rows.lines,'atIssue'),later=sum(rows.lines,'later'),remaining=sum(rows.lines,'remaining'),paidInPeriod=sum(rows.payments,'amount');
      var notes=['«المسدد لاحقًا» و«المتبقي» محسوبان حتى لحظة إعداد التقرير للأصناف المصروفة في الفترة.'];
      if(rows.reversed)notes.push('تم استبعاد '+fmt(rows.reversed)+' مستند صرف معكوس.');
      return {title:'كشف حساب مستفيد',subtitle:(party?party.name:(statement.party&&statement.party.name)||''),filters:filtersLine(ctx,f,[f.storeId?'المخزن: '+storeName(ctx,f.storeId):'',f.itemId?'الصنف: '+itemNameById(ctx,f.itemId):'']),
        summary:[['إجمالي المستحق',charged,'money'],['مدفوع عند الصرف',atIssue,'money'],['مسدد لاحقًا',later,'money'],['المتبقي',remaining,'money'],['سداد مسجل في الفترة',paidInPeriod,'money']],
        tables:[
          {title:'الأصناف المصروفة',columns:[['التاريخ','date'],['رقم المستند','text'],['الصنف','text'],['الوحدة','text'],['الكمية','num'],['السعر','money'],['نوع الصرف','text'],['الإجمالي','money'],['عند الصرف','money'],['سداد لاحق','money'],['المتبقي','money']],
            rows:rows.lines.map(function(r){return [r.date,r.number,r.item,r.unit,r.quantity,r.price,r.kind,r.total,r.atIssue,r.later,r.remaining];}),
            totals:['الإجمالي','','','','','','',charged,atIssue,later,remaining]},
          {title:'عمليات السداد',columns:[['التاريخ','date'],['التفاصيل','text'],['ملاحظات','text'],['المبلغ','money']],rows:rows.payments.map(function(r){return [r.date,r.details,r.notes,r.amount];}),totals:['الإجمالي','','',paidInPeriod]}
        ],notes:notes,store:null};
    });
  }

  function runSales(ctx,deps,f,progress){
    var beneficiaries=arr(ctx.parties).filter(function(p){return arr(p.roles).indexOf('beneficiary')>=0&&(!f.partyId||String(p.id)===String(f.partyId));});
    return mapLimit(beneficiaries,CONCURRENCY,function(p){return deps.invoke('get_beneficiary_statement',{p_party_id:p.id}).then(function(s){return {party:p,rows:statementRows(ctx,s,f)};});},function(done,total){progress('جارٍ قراءة حسابات المستفيدين: '+fmt(done)+' من '+fmt(total));}).then(function(results){
      var table=[],totals={charged:0,atIssue:0,later:0,remaining:0,payments:0};
      results.forEach(function(r){
        var c=sum(r.rows.lines,'total'),a=sum(r.rows.lines,'atIssue'),l=sum(r.rows.lines,'later'),rem=sum(r.rows.lines,'remaining'),pay=sum(r.rows.payments,'amount');
        if(!r.rows.lines.length&&!r.rows.payments.length)return;
        table.push([r.party.name,r.party.phone||'',r.rows.lines.length,c,a,l,rem,pay]);
        totals.charged+=c;totals.atIssue+=a;totals.later+=l;totals.remaining+=rem;totals.payments+=pay;
      });
      table.sort(function(x,y){return num(y[6])-num(x[6]);});
      return {title:'ملخص الصرف والتحصيل',subtitle:f.partyId?(find(ctx.parties,f.partyId)||{}).name||'':'كل المستفيدين',filters:filtersLine(ctx,f,[f.storeId?'المخزن: '+storeName(ctx,f.storeId):'',f.itemId?'الصنف: '+itemNameById(ctx,f.itemId):'']),
        summary:[['إجمالي المستحق',round(totals.charged),'money'],['مدفوع عند الصرف',round(totals.atIssue),'money'],['مسدد لاحقًا',round(totals.later),'money'],['المتبقي عليهم',round(totals.remaining),'money'],['سداد مسجل في الفترة',round(totals.payments),'money']],
        tables:[{title:'حسب المستفيد (مرتبة بالأعلى متبقيًا)',columns:[['المستفيد','text'],['الهاتف','text'],['عدد الأصناف','num'],['المستحق','money'],['عند الصرف','money'],['سداد لاحق','money'],['المتبقي','money'],['سداد الفترة','money']],rows:table,totals:['الإجمالي','','',round(totals.charged),round(totals.atIssue),round(totals.later),round(totals.remaining),round(totals.payments)]}],
        notes:['«المسدد لاحقًا» و«المتبقي» محسوبان حتى لحظة إعداد التقرير للأصناف المصروفة في الفترة. المستندات المعكوسة مستبعدة.'],store:null};
    });
  }

  function runItemMovement(ctx,deps,f,progress){
    var item=itemOf(ctx,f.itemId);
    return fetchHistory(deps,f.storeId,f.itemId,f.to,function(n){progress('جارٍ قراءة الحركات: '+fmt(n));}).then(function(movements){
      return documentNumbers(deps,f.storeId,movements.filter(function(m){return !f.from||localDate(m.occurred_at)>=f.from;})).then(function(numbers){
        var opening=0,balance=0,inQty=0,outQty=0,rows=[];
        movements.forEach(function(m){
          var day=localDate(m.occurred_at),q=signed(m);
          if(f.from&&day<f.from){opening+=q;balance+=q;return;}
          balance+=q;if(q>0)inQty+=q;else outQty+=-q;
          rows.push([timeText(m.occurred_at),MOVEMENT_LABELS[m.movement_type]||m.movement_type||'',numbers[String(m.document_id)]||'—',q>0?q:'',q<0?-q:'',round(balance),num(m.unit_cost),num(m.inventory_value)]);
        });
        opening=round(opening);
        return {title:'كشف حركة صنف',subtitle:(item.name||'')+' — '+storeName(ctx,f.storeId),filters:filtersLine(ctx,f,['الوحدة: '+(unitName(ctx,item)||'—')]),
          summary:[['رصيد أول المدة',opening,'num'],['إجمالي الوارد',round(inQty),'num'],['إجمالي المنصرف',round(outQty),'num'],['رصيد آخر المدة',round(balance),'num']],
          tables:[{title:'الحركات',columns:[['التاريخ والوقت','text'],['نوع الحركة','text'],['رقم المستند','text'],['وارد','num'],['منصرف','num'],['الرصيد بعد الحركة','num'],['تكلفة الوحدة','money'],['قيمة الحركة','money']],rows:rows,totals:['الإجمالي','','',round(inQty),round(outQty),round(balance),'','']}],
          notes:[],store:f.storeId};
      });
    });
  }

  function runStoreMovement(ctx,deps,f,progress){
    var allowed=categoryIds(ctx,f.categoryId);
    return fetchHistory(deps,f.storeId,null,f.to,function(n){progress('جارٍ قراءة الحركات: '+fmt(n));}).then(function(movements){
      var perItem={};
      movements.forEach(function(m){
        var id=String(m.item_id),entry=perItem[id]||(perItem[id]={opening:0,inQty:0,outQty:0,inValue:0,outValue:0}),day=localDate(m.occurred_at),q=signed(m);
        if(f.from&&day<f.from){entry.opening+=q;return;}
        if(q>0){entry.inQty+=q;entry.inValue+=num(m.inventory_value);}else{entry.outQty+=-q;entry.outValue+=num(m.inventory_value);}
      });
      var rows=[],totals={inQty:0,outQty:0,inValue:0,outValue:0};
      Object.keys(perItem).forEach(function(id){
        var item=itemOf(ctx,id),entry=perItem[id];
        if(allowed&&!allowed[String(val(item,['category_id','categoryId'],''))])return;
        if(!entry.opening&&!entry.inQty&&!entry.outQty)return;
        rows.push([item.name||'صنف غير متاح',categoryPath(ctx,val(item,['category_id','categoryId'],'')),unitName(ctx,item),round(entry.opening),round(entry.inQty),round(entry.outQty),round(entry.opening+entry.inQty-entry.outQty),round(entry.inValue),round(entry.outValue)]);
        totals.inQty+=entry.inQty;totals.outQty+=entry.outQty;totals.inValue+=entry.inValue;totals.outValue+=entry.outValue;
      });
      rows.sort(function(a,b){return String(a[0]).localeCompare(String(b[0]),'ar');});
      return {title:'حركة المخزن بالأصناف',subtitle:storeName(ctx,f.storeId),filters:filtersLine(ctx,f,[f.categoryId?'التصنيف: '+categoryPath(ctx,f.categoryId):'']),
        summary:[['عدد الأصناف المتحركة',rows.length,'num'],['إجمالي الوارد (كمية)',round(totals.inQty),'num'],['إجمالي المنصرف (كمية)',round(totals.outQty),'num'],['قيمة الوارد',round(totals.inValue),'money'],['قيمة المنصرف',round(totals.outValue),'money']],
        tables:[{title:'الأصناف',columns:[['الصنف','text'],['التصنيف','text'],['الوحدة','text'],['رصيد أول المدة','num'],['وارد','num'],['منصرف','num'],['رصيد آخر المدة','num'],['قيمة الوارد','money'],['قيمة المنصرف','money']],rows:rows,totals:['الإجمالي','','','',round(totals.inQty),round(totals.outQty),'',round(totals.inValue),round(totals.outValue)]}],
        notes:['الأصناف التي لم تتحرك ولا رصيد لها قبل الفترة غير معروضة.'],store:f.storeId};
    });
  }

  function runSupplier(ctx,deps,f,progress){
    return fetchDocuments(deps,'receipt',f.storeId||null,'posted',null).then(function(headers){
      var inPeriod=headers.filter(function(d){return inRange(d.document_date,f);});
      return mapLimit(inPeriod,CONCURRENCY,function(h){return deps.invoke('get_document',{p_document_id:h.id});},function(done,total){progress('جارٍ قراءة مستندات الاستلام: '+fmt(done)+' من '+fmt(total));});
    }).then(function(details){
      var ids={};details.forEach(function(d){var id=String(val(d.header||{},['supplier_party_id','supplierPartyId'],''));if(id&&(!f.partyId||id===String(f.partyId)))ids[id]=true;});
      return mapLimit(Object.keys(ids),CONCURRENCY,function(id){return deps.invoke('get_supplier_statement',{p_party_id:id}).catch(function(){return null;});},function(done,total){progress('جارٍ قراءة سداد الموردين: '+fmt(done)+' من '+fmt(total));}).then(function(statements){
        var paidByLine={},known=statements.length>0&&statements.every(function(x){return !!x;});
        statements.forEach(function(st){arr(st&&st.documents).forEach(function(doc){arr(doc.lines).forEach(function(line){paidByLine[String(line.lineId)]=num(line.paid);});});});
        return {details:details,paidByLine:paidByLine,known:known};
      });
    }).then(function(pack){
      var details=pack.details,paidByLine=pack.paidByLine,known=pack.known;
      var rows=[],bySupplier={},docs={};
      details.forEach(function(d){
        var header=d.header||{},supplierId=String(val(header,['supplier_party_id','supplierPartyId'],''));
        if(f.partyId&&supplierId!==String(f.partyId))return;
        var supplier=find(ctx.parties,supplierId),supplierName=(supplier&&supplier.name)||val(header,['supplier_name_snapshot'],'غير محدد');
        arr(d.lines).forEach(function(line){
          if(f.itemId&&String(line.item_id)!==String(f.itemId))return;
          var item=itemOf(ctx,line.item_id),q=num(val(line,['entered_quantity','quantity'],0)),cost=num(val(line,['selected_unit_cost','unit_cost'],0)),total=round(num(line.quantity)*num(line.unit_cost));
          var paid=known?round(Math.min(num(paidByLine[String(val(line,['id','line_id'],''))]),total)):0;rows.push([val(header,['document_date'],''),val(header,['document_number'],''),supplierName,storeName(ctx,val(header,['destination_store_id','store_id'],'')),item.name||'صنف غير متاح',q,cost,total,paid,round(total-paid)]);
          var entry=bySupplier[supplierName]||(bySupplier[supplierName]={docs:{},total:0,paid:0});entry.docs[val(header,['document_number'],'')]=true;entry.total+=total;entry.paid+=paid;
        });
        docs[val(header,['document_number'],'')]=true;
      });
      rows.sort(function(a,b){return String(a[0]).localeCompare(String(b[0]))||String(a[1]).localeCompare(String(b[1]));});
      var grand=round(rows.reduce(function(s,r){return s+num(r[7]);},0)),grandPaid=round(rows.reduce(function(s,r){return s+num(r[8]);},0)),grandLeft=round(grand-grandPaid);
      var summaryRows=Object.keys(bySupplier).sort().map(function(name){return [name,Object.keys(bySupplier[name].docs).length,round(bySupplier[name].total),round(bySupplier[name].paid),round(bySupplier[name].total-bySupplier[name].paid)];});
      return {title:'تقرير مورد',subtitle:f.partyId?(find(ctx.parties,f.partyId)||{}).name||'':'كل الموردين',filters:filtersLine(ctx,f,[f.storeId?'المخزن: '+storeName(ctx,f.storeId):'',f.itemId?'الصنف: '+itemNameById(ctx,f.itemId):'']),
        summary:[['عدد مستندات الاستلام',Object.keys(docs).length,'num'],['عدد البنود',rows.length,'num'],['إجمالي قيمة المشتريات',grand,'money'],['المسدد',grandPaid,'money'],['المتبقي للموردين',grandLeft,'money']],
        tables:[{title:'ملخص حسب المورد',columns:[['المورد','text'],['عدد المستندات','num'],['القيمة','money'],['المسدد','money'],['المتبقي','money']],rows:summaryRows,totals:['الإجمالي','',grand,grandPaid,grandLeft]},
          {title:'تفاصيل الاستلامات',columns:[['التاريخ','date'],['رقم المستند','text'],['المورد','text'],['المخزن','text'],['الصنف','text'],['الكمية','num'],['تكلفة الوحدة','money'],['الإجمالي','money'],['المسدد','money'],['المتبقي','money']],rows:rows,totals:['الإجمالي','','','','','','',grand,grandPaid,grandLeft]}],
        notes:['المستندات المرحّلة فقط، والقيمة = الكمية × تكلفة الوحدة.',known?'المسدد يشمل عمليات السداد غير الملغاة حتى اليوم، حتى لو تمت بعد نهاية الفترة.':'تعذر قراءة السداد (قد لا تملك صلاحية حسابات الموردين) فالمسدد يظهر صفرًا وليس حقيقيًا.'],store:f.storeId||null};
    });
  }

  function runStock(ctx,deps,f,progress){
    var stores=f.storeId?arr(ctx.stores).filter(function(s){return String(s.id)===String(f.storeId);}):arr(ctx.stores),allowed=categoryIds(ctx,f.categoryId),asOf=f.asOf||'';
    function balances(storeId){var all=[];function page(before){return deps.invoke('list_balances',{p_store_id:storeId,p_before_item_id:before,p_limit:100}).then(function(rows){rows=arr(rows);all=all.concat(rows);return rows.length===100?page(val(rows[rows.length-1],['item_id','itemId'],null)):all;});}return page(null);}
    function atDate(storeId){return fetchHistory(deps,storeId,null,asOf,function(n){progress('جارٍ حساب الأرصدة بتاريخ '+dateText(asOf)+': '+fmt(n)+' حركة');}).then(function(movements){var per={};movements.forEach(function(m){var id=String(m.item_id),e=per[id]||(per[id]={quantity_on_hand:0,inventory_value:0,item_id:m.item_id}),sign=m.direction==='in'?1:-1;e.quantity_on_hand+=sign*num(m.quantity);e.inventory_value+=sign*num(m.inventory_value);});return Object.keys(per).map(function(id){var e=per[id];e.quantity_on_hand=round(e.quantity_on_hand);e.inventory_value=round(e.inventory_value);e.weighted_average_unit_cost=e.quantity_on_hand>0?round(e.inventory_value/e.quantity_on_hand):0;return e;});});}
    return mapLimit(stores,2,function(store){return (asOf?atDate(store.id):balances(store.id)).then(function(rows){return {store:store,rows:rows};});},function(done,total){progress('جارٍ قراءة أرصدة المخازن: '+fmt(done)+' من '+fmt(total));}).then(function(results){
      var rows=[],totalValue=0,low=0;
      results.forEach(function(r){r.rows.forEach(function(row){
        var item=itemOf(ctx,val(row,['item_id','itemId'],'')),qty=num(val(row,['quantity_on_hand','quantityOnHand'],0)),value=num(val(row,['inventory_value','inventoryValue'],0)),min=num(val(item,['minimum_stock','minimumStock'],0));
        if(allowed&&!allowed[String(val(item,['category_id','categoryId'],''))])return;
        if(f.positive&&qty<=0)return;
        if(asOf&&!qty&&!value)return;
        var flag=min>0&&qty<=min?'تحت الحد الأدنى':'';if(flag)low++;
        totalValue+=value;
        rows.push([r.store.name,item.name||'صنف غير متاح',categoryPath(ctx,val(item,['category_id','categoryId'],'')),unitName(ctx,item),qty,num(val(row,['weighted_average_unit_cost','weightedAverageUnitCost'],0)),value,flag]);
      });});
      rows.sort(function(a,b){return String(a[0]).localeCompare(String(b[0]),'ar')||String(a[1]).localeCompare(String(b[1]),'ar');});
      return {title:'أرصدة المخزون وقيمتها',subtitle:f.storeId?storeName(ctx,f.storeId):'كل المخازن',filters:[asOf?'الأرصدة حتى نهاية يوم '+dateText(asOf):'الأرصدة حتى لحظة إعداد التقرير ('+timeText(new Date())+')'].concat(f.categoryId?['التصنيف: '+categoryPath(ctx,f.categoryId)]:[]),
        summary:[['عدد الأصناف',rows.length,'num'],['إجمالي قيمة المخزون',round(totalValue),'money'],['أصناف تحت الحد الأدنى',low,'num']],
        tables:[{title:'الأرصدة',columns:[['المخزن','text'],['الصنف','text'],['التصنيف','text'],['الوحدة','text'],['الكمية','num'],['متوسط التكلفة','money'],['القيمة','money'],['تنبيه','text']],rows:rows,totals:['الإجمالي','','','','','',round(totalValue),'']}],
        notes:asOf?['الرصيد بتاريخ سابق محسوب من حركات المخزون حتى نهاية اليوم المحدد.']:[],store:f.storeId||null};
    });
  }

  var DOC_KINDS=[['all','كل الأنواع'],['transfer','تحويلات بين المخازن'],['adjustment','تسويات وجرد'],['damage_loss','تلف وفقد'],['opening_balance','أرصدة افتتاحية'],['correction','تصحيحات']];
  var DOC_KIND_LABELS={transfer:'تحويل',adjustment:'تسوية',damage_loss:'تلف / فقد',opening_balance:'رصيد افتتاحي',correction:'تصحيح'};
  function runIssues(ctx,deps,f,progress){
    var allowed=categoryIds(ctx,f.categoryId);
    return fetchDocuments(deps,'issue',f.storeId||null,'posted',null).then(function(headers){
      var inPeriod=headers.filter(function(d){return inRange(d.document_date,f);});
      return mapLimit(inPeriod,CONCURRENCY,function(h){return deps.invoke('get_document',{p_document_id:h.id});},function(done,total){progress('جارٍ قراءة مستندات الصرف: '+fmt(done)+' من '+fmt(total));});
    }).then(function(details){
      var rows=[],byItem={},byType={},docs={},total=0,paid=0;
      details.forEach(function(d){
        var header=d.header||{},beneficiaryId=String(val(header,['beneficiary_party_id'],''));
        if(f.partyId&&beneficiaryId!==String(f.partyId))return;
        arr(d.lines).forEach(function(line){
          var item=itemOf(ctx,line.item_id);
          if(f.itemId&&String(line.item_id)!==String(f.itemId))return;
          if(allowed&&!allowed[String(val(item,['category_id','categoryId'],''))])return;
          if(f.issueType&&line.issue_type!==f.issueType)return;
          var unit=find(ctx.master.units,val(line,['selected_unit_id'],''))||find(ctx.master.units,val(item,['base_unit_id'],''))||{},qty=num(val(line,['entered_quantity','quantity'],0)),lineTotal=num(line.line_total),linePaid=num(line.paid_amount),gift=line.issue_type==='gift'?(line.gift_recipient_name||((find(ctx.parties,line.gift_recipient_party_id)||{}).name)||'غير محدد'):'';
          rows.push([header.document_date,header.document_number,val(header,['beneficiary_name_snapshot'],'—'),storeName(ctx,header.source_store_id),item.name||'صنف غير متاح',qty,unit.symbol||unit.name||'',num(val(line,['selected_unit_price','unit_price'],0)),ISSUE_TYPES[line.issue_type]||line.issue_type||'',lineTotal,linePaid,gift]);
          var key=String(line.item_id),entry=byItem[key]||(byItem[key]={name:item.name||'صنف غير متاح',unit:unitName(ctx,item),qty:0,total:0,paid:0});entry.qty+=num(line.quantity);entry.total+=lineTotal;entry.paid+=linePaid;
          var t=ISSUE_TYPES[line.issue_type]||line.issue_type||'',te=byType[t]||(byType[t]={lines:0,qty:0,total:0});te.lines++;te.qty+=num(line.quantity);te.total+=lineTotal;
          docs[header.document_number]=true;total+=lineTotal;paid+=linePaid;
        });
      });
      rows.sort(function(a,b){return String(a[0]).localeCompare(String(b[0]))||String(a[1]).localeCompare(String(b[1]));});
      var itemRows=Object.keys(byItem).map(function(k){var e=byItem[k];return [e.name,e.unit,round(e.qty),round(e.total),round(e.paid),round(e.total-e.paid)];}).sort(function(a,b){return num(b[3])-num(a[3]);});
      var typeRows=Object.keys(byType).map(function(t){return [t,byType[t].lines,round(byType[t].qty),round(byType[t].total)];});
      return {title:'تقرير الصرف بالأصناف',subtitle:[f.storeId?storeName(ctx,f.storeId):'كل المخازن',f.partyId?(find(ctx.parties,f.partyId)||{}).name:'كل المستفيدين'].join(' — '),filters:filtersLine(ctx,f,[f.itemId?'الصنف: '+itemNameById(ctx,f.itemId):'',f.categoryId?'التصنيف: '+categoryPath(ctx,f.categoryId):'',f.issueType?'النوع: '+(ISSUE_TYPES[f.issueType]||f.issueType):'']),
        summary:[['عدد مستندات الصرف',Object.keys(docs).length,'num'],['عدد البنود',rows.length,'num'],['إجمالي القيمة',round(total),'money'],['مدفوع عند الصرف',round(paid),'money'],['غير مدفوع عند الصرف',round(total-paid),'money']],
        tables:[{title:'ملخص حسب الصنف (بالوحدة الأساسية)',columns:[['الصنف','text'],['الوحدة','text'],['الكمية','num'],['القيمة','money'],['مدفوع عند الصرف','money'],['غير مدفوع','money']],rows:itemRows,totals:['الإجمالي','','',round(total),round(paid),round(total-paid)]},
          {title:'ملخص حسب نوع الصرف',columns:[['نوع الصرف','text'],['عدد البنود','num'],['الكمية','num'],['القيمة','money']],rows:typeRows,totals:null},
          {title:'تفاصيل الصرف',columns:[['التاريخ','date'],['رقم المستند','text'],['المستفيد','text'],['المخزن','text'],['الصنف','text'],['الكمية','num'],['الوحدة','text'],['السعر','money'],['نوع الصرف','text'],['الإجمالي','money'],['مدفوع عند الصرف','money'],['متلقي الهدية','text']],rows:rows,totals:['الإجمالي','','','','','','','','',round(total),round(paid),'']}],
        notes:['المستندات المرحّلة فقط. «غير مدفوع عند الصرف» لا يشمل السداد اللاحق؛ للمتبقي الفعلي استخدم كشف المستفيد أو ملخص الصرف والتحصيل.'],store:f.storeId||null};
    });
  }
  function runOperations(ctx,deps,f,progress){
    var kind=f.docKind&&f.docKind!=='all'?f.docKind:null,wanted=kind?[kind]:['transfer','adjustment','damage_loss','opening_balance','correction'];
    return Promise.all(wanted.map(function(k){return fetchDocuments(deps,k,f.storeId||null,'posted',null);})).then(function(lists){
      var inPeriod=[].concat.apply([],lists).filter(function(d){return inRange(d.document_date,f);});
      return mapLimit(inPeriod,CONCURRENCY,function(h){return deps.invoke('get_document',{p_document_id:h.id}).then(function(d){
        var header=d.header||{},storeId=header.store_id||header.source_store_id;
        return deps.invoke('list_history',{p_store_id:storeId,p_document_id:h.id,p_item_id:null,p_document_kind:null,p_from:null,p_to:null,p_before_sequence:null,p_limit:100}).then(function(history){return arr(history&&history.movements);},function(){return null;}).then(function(moves){return {kind:h.document_kind,detail:d,moves:moves};});
      });},function(done,total){progress('جارٍ قراءة المستندات: '+fmt(done)+' من '+fmt(total));});
    }).then(function(details){
      var rows=[],docs={},add=0,sub=0,moved=0,addValue=0,subValue=0,missingCost=false;
      details.forEach(function(entry){
        var header=entry.detail.header||{};
        arr(entry.detail.lines).forEach(function(line){
          if(f.itemId&&String(line.item_id)!==String(f.itemId))return;
          var item=itemOf(ctx,line.item_id),qty=num(line.quantity),place,action,lineMoves=entry.moves&&entry.moves.filter(function(m){return String(m.document_line_id)===String(line.id)&&(entry.kind!=='transfer'||m.direction==='out');}),lineValue='',unitCost='';
          if(lineMoves&&lineMoves.length){lineValue=round(lineMoves.reduce(function(t,m){return t+num(m.inventory_value);},0));unitCost=qty?round(num(lineValue)/qty):'';}else missingCost=true;
          if(entry.kind==='transfer'){place=storeName(ctx,header.source_store_id)+' إلى '+storeName(ctx,header.destination_store_id);action='تحويل';moved+=qty;}
          else{place=storeName(ctx,header.store_id);action=line.direction==='in'?'إضافة':'خصم';if(line.direction==='in'){add+=qty;addValue+=num(lineValue);}else{sub+=qty;subValue+=num(lineValue);}}
          rows.push([header.document_date,header.document_number,DOC_KIND_LABELS[entry.kind]||entry.kind,place,item.name||'صنف غير متاح',action,qty,unitName(ctx,item),unitCost,lineValue,header.reason||header.notes||'']);
          docs[header.document_number]=true;
        });
      });
      rows.sort(function(a,b){return String(a[0]).localeCompare(String(b[0]))||String(a[1]).localeCompare(String(b[1]));});
      return {title:'التحويلات والتسويات والتلف',subtitle:(DOC_KINDS.find(function(k){return k[0]===(f.docKind||'all');})||DOC_KINDS[0])[1]+' — '+(f.storeId?storeName(ctx,f.storeId):'كل المخازن'),filters:filtersLine(ctx,f,[f.itemId?'الصنف: '+itemNameById(ctx,f.itemId):'']),
        summary:[['عدد المستندات',Object.keys(docs).length,'num'],['عدد البنود',rows.length,'num'],['كمية مضافة',round(add),'num'],['كمية مخصومة',round(sub),'num'],['كمية محوّلة',round(moved),'num'],['قيمة المضاف',round(addValue),'money'],['قيمة المخصوم',round(subValue),'money']],
        tables:[{title:'التفاصيل',columns:[['التاريخ','date'],['رقم المستند','text'],['النوع','text'],['المخزن','text'],['الصنف','text'],['الحركة','text'],['الكمية','num'],['الوحدة','text'],['تكلفة الوحدة','money'],['القيمة','money'],['السبب / ملاحظات','text']],rows:rows,totals:null}],
        notes:['المستندات المرحّلة فقط. الكميات بالوحدة الأساسية للصنف. القيمة بتكلفة المخزون وقت الحركة.'+(missingCost?' تعذر قراءة التكلفة لبعض البنود فتُركت فارغة.':'')],store:f.storeId||null};
    });
  }

  var RUNNERS={issues:runIssues,operations:runOperations,beneficiary:runBeneficiary,sales:runSales,itemMovement:runItemMovement,storeMovement:runStoreMovement,supplier:runSupplier,stock:runStock};

  /* ---------- rendering ---------- */
  function cellText(type,v){if(v===''||v===null||v===undefined)return '';if(type==='date')return dateText(v);if(type==='num'||type==='money')return fmt(v);return String(v);}
  function tableHtml(table,rows,withTotals,cls){
    var head='<tr>'+table.columns.map(function(c){return '<th>'+esc(c[0])+'</th>';}).join('')+'</tr>';
    var body=rows.map(function(r){return '<tr>'+table.columns.map(function(c,i){return '<td'+(c[1]==='num'||c[1]==='money'?' class="n"':'')+'>'+esc(cellText(c[1],r[i]))+'</td>';}).join('')+'</tr>';}).join('');
    var foot=withTotals&&table.totals?'<tr class="t">'+table.columns.map(function(c,i){return '<td'+(c[1]==='num'||c[1]==='money'?' class="n"':'')+'>'+esc(cellText(c[1],table.totals[i]))+'</td>';}).join('')+'</tr>':'';
    return '<table'+(cls?' class="'+cls+'"':'')+'><thead>'+head+'</thead><tbody>'+body+foot+'</tbody></table>';
  }
  function summaryHtml(model){return '<div class="warehouse-report-summary">'+model.summary.map(function(s){return '<article><span>'+esc(s[0])+'</span><strong>'+esc(cellText(s[2],s[1]))+'</strong></article>';}).join('')+'</div>';}
  function modelHtml(model){
    return '<header class="warehouse-report-head"><h3>'+esc(model.title)+'</h3><p>'+esc(model.subtitle||'')+'</p><small>'+esc(model.filters.join(' · '))+'</small></header>'+summaryHtml(model)+
      model.tables.map(function(t){return '<section class="warehouse-report-table"><h4>'+esc(t.title)+' <small>('+fmt(t.rows.length)+')</small></h4>'+(t.rows.length?'<div class="warehouse-report-scroll">'+tableHtml(t,t.rows,true)+'</div>':'<p class="warehouse-report-empty">لا توجد بيانات في هذه الفترة.</p>')+'</section>';}).join('')+
      (model.notes.length?'<ul class="warehouse-report-notes">'+model.notes.map(function(n){return '<li>'+esc(n)+'</li>';}).join('')+'</ul>':'');
  }

  var PDF_CSS='*{box-sizing:border-box}body{margin:0;width:1100px;padding:0;background:#fff;color:#13233b;font:13px/1.55 Tahoma,Arial,sans-serif;direction:rtl}.sec{padding:6px 0;background:#fff}.top{display:flex;justify-content:space-between;border-bottom:3px solid #1765ae;padding-bottom:10px;margin-bottom:10px}.top b{font-size:22px}.top small{color:#5b6b80;display:block;margin-top:3px}.sum{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}.sum div{border:1px solid #cbdbea;border-radius:8px;padding:8px 10px;background:#f3f8fd}.sum span{display:block;color:#5b6b80;font-size:11px}.sum b{font-size:16px}h2{margin:10px 0 6px;font-size:16px;color:#1765ae}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#1765ae;color:#fff;padding:6px 7px;text-align:right}td{border-bottom:1px solid #d9e4ef;padding:5px 7px;vertical-align:top}td.n{text-align:left;white-space:nowrap}tr.t td{font-weight:700;background:#eaf4ff}ul{margin:6px 0;padding-inline-start:18px;color:#5b6b80;font-size:11px}.foot{color:#5b6b80;font-size:10px;text-align:center;margin-top:6px}';
  function pdfSections(model,generatedAt){
    var sections=['<div class="sec"><div class="top"><div><b>'+esc(model.title)+'</b><small>'+esc(model.subtitle||'')+'</small><small>'+esc(model.filters.join(' · '))+'</small></div><div><small>منظومة الإدارة المتكاملة — المخازن</small><small>أُعد في: '+esc(generatedAt)+'</small></div></div><div class="sum">'+model.summary.map(function(s){return '<div><span>'+esc(s[0])+'</span><b>'+esc(cellText(s[2],s[1]))+'</b></div>';}).join('')+'</div></div>'];
    model.tables.forEach(function(t){
      if(!t.rows.length){sections.push('<div class="sec"><h2>'+esc(t.title)+'</h2><p>لا توجد بيانات في هذه الفترة.</p></div>');return;}
      for(var i=0;i<t.rows.length;i+=22){
        var chunk=t.rows.slice(i,i+22),last=i+22>=t.rows.length;
        sections.push('<div class="sec">'+(i===0?'<h2>'+esc(t.title)+'</h2>':'')+tableHtml(t,chunk,last)+'</div>');
      }
    });
    if(model.notes.length)sections.push('<div class="sec"><ul>'+model.notes.map(function(n){return '<li>'+esc(n)+'</li>';}).join('')+'</ul></div>');
    return sections;
  }
  function buildPdf(model){
    if(typeof global.html2canvas!=='function'||typeof global.buildV3ReportsPdfPageCanvases!=='function'||typeof global.buildSimplePdfFromJpegPages!=='function')return Promise.reject(new Error('PDF_UNAVAILABLE'));
    var doc=global.document,frame=doc.createElement('iframe');
    frame.setAttribute('aria-hidden','true');frame.style.cssText='position:fixed;left:-10000px;top:0;width:1100px;height:900px;border:0;z-index:-1;';
    frame.srcdoc='<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>'+PDF_CSS+'</style></head><body>'+pdfSections(model,timeText(new Date())).join('')+'</body></html>';
    var pause=function(){return new Promise(function(resolve){global.setTimeout(resolve,30);});},release=function(c){c.width=0;c.height=0;};
    var loaded=new Promise(function(resolve){frame.onload=resolve;});doc.body.appendChild(frame);
    return loaded.then(function(){var d=frame.contentDocument;return (d.fonts&&d.fonts.ready?d.fonts.ready:Promise.resolve()).then(function(){return d;});}).then(function(d){
      return Array.prototype.slice.call(d.querySelectorAll('.sec')).reduce(function(chain,section){return chain.then(function(list){return pause().then(function(){return global.html2canvas(section,{scale:1.5,backgroundColor:'#ffffff',logging:false,windowWidth:1100});}).then(function(canvas){list.push(canvas);return list;});});},Promise.resolve([]));
    }).then(function(canvases){
      var pages=global.buildV3ReportsPdfPageCanvases(canvases);canvases.forEach(release);var images=[];
      return pages.reduce(function(chain,page){return chain.then(pause).then(function(){images.push({width:page.width,height:page.height,bytes:global.canvasToJpegBytes(page,0.9)});release(page);});},Promise.resolve()).then(function(){return new Blob([global.buildSimplePdfFromJpegPages(images)],{type:'application/pdf'});});
    }).then(function(blob){frame.remove();return blob;},function(error){frame.remove();throw error;});
  }
  function sheetName(name,used){var base=String(name).replace(/[\\\/\?\*\[\]:]/g,' ').slice(0,28)||'ورقة',n=base,i=2;while(used[n]){n=base.slice(0,26)+' '+i;i++;}used[n]=true;return n;}
  function buildWorkbook(model){
    var X=global.XLSX,wb=X.utils.book_new(),used={};
    var info=[[model.title],[model.subtitle||''],[model.filters.join(' · ')],[]].concat(model.summary.map(function(s){return [s[0],s[1]];})).concat([[]]).concat(model.notes.map(function(n){return [n];}));
    var infoSheet=X.utils.aoa_to_sheet(info);model.summary.forEach(function(entry,i){var cell=infoSheet[X.utils.encode_cell({r:4+i,c:1})];if(cell&&entry[2]==='money')cell.z='#,##0.00';});infoSheet['!cols']=[{wch:34},{wch:22}];X.utils.book_append_sheet(wb,infoSheet,sheetName('ملخص',used));
    model.tables.forEach(function(t){
      var data=[t.columns.map(function(c){return c[0];})].concat(t.rows.map(function(r){return r.map(function(v,i){var type=t.columns[i][1];return (type==='num'||type==='money')&&v!==''?num(v):(type==='date'?String(v).slice(0,10):v);});}));
      if(t.totals)data.push(t.totals);
      var ws=X.utils.aoa_to_sheet(data);data.forEach(function(row,r){t.columns.forEach(function(c,i){var cell=ws[X.utils.encode_cell({r:r,c:i})];if(cell&&cell.t==='n'&&c[1]==='money')cell.z='#,##0.00';});});ws['!cols']=t.columns.map(function(c){return {wch:c[1]==='text'?24:14};});
      X.utils.book_append_sheet(wb,ws,sheetName(t.title,used));
    });
    wb.Workbook={Views:[{RTL:true}]};
    return wb;
  }
  function fileBase(model){return ((/^تقرير/.test(model.title)?'':'تقرير ')+model.title+' '+today()).replace(/[^\p{L}\p{N} ._-]/gu,'').trim().replace(/\s+/g,'-');}

  /* ---------- screen ---------- */
  function options(list,selected,placeholder){return '<option value="">'+esc(placeholder)+'</option>'+list.map(function(x){return '<option value="'+esc(x.id)+'"'+(String(x.id)===String(selected)?' selected':'')+'>'+esc(x.name)+'</option>';}).join('');}
  function yearOptions(selected){var y=new Date().getFullYear(),out='<option value="">كل السنوات</option>';for(var i=0;i<6;i++)out+='<option value="'+(y-i)+'"'+(String(y-i)===String(selected)?' selected':'')+'>'+(y-i)+'</option>';return out;}
  function fieldsHtml(deps,ctx,report){
    var f=ui.filters,out='';
    report.fields.forEach(function(name){
      if(name==='beneficiary'||name==='beneficiaryOptional')out+=deps.field('المستفيد','<select name="partyId"'+(name==='beneficiary'?' required':'')+'>'+options(ctx.beneficiaries,f.partyId,name==='beneficiary'?'اختر المستفيد':'كل المستفيدين')+'</select>',name==='beneficiary');
      if(name==='supplierOptional')out+=deps.field('المورد','<select name="partyId">'+options(ctx.suppliers,f.partyId,'كل الموردين')+'</select>');
      if(name==='store')out+=deps.field('المخزن','<select name="storeId" required>'+options(ctx.stores,f.storeId||ctx.currentStore,'اختر المخزن')+'</select>',true);
      if(name==='storeOptional')out+=deps.field('المخزن','<select name="storeId">'+options(ctx.stores,f.storeId,'كل المخازن')+'</select>');
      if(name==='itemRequired')out+=deps.field('الصنف','<select name="itemId" required>'+options(ctx.items,f.itemId,'اختر الصنف')+'</select>',true);
      if(name==='item')out+=deps.field('الصنف','<select name="itemId">'+options(ctx.items,f.itemId,'كل الأصناف')+'</select>');
      if(name==='category')out+=deps.field('التصنيف','<select name="categoryId">'+options(ctx.categories,f.categoryId,'كل التصنيفات')+'</select>');
      if(name==='period')out+=deps.field('السنة','<select name="year">'+yearOptions(f.year)+'</select>')+deps.field('من تاريخ','<input type="date" name="from" value="'+esc(f.from||'')+'">')+deps.field('إلى تاريخ','<input type="date" name="to" value="'+esc(f.to||'')+'">');
      if(name==='issueType')out+=deps.field('نوع الصرف','<select name="issueType"><option value="">كل الأنواع</option>'+Object.keys(ISSUE_TYPES).map(function(k){return '<option value="'+k+'"'+(f.issueType===k?' selected':'')+'>'+ISSUE_TYPES[k]+'</option>';}).join('')+'</select>');
      if(name==='docKind')out+=deps.field('نوع المستند','<select name="docKind">'+DOC_KINDS.map(function(k){return '<option value="'+k[0]+'"'+((f.docKind||'all')===k[0]?' selected':'')+'>'+k[1]+'</option>';}).join('')+'</select>');
      if(name==='asOf')out+=deps.field('الرصيد حتى تاريخ','<input type="date" name="asOf" value="'+esc(f.asOf||'')+'" max="'+today()+'">',false,'اتركه فارغًا لعرض الرصيد الحالي');
      if(name==='positive')out+='<label class="warehouse-check"><input type="checkbox" name="positive"'+(f.positive?' checked':'')+'> إخفاء الأصناف التي رصيدها صفر</label>';
    });
    return out;
  }
  function collect(form){var f={};f.partyId=form.elements.partyId?form.elements.partyId.value:'';f.storeId=form.elements.storeId?form.elements.storeId.value:'';f.itemId=form.elements.itemId?form.elements.itemId.value:'';f.categoryId=form.elements.categoryId?form.elements.categoryId.value:'';f.year=form.elements.year?form.elements.year.value:'';f.from=form.elements.from?form.elements.from.value:'';f.to=form.elements.to?form.elements.to.value:'';f.asOf=form.elements.asOf?form.elements.asOf.value:'';f.issueType=form.elements.issueType?form.elements.issueType.value:'';f.docKind=form.elements.docKind?form.elements.docKind.value:'';f.positive=!!(form.elements.positive&&form.elements.positive.checked);return f;}

  function authorizeExport(deps,ctx,model){
    var store=model.store||ctx.currentStore||(ctx.stores[0]&&ctx.stores[0].id)||'';
    if(!store)return Promise.reject(Object.assign(new Error('STORE_REQUIRED'),{code:'WAREHOUSE_CURRENT_STORE_REQUIRED'}));
    return deps.invoke('authorize_report_export',{p_store_id:store});
  }
  function errorText(deps,error){
    var code=String(error&&error.code||error&&error.message||'');
    if(code==='REPORT_TOO_LARGE')return 'حجم البيانات كبير جدًا لهذا التقرير. ضيّق الفترة أو اختر مخزنًا أو صنفًا محددًا.';
    if(code==='PDF_UNAVAILABLE')return 'تعذر تجهيز ملف PDF على هذا الجهاز.';
    return deps.warehouseError(error);
  }

  function render(deps){
    return Promise.all([deps.invoke('discover_stores',{p_include_inactive:false}),deps.invoke('list_item_master',{}),deps.invoke('discover_parties',{p_role:null,p_include_inactive:true}).catch(function(){return [];})]).then(function(results){
      deps.state.stores=arr(results[0]);deps.state.master=results[1]||deps.state.master;
      var master=deps.state.master||{},activeFilter=function(x){return x.status!=='inactive';};
      var currentStore='';try{var cs=global.WarehouseCurrentStoreContext&&global.WarehouseCurrentStoreContext.validateCurrentWarehouseStore(deps.state.stores);currentStore=cs&&cs.id||'';}catch(e){currentStore='';}
      var parties=arr(results[2]);
      var ctx={stores:deps.state.stores.filter(activeFilter),master:master,items:arr(master.items).filter(activeFilter),categories:arr(master.categories).filter(activeFilter).map(function(c){return {id:c.id,name:categoryPath({master:master},c.id)||c.name};}),parties:parties,beneficiaries:parties.filter(function(p){return arr(p.roles).indexOf('beneficiary')>=0;}),suppliers:parties.filter(function(p){return arr(p.roles).indexOf('supplier')>=0;}),currentStore:currentStore};
      ctx.items=ctx.items.map(function(i){return Object.assign({},i,{name:i.name+(i.sku?' · '+i.sku:'')});});
      var report=REPORTS.find(function(r){return r.id===ui.id;})||REPORTS[0];
      var picker=REPORTS.map(function(r){return '<button type="button" data-wh-report-pick="'+r.id+'" class="'+(r.id===report.id?'active':'')+'" aria-pressed="'+(r.id===report.id)+'"><strong>'+esc(r.title)+'</strong><small>'+esc(r.text)+'</small></button>';}).join('');
      deps.render('reports',deps.heading('مركز التقارير','اختر التقرير وحدّد الفلاتر، ثم اعرضه أو صدّره بصيغة PDF أو إكسل.')+'<section class="warehouse-report-picker">'+picker+'</section><section class="warehouse-panel"><form data-wh-report-form>'+deps.sectionHeading(report.title,report.text)+'<div class="warehouse-form-grid">'+fieldsHtml(deps,ctx,report)+'</div><div class="warehouse-form-actions"><button type="submit">عرض التقرير</button></div></form></section><section class="warehouse-panel" data-wh-report-output hidden></section>');
      bind(deps,ctx,report);
      if(ui.model)show(deps,ctx,ui.model);
    });
  }
  function status(text,isError){var node=global.document.querySelector('[data-wh-report-output]');if(!node)return;node.hidden=false;node.innerHTML='<p class="warehouse-notice'+(isError?' error':'')+'" role="status">'+esc(text)+'</p>';}
  function bind(deps,ctx,report){
    var doc=global.document;
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-report-pick]'),function(button){button.onclick=function(){if(ui.busy)return;ui.id=button.dataset.whReportPick;ui.model=null;ui.filters={};render(deps).catch(function(e){deps.feedback(errorText(deps,e),false);});};});
    var form=doc.querySelector('[data-wh-report-form]');if(!form)return;
    if(form.elements.year)form.elements.year.onchange=function(){var y=form.elements.year.value;form.elements.from.value=y?y+'-01-01':'';form.elements.to.value=y?y+'-12-31':'';};
    ['from','to'].forEach(function(n){if(form.elements[n])form.elements[n].onchange=function(){if(form.elements.year)form.elements.year.value='';};});
    if(deps.enhanceSelectSearch)['partyId','itemId'].forEach(function(n){if(form.elements[n])deps.enhanceSelectSearch(form.elements[n]);});
    form.onsubmit=function(event){
      event.preventDefault();if(ui.busy||!form.reportValidity())return;
      var f=collect(form);
      if(f.from&&f.to&&f.from>f.to){deps.feedback('تاريخ البداية بعد تاريخ النهاية.',false);return;}
      ui.filters=f;ui.busy=true;ui.model=null;status('جارٍ إعداد التقرير...',false);
      var submit=form.querySelector('button[type=submit]');if(submit)submit.disabled=true;
      RUNNERS[report.id](ctx,deps,f,function(text){status(text,false);}).then(function(model){ui.model=model;show(deps,ctx,model);},function(error){status(errorText(deps,error),true);}).then(function(){ui.busy=false;if(submit)submit.disabled=false;});
    };
  }
  function show(deps,ctx,model){
    var node=global.document.querySelector('[data-wh-report-output]');if(!node)return;node.hidden=false;
    node.innerHTML='<div class="warehouse-form-actions warehouse-report-export"><button type="button" data-wh-report-pdf>تصدير PDF</button><button type="button" class="warehouse-secondary" data-wh-report-share hidden>مشاركة PDF</button><button type="button" class="warehouse-secondary" data-wh-report-xlsx>تصدير إكسل</button></div><p class="warehouse-notice" data-wh-report-status hidden></p>'+modelHtml(model);
    var note=node.querySelector('[data-wh-report-status]');
    function say(text,isError){note.hidden=false;note.className='warehouse-notice'+(isError?' error':' success');note.textContent=text;}
    function guarded(work){return function(){if(ui.busy)return;ui.busy=true;say('جارٍ تجهيز الملف...',false);authorizeExport(deps,ctx,model).then(work).then(function(){ui.busy=false;},function(error){ui.busy=false;say(errorText(deps,error),true);});};}
    var pdfPromise=null;
    function pdf(){if(!pdfPromise)pdfPromise=buildPdf(model).catch(function(e){pdfPromise=null;throw e;});return pdfPromise;}
    node.querySelector('[data-wh-report-pdf]').onclick=guarded(function(){return pdf().then(function(blob){global.downloadV3ReportsPdfBlob(blob,fileBase(model)+'.pdf');say('تم إنشاء ملف PDF.',false);});});
    var share=node.querySelector('[data-wh-report-share]');
    if(global.navigator.share&&global.navigator.canShare&&typeof global.File==='function'&&global.navigator.canShare({files:[new global.File(['%PDF'],'t.pdf',{type:'application/pdf'})]}))share.hidden=false;
    share.onclick=guarded(function(){return pdf().then(function(blob){return global.navigator.share({files:[new global.File([blob],fileBase(model)+'.pdf',{type:'application/pdf'})],title:model.title});}).then(function(){say('تمت المشاركة.',false);},function(e){if(e&&e.name==='AbortError'){note.hidden=true;return;}throw e;});});
    node.querySelector('[data-wh-report-xlsx]').onclick=guarded(function(){
      var load=typeof global.XLSX!=='undefined'&&global.XLSX.utils?Promise.resolve():(typeof global.loadXlsxLibrary==='function'?global.loadXlsxLibrary():Promise.reject(new Error('XLSX_UNAVAILABLE')));
      return load.then(function(){global.XLSX.writeFile(buildWorkbook(model),fileBase(model)+'.xlsx',{compression:true});say('تم إنشاء ملف إكسل.',false);},function(){say('تعذر تحميل مكتبة إكسل. تحقق من الاتصال وأعد المحاولة.',true);});
    });
    if(node.scrollIntoView)node.scrollIntoView({block:'start',behavior:'smooth'});
  }

  global.WarehouseReports=Object.freeze({render:render,build:{pdf:buildPdf,workbook:buildWorkbook,html:modelHtml},run:RUNNERS,list:REPORTS});
})(window);
