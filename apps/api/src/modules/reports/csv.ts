/**
 * CSV files of exports (D9-07): UTF-8 with a byte order mark, so Excel opens Arabic text correctly,
 * CRLF line ends, every field quoted when needed, and text that a spreadsheet would run as a
 * formula made harmless. Money columns (`...Minor`) are written in the currency's normal units
 * ("123.45"), computed with integers, never floating point.
 */

export type Cell = string | number | boolean | null | undefined;

export interface Table {
  columns: { key: string; label: string }[];
  rows: Record<string, Cell>[];
}

const BOM = '﻿';

/** Digits after the decimal point of a currency (AED 2, JPY 0, KWD 3). */
export function currencyDigits(code: string): number {
  try {
    return (
      new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions()
        .maximumFractionDigits ?? 2
    );
  } catch {
    return 2;
  }
}

/** Integer minor units as a decimal string in major units: 12345 AED → "123.45". */
export function formatMinor(minor: number, currencyCode: string | null | undefined): string {
  const digits = currencyCode ? currencyDigits(currencyCode) : 2;
  const sign = minor < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(minor));
  if (digits === 0) return `${sign}${abs}`;
  const base = 10 ** digits;
  return `${sign}${Math.floor(abs / base)}.${String(abs % base).padStart(digits, '0')}`;
}

/** "averageOrderMinor" → "Average order"; "branchId" → "Branch id". */
export function label(key: string): string {
  const words = key
    .replace(/Minor$/, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One field: quoted when it holds a separator, quote or line break; formulas neutralised. */
export function field(value: Cell): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let text = value;
  // A cell starting with these is run as a formula by spreadsheets (CSV injection). A plain
  // number ("-12.50") or phone number ("+971 50 123 4567") holds no formula and is left alone.
  if (/^[=+\-@\t\r]/.test(text) && !/^[+-]?\d[\d ]*(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function toCsv(table: Table): string {
  const lines = [table.columns.map((c) => field(c.label)).join(',')];
  for (const row of table.rows) lines.push(table.columns.map((c) => field(row[c.key])).join(','));
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) && !(v instanceof Date);

/** A nested value written into one cell: "AED 100.00 (2); SAR 5.00 (1)" style text. */
function describe(value: unknown): string {
  if (Array.isArray(value)) return value.map(describe).join('; ');
  if (isPlainObject(value)) {
    const currency = typeof value.currencyCode === 'string' ? value.currencyCode : null;
    return Object.entries(value)
      .filter(([k]) => k !== 'currencyCode')
      .map(([k, v]) =>
        typeof v === 'number' && k.endsWith('Minor')
          ? `${label(k)}: ${currency ?? ''} ${formatMinor(v, currency)}`.replace('  ', ' ')
          : `${label(k)}: ${describe(v)}`,
      )
      .join(', ');
  }
  if (value instanceof Date) return value.toISOString();
  return value === null || value === undefined ? '' : String(value);
}

/**
 * Report rows as a table: plain values become columns (money in normal units of the row's
 * `currencyCode`), a nested object becomes one column per key, a list becomes one text column.
 */
export function tableOf(rows: readonly Record<string, unknown>[]): Table {
  const columns = new Map<string, string>();
  const out = rows.map((row) => {
    const currency = typeof row.currencyCode === 'string' ? row.currencyCode : null;
    const flat: Record<string, Cell> = {};
    const put = (key: string, text: string, value: Cell) => {
      if (!columns.has(key)) columns.set(key, text);
      flat[key] = value;
    };
    for (const [key, value] of Object.entries(row)) {
      if (isPlainObject(value)) {
        for (const [inner, v] of Object.entries(value)) {
          put(
            `${key}.${inner}`,
            `${label(key)}: ${inner}`,
            isPlainObject(v) || Array.isArray(v) ? describe(v) : (v as Cell),
          );
        }
      } else if (Array.isArray(value)) {
        put(key, label(key), describe(value));
      } else if (typeof value === 'number' && key.endsWith('Minor')) {
        put(key, label(key), formatMinor(value, currency));
      } else if (value instanceof Date) {
        put(key, label(key), value.toISOString());
      } else {
        put(key, label(key), value as Cell);
      }
    }
    return flat;
  });
  return { columns: [...columns].map(([key, text]) => ({ key, label: text })), rows: out };
}
