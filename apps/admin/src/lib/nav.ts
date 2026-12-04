/**
 * Navigation model (docs/design/admin-brief.html section 3). Items appear only when the module
 * exists (`built`) and the person holds the permission in at least one assignment. This is a
 * convenience: every API call is still authorized by the server.
 */
export type NavIcon =
  | 'home'
  | 'brands'
  | 'markets'
  | 'branches'
  | 'customers'
  | 'employees'
  | 'roles'
  | 'audit'
  | 'products'
  | 'taxonomy'
  | 'attributes'
  | 'media'
  | 'stock'
  | 'transfers'
  | 'reservations'
  | 'zones'
  | 'methods'
  | 'slots'
  | 'restrictions'
  | 'calendar'
  | 'assignment'
  | 'setup'
  | 'orders'
  | 'promotions'
  | 'payments'
  | 'production'
  | 'deliveries'
  | 'refunds'
  | 'messages'
  | 'documents'
  | 'pages'
  | 'blog'
  | 'banners'
  | 'menus'
  | 'seoChecks'
  | 'seoSettings'
  | 'redirects'
  | 'feeds'
  | 'tracking'
  | 'campaigns';

export interface NavItem {
  id: string;
  label: string;
  href: string;
  icon: NavIcon;
  /** Permission needed to see the item; omitted = every signed-in staff member. */
  permission?: string;
  /** False until the screen ships (Phase 2 step 2.10); unbuilt items are never rendered. */
  built: boolean;
}

export interface NavGroup {
  id: string;
  label: string | null;
  items: NavItem[];
}

