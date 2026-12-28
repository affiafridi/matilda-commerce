import {
  ALL_PERMISSION_KEYS,
  PERMISSION_CATALOG,
  isCatalogPermission,
  isSensitivePermission,
} from './catalog';
import { ROLE_TEMPLATES, SUPER_ADMIN_SYSTEM_KEY } from './role-templates';

describe('permission catalog', () => {
  it('has unique, well-formed resource.action keys', () => {
    const keys = PERMISSION_CATALOG.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(/^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/);
  });

  it('has the Phase 5 commerce keys, with payment gateway changes sensitive', () => {
    for (const k of ['orders.view', 'promotions.view', 'promotions.manage', 'payments.view']) {
      expect(isCatalogPermission(k)).toBe(true);
    }
    expect(isSensitivePermission('payments.view')).toBe(false);
    expect(isSensitivePermission('settings.manage_payments')).toBe(true);
  });

  it('flags the sensitive keys named in the plan', () => {
    for (const k of [
      'refunds.approve',
      'settings.manage_payments',
      'finance.export',
      'roles.manage',
      'users.manage',
    ]) {
      expect(isSensitivePermission(k)).toBe(true);
    }
    expect(isSensitivePermission('products.view')).toBe(false);
    expect(isCatalogPermission('nope.nope')).toBe(false);
  });
});

