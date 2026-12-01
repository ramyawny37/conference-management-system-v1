'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const test=require('node:test');

const migration=fs.readFileSync('supabase/migrations/20261201075749_retire_legacy_communication_intent_creator.sql','utf8');
const staleBehavior=fs.readFileSync('tests/sql/platform-communication-phase1-stale-behavioral.sql','utf8');
const bootstrap=fs.readFileSync('tools/production-release/canonical-clean-bootstrap.sql','utf8');

test('legacy communication intent creator is retired only after a runtime consumer guard',()=>{
  assert.match(migration,/LEGACY_COMMUNICATION_INTENT_CREATOR_STILL_CONSUMED/);
  assert.match(migration,/drop function platform_private\.create_communication_intent\(/);
  assert.match(migration,/CANONICAL_STAGED_COMMUNICATION_INTENT_CREATOR_MISSING/);
});

test('behavioral fixtures and clean bootstrap use only the canonical staged creator',()=>{
  assert.doesNotMatch(staleBehavior,/platform_private\.create_communication_intent\(/);
  assert.match(staleBehavior,/platform_private\.create_staged_communication_intent\(/);
  assert.doesNotMatch(bootstrap,/create_communication_intent/i);
});
