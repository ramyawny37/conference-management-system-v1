(function(global){
  'use strict';
  var F=global.WarehouseFormat,arr=F.arr,money=F.money,today=F.today;
  /* Shared account screens for beneficiaries and suppliers: one list screen and one payment dialog. */
  var FILTERS=[['all','الكل'],['open','عليهم متبقي'],['settled','مسدد']];
  
  
  function round2(value){return Math.round(value*100)/100;}
  
  function stat(deps,tone,iconName,label,value){return '<article class="warehouse-stat '+tone+'"><i>'+deps.icon(iconName)+'</i><div><span>'+deps.esc(label)+'</span><strong>'+value+'</strong></div></article>';}
  function tabs(active){return '<nav class="warehouse-pill-tabs" data-wh-noprint>'+[['beneficiaries','المستفيدون'],['suppliers','الموردون']].map(function(tab){return '<button type="button" class="'+(active===tab[0]?'active':'')+'" data-wh-account-tab="'+tab[0]+'">'+tab[1]+'</button>';}).join('')+'</nav>';}
  function rowHtml(deps,cfg,row){
    var open=row.remaining>0;
    return '<tr data-wh-account-row data-name="'+deps.esc(String(row.name||'')+' '+String(row.phone||''))+'" data-open="'+(open?'1':'0')+'"><td><b>'+deps.esc(row.name)+'</b></td><td dir="ltr">'+deps.esc(row.phone||'—')+'</td>'+(cfg.withTotals?'<td>'+money(row.total)+'</td><td>'+money(row.paid)+'</td>':'')+'<td><b>'+money(row.remaining)+'</b></td><td>'+deps.esc(row.unpaidLines)+'</td><td class="warehouse-row-actions">'+(open?'<button type="button" data-wh-account-pay="'+deps.esc(row.id)+'">سداد</button>':'<span class="warehouse-account-status paid">مسدد</span>')+'<button type="button" class="warehouse-secondary" data-wh-account-open="'+deps.esc(row.id)+'">كشف الحساب</button></td></tr>';
  }
  function applyFilter(filter,text){
    var needle=String(text||'').trim().toLowerCase(),shown=0;
    Array.prototype.forEach.call(global.document.querySelectorAll('[data-wh-account-row]'),function(row){
      var okFilter=filter==='all'||(filter==='open'?row.getAttribute('data-open')==='1':row.getAttribute('data-open')==='0'),okText=!needle||row.getAttribute('data-name').toLowerCase().indexOf(needle)>-1;
      row.hidden=!(okFilter&&okText);if(!row.hidden)shown+=1;
    });
    var none=global.document.querySelector('[data-wh-account-none]');if(none)none.hidden=shown>0;
  }
  /* cfg: {tab,title,text,personLabel,withTotals,rows:[{id,name,phone,total,paid,remaining,unpaidLines}],onTab,onOpen,onPay} */
  function list(deps,cfg){
    var rows=arr(cfg.rows),remaining=rows.reduce(function(sum,row){return sum+row.remaining;},0),openCount=rows.filter(function(row){return row.remaining>0;}).length;
    var kpis='<section class="warehouse-stats" data-wh-noprint>'+stat(deps,'info','users','عدد '+cfg.personLabel,rows.length)+stat(deps,'warning','alert','عليهم متبقي',openCount)+stat(deps,'success','checkCircle','مسدد بالكامل',rows.length-openCount)+stat(deps,'danger','money','إجمالي المتبقي',money(remaining))+'</section>';
    var heads=['الاسم','الهاتف'].concat(cfg.withTotals?['الإجمالي','المسدد']:[],['المتبقي','أصناف غير مسددة','']);
    var tools='<section class="warehouse-filter-bar" data-wh-noprint><nav class="warehouse-pill-tabs">'+FILTERS.map(function(f,i){return '<button type="button" class="'+(i===0?'active':'')+'" data-wh-account-filter="'+f[0]+'">'+f[1]+'</button>';}).join('')+'</nav><input type="search" data-wh-account-search placeholder="بحث بالاسم أو الهاتف" aria-label="بحث بالاسم أو الهاتف"></section>';
    var body=rows.length?deps.table(heads,rows.map(function(row){return rowHtml(deps,cfg,row);}).join(''))+'<div class="warehouse-empty" data-wh-account-none hidden>لا توجد نتائج مطابقة.</div>':deps.empty();
    deps.render('accounts',deps.heading(cfg.title,cfg.text)+tabs(cfg.tab)+kpis+(rows.length?tools:'')+body);
    var doc=global.document,filter='all';
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-account-tab]'),function(button){button.onclick=function(){cfg.onTab(button.getAttribute('data-wh-account-tab'));};});
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-account-filter]'),function(button){button.onclick=function(){filter=button.getAttribute('data-wh-account-filter');Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-account-filter]'),function(other){other.classList.toggle('active',other===button);});applyFilter(filter,doc.querySelector('[data-wh-account-search]').value);};});
    var search=doc.querySelector('[data-wh-account-search]');if(search)search.oninput=function(){applyFilter(filter,search.value);};
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-account-open]'),function(button){button.onclick=function(){cfg.onOpen(button.getAttribute('data-wh-account-open'));};});
    Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-account-pay]'),function(button){button.onclick=function(){cfg.onPay(button.getAttribute('data-wh-account-pay'));};});
  }
  /* Payment dialog. opts: {title,partyName,lines:[{id,label,remaining}] (oldest first),onSave(allocations,date,notes)->Promise} */
  function payDialog(deps,opts){
    var doc=global.document,lines=arr(opts.lines),total=round2(lines.reduce(function(sum,line){return sum+line.remaining;},0)),host=doc.createElement('div'),previous=doc.activeElement;
    host.className='warehouse-dialog';
    var rows=lines.map(function(line){return '<tr><td>'+deps.esc(line.label)+'</td><td>'+money(line.remaining)+'</td><td><input type="number" min="0" max="'+line.remaining+'" step="any" data-wh-pay-line="'+deps.esc(line.id)+'" data-max="'+line.remaining+'" aria-label="المبلغ المسدد"></td></tr>';}).join('');
    host.innerHTML='<button type="button" class="warehouse-dialog-backdrop" data-wh-pay-close aria-label="إغلاق"></button><section class="warehouse-pay-dialog" role="dialog" aria-modal="true" aria-labelledby="warehouse-pay-title"><form><header><div><h3 id="warehouse-pay-title">'+deps.esc(opts.title)+'</h3><p>'+deps.esc(opts.partyName)+' · المتبقي '+money(total)+'</p></div><button type="button" data-wh-pay-close aria-label="إغلاق">×</button></header><div class="warehouse-pay-body"><label class="warehouse-field"><span>المبلغ المسدد الآن</span><input type="number" min="0" max="'+total+'" step="any" data-wh-pay-amount inputmode="decimal"></label><button type="button" class="warehouse-secondary" data-wh-pay-all>سداد كل المتبقي ('+money(total)+')</button><label class="warehouse-field"><span>تاريخ السداد</span><input type="date" data-wh-pay-date max="'+today()+'" value="'+today()+'"></label><label class="warehouse-field"><span>ملاحظات</span><input data-wh-pay-notes maxlength="2000"></label><details class="warehouse-pay-details"><summary>تفصيلي: اختيار الأصناف واحدًا واحدًا</summary><p>المبلغ يُوزَّع تلقائيًا من الأقدم للأحدث، ويمكنك تعديل مبلغ كل صنف.</p><div class="warehouse-table-card"><table><thead><tr><th>الصنف</th><th>المتبقي</th><th>يُسدَّد</th></tr></thead><tbody>'+rows+'</tbody></table></div></details><p class="warehouse-notice error" data-wh-pay-error hidden></p></div><footer><button type="button" class="warehouse-secondary" data-wh-pay-close>إلغاء</button><button type="submit" data-wh-mutate>تسجيل السداد</button></footer></form></section>';
    var amount=host.querySelector('[data-wh-pay-amount]'),error=host.querySelector('[data-wh-pay-error]'),inputs=Array.prototype.slice.call(host.querySelectorAll('[data-wh-pay-line]'));
    function close(){host.remove();if(previous&&previous.focus)previous.focus();}
    function fail(text){error.textContent=text;error.hidden=false;}
    function spread(value){var left=round2(Number(value)||0);inputs.forEach(function(input){var take=round2(Math.min(left,Number(input.getAttribute('data-max'))));left=round2(left-take);input.value=take>0?String(take):'';});}
    function sum(){return round2(inputs.reduce(function(s,input){return s+(Number(input.value)||0);},0));}
    amount.oninput=function(){error.hidden=true;spread(amount.value);};
    inputs.forEach(function(input){input.oninput=function(){error.hidden=true;var s=sum();amount.value=s>0?String(s):'';};});
    host.querySelector('[data-wh-pay-all]').onclick=function(){amount.value=String(total);spread(total);error.hidden=true;};
    Array.prototype.forEach.call(host.querySelectorAll('[data-wh-pay-close]'),function(button){button.onclick=close;});
    host.onkeydown=function(event){if(event.key==='Escape')close();};
    host.querySelector('form').onsubmit=function(event){
      event.preventDefault();
      var value=Number(amount.value);if(!(value>0)){fail('اكتب المبلغ أو اضغط «سداد كل المتبقي».');return;}
      if(value>total+0.000001){fail('المبلغ أكبر من المتبقي ('+money(total)+').');return;}
      var allocations=[];for(var i=0;i<inputs.length;i++){var part=Number(inputs[i].value)||0;if(part>Number(inputs[i].getAttribute('data-max'))+0.000001){fail('مبلغ أحد الأصناف أكبر من المتبقي عليه.');return;}if(part>0)allocations.push({id:inputs[i].getAttribute('data-wh-pay-line'),amount:part});}
      if(!allocations.length||Math.abs(sum()-value)>0.005){fail('مجموع الأصناف لا يساوي المبلغ المكتوب.');return;}
      var notes=String(host.querySelector('[data-wh-pay-notes]').value||'').trim();
      close();opts.onSave(allocations,host.querySelector('[data-wh-pay-date]').value||today(),notes);
    };
    doc.body.appendChild(host);amount.focus();
  }

  /* One account screen flow (list, statement, payment, cancel) for any kind of party. cfg describes what differs:
     {tab,otherTab,loadOther,rpc:{list,statement,record,cancel},texts,labels,paid(line),mapRow(row),payload(statement,partyId,allocations,date,notes),kpis(totals),columns} */
  function party(cfg){
    var viewState={partyId:'',statement:null},number=F.quantity;
    function remainingOf(line){return Math.max(0,Number(line.lineTotal||0)-cfg.paid(line));}
    function statusOf(line){var total=Number(line.lineTotal||0),paid=cfg.paid(line);if(total<=0)return {key:'none',label:'بدون مبلغ'};if(paid>=total)return {key:'paid',label:cfg.labels.paid};if(paid>0)return {key:'partial',label:cfg.labels.partial};return {key:'unpaid',label:cfg.labels.unpaid};}
    function postedLines(statement){var rows=[];arr(statement.documents).slice().sort(function(x,y){return String(x.documentDate).localeCompare(String(y.documentDate))||String(x.documentNumber).localeCompare(String(y.documentNumber));}).forEach(function(doc){if(doc.status!=='posted')return;arr(doc.lines).forEach(function(line){if(remainingOf(line)>0)rows.push({doc:doc,line:line});});});return rows;}
    function refresh(deps){return viewState.statement?openStatement(deps,viewState.partyId):accounts(deps);}
    function fail(deps,error){deps.setBusy(false);deps.feedback(deps.warehouseError(error),false);}
    function openPayment(deps,statement){
      var lines=postedLines(statement).map(function(entry){return {id:entry.line.lineId,label:entry.line.itemName+' — '+entry.doc.documentNumber,remaining:remainingOf(entry.line)};});
      if(!lines.length){deps.feedback(cfg.texts.noRemaining,false);return;}
      payDialog(deps,{title:cfg.texts.payTitle,partyName:statement.party&&statement.party.name||'',lines:lines,onSave:function(allocations,date,notes){
        deps.setBusy(true);
        deps.invoke(cfg.rpc.record,{p_operation_id:global.crypto.randomUUID(),p_payload:cfg.payload(statement,viewState.partyId,allocations,date,notes)}).then(function(){deps.setBusy(false);return refresh(deps).then(function(){deps.feedback('تم تسجيل السداد.',true);});}).catch(function(error){fail(deps,error);});
      }});
    }
    function accounts(deps){
      viewState.partyId='';viewState.statement=null;
      return deps.invoke(cfg.rpc.list,{}).then(function(rows){
        list(deps,{tab:cfg.tab,title:cfg.texts.listTitle,text:cfg.texts.listText,personLabel:cfg.texts.personLabel,withTotals:!!cfg.withTotals,rows:arr(rows).map(cfg.mapRow),
          onTab:function(tab){if(tab===cfg.otherTab)cfg.loadOther(deps);},
          onOpen:function(id){openStatement(deps,id);},
          onPay:function(id){deps.invoke(cfg.rpc.statement,{p_party_id:id}).then(function(statement){viewState.partyId=id;openPayment(deps,statement);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});}});
      }).catch(function(error){deps.render('accounts',deps.heading(cfg.texts.listTitle,''));deps.feedback(deps.warehouseError(error),false);});
    }
    function openStatement(deps,partyId){
      viewState.partyId=partyId;
      return deps.invoke(cfg.rpc.statement,{p_party_id:partyId}).then(function(statement){viewState.statement=statement;renderStatement(deps);}).catch(function(error){deps.feedback(deps.warehouseError(error),false);});
    }
    function documentTable(deps,doc){
      var rows=arr(doc.lines).map(function(line){var status=statusOf(line);return '<tr>'+cfg.columns.map(function(column){return '<td>'+column[1](line,deps,remainingOf(line))+'</td>';}).join('')+'<td><span class="warehouse-account-status '+status.key+'">'+status.label+'</span></td></tr>';}).join('');
      return '<section class="warehouse-panel"><h3>'+deps.esc(doc.documentNumber)+' · '+deps.esc(F.day(doc.documentDate))+(doc.status==='reversed'?' · <em>ملغى بالعكس</em>':'')+'</h3>'+deps.table(cfg.columns.map(function(column){return column[0];}).concat(['الحالة']),rows)+'</section>';
    }
    function paymentsTable(deps,statement){
      var payments=arr(statement.payments);if(!payments.length)return '';
      var rows=payments.map(function(pay){var items=arr(pay.allocations).map(function(a){return deps.esc(a.itemName)+' ('+deps.esc(a.documentNumber)+'): '+money(a.amount);}).join('<br>');var action=pay.status==='posted'?'<button type="button" class="warehouse-secondary" data-wh-pay-cancel="'+deps.esc(pay.paymentId)+'" data-wh-noprint>إلغاء السداد</button>':'<em>ملغى: '+deps.esc(pay.cancelReason||'')+'</em>';return '<tr><td>'+deps.esc(F.day(pay.paymentDate))+'</td><td>'+money(pay.totalAmount)+'</td><td>'+items+'</td><td>'+deps.esc(pay.notes||'')+'</td><td>'+action+'</td></tr>';}).join('');
      return '<section class="warehouse-panel"><h3>'+cfg.texts.paymentsTitle+'</h3>'+deps.table(['التاريخ','المبلغ','الأصناف المسددة','ملاحظات',''],rows)+'</section>';
    }
    function renderStatement(deps){
      var st=viewState.statement,totals=st.totals||{},name=st.party&&st.party.name||'';
      var kpis='<section class="warehouse-stats">'+cfg.kpis(totals).map(function(k){return stat(deps,k[0],k[1],k[2],money(k[3]));}).join('')+'</section>';
      var actions='<div class="warehouse-account-actions" data-wh-noprint><button type="button" class="warehouse-secondary" data-wh-account-back>رجوع للقائمة</button> '+(postedLines(st).length?'<button type="button" data-wh-settle-open>سداد</button> ':'')+'<button type="button" class="warehouse-secondary" data-wh-account-print>طباعة كشف الحساب</button></div>';
      var docs=arr(st.documents).map(function(doc){return documentTable(deps,doc);}).join('')||deps.empty();
      deps.render('accounts',deps.heading(cfg.texts.statementTitle+name,cfg.texts.statementText)+actions+kpis+docs+paymentsTable(deps,st));
      var doc=global.document,back=doc.querySelector('[data-wh-account-back]'),print=doc.querySelector('[data-wh-account-print]'),open=doc.querySelector('[data-wh-settle-open]');
      if(back)back.onclick=function(){accounts(deps);};
      if(print)print.onclick=function(){global.print();};
      if(open)open.onclick=function(){openPayment(deps,viewState.statement);};
      Array.prototype.forEach.call(doc.querySelectorAll('[data-wh-pay-cancel]'),function(button){button.onclick=function(){cancelPayment(deps,button.getAttribute('data-wh-pay-cancel'));};});
    }
    function cancelPayment(deps,paymentId){
      deps.askReason({title:cfg.texts.cancelTitle,label:'سبب الإلغاء',confirm:'إلغاء السداد'}).then(function(reason){
        if(!reason)return;
        deps.setBusy(true);
        return deps.invoke(cfg.rpc.cancel,{p_operation_id:global.crypto.randomUUID(),p_payment_id:paymentId,p_reason:reason}).then(function(){deps.setBusy(false);return openStatement(deps,viewState.partyId).then(function(){deps.feedback('تم إلغاء السداد.',true);});}).catch(function(error){fail(deps,error);});
      });
    }
    return Object.freeze({load:accounts,statusOf:statusOf,remainingOf:remainingOf});
  }
  global.WarehouseAccountViews=Object.freeze({list:list,payDialog:payDialog,party:party});
})(window);
