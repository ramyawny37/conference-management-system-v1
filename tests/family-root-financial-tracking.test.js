const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');

const migration=fs.readFileSync('supabase/migrations/20261207002540_family_root_financial_tracking.sql','utf8');
const paymentRecipient=fs.readFileSync('supabase/migrations/20261207003430_family_root_payment_recipient_projection.sql','utf8');
const publicRegistration=fs.readFileSync('public-registration.js','utf8');
const accommodation=fs.readFileSync('script.js','utf8');

test('family root is a canonical participation relation separate from guardian',()=>{
  assert.match(migration,/family_root_participation_id/);
  assert.match(migration,/family_root_same_conference_fkey/);
  assert.match(migration,/CONFERENCE_FAMILY_ROOT_ONE_LEVEL_REQUIRED/);
  assert.match(migration,/guardianParticipationId/);
  assert.match(migration,/familyRootParticipationId/);
  assert.match(migration,/familyRootFullName/);
});

test('family request tracking derives finance and accommodation per member',()=>{
  assert.match(migration,/public_registration_family_status_members_json/);
  assert.match(migration,/b\.price_snapshot/);
  assert.match(migration,/sum\(p\.amount\)/);
  assert.match(migration,/familyFinancial/);
  assert.match(migration,/conference_accommodation_occupancies/);
  assert.match(publicRegistration,/الملخص المالي للأسرة/);
  assert.match(publicRegistration,/إجمالي الاشتراكات/);
  assert.match(publicRegistration,/بدون اشتراك مستقل — لا يدخل في الإجمالي المالي/);
});

test('payment communication targets family root while keeping payment booking as source',()=>{
  assert.match(migration,/v_root_booking_id:=coalesce/);
  assert.match(migration,/booking_family_context\(v_booking\.id\)/);
  assert.match(migration,/v_source_type:='payment_state'/);
  assert.match(migration,/v_booking\.id::text/);
  assert.match(migration,/normalize_communication_phone_destination\(v_root_participant\.phone\)/);
  assert.match(paymentRecipient,/i\.source_aggregate_type='payment_state'/);
  assert.match(paymentRecipient,/root_participant\.full_name/);
});

test('accommodation renders family root without replacing guardian semantics',()=>{
  assert.match(accommodation,/canonicalAccommodationFamilyContext/);
  assert.match(accommodation,/familyRootParticipationId/);
  assert.match(accommodation,/رب الأسرة/);
  assert.match(accommodation,/ولي الأمر/);
});


test('accommodation candidate lists expose and search family relationships before assignment',()=>{
  assert.match(accommodation,/item\.familyRootFullName,item\.guardianFullName/);
  assert.match(accommodation,/فرد من الأسرة — رب الأسرة:/);
  assert.match(accommodation,/رب الأسرة: /);
  assert.match(accommodation,/ولي الأمر: /);
});
