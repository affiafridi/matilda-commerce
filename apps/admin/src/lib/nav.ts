/**
 * Navigation model (docs/ADMIN-REBUILD-PLAN.md section 3): eight sidebar sections and the Settings
 * hub. An item appears only when the person holds its permission in at least one assignment, and a
 * section only when it has an item. This is a convenience: every API call is still authorized by the
 * server.
 */
export type NavIcon =
  | 'home'
  | 'orders'
  | 'products'
  | 'inventory'
  | 'customers'
  | 'finance'
  | 'reports'
  | 'marketing'
  | 'content'
  | 'seo';

export interface NavItem {
  id: string;
  label: string;
  href: string;
  /** Permission needed to see the item (any one of a list); omitted = every signed-in staff member. */
  permission?: string | readonly string[];
}

export interface NavSection {
  id: string;
  label: string;
  icon: NavIcon;
  items: NavItem[];
}

export interface SettingsGroup {
  id: string;
  label: string;
  items: NavItem[];
}

export interface Nav {
  sections: NavSection[];
  settings: SettingsGroup[];
}

const item = (
  id: string,
  label: string,
  href: string,
  permission?: string | readonly string[],
): NavItem => ({
  id,
  label,
  href,
  ...(permission ? { permission } : {}),
});

export const NAV: Nav = {
  sections: [
    { id: 'home', label: 'Home', icon: 'home', items: [item('home', 'Home', '/')] },
    {
      id: 'orders',
      label: 'Orders',
      icon: 'orders',
      items: [
        item('orders', 'All orders', '/orders', 'orders.view'),
        item('new-order', 'New order', '/orders/new', 'orders.create'),
        item('production', 'Production', '/production', 'production.view'),
        item('deliveries', 'Deliveries', '/deliveries', 'delivery.view'),
        // Refunds and Documents moved to Finance (docs/PHASE-9-PLAN.md section 8); an order's
        // page still shows its own refunds and documents.
        item('messages', 'Messages', '/messages', 'notifications.view'),
      ],
    },
    {
      id: 'products',
      label: 'Products',
      icon: 'products',
      items: [
        item('products', 'All products', '/products', 'products.view'),
        item('categories', 'Categories', '/categories', 'products.view'),
        item('collections', 'Collections', '/collections', 'products.view'),
        item('tags', 'Tags', '/tags', 'products.view'),
        item('attributes', 'Attributes', '/attributes', 'products.view'),
        item('extras', 'Extras', '/extras', 'products.view'),
        item('media', 'Media library', '/media', 'media.manage'),
        item('reviews', 'Reviews', '/reviews', 'reviews.view'),
      ],
    },
    {
      id: 'inventory',
      label: 'Inventory',
      icon: 'inventory',
      items: [
        item('stock', 'Stock', '/stock', 'inventory.view'),
        item('transfers', 'Transfers', '/transfers', 'inventory.view'),
        item('reservations', 'Reservations', '/reservations', 'inventory.view'),
      ],
    },
    {
      id: 'customers',
      label: 'Customers',
      icon: 'customers',
      items: [item('customers', 'Customers', '/customers', 'customers.view')],
    },
    {
      id: 'finance',
      label: 'Finance',
      icon: 'finance',
      items: [
        item('finance-transactions', 'Transactions', '/finance/transactions', 'finance.view'),
        item('finance-cash', 'Cash from riders', '/finance/cash', ['finance.cash', 'finance.view']),
        item('finance-day-close', 'Day close', '/finance/day-close', [
          'finance.cash',
          'finance.view',
        ]),
        item('refunds', 'Refunds', '/refunds', 'refunds.create'),
        item('documents', 'Documents', '/documents', 'documents.view'),
        item('finance-exports', 'Exports', '/finance/exports', ['finance.export', 'orders.export']),
      ],
    },
    {
      id: 'reports',
      label: 'Reports',
      icon: 'reports',
      items: [
        item('report-sales', 'Sales', '/reports/sales-summary', 'finance.view'),
        item('report-money', 'Money received', '/reports/money-received', 'finance.view'),
        item('report-outstanding', 'Outstanding', '/reports/outstanding', 'finance.view'),
        item('report-refunds', 'Refunds', '/reports/refunds', 'finance.view'),
        item('report-tax', 'Tax', '/reports/tax', 'finance.view'),
        item('report-cash-days', 'Cash and day close', '/reports/cash-days', 'finance.view'),
        item('report-deliveries', 'Deliveries', '/reports/deliveries', 'reports.view'),
        item('report-riders', 'Riders', '/reports/riders', 'reports.view'),
        item('report-orders', 'Orders and slots', '/reports/orders', 'reports.view'),
        item('report-production', 'Production', '/reports/production', 'reports.view'),
        item('report-products', 'Products', '/reports/products', 'reports.view'),
        item('report-customers', 'Customers', '/reports/customers', 'reports.view'),
        item('report-channels', 'Channels', '/reports/channels', 'reports.view'),
        item('report-order-value', 'Order value', '/reports/order-value', 'reports.view'),
      ],
    },
    {
      id: 'marketing',
      label: 'Marketing',
      icon: 'marketing',
      items: [
        item('promotions', 'Promotions and coupons', '/promotions', 'promotions.view'),
        item('campaigns', 'Campaigns', '/campaigns', 'marketing.view'),
      ],
    },
    {
      id: 'content',
      label: 'Content',
      icon: 'content',
      items: [
        item('content-pages', 'Pages and blog', '/content/pages', 'cms.view'),
        item('content-blog-categories', 'Blog categories', '/content/blog-categories', 'cms.view'),
        item('content-banners', 'Banners', '/content/banners', 'cms.view'),
        item('content-menus', 'Menus and footer', '/content/menus', 'cms.view'),
      ],
    },
    {
      id: 'seo',
      label: 'Search & SEO',
      icon: 'seo',
      items: [
        item('seo-checks', 'Search checks', '/seo/checks', 'seo.view'),
        item('seo-redirects', 'Redirects', '/seo/redirects', 'seo.view'),
        item('seo-feeds', 'Product feed and robots', '/seo/feeds', 'seo.view'),
        item('seo-settings', 'Search settings', '/seo/settings', 'seo.view'),
      ],
    },
  ],
  settings: [
    {
      id: 'store',
      label: 'Store',
      items: [
        item('brands', 'Brands and domains', '/brands', 'brands.view'),
        item('markets', 'Markets', '/markets', 'markets.view'),
        item('branches', 'Branches', '/branches', 'branches.view'),
        item('payment-settings', 'Payments', '/payment-settings', 'payments.view'),
      ],
    },
    {
      id: 'delivery',
      label: 'Delivery',
      items: [
        // The checklist comes first: it says which of the pages below still need something.
        item('delivery-setup', 'Delivery setup', '/delivery/setup', 'delivery.view'),
        item('delivery-zones', 'Areas and zones', '/delivery/zones', 'delivery.view'),
        item('delivery-methods', 'Fees and methods', '/delivery/methods', 'delivery.view'),
        item('delivery-slots', 'Time slots', '/delivery/slots', 'delivery.view'),
        item('delivery-restrictions', 'Restrictions', '/delivery/restrictions', 'delivery.view'),
        item('delivery-calendar', 'Branch calendar', '/delivery/calendar', 'branches.view'),
        item('delivery-assignment', 'Branch assignment', '/delivery/assignment', 'delivery.view'),
      ],
    },
    {
      id: 'team',
      label: 'Team',
      items: [
        item('employees', 'Employees', '/employees', 'users.view'),
        item('roles', 'Roles and permissions', '/roles', 'roles.view'),
        item('audit', 'Audit log', '/audit-log', 'audit.view'),
      ],
    },
    {
      id: 'other',
      label: 'Other',
      items: [
        item('features', 'Features on or off', '/features', 'features.manage'),
        item('email', 'Email sending (SMTP)', '/email', 'email.view'),
        item('tracking', 'Tracking and cookies', '/tracking', 'tracking.view'),
        item('security', 'Your account and security', '/account/security'),
      ],
    },
  ],
};

