import assert from 'node:assert/strict';
import { test } from 'node:test';
import { href, inLanguage, shopMenu } from './navigation.ts';

test('builds addresses under the market and language', () => {
  assert.equal(href('/ae/en', { kind: 'PRODUCT', slug: 'rose' }), '/ae/en/products/rose');
  assert.equal(href('/ae/ar', { kind: 'PATH', path: '/' }), '/ae/ar');
  assert.equal(href('/ae/en', { kind: 'EXTERNAL', url: 'https://x.test' }), 'https://x.test');
});

test('switches only the language of an address', () => {
  assert.equal(inLanguage('/ae/en/products/rose', 'ar'), '/ae/ar/products/rose');
  assert.equal(inLanguage('/ae/en', 'ar'), '/ae/ar');
});

test('uses the published menu, else categories and collections', () => {
  const published = [{ label: 'Shop', link: null, children: [] }];
  assert.equal(shopMenu(published, [], [], 'Collections'), published);
  const built = shopMenu(
    [],
    [{ slug: 'flowers', name: 'Flowers', image: null, children: [] }],
    [{ slug: 'new', name: 'New' }],
    'Collections',
  );
  assert.deepEqual(
    built.map((e) => e.label),
    ['Flowers', 'Collections'],
  );
});
