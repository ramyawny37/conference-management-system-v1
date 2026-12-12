'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),test=require('node:test');
const sql=fs.readFileSync('supabase/migrations/20261212203000_public_registration_request_search.sql','utf8');
test('request search stays event scoped, public-only, bounded and permission guarded',()=>{
 assert.match(sql,/request\.event_id=p_event_id and request\.source='public'/);
 assert.match(sql,/resolve_event_scope\(p_device_id,p_event_id,'reservations\.booking\.create'\)/);
 assert.match(sql,/v_limit>500/);
 assert.match(sql,/length\(coalesce\(v_search,''\)\)>100/);
});
test('request search reuses canonical phone normalization and preserves unread semantics',()=>{
 assert.match(sql,/platform_private\.person_phone_key\(p_search\)/);
 assert.match(sql,/platform_private\.person_phone_key\(request\.submitted_phone\)/);
 assert.match(sql,/p_state='unread'/);
 assert.match(sql,/nr\.user_id=v_actor and nr\.read_at is null/);
 assert.match(sql,/notification_user_is_authorized/);
});
test('dispatcher accepts search only as an optional exact key',()=>{
 assert.match(sql,/require_exact_jsonb_keys\(p_args,array\['p_event_id','p_state','p_limit'\],array\['p_search'\]\)/);
 assert.match(sql,/list_public_registration_requests\(v_session\.device_id,[\s\S]*p_args->>'p_search'/);
 assert.match(sql,/drop function if exists reservations_private\.list_public_registration_requests\(uuid,uuid,text,integer\)/);
});
