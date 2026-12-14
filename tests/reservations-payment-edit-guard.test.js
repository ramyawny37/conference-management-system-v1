'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261214160000_reservations_payment_edit_guard.sql','utf8');
test('payment edit is allowed only through the transaction-local guard set by update_payment',()=>{
 assert.match(sql,/reservations\.payment_edit_guard/);
 assert.match(sql,/set_config\(''reservations\.payment_edit_guard'',v_payment\.id::text,true\)/);
 assert.match(sql,/old\.status=''active'' and new\.status=''active''/);
});
