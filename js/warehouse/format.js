(function(global){
  'use strict';
  /* Shared number, money, date and list helpers for every warehouse screen, so each screen formats the same way. */
  function arr(value){return Array.isArray(value)?value:[];}
  function pad(number){return String(number).padStart(2,'0');}
  function today(){var date=new Date();return date.getFullYear()+'-'+pad(date.getMonth()+1)+'-'+pad(date.getDate());}
  function money(value){return Number(value||0).toLocaleString('ar-EG',{minimumFractionDigits:2,maximumFractionDigits:2});}
  function quantity(value){return Number(value||0).toLocaleString('ar-EG',{maximumFractionDigits:3});}
  function decimal(value,digits){var parsed=Number(value);return value===''||value==null||!Number.isFinite(parsed)?'—':parsed.toLocaleString('ar-EG',{minimumFractionDigits:digits===2?2:0,maximumFractionDigits:digits===2?2:3});}
  function day(value){var text=String(value||'');return /^\d{4}-\d{2}-\d{2}/.test(text)?new Date(text.slice(0,10)+'T00:00:00').toLocaleDateString('ar-EG',{year:'numeric',month:'2-digit',day:'2-digit'}):(text||'—');}
  function timestamp(value){if(!value)return '—';var date=new Date(value);return Number.isNaN(date.getTime())?String(value):new Intl.DateTimeFormat('ar-EG',{year:'numeric',month:'2-digit',day:'2-digit',hour:'numeric',minute:'2-digit'}).format(date);}
  global.WarehouseFormat=Object.freeze({arr:arr,today:today,money:money,quantity:quantity,decimal:decimal,day:day,timestamp:timestamp});
})(window);
