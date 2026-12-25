const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = process.env.FUNCTIONS_TEST_BUILD || '../lib';
const { calculateProgramPrice } = require(path.resolve(__dirname, root, 'models/booking/program-price.js'));

test('calculates length discounts, including the 30% cap', () => {
  for (const [months, discount, total] of [
    [1, 0, 200000], [2, 500, 380000], [3, 1000, 540000],
    [6, 2500, 900000], [7, 3000, 980000], [12, 3000, 1680000],
  ]) {
    const price = calculateProgramPrice(months, 1, 0);
    assert.equal(price.lengthDiscountBasisPoints, discount);
    assert.equal(price.totalPriceOre, total);
    assert.equal(price.sessions, months * 4);
    assert.equal(price.monthlyPaymentsOre.reduce((sum, amount) => sum + amount, 0), total);
  }
});

test('scales with weekly sessions and applies individual discount after length discount', () => {
  const price = calculateProgramPrice(3, 2, 1250);
  assert.equal(price.sessions, 24);
  assert.equal(price.basePriceOre, 1200000);
  assert.equal(price.lengthDiscountOre, 120000);
  assert.equal(price.discountOre, 135000);
  assert.equal(price.totalPriceOre, 945000);
  assert.equal(price.hourlyPriceOre, 39375);
  assert.deepEqual(price.monthlyPaymentsOre, [315000, 315000, 315000]);
  assert.equal(calculateProgramPrice(1, 4, 0).totalPriceOre, 800000);
  assert.equal(calculateProgramPrice(1, 1, 10000).totalPriceOre, 0);
});

test('rejects invalid durations, session counts and discounts', () => {
  for (const args of [
    [0, 1, 0], [13, 1, 0], [1.5, 1, 0], [1, 0, 0], [1, 5, 0], [1, 1.5, 0],
    [1, 1, -1], [1, 1, 10001], [1, 1, 1.5], [1, 1, NaN],
  ]) {
    assert.throws(() => calculateProgramPrice(...args), RangeError);
  }
});
