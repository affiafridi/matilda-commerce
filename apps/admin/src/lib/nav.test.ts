import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Nav, NAV, activeNav, visibleNav } from './nav.ts';

const sample: Nav = {
  sections: [
    {
      id: 's',
      label: 'S',
      icon: 'home',
      items: [
        { id: 'a', label: 'A', href: '/a', permission: 'brands.view' },
        { id: 'b', label: 'B', href: '/b', permission: 'roles.view' },
        { id: 'd', label: 'D', href: '/d' },
      ],
    },
    {
      id: 'empty',
      label: 'E',
      icon: 'home',
      items: [{ id: 'x', label: 'X', href: '/x', permission: 'x.view' }],
    },
  ],
  settings: [
    { id: 'g', label: 'G', items: [{ id: 'y', label: 'Y', href: '/y', permission: 'y.view' }] },
  ],
};

test('shows only the items the person holds, and drops empty sections and groups', () => {
  const nav = visibleNav(new Set(['brands.view']), sample);
  assert.deepEqual(
    nav.sections.map((s) => s.id),
    ['s'],
  );
  assert.deepEqual(
    nav.sections[0]?.items.map((i) => i.id),
    ['a', 'd'],
  );
  assert.deepEqual(nav.settings, []);
});

test('a person with no permissions still reaches Home and their own security page', () => {
  const nav = visibleNav(new Set());
  assert.deepEqual(
    [...nav.sections, ...nav.settings].flatMap((g) => g.items.map((i) => i.href)),
    ['/', '/account/security'],
  );
});

test('the most specific address decides what is highlighted', () => {
  assert.deepEqual(activeNav('/'), { sectionId: 'home', itemId: 'home' });
  assert.deepEqual(activeNav('/orders/new'), { sectionId: 'orders', itemId: 'new-order' });
  assert.deepEqual(activeNav('/orders/123'), { sectionId: 'orders', itemId: 'orders' });
  assert.deepEqual(activeNav('/deliveries'), { sectionId: 'orders', itemId: 'deliveries' });
  assert.deepEqual(activeNav('/delivery/zones'), {
    sectionId: 'settings',
    itemId: 'delivery-zones',
  });
  assert.deepEqual(activeNav('/settings'), { sectionId: 'settings', itemId: null });
});

test('every page has one entry, behind a permission key that exists', () => {
  const items = [...NAV.sections, ...NAV.settings].flatMap((g) => g.items);
  assert.equal(new Set(items.map((i) => i.href)).size, items.length);
  assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  for (const i of items) {
    // Creating pages and refunds are gated by their "create" key.
    for (const p of typeof i.permission === 'string' ? [i.permission] : (i.permission ?? [])) {
      assert.match(
        p,
        /^([a-z]+\.(view|manage)|(refunds|orders)\.create|finance\.cash|(finance|orders)\.export)$/,
      );
    }
  }
});
