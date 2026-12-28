import assert from 'node:assert/strict';
import { test } from 'node:test';
import { avifOf } from './media-url.ts';

const id = '01a211a0-d43b-704f-a99f-aaa7df1472db';

test('catalogue pictures have an AVIF copy next to them', () => {
  assert.equal(avifOf(`/api/v1/media/${id}/${id}/medium`), `/api/v1/media/${id}/${id}/medium.avif`);
  assert.equal(
    avifOf(`/api/v1/media/${id}/${id}/thumbnail`),
    `/api/v1/media/${id}/${id}/thumbnail.avif`,
  );
});

test('other pictures do not', () => {
  assert.equal(avifOf('/brands/flower/logo.png'), null);
  assert.equal(avifOf(`/api/v1/media/${id}/${id}/medium.avif`), null);
  assert.equal(avifOf(`https://example.com/api/v1/media/${id}/${id}/medium`), null);
  assert.equal(avifOf(null), null);
  assert.equal(avifOf(''), null);
});
