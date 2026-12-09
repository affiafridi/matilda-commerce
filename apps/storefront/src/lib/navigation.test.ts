import assert from 'node:assert/strict';
import { test } from 'node:test';
import { href, inLanguage, shopMenu } from './navigation.ts';

test('builds addresses: English plain, other languages prefixed', () => {
  assert.equal(href('', { kind: 'PRODUCT', slug: 'rose' }), '/products/rose');
  assert.equal(href('', { kind: 'CATEGORY', slug: 'roses' }), '/roses');
  assert.equal(href('', { kind: 'PATH', path: '/' }), '/');
  assert.equal(href('/ar', { kind: 'PATH', path: '/' }), '/ar');
  assert.equal(href('/ar', { kind: 'CATEGORY', slug: 'roses' }), '/ar/roses');
  assert.equal(href('', { kind: 'EXTERNAL', url: 'https://x.test' }), 'https://x.test');
});

test('switches only the language of an address', () => {
  assert.equal(inLanguage('/products/rose', 'ar'), '/ar/products/rose');
  assert.equal(inLanguage('/ar/products/rose', 'en'), '/products/rose');
  assert.equal(inLanguage('/', 'ar'), '/ar');
  assert.equal(inLanguage('/ar', 'en'), '/');
  assert.equal(inLanguage('/en', 'ar'), '/ar');
  assert.equal(inLanguage('/arrangements', 'en'), '/arrangements');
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
