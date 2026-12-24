// Plan fees are charged in pounds (the Stripe prices are GBP). Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

for (const file of ['pricing.html', 'index.html', 'holonic-braid-whitepaper.html']) {
  test(`${file} shows no dollar plan fee`, () => {
    const page = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    assert.doesNotMatch(page, /\$(0|9|29|99)(?![\d.,{])/);
    assert.match(page, /£29/);
  });
}
