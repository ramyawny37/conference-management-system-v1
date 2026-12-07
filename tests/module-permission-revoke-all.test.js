const fs = require('node:fs');
const assert = require('node:assert/strict');

const source = fs.readFileSync('js/sync/module-permission-administration-ui.js', 'utf8');

assert.match(source, /data-full-module-revoke/, 'revoke-all module permissions control must exist');
assert.match(source, /function revokeFullModuleAccess\(/, 'revoke-all handler must exist');
assert.match(source, /item\.active&&item\.source!==['"]role['"]/, 'revoke-all must target active direct grants only');
assert.match(source, /permissionKey===access/, 'module access grant must be handled explicitly');
assert.match(source, /permissionKey===manage/, 'module manage grant must be handled explicitly');
assert.match(source, /revocationReason:['"]إلغاء جميع صلاحيات الموديول من إدارة المنصة['"]/, 'bulk revocation must keep an audit reason');
assert.match(source, /لن تتأثر صلاحيات الموديولات الأخرى/, 'confirmation must state module isolation');
assert.doesNotMatch(source, /Promise\.all\([^)]*revoke/, 'bulk revoke must not fire protected revocations concurrently');

console.log('module permission revoke-all guard: PASS');
