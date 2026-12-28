import type { ReportKey } from '@matilda/validation';

/**
 * The all-brands view of a report (D9-04): each brand's report is built on its own, then its
 * headline figures are laid side by side and added up. Figures are only added within one currency
 * and one kind of row; averages, percentages and rates are never added (they are shown per brand).
 */

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The part of each report holding its headline figures; null when there is nothing to add up. */
export const HEADLINE: Record<ReportKey, string | null> = {
  'sales-summary': 'totals',
  'money-received': 'totals',
  outstanding: 'summary',
  refunds: 'byStatus',
  tax: 'totals',
  'cash-days': 'branches',
  deliveries: 'totals',
  riders: null,
  orders: 'totals',
  production: 'totals',
  products: null,
  customers: 'totals',
  channels: 'bySource',
  'order-value': 'totals',
};

/** Figures that cannot be added across brands. */
const NOT_ADDITIVE = /^average|Percent$|Rate(Bps)?$|PerOrder$/;
/** Ids and names belong to one brand and never group rows across brands. */
const BRAND_OWN = /(Id|Name|name)$/;

/** The headline rows of one brand's report, scalar values only. */
export function headlineRows(report: ReportKey, result: Row): Row[] {
  const part = HEADLINE[report];
  if (!part) return [];
  const value = result[part];
  const rows = Array.isArray(value) ? value.filter(isRow) : isRow(value) ? [value] : [];
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).filter(
        ([k, v]) =>
          !BRAND_OWN.test(k) &&
          (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'),
      ),
    ),
  );
}

/**
 * Adds rows of several brands: rows with the same text fields (currency, method, status) are one
 * group; their additive numbers are summed. A group never mixes currencies.
 */
export function combineRows(rows: readonly Row[]): Row[] {
  const groups = new Map<string, Row>();
  for (const row of rows) {
    const labels = Object.entries(row).filter(
      ([, v]) => typeof v === 'string' || typeof v === 'boolean',
    );
    const key = JSON.stringify(labels);
    let group = groups.get(key);
    if (!group) {
      group = Object.fromEntries(labels);
      groups.set(key, group);
    }
    for (const [k, v] of Object.entries(row)) {
      if (typeof v !== 'number' || NOT_ADDITIVE.test(k)) continue;
      group[k] = (typeof group[k] === 'number' ? group[k] : 0) + v;
    }
  }
  return [...groups.values()];
}
