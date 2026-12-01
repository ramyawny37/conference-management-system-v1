const fs=require('fs'),assert=require('assert');
const migration=fs.readFileSync('supabase/migrations/20261201130000_platform_notification_provider_status_reconciliation.sql','utf8');
const worker=fs.readFileSync('supabase/functions/platform-notifications/index.ts','utf8');

assert.match(migration,/add column if not exists sent_at timestamptz/);
assert.match(migration,/add column if not exists read_at timestamptz/);
assert.match(migration,/\['pending'::text,'sent'::text,'delivered'::text,'read'::text,'failed'::text,'expired'::text,'cancelled'::text\]/);
assert.match(migration,/notification_whatsapp_send_acceptance_stamp/);
assert.match(migration,/HTTP acceptance is not proof of delivery/);
assert.match(migration,/after insert on platform\.notification_delivery_provider_receipts/);
assert.match(migration,/coalesce\(r\.provider_timestamp,r\.created_at\) desc/);
assert.match(migration,/when d\.status in\('cancelled','expired','read'\) then d\.status/);
assert.match(migration,/when d\.status='delivered' and latest_status<>'read' then 'delivered'/);
assert.match(migration,/read_at=coalesce\(d\.read_at,read_time\)/);
assert.match(worker,/META_WHATSAPP_RECEIPT_NOT_LINKED/);
assert.match(worker,/return json\(503,/);
assert.doesNotMatch(worker,/if\(String\(r\.error\.code\|\|' '\)===/);
assert.doesNotMatch(worker,/if\(String\(r\.error\.code\|\|''\)==='P0002'\)\{ignored\+\+;continue\}/);
console.log('provider status reconciliation contract passed');
