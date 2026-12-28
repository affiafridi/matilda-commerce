import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SHRINK, fitWithin, needsShrinking } from './shrink-image.ts';

test('keeps the proportions and the longest side within the limit', () => {
  assert.deepEqual(fitWithin(8000, 6000), { width: 3200, height: 2400 });
  assert.deepEqual(fitWithin(3000, 9000), { width: 1067, height: 3200 });
  assert.deepEqual(fitWithin(1600, 1200), { width: 1600, height: 1200 });
});

test('stays at least twice as wide as the largest size the shop shows', () => {
  assert.ok(SHRINK.maxEdge >= 2 * 1600);
});

test('leaves small pictures alone and shrinks big or heavy ones', () => {
  assert.equal(needsShrinking(2000, 1500, 900_000), false);
  assert.equal(needsShrinking(4000, 3000, 900_000), true);
  assert.equal(needsShrinking(2000, 1500, 6_000_000), true);
});