export function visibleNav(held: ReadonlySet<string>, nav: Nav = NAV): Nav {
  const allowed = <T extends { items: NavItem[] }>(groups: T[]): T[] =>
    groups
      .map((g) => ({
        ...g,
        items: g.items.filter((i) =>
          !i.permission
            ? true
            : typeof i.permission === 'string'
              ? held.has(i.permission)
              : i.permission.some((p) => held.has(p)),
        ),
      }))
      .filter((g) => g.items.length > 0);
  return { sections: allowed(nav.sections), settings: allowed(nav.settings) };
}

const matches = (href: string, pathname: string) =>
  href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);

/**
 * Which sidebar entry the address belongs to. The longest matching address wins, so `/orders/new`
 * is "New order" and `/orders/123` is "All orders".
 */
export function activeNav(
  pathname: string,
  nav: Nav = NAV,
): { sectionId: string | null; itemId: string | null } {
  const candidates = [
    ...nav.sections.flatMap((s) => s.items.map((i) => ({ sectionId: s.id, item: i }))),
    ...nav.settings.flatMap((g) => g.items.map((i) => ({ sectionId: 'settings', item: i }))),
  ]
    .filter((c) => matches(c.item.href, pathname))
    .sort((a, b) => b.item.href.length - a.item.href.length);
  const best = candidates[0];
  if (best) return { sectionId: best.sectionId, itemId: best.item.id };
  return { sectionId: matches('/settings', pathname) ? 'settings' : null, itemId: null };
}
