import fs from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";

const ui=fs.readFileSync(new URL("../modules/reservations/reservations-module.js",import.meta.url),"utf8");
const migration=fs.readFileSync(new URL("../supabase/migrations/20261207133000_public_registration_existing_person_update_choice.sql",import.meta.url),"utf8");

test("registration review exposes service sector outside correction editor",()=>{
  assert.match(ui,/label:"قطاع الخدمة",value:x\.serviceSector==="other"/);
});

test("existing-person candidates retain canonical comparison fields",()=>{
  for(const field of ["gender","dateOfBirth","governorate","cityOrVillage","serviceSector","serviceSectorOther"]){
    assert.match(ui,new RegExp(field));
  }
});

test("existing-person differences require explicit update or retain choice",()=>{
  assert.match(ui,/بيانات الطلب تختلف عن بيانات البنك المركزي/);
  assert.match(ui,/تحديث بيانات البنك المركزي/);
  assert.match(ui,/الاحتفاظ ببيانات البنك المركزي/);
  assert.match(ui,/updateCanonical:!0/);
  assert.match(ui,/updateCanonical:!1/);
  assert.match(migration,/PUBLIC_REGISTRATION_PERSON_UPDATE_DECISION_REQUIRED/);
});

test("canonical update reuses guarded people update path",()=>{
  assert.match(migration,/public\.require_effective_module_permission\(p_device_id,'reservations','reservations\.people\.manage'/);
  assert.match(migration,/platform_private\.update_canonical_person/);
  assert.match(migration,/v_person\.revision<>p_expected_revision/);
  assert.doesNotMatch(migration,/update platform\.people set/i);
});
