import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startupProblems } from './startup-check.ts';

const good = { API_INTERNAL_URL: 'http://api:4000', TRUSTED_PROXY_SECRET: 's'.repeat(32) };

test('a storefront with its API address and proxy secret may start', () => {
  assert.deepEqual(startupProblems(good), []);
  assert.deepEqual(startupProblems({ ...good, STOREFRONT_INDEXABLE: 'true' }), []);
});

test('a missing address, a short or placeholder secret, or a bad switch stops it', () => {
  assert.equal(startupProblems({ ...good, API_INTERNAL_URL: '' }).length, 1);
  assert.equal(startupProblems({ ...good, API_INTERNAL_URL: 'api:4000' }).length, 1);
  assert.equal(startupProblems({ ...good, TRUSTED_PROXY_SECRET: 'short' }).length, 1);
  const placeholder = 'REPLACE_WITH_THE_API_SECRET_PLEASE_______';
  assert.equal(startupProblems({ ...good, TRUSTED_PROXY_SECRET: placeholder }).length, 1);
  assert.equal(startupProblems({ ...good, STOREFRONT_INDEXABLE: 'yes' }).length, 1);
  assert.equal(startupProblems({}).length, 2);
});
