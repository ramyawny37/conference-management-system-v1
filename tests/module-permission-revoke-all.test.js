const fs = require('node:fs');
const assert = require('node:assert/strict');

const source = fs.readFileSync('js/sync/module-permission-administration-ui.js', 'utf8');

assert.match(source, /function setWideLevel\(/, 'module-wide level handler must exist');
assert.match(source, /item\.active&&item\.source!==['"]role['"]/, 'revoke-all must target active direct grants only');
assert.match(source, /إلغاء كل صلاحيات هذا الحساب على/, 'confirmation must state that every grant of the module is revoked');
assert.match(source, /all\.forEach\(function\(grant\)\{steps\.push\(revokeStep\(grant\)\);\}\)/, 'revoke-all must queue one revoke per grant');
assert.match(source, /Promise\.resolve\(true\)\)\.then/, 'bulk steps must run sequentially');
assert.doesNotMatch(source, /Promise\.all\([^)]*revoke/, 'bulk revoke must not fire protected revocations concurrently');
assert.match(source, /revocationReason|foundationMutation/, 'revocation must use the protected service');

console.log('module permission revoke-all guard: PASS');
