(function(global){
  'use strict';
  /* Shared account screens for beneficiaries and suppliers: one list screen and one payment dialog. */
  var FILTERS=[['all','الكل'],['open','عليهم متبقي'],['settled','مسدد']];
  function arr(value){return Array.isArray(value)?value:[];}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function round2(value){return Math.round(value*100)/100;}
  function today(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}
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
  global.WarehouseAccountViews=Object.freeze({list:list,payDialog:payDialog});
})(window);
