'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const test = require('node:test');

const runtime = fs.readFileSync('modules/reservations/reservations-module.js', 'utf8');
const conference = fs.readFileSync('script.js', 'utf8');

test('manual invitation WhatsApp handoff is present in the canonical Reservations runtime', () => {
  assert.match(runtime, /https:\/\/wa\.me\//);
  assert.match(runtime, /conferenceInvitationWhatsApp/);
  assert.match(runtime, /manual-whatsapp-invitation-share/);
  assert.match(runtime, /إعادة نسخ الصورة/);
  assert.match(runtime, /ClipboardItem/);
  assert.match(runtime, /image\/png/);
  assert.match(runtime, /الصق الصورة داخل المحادثة ثم أرسل/);
});

test('Conference card sharing delegates Egyptian phone normalization to one canonical owner', () => {
  const start = conference.indexOf('function normalizePhoneNumber(phone)');
  const end = conference.indexOf('function buildConferenceCardShareMessage', start);
  assert.ok(start >= 0 && end > start);
  const normalizer = conference.slice(start, end);
  assert.match(runtime, /PlatformReservationsNormalizeEgyptianWhatsAppNumber/);
  assert.match(normalizer, /window\.PlatformReservationsNormalizeEgyptianWhatsAppNumber\(phone\)/);
  assert.doesNotMatch(normalizer, /arabicDigits|easternDigits|0020|\^01\\d/);
});

test('manual WhatsApp handoff does not manufacture delivery claims', () => {
  const marker = runtime.indexOf('conferenceInvitationWhatsApp');
  assert.ok(marker >= 0);
  const handoff = runtime.slice(Math.max(0, marker - 1200), marker + 450);
  assert.doesNotMatch(handoff, /stagePublicRegistrationInvitation|notification_destinations|create_staged_communication_intent/);
  assert.doesNotMatch(handoff, /تم الإرسال|تم التسليم|تمت القراءة/);
});
