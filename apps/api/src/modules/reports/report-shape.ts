/** Small helpers shared by the report services (Phase 9). */

/** A database count or sum as a number (sums of minor units stay far below 2^53). */
export const num = (v: bigint | number | string | null | undefined): number => Number(v ?? 0);

/** Rows listed in a report table at most; totals always cover every row. */
export const LIST_LIMIT = 500;

/** Adds into the row of `map` under `key`, creating it from `start` the first time. */
export function accumulate<T extends Record<string, unknown>>(
  map: Map<string, T>,
  key: string,
  start: () => T,
  add: (row: T) => void,
): void {
  let row = map.get(key);
  if (!row) {
    row = start();
    map.set(key, row);
  }
  add(row);
}

/** Average rounded to a whole number, zero when there is nothing to average. */
export const average = (sum: number, count: number): number =>
  count > 0 ? Math.round(sum / count) : 0;
