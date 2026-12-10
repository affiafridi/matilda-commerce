import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pageKind } from './page-kind.ts';

const categories = new Set(['roses', 'ورد']);

test('each address shape gets the skeleton of its page', () => {
  assert.equal(pageKind('/', categories), 'home');
  assert.equal(pageKind('/ar', categories), 'home');
  assert.equal(pageKind('/product/rose', categories), 'product');
  assert.equal(pageKind('/ar/collections/signature', categories), 'listing');
  assert.equal(pageKind('/roses', categories), 'listing');
  assert.equal(pageKind('/ar/%D9%88%D8%B1%D8%AF', categories), 'listing');
  assert.equal(pageKind('/our-story', categories), 'page');
  assert.equal(pageKind('/blog/spring', categories), 'page');
  assert.equal(pageKind('/account', categories), 'account');
  assert.equal(pageKind('/account/orders/1', categories), 'account');
  assert.equal(pageKind('/account/register', categories), 'form');
  assert.equal(pageKind('/track', categories), 'form');
  assert.equal(pageKind('/cart', categories), null);
  assert.equal(pageKind('/search', categories), null);
});
