import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startupProblems } from './startup-check.ts';

test('the admin starts only with an API address', () => {
  assert.deepEqual(startupProblems({ API_INTERNAL_URL: 'http://api:4000' }), []);
  assert.equal(startupProblems({}).length, 1);
  assert.equal(startupProblems({ API_INTERNAL_URL: 'api:4000' }).length, 1);
});