export const NAV: readonly NavGroup[] = [
  {
    id: 'main',
    label: null,
    items: [{ id: 'home', label: 'Home', href: '/', icon: 'home', built: true }],
  },
  {
    id: 'operations',
    label: 'Operations',
    items: [
      {
        id: 'brands',
        label: 'Brands and domains',
        href: '/brands',
        icon: 'brands',
        permission: 'brands.view',
        built: true,
      },
      {
        id: 'markets',
        label: 'Markets',
        href: '/markets',
        icon: 'markets',
        permission: 'markets.view',
        built: true,
      },
      {
        id: 'branches',
        label: 'Branches',
        href: '/branches',
        icon: 'branches',
        permission: 'branches.view',
        built: true,
      },
    ],
  },
  {
    id: 'catalog',
    label: 'Catalog',
    items: [
      {
        id: 'products',
        label: 'Products',
        href: '/products',
        icon: 'products',
        permission: 'products.view',
        built: true,
      },
      {
        id: 'categories',
        label: 'Categories',
        href: '/categories',
        icon: 'taxonomy',
        permission: 'products.view',
        built: true,
      },
      {
        id: 'collections',
        label: 'Collections',
        href: '/collections',
        icon: 'taxonomy',
        permission: 'products.view',
        built: true,
      },
      {
        id: 'tags',
        label: 'Tags',
        href: '/tags',
        icon: 'taxonomy',
        permission: 'products.view',
        built: true,
      },
      {
        id: 'attributes',
        label: 'Attributes',
        href: '/attributes',
        icon: 'attributes',
        permission: 'products.view',
        built: true,
      },
      {
        id: 'media',
        label: 'Media library',
        href: '/media',
        icon: 'media',
        permission: 'media.manage',
        built: true,
      },
    ],
  },
  {
    id: 'inventory',
    label: 'Inventory',
    items: [
      {
        id: 'stock',
        label: 'Stock',
        href: '/stock',
        icon: 'stock',
        permission: 'inventory.view',
        built: true,
      },
      {
        id: 'transfers',
        label: 'Transfers',
        href: '/transfers',
        icon: 'transfers',
        permission: 'inventory.view',
        built: true,
      },
      {
        id: 'reservations',
        label: 'Reservations',
        href: '/reservations',
        icon: 'reservations',
        permission: 'inventory.view',
        built: true,
      },
    ],
  },
  {
    id: 'delivery',
    label: 'Delivery',
    items: [
      {
        id: 'delivery-setup',
        label: 'Delivery setup',
        href: '/delivery/setup',
        icon: 'setup',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'delivery-zones',
        label: 'Zones',
        href: '/delivery/zones',
        icon: 'zones',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'delivery-methods',
        label: 'Methods and fees',
        href: '/delivery/methods',
        icon: 'methods',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'delivery-slots',
        label: 'Delivery slots',
        href: '/delivery/slots',
        icon: 'slots',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'delivery-restrictions',
        label: 'Restrictions',
        href: '/delivery/restrictions',
        icon: 'restrictions',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'delivery-calendar',
        label: 'Branch calendar',
        href: '/delivery/calendar',
        icon: 'calendar',
        permission: 'branches.view',
        built: true,
      },
      {
        id: 'delivery-assignment',
        label: 'Branch assignment',
        href: '/delivery/assignment',
        icon: 'assignment',
        permission: 'delivery.view',
        built: true,
      },
    ],
  },
  {
    id: 'commerce',
    label: 'Commerce',
    items: [
      {
        id: 'orders',
        label: 'Orders',
        href: '/orders',
        icon: 'orders',
        permission: 'orders.view',
        built: true,
      },
      {
        id: 'production',
        label: 'Production',
        href: '/production',
        icon: 'production',
        permission: 'production.view',
        built: true,
      },
      {
        id: 'deliveries',
        label: 'Deliveries',
        href: '/deliveries',
        icon: 'deliveries',
        permission: 'delivery.view',
        built: true,
      },
      {
        id: 'refunds',
        label: 'Refunds',
        href: '/refunds',
        icon: 'refunds',
        permission: 'refunds.create',
        built: true,
      },
      {
        id: 'documents',
        label: 'Documents',
        href: '/documents',
        icon: 'documents',
        permission: 'documents.view',
        built: true,
      },
      {
        id: 'messages',
        label: 'Messages',
        href: '/messages',
        icon: 'messages',
        permission: 'notifications.view',
        built: true,
      },
      {
        id: 'promotions',
        label: 'Promotions',
        href: '/promotions',
        icon: 'promotions',
        permission: 'promotions.view',
        built: true,
      },
      {
        id: 'payment-settings',
        label: 'Payment settings',
        href: '/payment-settings',
        icon: 'payments',
        permission: 'payments.view',
        built: true,
      },
      {
        id: 'customers',
        label: 'Customers',
        href: '/customers',
        icon: 'customers',
        permission: 'customers.view',
        built: true,
      },
    ],
  },
  {
    id: 'content',
    label: 'Content',
    items: [
      {
        id: 'content-pages',
        label: 'Pages and blog',
        href: '/content/pages',
        icon: 'pages',
        permission: 'cms.view',
        built: true,
      },
      {
        id: 'content-blog-categories',
        label: 'Blog categories',
        href: '/content/blog-categories',
        icon: 'blog',
        permission: 'cms.view',
        built: true,
      },
      {
        id: 'content-banners',
        label: 'Banners',
        href: '/content/banners',
        icon: 'banners',
        permission: 'cms.view',
        built: true,
      },
      {
        id: 'content-menus',
        label: 'Menus and footer',
        href: '/content/menus',
        icon: 'menus',
        permission: 'cms.view',
        built: true,
      },
    ],
  },
  {
    id: 'marketing',
    label: 'Search and marketing',
    items: [
      {
        id: 'seo-checks',
        label: 'Search checks',
        href: '/seo/checks',
        icon: 'seoChecks',
        permission: 'seo.view',
        built: true,
      },
      {
        id: 'seo-settings',
        label: 'Search settings',
        href: '/seo/settings',
        icon: 'seoSettings',
        permission: 'seo.view',
        built: true,
      },
      {
        id: 'seo-redirects',
        label: 'Redirects',
        href: '/seo/redirects',
        icon: 'redirects',
        permission: 'seo.view',
        built: true,
      },
      {
        id: 'seo-feeds',
        label: 'Product feed and robots',
        href: '/seo/feeds',
        icon: 'feeds',
        permission: 'seo.view',
        built: true,
      },
      {
        id: 'tracking',
        label: 'Tracking',
        href: '/tracking',
        icon: 'tracking',
        permission: 'tracking.view',
        built: true,
      },
      {
        id: 'campaigns',
        label: 'Campaigns',
        href: '/campaigns',
        icon: 'campaigns',
        permission: 'marketing.view',
        built: true,
      },
    ],
  },
  {
    id: 'administration',
    label: 'Administration',
    items: [
      {
        id: 'employees',
        label: 'Employees',
        href: '/employees',
        icon: 'employees',
        permission: 'users.view',
        built: true,
      },
      {
        id: 'roles',
        label: 'Roles and permissions',
        href: '/roles',
        icon: 'roles',
        permission: 'roles.view',
        built: true,
      },
      {
        id: 'audit',
        label: 'Audit log',
        href: '/audit-log',
        icon: 'audit',
        permission: 'audit.view',
        built: true,
      },
    ],
  },
];

export function visibleNav(
  held: ReadonlySet<string>,
  groups: readonly NavGroup[] = NAV,
): NavGroup[] {
  return groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => i.built && (!i.permission || held.has(i.permission))),
    }))
    .filter((g) => g.items.length > 0);
}
