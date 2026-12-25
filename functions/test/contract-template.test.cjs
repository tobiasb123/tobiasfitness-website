const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');

const loadTemplate = () => {
  const modulePath = '../lib/functions/src/modules/contracts/contract-template';
  return require(modulePath).CONTRACT_TEMPLATE;
};

const template = loadTemplate();
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const source = readFileSync(path.join(
  __dirname, '..', '..', 'docs', 'contracts', 'TBFitness_Forloebsaftale_og_samtykke_v1.2.docx',
));
const text = template.sections.map(([heading, content]) => `${heading}\n${content}`).join('\n');

assert.equal(sha256(source), '646b8ce41457628fe2eacfe29b70e48a4e0ede179a776eaae014edd238ad1b68',
  'The source document changed; review and version the extracted text.');
assert.equal(sha256(text), 'eb62da274f4e6c9f482954024027ea0df8bd583409cbc4eb707a427bfaebc17b',
  'Contract paragraphs differ from the independently extracted source document.');
assert.equal(template.sections.length, 21);
assert.equal(template.status, 'draft');
console.log('Full contract text matches the v1.2 source snapshot.');
