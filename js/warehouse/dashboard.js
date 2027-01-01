(function(global){
  'use strict';
  var F=global.WarehouseFormat,arr=F.arr,money=F.money,quantity=F.quantity;
  /* Owner dashboard: everything the owner needs on one screen, built from the same operations the other screens use. */
  var KINDS={receipt:'استلام',issue:'صرف',transfer:'تحويل',adjustment:'تسوية',damage_loss:'تلف وفقد',opening_balance:'رصيد افتتاحي',correction:'تصحيح'};
  var STATUSES={draft:'مسودة',posted:'تم الترحيل',reversed:'معكوس',cancelled:'ملغى',pending_approval:'بانتظار الاعتماد',approved:'معتمد',rejected:'مرفوض'};
  var PAGE=100,MAX_PAGES=30;

  function num(value){return Number(value||0);}
  function label(map,code){return map[code]||String(code||'—');}

  /* Every balance row of one store, following the item cursor until the last page. */
  function storeBalances(deps,store){
    var rows=[];
    function next(before,pages){
      return deps.invoke('list_balances',{p_store_id:store.id,p_before_item_id:before,p_limit:PAGE}).then(function(page){
        page=arr(page);rows=rows.concat(page);
        if(page.length<PAGE)return rows;
        if(pages>=MAX_PAGES)return null;
        return next(page[page.length-1].item_id,pages+1);
      });
    }
    return next(null,1).catch(function(){return null;});
  }

  function stock(deps,stores,items){
    return Promise.all(stores.map(function(store){return storeBalances(deps,store);})).then(function(pages){
      if(!pages.length||pages.some(function(rows){return rows===null;}))return null;
      var byItem={},perStore=[],total=0;
      pages.forEach(function(rows,index){
        var storeValue=0;
        rows.forEach(function(row){
          var id=String(row.item_id),value=num(row.inventory_value);
          byItem[id]=byItem[id]||{quantity:0,value:0};
          byItem[id].quantity+=num(row.quantity_on_hand);byItem[id].value+=value;storeValue+=value;
        });
        total+=storeValue;perStore.push({name:stores[index].name,value:storeValue});
      });
      var named=items.map(function(item){var sums=byItem[String(item.id)]||{quantity:0,value:0};return {name:item.name,sku:item.sku,unit:item.unitName,quantity:sums.quantity,value:sums.value,minimum:num(item.minimum_stock!=null?item.minimum_stock:item.minimumStock),active:item.status==='active'};});
      return {
        total:total,
        perStore:perStore.sort(function(a,b){return b.value-a.value;}),
        top:named.filter(function(item){return item.value>0;}).sort(function(a,b){return b.value-a.value;}).slice(0,5),
        low:named.filter(function(item){return item.active&&item.minimum>0&&item.quantity<item.minimum;}).sort(function(a,b){return (a.quantity-a.minimum)-(b.quantity-b.minimum);})
      };
    });
  }

  function accounts(deps,operation,amountKey){
    return deps.invoke(operation,{}).then(function(rows){
      rows=arr(rows).map(function(row){return {name:row.name,amount:num(row[amountKey])};}).filter(function(row){return row.amount>0;}).sort(function(a,b){return b.amount-a.amount;});
      return {total:rows.reduce(function(sum,row){return sum+row.amount;},0),top:rows.slice(0,5),count:rows.length};
    }).catch(function(){return null;});
  }

  function documents(deps){
    return Promise.all(Object.keys(KINDS).map(function(kind){
      return deps.invoke('list_documents',{p_document_kind:kind,p_store_id:null,p_status:null,p_before_created_at:null,p_before_id:null,p_limit:30}).catch(function(){return [];});
    })).then(function(lists){
      var all=[].concat.apply([],lists.map(arr)).sort(function(a,b){return String(b.created_at).localeCompare(String(a.created_at));});
      var month=F.today().slice(0,7),counts={};
      all.forEach(function(doc){if(doc.status==='posted'&&String(doc.document_date).slice(0,7)===month)counts[doc.document_kind]=(counts[doc.document_kind]||0)+1;});
      return {recent:all.slice(0,8),counts:counts,posted:Object.keys(counts).reduce(function(sum,kind){return sum+counts[kind];},0)};
    });
  }

  function stat(deps,tone,iconName,title,value){return '<article class="warehouse-stat '+tone+'"><i>'+deps.icon(iconName)+'</i><div><span>'+title+'</span><strong>'+value+'</strong></div></article>';}
  function panel(deps,title,text,body){return '<section class="warehouse-panel warehouse-dash-panel"><div class="warehouse-section-heading"><div><h3>'+title+'</h3>'+(text?'<p>'+text+'</p>':'')+'</div></div>'+body+'</section>';}
  function empty(text){return '<p class="warehouse-dash-empty">'+text+'</p>';}
  function unavailable(){return empty('تعذر تحميل هذه البيانات الآن.');}
  function bars(deps,rows,formatter){
    var max=rows.reduce(function(top,row){return Math.max(top,row.value);},0)||1;
    return '<ul class="warehouse-dash-bars">'+rows.map(function(row){return '<li><span>'+deps.esc(row.name)+'</span><b>'+formatter(row.value)+'</b><i style="--share:'+Math.max(2,Math.round(row.value/max*100))+'%"></i></li>';}).join('')+'</ul>';
  }
  function table(deps,heads,rows){return deps.table(heads,rows.join(''));}

  function view(deps,data){
    var s=data.stock,owed=data.beneficiaries,supplierDue=data.suppliers,docs=data.documents;
    var dash='—';
    var stats=[
      stat(deps,'success','receipt','قيمة المخزون',s?money(s.total):dash),
      stat(deps,'warning','boxes','أصناف تحت الحد الأدنى',s?quantity(s.low.length):dash),
      stat(deps,'danger','approval','مستحق على المستفيدين',owed?money(owed.total):dash),
      stat(deps,'danger','money','مستحق للموردين',supplierDue?money(supplierDue.total):dash),
      stat(deps,'info','approval','بانتظار الاعتماد',quantity(data.pending)),
      stat(deps,'info','transfer','عمليات هذا الشهر',quantity(docs.posted))
    ].join('');
    var month=Object.keys(docs.counts).map(function(kind){return label(KINDS,kind)+' '+quantity(docs.counts[kind]);}).join(' · ');

    var stores=panel(deps,'قيمة المخزون لكل مخزن','توزيع قيمة المخزون الحالية',s?(s.perStore.length?bars(deps,s.perStore,money):empty('لا توجد مخازن.')):unavailable());
    var low=panel(deps,'أصناف تحت الحد الأدنى','الأصناف اللي محتاجة توريد',s?(s.low.length?table(deps,['الصنف','المتاح','الحد الأدنى','العجز'],s.low.slice(0,8).map(function(item){return '<tr><td><b>'+deps.esc(item.name)+'</b></td><td>'+quantity(item.quantity)+'</td><td>'+quantity(item.minimum)+'</td><td><b>'+quantity(item.minimum-item.quantity)+'</b></td></tr>';}))+(s.low.length>8?'<p class="warehouse-dash-more">و '+quantity(s.low.length-8)+' أصناف أخرى — التفاصيل في شاشة الأرصدة.</p>':''):empty('كل الأصناف فوق الحد الأدنى، أو لم يُحدَّد حد أدنى لأي صنف بعد.')):unavailable());
    var top=panel(deps,'أعلى الأصناف قيمة','أكبر خمسة أصناف في المخزون',s?(s.top.length?bars(deps,s.top,money):empty('لا توجد أرصدة بعد.')):unavailable());
    var beneficiaries=panel(deps,'أكبر المستحقات على المستفيدين',owed?'عدد المستفيدين المدينين: '+quantity(owed.count):'',owed?(owed.top.length?bars(deps,owed.top.map(function(row){return {name:row.name,value:row.amount};}),money):empty('لا توجد مبالغ مستحقة على مستفيدين.')):unavailable());
    var suppliers=panel(deps,'مستحقات الموردين',supplierDue?'عدد الموردين الدائنين: '+quantity(supplierDue.count):'',supplierDue?(supplierDue.top.length?bars(deps,supplierDue.top.map(function(row){return {name:row.name,value:row.amount};}),money):empty('لا توجد مبالغ مستحقة للموردين.')):unavailable());
    var recent=panel(deps,'آخر العمليات',month?'هذا الشهر: '+month:'آخر المستندات على كل المخازن',docs.recent.length?table(deps,['المستند','النوع','التاريخ','الحالة'],docs.recent.map(function(doc){return '<tr><td><b>'+deps.esc(doc.document_number||'—')+'</b></td><td>'+deps.esc(label(KINDS,doc.document_kind))+'</td><td>'+deps.esc(F.day(doc.document_date))+'</td><td>'+deps.esc(label(STATUSES,doc.status))+'</td></tr>';})):empty('لا توجد عمليات بعد.'));

    return '<section class="warehouse-stats warehouse-dash-stats">'+stats+'</section>'+data.actions+'<div class="warehouse-dash-grid">'+stores+low+top+beneficiaries+suppliers+'</div>'+recent;
  }

  /* deps: {invoke,esc,icon,table,stores,items,pending,actions}; resolves to the dashboard body HTML. */
  function load(deps){
    var stores=arr(deps.stores).filter(function(store){return store.status!=='inactive';});
    return Promise.all([stock(deps,stores,arr(deps.items)),accounts(deps,'list_beneficiary_balances','balance'),accounts(deps,'list_supplier_balances','remaining'),documents(deps)]).then(function(result){
      return view(deps,{stock:result[0],beneficiaries:result[1],suppliers:result[2],documents:result[3],pending:deps.pending,actions:deps.actions});
    });
  }
  global.WarehouseDashboard=Object.freeze({load:load});
})(window);
