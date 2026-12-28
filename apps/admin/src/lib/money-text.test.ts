import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromMinor, toMinor } from './money-text.ts';

test('amounts read the same in both directions, negatives included', () => {
  assert.equal(fromMinor(35050, 'AED'), '350.50');
  assert.equal(fromMinor(5, 'AED'), '0.05');
  assert.equal(fromMinor(0, 'AED'), '0.00');
  // A short count of 50 fils or 5 fils, as on the cash and day close screens.
  assert.equal(fromMinor(-50, 'AED'), '-0.50');
  assert.equal(fromMinor(-5, 'AED'), '-0.05');
  assert.equal(fromMinor(-12345, 'AED'), '-123.45');
  assert.equal(fromMinor(-1500, 'KWD'), '-1.500');
  assert.equal(fromMinor(-700, 'JPY'), '-700');
});

test('typed amounts become minor units, and bad text is refused', () => {
  assert.equal(toMinor('350.5', 'AED'), 35050);
  assert.equal(toMinor('2000', 'AED'), 200000);
  assert.equal(toMinor('1.234', 'KWD'), 1234);
  assert.equal(toMinor('-5', 'AED'), null);
  assert.equal(toMinor('1.234', 'AED'), null);
  assert.equal(toMinor('abc', 'AED'), null);
});
