(function(global){
  'use strict';
  /* Shared building blocks for the Warehouse entry screens (Issue and Receipt):
     record helpers, the keyboard-driven result list, and the one "add a person from the central Person bank" dialog. */
  var arr=global.WarehouseFormat.arr;

  function value(row,keys,fallback){
    for(var i=0;i<keys.length;i++)if(row&&row[keys[i]]!=null)return row[keys[i]];
    return fallback==null?'':fallback;
  }
  function byId(list,id){return arr(list).find(function(item){return String(item.id)===String(id);})||null;}
  function active(list){return arr(list).filter(function(item){return item.status!=='inactive';});}
  function unitLabel(context,unitId){var unit=byId(context.units,unitId);return unit&&(unit.symbol||unit.name)||'—';}
  function itemUnits(context,itemId){
    var item=byId(context.items,itemId),base=value(item,['base_unit_id','baseUnitId'],'');
    return active(context.units).filter(function(unit){
      return String(unit.id)===String(base)||arr(context.itemUnits).some(function(relation){
        return String(value(relation,['item_id','itemId'],''))===String(itemId)&&String(value(relation,['unit_id','unitId'],''))===String(unit.id)&&relation.status!=='inactive';
      });
    });
  }
/* "entered quantity + unit (base quantity + base unit)" when a non-base unit or a conversion factor was used; otherwise the base quantity. */
  function quantityDisplay(context,line){var item=byId(context.items,value(line,['item_id','itemId'],'')),base=byId(context.units,value(item,['base_unit_id','baseUnitId'],'')),selected=byId(context.units,value(line,['selected_unit_id','unitId'],''))||base,entered=value(line,['entered_quantity'],value(line,['quantity'],0)),baseQuantity=value(line,['quantity'],0),factor=Number(value(line,['conversion_factor_snapshot'],1)),selectedLabel=selected&&(selected.symbol||selected.name)||'—',baseLabel=base&&(base.symbol||base.name)||'—';return factor!==1||String(selected&&selected.id)!==String(base&&base.id)?entered+' '+selectedLabel+' ('+baseQuantity+' '+baseLabel+')':baseQuantity+' '+baseLabel;}
  /* How many base units one unit of the item is (1 for the base unit itself). */
  function unitFactor(context,itemId,unitId){
    var relation=arr(context.itemUnits).find(function(entry){
      return String(value(entry,['item_id','itemId'],''))===String(itemId)&&String(value(entry,['unit_id','unitId'],''))===String(unitId);
    });
    return Number(value(relation,['conversion_factor','conversionFactor'],1));
  }
  function dialog(deps,title,description,form,wide){
    return '<div class="warehouse-dialog" data-wh-historical-dialog><button type="button" class="warehouse-dialog-backdrop" data-wh-historical-close aria-label="إغلاق"></button><section class="'+(wide?'warehouse-dialog-wide':'')+'" role="dialog" aria-modal="true" aria-labelledby="warehouse-historical-dialog-title"><header><div><h3 id="warehouse-historical-dialog-title">'+deps.esc(title)+'</h3><p>'+deps.esc(description)+'</p></div><button type="button" data-wh-historical-close aria-label="إغلاق">×</button></header>'+form+'</section></div>';
  }

  /* Result list driven from a search input: ArrowDown/ArrowUp move the highlight, Enter picks it, Escape clears. */
  function bindPicker(input,results,pickSelector,onPick){
    var attribute=pickSelector.slice(1,-1);
    function buttons(){return Array.prototype.slice.call(results.querySelectorAll(pickSelector));}
    function choose(button){if(button)onPick(button.getAttribute(attribute));}
    results.onclick=function(event){var button=event.target&&event.target.closest?event.target.closest(pickSelector):null;if(button)choose(button);};
    input.onkeydown=function(event){
      var list=buttons(),current=list.findIndex(function(button){return button.classList.contains('active');});
      if(event.key==='ArrowDown'||event.key==='ArrowUp'){
        event.preventDefault();if(!list.length)return;
        var next=(current+(event.key==='ArrowDown'?1:-1)+list.length)%list.length;
        list.forEach(function(button,index){button.classList.toggle('active',index===next);});
      }else if(event.key==='Enter'&&!(event.ctrlKey||event.metaKey)){
        event.preventDefault();choose(list[Math.max(0,current)]);
      }else if(event.key==='Escape'){input.value='';input.oninput();}
    };
  }

  /* The quick-add button is offered only to people who hold warehouse.party.quick_create: the search call is the permission probe. */
  function canQuickCreate(deps){
    return deps.invoke('search_people',{p_query:''}).then(function(){return true;},function(){return false;});
  }

  /* One dialog for adding a Beneficiary or a Supplier: type a name, pick the match from the central bank or carry on as a new person.
     options: {role:'beneficiary'|'supplier', title, node, onCreated(result)} */
  function quickAddParty(deps,options){
    var chosen=null,timer=0,host=global.document.createElement('div');
    var label=options.role==='supplier'?'المورد':'المستفيد';
    function field(text,attributes){return '<label class="warehouse-field"><span>'+text+'</span><input '+attributes+' autocomplete="off"></label>';}
    function close(){if(host.parentNode)host.parentNode.removeChild(host);}
    function suggestionsHtml(list){
      if(!list.length)return '<p class="ok">مفيش حد بالاسم ده في البنك المركزي — هتسجله كشخص جديد.</p>';
      return '<p>موجودين في البنك المركزي للأشخاص، اختار لو هو ده:</p><ul>'+list.map(function(row,index){
        var status=arr(row.roles).indexOf(options.role)>-1?(options.role==='supplier'?'مورد بالفعل':'مستفيد بالفعل'):'';
        return '<li><button type="button" data-wh-newperson-pick="'+index+'"><span><b>'+deps.esc(row.fullName)+'</b><small dir="ltr">'+deps.esc(row.phone||'')+(row.church?' · '+deps.esc(row.church):'')+'</small></span><em>'+(status||'في البنك المركزي')+'</em><i>اختيار</i></button></li>';
      }).join('')+'</ul>';
    }
    function draw(){
      host.innerHTML=dialog(deps,label+' جديد','اكتب الاسم، لو موجود في البنك المركزي للأشخاص هيظهر لك تختاره، ولو مش موجود كمّل بياناته.',
        '<form data-wh-newperson-form><div class="warehouse-dialog-fields">'+
        field('الاسم *','name="name" required minlength="2" maxlength="160" data-wh-newperson-name value="'+deps.esc(chosen?chosen.fullName:'')+'"'+(chosen?' readonly':''))+
        (chosen?'<p class="warehouse-person-note">الاسم والموبايل من البنك المركزي ومش بيتعدلوا من هنا. <button type="button" class="warehouse-link" data-wh-newperson-change>تغيير الشخص</button></p>':'<div class="warehouse-person-suggest" data-wh-newperson-results aria-live="polite"></div>')+
        field('الموبايل','name="phone" dir="ltr" value="'+deps.esc(chosen?chosen.phone||'':'')+'"'+(chosen?' readonly':''))+
        field('المحافظة','name="governorate"')+field('المدينة','name="city"')+
        '<label class="warehouse-field warehouse-field-wide"><span>ملاحظات</span><textarea name="notes" rows="2" maxlength="500"></textarea></label>'+
        '</div><footer><button type="button" class="warehouse-secondary" data-wh-historical-close>إلغاء</button><button type="submit" data-wh-mutate>حفظ واختيار '+label+'</button></footer></form>');
      bind();
    }
    function search(name,results){
      global.clearTimeout(timer);
      var query=name.value.trim();
      if(query.length<2){results.innerHTML='';return;}
      timer=global.setTimeout(function(){
        deps.invoke('search_people',{p_query:query}).then(function(found){
          if(name.value.trim()!==query)return;
          var list=arr(found);
          results.innerHTML=suggestionsHtml(list);
          results.onclick=function(event){var button=event.target&&event.target.closest?event.target.closest('[data-wh-newperson-pick]'):null;if(button){chosen=list[Number(button.getAttribute('data-wh-newperson-pick'))];draw();}};
        }).catch(function(){results.innerHTML='';});
      },250);
    }
    function payloadOf(form){
      var payload={role:options.role};
      if(chosen)payload.personId=chosen.personId;else{payload.name=form.elements.name.value.trim();var phone=form.elements.phone.value.trim();if(phone)payload.phone=phone;}
      ['governorate','city','notes'].forEach(function(key){var text=form.elements[key].value.trim();if(text)payload[key]=text;});
      return payload;
    }
    function submit(form){
      deps.invoke('quick_create_party',{p_payload:payloadOf(form)}).then(function(result){
        close();options.onCreated(result);
      }).catch(function(error){
        var text=String(error&&(error.code||error.message)||'');
        deps.feedback(/WAREHOUSE_IDENTIFIER_ALREADY_EXISTS|WAREHOUSE_PERSON_DUPLICATE/.test(text)?'الشخص ده موجود في البنك المركزي بنفس الاسم والموبايل، اكتب اسمه واختاره من القايمة.':deps.warehouseError(error),false);
      });
    }
    function bind(){
      Array.prototype.forEach.call(host.querySelectorAll('[data-wh-historical-close]'),function(button){button.onclick=close;});
      var name=host.querySelector('[data-wh-newperson-name]'),results=host.querySelector('[data-wh-newperson-results]'),change=host.querySelector('[data-wh-newperson-change]'),form=host.querySelector('[data-wh-newperson-form]');
      if(change)change.onclick=function(){chosen=null;draw();};
      if(name&&!chosen){name.focus();name.oninput=function(){search(name,results);};}
      form.onsubmit=function(event){event.preventDefault();if(form.reportValidity())submit(form);};
    }
    /* Mounted inside the warehouse root so the module colours (CSS variables) reach the dialog. */
    (options.node.querySelector('.warehouse-app')||options.node).appendChild(host);
    draw();
  }

  global.WarehouseEntryKit=Object.freeze({value:value,byId:byId,active:active,unitLabel:unitLabel,itemUnits:itemUnits,unitFactor:unitFactor,quantityDisplay:quantityDisplay,dialog:dialog,bindPicker:bindPicker,canQuickCreate:canQuickCreate,quickAddParty:quickAddParty});
})(window);
