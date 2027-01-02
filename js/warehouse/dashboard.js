(function(global){
  'use strict';
  var F=global.WarehouseFormat,arr=F.arr,money=F.money,quantity=F.quantity;
  /* Owner dashboard: one screen with a store filter, six key numbers, alerts, recent operations and stock breakdowns. */
  var KINDS={receipt:'استلام',issue:'صرف',transfer:'تحويل',adjustment:'تسوية',damage_loss:'تلف وفقد',opening_balance:'رصيد افتتاحي',correction:'تصحيح'};
  var STATUSES={draft:'مسودة',posted:'تم الترحيل',reversed:'معكوس',cancelled:'ملغى',pending_approval:'بانتظار الاعتماد',approved:'معتمد',rejected:'مرفوض'};
  var STATUS_TONE={posted:'paid',draft:'partial',reversed:'unpaid',rejected:'unpaid',cancelled:'none'};
  var PAGE=100,MAX_PAGES=30,DETAILS=12,FEED=6;
  var model=null;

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

  function stock(deps,stores){
    return Promise.all(stores.map(function(store){return storeBalances(deps,store);})).then(function(pages){
      if(!pages.length||pages.some(function(rows){return rows===null;}))return null;
      var byStore={};
      pages.forEach(function(rows,index){
        var map={};
        rows.forEach(function(row){map[String(row.item_id)]={quantity:num(row.quantity_on_hand),value:num(row.inventory_value)};});
        byStore[stores[index].id]=map;
      });
      return byStore;
    });
  }

  function accounts(deps,operation,amountKey){
    return deps.invoke(operation,{}).then(function(rows){
      var list=arr(rows).map(function(row){return num(row[amountKey]);}).filter(function(amount){return amount>0;});
      return {total:list.reduce(function(sum,amount){return sum+amount;},0),count:list.length};
    }).catch(function(){return null;});
  }

  function documentStore(doc){return String(doc.store_id||doc.source_store_id||doc.destination_store_id||'');}

  function documents(deps){
    return Promise.all(Object.keys(KINDS).map(function(kind){
      return deps.invoke('list_documents',{p_document_kind:kind,p_store_id:null,p_status:null,p_before_created_at:null,p_before_id:null,p_limit:30}).catch(function(){return [];});
    })).then(function(lists){
      var all=[].concat.apply([],lists.map(arr)).sort(function(a,b){return String(b.created_at).localeCompare(String(a.created_at));});
      var month=F.today().slice(0,7),counts={},posted=0;
      all.forEach(function(doc){if(doc.status==='posted'&&String(doc.document_date).slice(0,7)===month){counts[doc.document_kind]=(counts[doc.document_kind]||0)+1;posted+=1;}});
      var recent=all.slice(0,DETAILS);
      return Promise.all(recent.map(function(doc){return deps.invoke('get_document',{p_document_id:doc.id}).catch(function(){return null;});})).then(function(details){
        recent.forEach(function(doc,index){doc.detail=details[index];});
        return {recent:recent,counts:counts,posted:posted};
      });
    });
  }

  /* Everything that depends on the chosen store, computed from the balances already loaded. */
  function figures(selected){
    var ids=selected==='all'?Object.keys(model.stock):[selected],byItem={},total=0;
    ids.forEach(function(storeId){
      var map=model.stock[storeId]||{};
      Object.keys(map).forEach(function(itemId){
        var sums=byItem[itemId]=byItem[itemId]||{quantity:0,value:0,seen:true};
        sums.quantity+=map[itemId].quantity;sums.value+=map[itemId].value;total+=map[itemId].value;
      });
    });
    var categories={};arr(model.categories).forEach(function(category){categories[String(category.id)]=category.name;});
    var named=model.items.map(function(item){
      var sums=byItem[String(item.id)]||{quantity:0,value:0,seen:false};
      return {name:item.name,category:categories[String(item.category_id||item.categoryId)]||'بدون تصنيف',quantity:sums.quantity,value:sums.value,seen:sums.seen,minimum:num(item.minimum_stock!=null?item.minimum_stock:item.minimumStock),active:item.status==='active'};
    });
    var byCategory={};
    named.forEach(function(item){if(item.value>0)byCategory[item.category]=(byCategory[item.category]||0)+item.value;});
    var groups=Object.keys(byCategory).map(function(name){return {name:name,value:byCategory[name]};}).sort(function(a,b){return b.value-a.value;});
    if(groups.length>4)groups=groups.slice(0,3).concat([{name:'أخرى',value:groups.slice(3).reduce(function(sum,group){return sum+group.value;},0)}]);
    return {
      total:total,
      inStock:named.filter(function(item){return item.quantity>0;}).length,
      low:named.filter(function(item){return item.active&&item.minimum>0&&item.quantity>0&&item.quantity<item.minimum;}),
      out:named.filter(function(item){return item.active&&item.seen&&item.quantity<=0;}),
      top:named.filter(function(item){return item.value>0;}).sort(function(a,b){return b.value-a.value;}).slice(0,5),
      categories:groups
    };
  }

  function kpi(deps,tone,iconName,title,value,note){return '<article class="warehouse-kpi '+tone+'"><i>'+deps.icon(iconName)+'</i><div><span>'+title+'</span><strong>'+value+'</strong>'+(note?'<small>'+note+'</small>':'')+'</div></article>';}
  function panel(title,text,body){return '<section class="warehouse-panel warehouse-dash-panel"><div class="warehouse-section-heading"><div><h3>'+title+'</h3>'+(text?'<p>'+text+'</p>':'')+'</div></div>'+body+'</section>';}
  function empty(text){return '<p class="warehouse-dash-empty">'+text+'</p>';}
  function unavailable(){return empty('تعذر تحميل هذه البيانات الآن.');}
  function bars(deps,rows,total){
    var max=rows.reduce(function(top,row){return Math.max(top,row.value);},0)||1;
    return '<ul class="warehouse-dash-bars">'+rows.map(function(row){return '<li><span>'+deps.esc(row.name)+'</span><b>'+money(row.value)+(total?' · '+quantity(Math.round(row.value/total*100))+'٪':'')+'</b><i style="--share:'+Math.max(2,Math.round(row.value/max*100))+'%"></i></li>';}).join('')+'</ul>';
  }

  var DONUT=['#1558c0','#59a5f0','#4cc3a8','#f0b04a','#a98ae3','#c5d3e3'];
  /* Share of the stock value held by each store, as a ring plus a legend. */
  function storeShare(deps){
    if(!model.stock||model.stores.length<2)return '';
    var parts=model.stores.map(function(store){
      var map=model.stock[store.id]||{};
      return {name:store.name,value:Object.keys(map).reduce(function(sum,id){return sum+map[id].value;},0)};
    }),total=parts.reduce(function(sum,part){return sum+part.value;},0);
    if(total<=0)return '';
    var from=0,stops=parts.map(function(part,index){var to=from+part.value/total*100,stop=DONUT[index%DONUT.length]+' '+from+'% '+to+'%';from=to;return stop;});
    var legend=parts.map(function(part,index){return '<li><i style="background:'+DONUT[index%DONUT.length]+'"></i><span>'+deps.esc(part.name)+'</span><b>'+quantity(Math.round(part.value/total*100))+'٪</b></li>';}).join('');
    return panel('قيمة المخزون لكل مخزن','','<div class="warehouse-dash-donut"><div class="ring" style="background:conic-gradient('+stops.join(',')+')" role="img" aria-label="توزيع قيمة المخزون على المخازن"></div><ul>'+legend+'</ul></div>');
  }

  function chips(deps,selected){
    var options=[['all','كل المخازن']].concat(model.stores.map(function(store){return [store.id,store.name];}));
    return '<nav class="warehouse-pill-tabs" data-wh-noprint aria-label="اختيار المخزن">'+options.map(function(option){return '<button type="button" class="'+(option[0]===selected?'active':'')+'" aria-pressed="'+(option[0]===selected)+'" data-wh-dash-store="'+deps.esc(option[0])+'">'+deps.esc(option[1])+'</button>';}).join('')+'</nav>';
  }

  function alerts(deps,numbers){
    var lines=[];
    if(model.pending>0)lines.push('<li><span>طلبات اعتماد منتظرة: <b>'+quantity(model.pending)+'</b></span><button type="button" class="warehouse-secondary" data-wh-route="approvals">فتح</button></li>');
    numbers.out.slice(0,4).forEach(function(item){lines.push('<li><span>'+deps.esc(item.name)+' — <b>نفد رصيده</b></span></li>');});
    numbers.low.slice(0,4).forEach(function(item){lines.push('<li><span>'+deps.esc(item.name)+' — المتاح '+quantity(item.quantity)+' والحد الأدنى '+quantity(item.minimum)+'</span><b>الناقص '+quantity(item.minimum-item.quantity)+'</b></li>');});
    var more=numbers.out.length+numbers.low.length-Math.min(4,numbers.out.length)-Math.min(4,numbers.low.length);
    if(!lines.length)return '<section class="warehouse-panel warehouse-dash-alerts ok"><h3>تنبيهات المخزون</h3><p>مفيش تنبيهات، كل الأصناف فوق الحد الأدنى.</p></section>';
    return '<section class="warehouse-panel warehouse-dash-alerts"><h3>تنبيهات المخزون</h3><ul>'+lines.join('')+'</ul>'+(more>0?'<p>و '+quantity(more)+' أصناف أخرى — التفاصيل في شاشة الأرصدة.</p>':'')+'</section>';
  }

  /* One readable line per document: who, from where, how many items and how much. */
  function feedRow(deps,doc){
    var detail=doc.detail||{},header=detail.header||{},lines=arr(detail.lines),kind=doc.document_kind;
    var storeName=function(id){return model.storeNames[String(id)]||'';};
    var title=label(KINDS,kind),place='',amount='';
    if(kind==='issue'){title='صرف'+(header.beneficiary_name_snapshot?' لـ '+header.beneficiary_name_snapshot:'');place='من '+storeName(doc.source_store_id||doc.store_id);amount=header.operation_total_snapshot!=null?money(header.operation_total_snapshot):'';}
    else if(kind==='receipt'){title='استلام'+(header.supplier_name_snapshot?' من '+header.supplier_name_snapshot:'');place='إلى '+storeName(doc.destination_store_id||doc.store_id);amount=lines.length?money(lines.reduce(function(sum,line){return sum+num(line.quantity)*num(line.unit_cost);},0)):'';}
    else if(kind==='transfer'){place=storeName(doc.source_store_id)+' ← '+storeName(doc.destination_store_id);}
    else place=storeName(doc.store_id||doc.source_store_id||doc.destination_store_id);
    var tone=STATUS_TONE[doc.status]||'none';
    return '<li><div><strong>'+deps.esc(title)+'</strong><small>'+deps.esc([place,lines.length?quantity(lines.length)+' صنف':'',doc.document_number,F.day(doc.document_date)].filter(Boolean).join(' · '))+'</small></div><div class="warehouse-dash-feed-side">'+(amount?'<b>'+amount+'</b>':'')+'<span class="warehouse-account-status '+tone+'">'+deps.esc(label(STATUSES,doc.status))+'</span></div></li>';
  }

  function feed(deps,selected){
    var docs=model.documents.recent.filter(function(doc){return selected==='all'||documentStore(doc)===selected||String(doc.destination_store_id||'')===selected||String(doc.source_store_id||'')===selected;}).slice(0,FEED);
    var month=Object.keys(model.documents.counts).map(function(kind){return label(KINDS,kind)+' '+quantity(model.documents.counts[kind]);}).join(' · ');
    return panel('آخر العمليات',month?'هذا الشهر: '+month:'',docs.length?'<ul class="warehouse-dash-feed">'+docs.map(function(doc){return feedRow(deps,doc);}).join('')+'</ul>':empty('لا توجد عمليات لهذا الاختيار.'));
  }

  function draw(selected){
    var deps=model.deps,has=!!model.stock,numbers=has?figures(selected):null,owed=model.beneficiaries,supplierDue=model.suppliers;
    var dash='—';
    var tiles='<section class="warehouse-dash-kpis">'+
      kpi(deps,'success','receipt','قيمة المخزون',numbers?money(numbers.total):dash)+
      kpi(deps,'info','boxes','أصناف في المخزون',numbers?quantity(numbers.inStock):dash)+
      kpi(deps,'warning','alert','تحت الحد الأدنى',numbers?quantity(numbers.low.length):dash)+
      kpi(deps,'danger','alert','نفد رصيدها',numbers?quantity(numbers.out.length):dash)+
      kpi(deps,'due','approval','فلوس لنا عند المستفيدين',owed?money(owed.total):dash,owed?quantity(owed.count)+' مستفيد':'')+
      kpi(deps,'owe','approval','فلوس علينا للموردين',supplierDue?money(supplierDue.total):dash,supplierDue?quantity(supplierDue.count)+' مورد':'')+'</section>';
    var categories=panel('قيمة المخزون حسب التصنيف','',numbers?(numbers.categories.length?bars(deps,numbers.categories,numbers.total):empty('لا توجد أرصدة بعد.')):unavailable());
    var top=panel('أعلى ٥ أصناف قيمة','',numbers?(numbers.top.length?bars(deps,numbers.top,0):empty('لا توجد أرصدة بعد.')):unavailable());
    return chips(deps,selected)+tiles+(numbers?alerts(deps,numbers):'')+'<div class="warehouse-dash-main"><div class="warehouse-dash-feedcol">'+feed(deps,selected)+'</div><div class="warehouse-dash-side">'+storeShare(deps)+categories+top+'</div></div>';
  }

  /* deps: {invoke,esc,icon,stores,master,pending}; resolves to the dashboard body HTML. */
  function load(deps){
    var stores=arr(deps.stores).filter(function(store){return store.status!=='inactive';});
    return Promise.all([stock(deps,stores),accounts(deps,'list_beneficiary_balances','balance'),accounts(deps,'list_supplier_balances','remaining'),documents(deps)]).then(function(result){
      var names={};arr(deps.stores).forEach(function(store){names[String(store.id)]=store.name;});
      model={deps:deps,stores:stores,storeNames:names,items:arr(deps.master&&deps.master.items),categories:arr(deps.master&&deps.master.categories),stock:result[0],beneficiaries:result[1],suppliers:result[2],documents:result[3],pending:deps.pending};
      return '<div data-wh-dash-body>'+draw('all')+'</div>';
    });
  }

  if(global.document&&global.document.addEventListener)global.document.addEventListener('click',function(event){
    var button=event.target&&event.target.closest?event.target.closest('[data-wh-dash-store]'):null,host=button&&button.closest('[data-wh-dash-body]');
    if(!button||!host||!model)return;
    host.innerHTML=draw(button.getAttribute('data-wh-dash-store'));
  });
  global.WarehouseDashboard=Object.freeze({load:load});
})(window);
