import type { ReportFilter } from '@matilda/validation';

/**
 * Period arithmetic of reports (Phase 9, D9-02). Days are market-local calendar dates `YYYY-MM-DD`;
 * both ends of a period are included. Pure functions, so they are tested without a database.
 */

const DAY_MS = 86_400_000;
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
const text = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const pad = (n: number) => String(n).padStart(2, '0');

export interface Period {
  from: string;
  to: string;
}

export const addDays = (d: string, n: number): string => text(at(d) + n * DAY_MS);

/** Number of days in the period, both ends included. */
export const periodDays = (p: Period): number => Math.round((at(p.to) - at(p.from)) / DAY_MS) + 1;

/** The same calendar day a year earlier; 29 February becomes 28 February. */
export const yearEarlier = (d: string): string => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number];
  const lastOfMonth = new Date(Date.UTC(y - 1, m, 0)).getUTCDate();
  return `${y - 1}-${pad(m)}-${pad(Math.min(day, lastOfMonth))}`;
};

/**
 * The period shown beside the chosen one: the same number of days just before it ("previous"), or
 * the same dates a year earlier ("last-year"). Null when no comparison was asked for.
 */
export function comparisonPeriod(
  filter: Pick<ReportFilter, 'from' | 'to' | 'compare'>,
): Period | null {
  if (filter.compare === 'none') return null;
  if (filter.compare === 'last-year') {
    return { from: yearEarlier(filter.from), to: yearEarlier(filter.to) };
  }
  const to = addDays(filter.from, -1);
  return { from: addDays(to, -(periodDays(filter) - 1)), to };
}

/**
 * Instants that surely contain every market-local day of the period, whatever the market's time
 * zone (offsets stay within a day). Queries filter on these first, so indexes on timestamps are
 * used, then keep only the rows whose local day is inside the period.
 */
export const instantWindow = (p: Period): { start: Date; end: Date } => ({
  start: new Date(at(p.from) - DAY_MS),
  end: new Date(at(p.to) + 2 * DAY_MS),
});

/** The first day of the bucket a day falls in: itself, its week (Monday) or its month. */
export function bucketOf(d: string, groupBy: ReportFilter['groupBy']): string {
  if (groupBy === 'day') return d;
  if (groupBy === 'month') return `${d.slice(0, 7)}-01`;
  const weekday = new Date(at(d)).getUTCDay(); // 0 = Sunday
  return addDays(d, -((weekday + 6) % 7));
}
