const assert = require('node:assert/strict');

const loadTemplate = () => {
  const modulePath = '../lib/functions/src/modules/contracts/contract-template';
  return require(modulePath).CONTRACT_TEMPLATE;
};

const template = loadTemplate();

assert.equal(template.version, '1.2');
assert.equal(template.status, 'draft');
assert.equal(template.sections.length, 21);

const headings = template.sections.map(([heading]) => heading);
assert.equal(headings[0].startsWith('§ 1.'), true);
assert.equal(headings[20].startsWith('§ 21.'), true);

console.log('Contract template v1.2 test passed');
