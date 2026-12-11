const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
const script=fs.readFileSync(path.join(root,'script.js'),'utf8');
const html=fs.readFileSync(path.join(root,'index.html'),'utf8');

test('every accommodation person picker shows the over-limit mark and can filter by intake class',()=>{
  // Room "add guest" panel, slot candidates, replacement candidates, assignment modal list.
  const pickers=['renderCanonicalAccommodationRoomAddPanel','renderCanonicalAccommodationRoomSlotCandidates','renderCanonicalAccommodationReplacementCandidates','renderCanonicalAccommodationAssignmentCandidateList'];
  for(const name of pickers){
    const start=script.indexOf('function '+name+'(');
    assert.ok(start>=0,name+' exists');
    const next=script.indexOf('\nfunction ',start+10);
    const body=script.slice(start,next<0?undefined:next);
    assert.match(body,/accommodation-intake-mark/,name+' renders the mark');
    assert.match(body,/intakeClass==='over_limit'/,name+' reads the booking intake class');
  }
});

test('intake class filter is wired in the shared predicate, the room filter panel and the assignment modal',()=>{
  assert.match(script,/filters\.intakeClasses&&filters\.intakeClasses\.length/);
  assert.match(script,/roomFilterIntake/);
  assert.match(script,/filter==='over_limit'/);
  assert.match(html,/id="canonicalAccommodationIntakeFilter"[^>]*hidden/);
  assert.equal((script.match(/canonicalAccommodationIntakeFilter/g)||[]).length>=5,true);
});
