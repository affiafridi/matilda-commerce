import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_TITLE_TEMPLATES,
  SEO_PAGE_TYPES,
  hreflangCode,
  normalizeSitePath,
  renderTemplate,
  seoSettingSaveSchema,
  storefrontPath,
  templateError,
} from './seo.ts';

test('templates use only the variables of their page type', () => {
  for (const type of SEO_PAGE_TYPES) {
    assert.equal(templateError(type, DEFAULT_TITLE_TEMPLATES[type]), null);
  }
  assert.match(templateError('HOME', '{name} | {brand}') ?? '', /\{name\}/);
  assert.match(templateError('PRODUCT', '{name} | {brand') ?? '', /brace/);
  assert.match(templateError('PRODUCT', '{price}') ?? '', /\{price\}/);
});

test('a missing value leaves no stray separator', () => {
  const t = '{name} | {category} | {brand}';
  assert.equal(renderTemplate(t, { name: 'Rose', brand: 'Matilda' }), 'Rose | Matilda');
  assert.equal(renderTemplate(t, { category: 'Cakes' }), 'Cakes');
  assert.equal(renderTemplate('{name} - {brand}', { name: 'A-line', brand: 'B' }), 'A-line - B');
});

test('addresses carry country and language', () => {
  assert.equal(storefrontPath('en', 'HOME'), '/');
  assert.equal(storefrontPath('ar', 'PRODUCT', 'ورد'), '/ar/product/%D9%88%D8%B1%D8%AF');
  assert.equal(storefrontPath('en', 'CATEGORY', 'roses'), '/roses');
  assert.equal(storefrontPath('ar', 'PAGE', 'our-story'), '/ar/our-story');
  assert.equal(hreflangCode('ar', 'ae'), 'ar-AE');
});

test('settings refuse unknown template keys and script links', () => {
  const base = {
    titleTemplates: {},
    defaultDescription: null,
    organization: null,
    baseUpdatedAt: null,
  };
  assert.ok(seoSettingSaveSchema.safeParse(base).success);
  assert.ok(!seoSettingSaveSchema.safeParse({ ...base, titleTemplates: { CART: 'x' } }).success);
  const organization = { sameAs: ['javascript:alert(1)'] };
  assert.ok(!seoSettingSaveSchema.safeParse({ ...base, organization }).success);
});

test('addresses have one spelling', () => {
  assert.equal(normalizeSitePath('/product/rose/?utm=1#top'), '/product/rose');
  assert.equal(normalizeSitePath('/'), '/');
  assert.equal(normalizeSitePath('//a//b/'), '/a/b');
  const arabic = '/ar/product/ورد';
  assert.equal(normalizeSitePath(arabic), normalizeSitePath(encodeURI(arabic)));
  assert.equal(normalizeSitePath(arabic), storefrontPath('ar', 'PRODUCT', 'ورد'));
  assert.equal(normalizeSitePath('/a%ZZ b'), '/a%25ZZ%20b');
});
