'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const sql=fs.readFileSync('supabase/migrations/20261208164500_canonical_person_phone_storage.sql','utf8');

test('canonical phone storage accepts Arabic and Eastern Arabic digits and stores one searchable form',()=>{
 assert.match(sql,/canonical_phone_storage/);
 assert.match(sql,/person_phone_key\(p_value\)/);
 assert.match(sql,/like '0020%'/);
 assert.match(sql,/like '20%'/);
 assert.match(sql,/like '1%'/);
 assert.match(sql,/people_normalize_phone_storage/);
 assert.match(sql,/participants_normalize_phone_storage/);
});

test('canonical phone storage backfills existing people and participants instead of only fixing new writes',()=>{
 assert.match(sql,/update platform\.people set phone=platform_private\.canonical_phone_storage\(phone\)/);
 assert.match(sql,/update reservations\.participants set phone=coalesce\(platform_private\.canonical_phone_storage\(phone\),''\)/);
});
