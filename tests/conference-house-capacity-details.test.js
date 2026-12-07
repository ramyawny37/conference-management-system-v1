const fs=require('node:fs');const assert=require('node:assert/strict');
const script=fs.readFileSync('script.js','utf8');const css=fs.readFileSync('style.css','utf8');
assert.match(script,/house-floor-bed-total[^\n]*إجمالي الأسرة:/,'floor bed total must be rendered');
assert.match(script,/Number\(room\.baseCapacity\|\|0\)\+Number\(room\.extraBedCapacity\|\|0\)/,'floor total must use canonical base and extra capacities');
assert.match(script,/house-room-notes[^\n]*room\.notes/,'room notes must be visible on room cards');
assert.match(script,/house-bed-total[^\n]*إجمالي أسرة البيت:/,'house bed total must be rendered');
assert.match(css,/\.house-room-actions>\.btn\{flex:0 0 auto/,'room edit action must stay compact');
assert.match(css,/@media\(max-width:470px\)[\s\S]*\.house-room-actions>\.btn\{flex:0 0 auto;width:auto;min-width:82px\}/,'mobile room actions must stay compact');
console.log('conference house capacity details guard: PASS');
