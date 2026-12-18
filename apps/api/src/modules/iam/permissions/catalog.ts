import { type PermissionKey, permissionKey } from '../permission-key';

/**
 * The single permission catalog (docs/ROLES-AND-PERMISSIONS.md). Keys for features that do not exist
 * yet are defined now so later phases only attach endpoints. Synced into the `permission` table by
 * `syncAccessControl`. Sensitive keys require step-up authentication (enforced from step 2.6).
 */
interface PermissionDef {
  readonly key: string;
  readonly group: string;
  readonly description: string;
  readonly sensitive?: true;
}

const def = (
  group: string,
  action: string,
  description: string,
  sensitive?: true,
): PermissionDef => ({
  key: `${group}.${action}`,
  group,
  description,
  ...(sensitive && { sensitive }),
});

export const PERMISSION_DEFS = [
  // Platform structure (functional in Phase 2)
  def('brands', 'view', 'View brands and their domains'),
  def('brands', 'manage', 'Create and edit brands and domains', true),
  def('markets', 'view', 'View markets'),
  def('markets', 'manage', 'Create and edit markets, currencies and languages', true),
  def('branches', 'view', 'View branches'),
  def('branches', 'manage', 'Create and edit branches and their market links', true),
  def('branches', 'calendar', 'Edit opening hours and closures of a branch'),
  def('users', 'view', 'View staff users and their assignments'),
  def('users', 'manage', 'Invite, suspend and assign roles to staff', true),
  def('roles', 'view', 'View roles and permissions'),
  def('roles', 'manage', 'Create, edit, clone and delete custom roles', true),
  def('audit', 'view', 'View the audit log'),
  def('settings', 'view', 'View settings'),
  def('settings', 'manage', 'Change settings'),
  def('settings', 'manage_payments', 'Manage payment gateway configuration', true),
  def('customers', 'view', 'View customers'),
  def('customers', 'edit', 'Edit customer records'),
  def('customers', 'notes', 'Add internal notes to customers'),
  // Catalog
  def('products', 'view', 'View products'),
  def('products', 'create', 'Create products'),
  def('products', 'edit', 'Edit products'),
  def('products', 'delete', 'Delete products'),
  def('products', 'publish', 'Publish and unpublish products'),
  def('pricing', 'edit', 'Edit prices'),
  def('taxonomy', 'manage', 'Manage categories, collections, tags and attributes'),
  // Orders and fulfilment
  def('orders', 'view', 'View orders'),
  def('orders', 'create', 'Create orders on behalf of customers'),
  def('orders', 'edit', 'Edit orders'),
  def('orders', 'cancel', 'Cancel orders'),
  def('orders', 'assign', 'Assign orders to branches and production staff'),
  def(
    'orders',
    'override_price',
    'Override prices, discounts and delivery fees on manual orders',
    true,
  ),
  def('orders', 'export', 'Export orders', true),
  def('refunds', 'create', 'Request refunds'),
  def('refunds', 'approve', 'Approve refunds', true),
  def('production', 'view', 'View production tasks'),
  def('production', 'update', 'Update production status'),
  def('production', 'assign', 'Assign production tasks to staff'),
  def('inventory', 'view', 'View stock'),
  def('inventory', 'adjust', 'Adjust stock'),
  def('inventory', 'transfer', 'Transfer stock between branches'),
  def('delivery', 'view', 'View delivery configuration and assignments'),
  def(
    'delivery',
    'manage',
    'Manage zones, charges, slots, restrictions and assignment rules',
    true,
  ),
  def('delivery', 'assign', 'Assign deliveries to riders'),
  def('delivery', 'update', 'Update status of assigned deliveries'),
  // Finance
  def('finance', 'view', 'View money reports, the money record (ledger) and day closes'),
  def('finance', 'export', 'Export financial data', true),
  def('finance', 'cash', "Count riders' cash handovers and close a branch day"),
  def(
    'finance',
    'reconcile',
    'Approve cash differences, make corrections and reopen a closed day',
    true,
  ),
  def('payments', 'view', 'View payment attempts and masked gateway settings'),
  def('documents', 'view', 'View invoices, receipts and credit notes'),
  def('documents', 'issue', 'Issue invoices, receipts and credit notes'),
  // Marketing and content
  def('promotions', 'view', 'View promotions'),
  def('promotions', 'manage', 'Manage promotions and coupons'),
  def('seo', 'view', 'View SEO data'),
  def('seo', 'edit', 'Edit SEO data'),
  def('seo', 'publish', 'Publish SEO changes'),
  def('cms', 'view', 'View content'),
  def('cms', 'edit', 'Edit content'),
  def('cms', 'publish', 'Publish content'),
  def('media', 'manage', 'Manage the media library'),
  def('marketing', 'view', 'View campaigns and their results'),
  def('marketing', 'edit', 'Prepare campaigns and abandoned-cart reminders'),
  def('marketing', 'send', 'Send or schedule campaigns to customers', true),
  def('tracking', 'view', 'View analytics and pixel settings'),
  def('tracking', 'manage', 'Change analytics, pixel and server event settings', true),
  def('reviews', 'moderate', 'Moderate reviews'),
  def('notifications', 'view', 'View the notification log'),
  def('notifications', 'manage', 'Manage notification templates'),
  def('reviews', 'view', 'View product reviews'),
  def('features', 'manage', 'Switch storefront features on or off for a brand', true),
  def('email', 'view', 'View email settings and staff alerts'),
  def('email', 'manage', 'Change email sending (SMTP), sender, look and staff alerts', true),
  def('reports', 'view', 'View operations and sales reports (no money received or tax)'),
  def('integrations', 'manage', 'Manage integrations and API credentials', true),
] as const satisfies readonly PermissionDef[];

export type CatalogPermission = (typeof PERMISSION_DEFS)[number]['key'];

export interface CatalogEntry {
  key: PermissionKey;
  group: string;
  description: string;
  sensitive: boolean;
}

export const PERMISSION_CATALOG: readonly CatalogEntry[] = PERMISSION_DEFS.map((d) => ({
  key: permissionKey(d.key),
  group: d.group,
  description: d.description,
  sensitive: 'sensitive' in d,
}));

export const ALL_PERMISSION_KEYS: readonly CatalogPermission[] = PERMISSION_DEFS.map((d) => d.key);

const KEYS = new Set<string>(ALL_PERMISSION_KEYS);
const SENSITIVE = new Set<string>(PERMISSION_CATALOG.filter((p) => p.sensitive).map((p) => p.key));

export const isCatalogPermission = (key: string): key is CatalogPermission => KEYS.has(key);
export const isSensitivePermission = (key: string): boolean => SENSITIVE.has(key);