describe('catalog permissions (Phase 3)', () => {
  it('defines the catalog keys the product engine relies on', () => {
    for (const k of [
      'products.view',
      'products.create',
      'products.edit',
      'products.delete',
      'products.publish',
      'pricing.edit',
      'taxonomy.manage',
      'media.manage',
    ]) {
      expect(isCatalogPermission(k)).toBe(true);
    }
  });

  it('grants catalog management only to the Catalog Manager and the Super Admin, read access more widely', () => {
    const holders = (key: string) =>
      ROLE_TEMPLATES.filter((t) => (t.permissions as readonly string[]).includes(key)).map(
        (t) => t.systemKey,
      );
    for (const key of ['products.create', 'products.edit', 'products.delete', 'taxonomy.manage']) {
      expect(holders(key).sort()).toEqual(['catalog_manager', SUPER_ADMIN_SYSTEM_KEY].sort());
    }
    expect(holders('pricing.edit').sort()).toEqual(
      ['catalog_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
    expect(holders('products.publish').sort()).toEqual(
      ['catalog_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
    expect(holders('products.view')).toEqual(
      expect.arrayContaining(['branch_manager', 'catalog_manager', 'inventory_manager']),
    );
  });
});

describe('role templates', () => {
  const byKey = new Map(ROLE_TEMPLATES.map((t) => [t.systemKey, t]));

  it('defines exactly the 12 approved roles with unique keys and names', () => {
    expect(ROLE_TEMPLATES).toHaveLength(12);
    expect(byKey.size).toBe(12);
    expect(new Set(ROLE_TEMPLATES.map((t) => t.name)).size).toBe(12);
  });

  it('only references catalog permissions, without duplicates', () => {
    for (const t of ROLE_TEMPLATES) {
      expect(new Set(t.permissions).size).toBe(t.permissions.length);
      for (const p of t.permissions) expect(isCatalogPermission(p)).toBe(true);
    }
  });

  it('gives the Super Admin template the whole catalog', () => {
    expect([...byKey.get(SUPER_ADMIN_SYSTEM_KEY)!.permissions].sort()).toEqual(
      [...ALL_PERMISSION_KEYS].sort(),
    );
  });

  it('keeps administration and payment secrets with the Super Admin by default', () => {
    for (const t of ROLE_TEMPLATES) {
      if (t.systemKey === SUPER_ADMIN_SYSTEM_KEY) continue;
      for (const p of [
        'roles.manage',
        'users.manage',
        'settings.manage_payments',
        'brands.manage',
        'integrations.manage',
      ]) {
        expect(t.permissions as readonly string[]).not.toContain(p);
      }
    }
  });

  it('keeps riders and production staff away from prices, customers and money', () => {
    for (const key of ['delivery_rider', 'production_staff']) {
      const perms = byKey.get(key)!.permissions as readonly string[];
      for (const p of ['pricing.edit', 'customers.view', 'finance.view', 'refunds.create']) {
        expect(perms).not.toContain(p);
      }
    }
  });

  it('separates refund approval from refund requests (finance only)', () => {
    const approvers = ROLE_TEMPLATES.filter((t) =>
      (t.permissions as readonly string[]).includes('refunds.approve'),
    ).map((t) => t.systemKey);
    expect(approvers.sort()).toEqual(['finance_manager', SUPER_ADMIN_SYSTEM_KEY].sort());
  });
});

describe('order management permissions (Phase 6)', () => {
  const byKey = new Map(ROLE_TEMPLATES.map((t) => [t.systemKey, t]));
  const holders = (key: string) =>
    ROLE_TEMPLATES.filter((t) => (t.permissions as readonly string[]).includes(key)).map(
      (t) => t.systemKey,
    );

  it('defines the new keys, with price overrides sensitive', () => {
    for (const k of [
      'orders.assign',
      'orders.override_price',
      'orders.export',
      'production.assign',
      'documents.view',
      'documents.issue',
      'notifications.view',
      'customers.notes',
    ]) {
      expect(isCatalogPermission(k)).toBe(true);
    }
    expect(isSensitivePermission('orders.override_price')).toBe(true);
    expect(isSensitivePermission('documents.issue')).toBe(false);
  });

  it('keeps price overrides with the Super Admin until the owner names a role', () => {
    expect(holders('orders.override_price')).toEqual([SUPER_ADMIN_SYSTEM_KEY]);
  });

  it('lets only management and finance issue documents', () => {
    expect(holders('documents.issue').sort()).toEqual(
      ['finance_manager', 'operations_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
  });

  it('keeps production staff and riders away from documents, notes and assignment', () => {
    for (const key of ['delivery_rider', 'production_staff']) {
      const perms = byKey.get(key)!.permissions as readonly string[];
      for (const p of [
        'documents.view',
        'customers.notes',
        'orders.assign',
        'production.assign',
        'orders.export',
      ]) {
        expect(perms).not.toContain(p);
      }
    }
  });

  it('lets coordinators and branch managers assign work, and only management export orders', () => {
    expect(holders('orders.assign')).toEqual(
      expect.arrayContaining(['order_coordinator', 'branch_manager', 'operations_manager']),
    );
    expect(holders('orders.export').sort()).toEqual(
      ['operations_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
  });
});

describe('content and marketing permissions (Phase 7)', () => {
  const holders = (key: string) =>
    ROLE_TEMPLATES.filter((t) => (t.permissions as readonly string[]).includes(key))
      .map((t) => t.systemKey)
      .sort();

  it('defines the new keys, with sending and tracking changes sensitive', () => {
    for (const k of ['marketing.view', 'marketing.edit', 'marketing.send', 'tracking.view']) {
      expect(isCatalogPermission(k)).toBe(true);
    }
    expect(isSensitivePermission('marketing.send')).toBe(true);
    expect(isSensitivePermission('tracking.manage')).toBe(true);
    expect(isSensitivePermission('marketing.edit')).toBe(false);
  });

  it('lets only marketing send campaigns, and only the Super Admin change tracking', () => {
    expect(holders('marketing.send')).toEqual(
      ['marketing_seo_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
    expect(holders('tracking.manage')).toEqual([SUPER_ADMIN_SYSTEM_KEY]);
    expect(holders('cms.publish')).toEqual(
      ['marketing_seo_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
  });
});

describe('finance and reporting permissions (Phase 9)', () => {
  const holders = (key: string) =>
    ROLE_TEMPLATES.filter((t) => (t.permissions as readonly string[]).includes(key))
      .map((t) => t.systemKey)
      .sort();

  it('defines the new keys, with reconciling and every export sensitive', () => {
    for (const k of ['finance.cash', 'finance.reconcile', 'reports.view']) {
      expect(isCatalogPermission(k)).toBe(true);
    }
    expect(isSensitivePermission('finance.reconcile')).toBe(true);
    expect(isSensitivePermission('finance.export')).toBe(true);
    expect(isSensitivePermission('orders.export')).toBe(true);
    expect(isSensitivePermission('finance.cash')).toBe(false);
  });

  it('lets branch managers count cash, and only finance approve differences', () => {
    expect(holders('finance.cash')).toEqual(
      ['branch_manager', 'finance_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
    expect(holders('finance.reconcile')).toEqual(
      ['finance_manager', SUPER_ADMIN_SYSTEM_KEY].sort(),
    );
  });

  it('keeps money figures from riders, production staff and coordinators', () => {
    for (const key of ['delivery_rider', 'production_staff', 'order_coordinator']) {
      const perms = ROLE_TEMPLATES.find((t) => t.systemKey === key)!
        .permissions as readonly string[];
      for (const p of ['finance.view', 'finance.cash', 'finance.reconcile', 'finance.export']) {
        expect(perms).not.toContain(p);
      }
    }
  });
});
