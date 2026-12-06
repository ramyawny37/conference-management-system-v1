const fs=require('fs'),assert=require('assert');
const ui=fs.readFileSync('modules/reservations/reservations-module.js','utf8');
const migration=fs.readFileSync('supabase/migrations/20261206195000_whatsapp_130472_manual_retry_after_contact.sql','utf8');
const fixture=fs.readFileSync('tests/fixtures/whatsapp-attempt-history-retry.sql','utf8');
const docs=fs.readFileSync('docs/PLATFORM_GUPSHUP_CANONICAL_MESSAGING.md','utf8');

assert.match(ui,/130472:"حجبت Meta الرسالة التسويقية/);
assert.match(ui,/label:"سبب رفض الإرسال"/);
assert.match(ui,/لا توجد إعادة تلقائية لهذا الرفض/);
assert.match(ui,/إعادة المحاولة بعد بدء المحادثة/);
assert.match(migration,/in\('4003','130472'\)/);
assert.match(fs.readFileSync("tools/validation/check-whatsapp-retry.cjs","utf8"),/20261206195000_whatsapp_130472_manual_retry_after_contact\.sql/);
assert.match(migration,/d\.next_attempt_at is null/);
assert.match(fixture,/130472 never enters automatic external claim/);
assert.match(fixture,/130472 is eligible only for an explicit reviewed manual retry/);
assert.match(docs,/## رفض تجربة الرسائل التسويقية من Meta — 130472/);
console.log('WhatsApp 130472 explanation and manual-only retry contract passed');
