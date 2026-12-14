const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const script=fs.readFileSync(path.join(__dirname,'..','script.js'),'utf8');

function fn(name){
  const start=script.indexOf('function '+name+'(');
  assert.ok(start>=0,name+' exists');
  let depth=0,i=script.indexOf('{',start);
  for(let j=i;j<script.length;j++){if(script[j]==='{')depth++;if(script[j]==='}'){depth--;if(!depth)return script.slice(start,j+1);}}
}

test('accommodation shows the age from the stored birth date because the projection has no age field',()=>{
  const sandbox={};
  vm.runInNewContext(fn('canonicalAccommodationPersonAgeYears')+fn('canonicalAccommodationPersonAgeText')+';this.f=canonicalAccommodationPersonAgeText;',sandbox);
  const f=sandbox.f;
  const year=new Date().getFullYear()-30;
  assert.equal(f({age:41}),'41 سنة');
  assert.equal(f({dateOfBirth:year+'-01-01'}).endsWith(' سنة'),true);
  assert.equal(f({}),'');
  assert.equal(f(null),'');
  assert.equal(f({dateOfBirth:'not-a-date'}),'');
});

test('every accommodation person surface uses the shared age helper',()=>{
  assert.doesNotMatch(script.slice(script.indexOf('function renderCanonicalAccommodationCompactOccupants('),script.indexOf('function accommodationRoomQuickAction(')),/AgeText|guest-age/,'room card shows names only; age lives in the room details');
  for(const name of ['renderCanonicalAccommodationDetailOccupant','renderCanonicalAccommodationRoomAddPanel','renderCanonicalAccommodationAssignmentCandidateList','renderCanonicalAccommodationReplacementCandidates','renderCanonicalAccommodationRoomSlotCandidates']){
    const start=script.indexOf('function '+name+'(');
    const next=script.indexOf('\nfunction ',start+10);
    assert.match(script.slice(start,next<0?undefined:next),/canonicalAccommodationPersonAgeText/,name);
  }
  assert.doesNotMatch(script,/person\.age!==undefined&&person\.age!==null&&person\.age!==''/);
});

test('child rows in the room details show the age under the name',()=>{
  const css=fs.readFileSync('style.css','utf8');
  assert.doesNotMatch(css,/canonical-room-child \.person-meta\{display:none\}/);
  const start=script.indexOf('function renderCanonicalAccommodationDetailOccupant('),body=script.slice(start,script.indexOf('\nfunction ',start+10));
  assert.match(body,/person-meta">'\+age\+\(unlinked/);
});
