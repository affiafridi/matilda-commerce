/**
 * The reports of Phase 9 (steps 9.6 to 9.8) as the admin shows them: title, one line saying what
 * the report is for, the permission that opens it, and the parts of the answer to show, in order.
 * The API checks the permission; this only decides what to draw.
 */

export interface ReportPart {
  key: string;
  title: string;
  /** A short trend chart over the period, drawn from this numeric column. */
  chart?: string;
}

export interface ReportDef {
  key: string;
  title: string;
  lede: string;
  permission: 'finance.view' | 'reports.view';
  /** Day, week or month rows. */
  grouped: boolean;
  /** "Compared with" choice. */
  comparable: boolean;
  parts: ReportPart[];
  /** Offer customer details in the export. */
  personalData?: boolean;
}

export const REPORT_DEFS: ReportDef[] = [
  {
    key: 'sales-summary',
    title: 'Sales',
    lede: 'Orders confirmed in the period, with discounts, delivery, tax and refunds. Cancelled orders are kept apart.',
    permission: 'finance.view',
    grouped: true,
    comparable: true,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'comparison', title: 'Compared with' },
      { key: 'rows', title: 'By period', chart: 'totalMinor' },
    ],
  },
  {
    key: 'money-received',
    title: 'Money received',
    lede: 'Money actually taken and returned, by payment method and branch, from the money record.',
    permission: 'finance.view',
    grouped: true,
    comparable: true,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'comparison', title: 'Compared with' },
      { key: 'byMethod', title: 'By method' },
      { key: 'byBranch', title: 'By branch' },
      { key: 'rows', title: 'By period', chart: 'netMinor' },
    ],
  },
  {
    key: 'outstanding',
    title: 'Outstanding',
    lede: 'Orders that still owe money: unpaid, part paid, or cash on delivery not yet collected. Cash with riders is shown apart.',
    permission: 'finance.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'summary', title: 'Summary' },
      { key: 'cashWithRiders', title: 'Cash with riders' },
      { key: 'orders', title: 'Orders' },
    ],
  },
  {
    key: 'refunds',
    title: 'Refunds',
    lede: 'Refunds asked for in the period, how they were decided, and the most common reasons.',
    permission: 'finance.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'byStatus', title: 'By status' },
      { key: 'topReasons', title: 'Most common reasons' },
      { key: 'refunds', title: 'Refunds' },
    ],
  },
  {
    key: 'tax',
    title: 'Tax',
    lede: 'Tax on invoices less tax on credit notes, ready for your accountant. It is not a tax filing.',
    permission: 'finance.view',
    grouped: true,
    comparable: false,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'rows', title: 'By period', chart: 'netTaxMinor' },
      { key: 'markets', title: 'Tax settings' },
    ],
  },
  {
    key: 'cash-days',
    title: 'Cash and day close',
    lede: 'Closed and open branch days, and differences found when cash was counted.',
    permission: 'finance.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'branches', title: 'By branch' },
      { key: 'daysNotClosed', title: 'Days with cash not closed' },
      { key: 'handoverDifferences', title: 'Count differences' },
      { key: 'closedDays', title: 'Closed days' },
    ],
  },
  {
    key: 'deliveries',
    title: 'Deliveries',
    lede: 'Delivery trips finished in the period: delivered, failed, on time and how long they took.',
    permission: 'reports.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'byBranch', title: 'By branch' },
      { key: 'byArea', title: 'By area' },
      { key: 'byRider', title: 'By rider' },
      { key: 'failureReasons', title: 'Why deliveries failed' },
    ],
  },
  {
    key: 'riders',
    title: 'Riders',
    lede: 'Each rider’s trips, on-time share and cash still held.',
    permission: 'reports.view',
    grouped: false,
    comparable: false,
    parts: [{ key: 'riders', title: 'Riders' }],
  },
  {
    key: 'orders',
    title: 'Orders and slots',
    lede: 'Orders placed, their status, cancellations, the busiest times and how full the delivery slots were.',
    permission: 'reports.view',
    grouped: true,
    comparable: false,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'rows', title: 'By period', chart: 'orders' },
      { key: 'byStatus', title: 'By status' },
      { key: 'byBranch', title: 'By branch' },
      { key: 'cancelReasons', title: 'Why orders were cancelled' },
      { key: 'slots', title: 'Slots' },
      { key: 'busyTimes', title: 'Busy times' },
    ],
  },
  {
    key: 'production',
    title: 'Production',
    lede: 'Work made in the period: ready on time, late or overdue, and how long it waited and took.',
    permission: 'reports.view',
    grouped: true,
    comparable: false,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'byBranch', title: 'By branch' },
      { key: 'rows', title: 'By period', chart: 'tasks' },
    ],
  },
  {
    key: 'products',
    title: 'Products',
    lede: 'What sold, best first: products, sizes, extras, categories and collections.',
    permission: 'reports.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'products', title: 'Products' },
      { key: 'sizes', title: 'Sizes' },
      { key: 'extras', title: 'Extras' },
      { key: 'gifts', title: 'Gifts' },
      { key: 'categories', title: 'Categories' },
      { key: 'collections', title: 'Collections' },
    ],
  },
  {
    key: 'customers',
    title: 'Customers',
    lede: 'New and returning customers, repeat buyers and top customers. Names show only to people who may view customers.',
    permission: 'reports.view',
    grouped: true,
    comparable: false,
    personalData: true,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'rows', title: 'By period', chart: 'orders' },
      { key: 'topCustomers', title: 'Top customers' },
    ],
  },
  {
    key: 'channels',
    title: 'Channels',
    lede: 'Orders by how they were taken, where website shoppers came from, and which promotions were used.',
    permission: 'reports.view',
    grouped: false,
    comparable: false,
    parts: [
      { key: 'bySource', title: 'By channel' },
      { key: 'websiteOrigins', title: 'Where website shoppers came from' },
      { key: 'promotions', title: 'Promotions and coupons' },
    ],
  },
  {
    key: 'order-value',
    title: 'Order value',
    lede: 'Average order value and items per order, by channel and branch.',
    permission: 'reports.view',
    grouped: true,
    comparable: false,
    parts: [
      { key: 'totals', title: 'Totals' },
      { key: 'rows', title: 'By period', chart: 'averageOrderMinor' },
      { key: 'bySource', title: 'By channel' },
      { key: 'byBranch', title: 'By branch' },
    ],
  },
];

export const reportDef = (key: string) => REPORT_DEFS.find((r) => r.key === key) ?? null;

/** Column headings: "averageOrderMinor" → "Average order", known words made plain. */
const HEADINGS: Record<string, string> = {
  bucket: 'Period',
  currencyCode: 'Currency',
  branchId: 'Branch',
  riderStaffId: 'Rider',
  orderNumber: 'Order',
  onTimePercent: 'On time %',
  averageMinutesOut: 'Minutes out (avg)',
  averageMinutesWaiting: 'Minutes waiting (avg)',
  averageMinutesPreparing: 'Minutes preparing (avg)',
  grossMinor: 'Goods',
  netSalesMinor: 'Net sales',
  totalMinor: 'Total',
  ordersTotal: 'Orders listed',
  owingKind: 'Owing',
};
export function heading(key: string): string {
  if (HEADINGS[key]) return HEADINGS[key];
  const words = key
    .replace(/Minor$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Columns never shown as such: ids are replaced by names or links. */
export const HIDDEN_COLUMNS = new Set([
  'orderId',
  'customerId',
  'marketId',
  'productId',
  'variationId',
  'categoryId',
  'collectionId',
  'promotionId',
  'areaId',
  'id',
]);
