'use strict';

const fs = require('node:fs');
const assert = require('node:assert/strict');
const html = fs.readFileSync('index.html', 'utf8');
const sw = fs.readFileSync('service-worker.js', 'utf8');
const reservationsModule = fs.readFileSync('modules/reservations/reservations-module.js', 'utf8');
const policy = JSON.parse(fs.readFileSync('tools/reservations-artifact-policy.json', 'utf8'));
assert.match(html,/data-platform-route="\/reservations\/communications">مركز التواصل<\/button>/);
assert.match(reservationsModule,/\/communications/);
assert.match(reservationsModule,/data-ui:"communications-center"|communications-center/);
assert.match(sw, new RegExp(`development-${policy.currentRuntime.revision}-design-foundation-v1`));
assert.match(sw,/\.\/index\.html/);
console.log('platform communications center navigation contract passed');
