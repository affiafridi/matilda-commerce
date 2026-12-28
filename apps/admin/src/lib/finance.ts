/**
 * Finance and reports screens (Phase 9 steps 9.10 and 9.11): shapes returned by the API, plain
 * words for its codes, and period helpers. Every figure is worked out by the server.
 */

export const MONEY_METHODS = [
  'CASH',
  'CARD_MACHINE',
  'BANK_TRANSFER',
  'ONLINE_CARD',
  'OTHER',
] as const;
export const ENTRY_KINDS = ['RECEIPT', 'REFUND', 'CASH_DIFFERENCE', 'CORRECTION'] as const;

const METHOD_WORDS: Record<string, string> = {
  CASH: 'Cash',
  CARD_MACHINE: 'Card machine',
  BANK_TRANSFER: 'Bank transfer',
  ONLINE_CARD: 'Online card',
  OTHER: 'Other',
};
const KIND_WORDS: Record<string, string> = {
  RECEIPT: 'Money in',
  REFUND: 'Refund',
  CASH_DIFFERENCE: 'Cash difference',
  CORRECTION: 'Correction',
};
export const methodWords = (m: string) => METHOD_WORDS[m] ?? m;
export const kindWords = (k: string) => KIND_WORDS[k] ?? k;

export interface LedgerRow {
  id: string;
  kind: string;
  method: string;
  amountMinor: number;
  currencyCode: string;
  occurredAt: string;
  businessDay: string;
  branchId: string | null;
  orderId: string | null;
  orderNumber: string | null;
  reason: string | null;
  recordedByStaffId: string | null;
}
export interface LedgerTotal {
  currencyCode: string;
  method: string;
  kind: string;
  amountMinor: number;
  count: number;
}
export interface LedgerPage {
  data: LedgerRow[];
  totals: LedgerTotal[];
  page: number;
  limit: number;
  total: number;
}
export interface Mismatch {
  orderId: string;
  orderNumber: string;
  recordedMinor: number;
  paymentMinor: number;
}

export interface RiderCollection {
  id: string;
  orderId: string;
  orderNumber: string;
  recipientName?: string;
  dueMinor: number;
  collectedMinor: number;
  reason: string | null;
  collectedAt: string;
}
export interface RiderCash {
  branchId: string;
  riderStaffId: string;
  currencyCode: string;
  totalMinor: number;
  limitMinor: number | null;
  overLimit: boolean;
  collections: RiderCollection[];
}
export interface Handover {
  id: string;
  branchId: string;
  riderStaffId: string;
  currencyCode: string;
  expectedMinor: number;
  countedMinor: number;
  differenceMinor: number;
  status: 'COUNTED' | 'NEEDS_APPROVAL' | 'APPROVED' | 'CANCELLED';
  note: string | null;
  countedByStaffId: string;
  countedAt: string;
  decidedByStaffId: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  deliveries?: number;
}

export interface DayTotals {
  methods: Record<string, { inMinor: number; outMinor: number; netMinor: number }>;
  entries: number;
}
export interface DayClose {
  id: string;
  branchId: string;
  day: string;
  currencyCode: string;
  status: 'CLOSED' | 'REOPENED';
  totals: DayTotals;
  expectedCashMinor: number;
  countedCashMinor: number;
  differenceMinor: number;
  note: string | null;
  closedByStaffId: string;
  closedAt: string;
  reopenedByStaffId: string | null;
  reopenedAt: string | null;
  reopenReason: string | null;
}
export interface DayPreview {
  branchId: string;
  day: string;
  currencyCode: string;
  dayEnded: boolean;
  totals: DayTotals;
  expectedCashMinor: number;
  waitingHandovers: number;
  cashWithRiders: { deliveries: number; amountMinor: number };
  close: DayClose | null;
}

export interface ExportJob {
  id: string;
  kind: string;
  filter: { from: string; to: string; marketId?: string; branchId?: string };
  includePersonalData: boolean;
  status: 'QUEUED' | 'RUNNING' | 'READY' | 'FAILED' | 'EXPIRED';
  rowCount: number | null;
  fileBytes: number | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  downloadedAt: string | null;
}

// ------------------------------------------------------------------ periods

/**
 * Today as `YYYY-MM-DD` in a time zone (the market's, as the reports count days), or on this
 * computer's calendar when none is known yet.
 */
export const todayText = (timeZone?: string) =>
  new Date().toLocaleDateString('en-CA', timeZone ? { timeZone } : undefined);

export function shiftDay(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const PERIODS = [
  ['today', 'Today'],
  ['yesterday', 'Yesterday'],
  ['week', 'This week'],
  ['7d', 'Last 7 days'],
  ['30d', 'Last 30 days'],
  ['month', 'This month'],
  ['last-month', 'Last month'],
  ['custom', 'Choose dates'],
] as const;
export type PeriodKey = (typeof PERIODS)[number][0];

/** The days a named period covers, ending today. */
export function periodRange(key: PeriodKey, today = todayText()): { from: string; to: string } {
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = shiftDay(today, -1);
      return { from: y, to: y };
    }
    case 'week': {
      // Weeks start on Monday, as in the reports.
      const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();
      return { from: shiftDay(today, -((weekday + 6) % 7)), to: today };
    }
    case '7d':
      return { from: shiftDay(today, -6), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
    case 'last-month': {
      const end = shiftDay(`${today.slice(0, 8)}01`, -1);
      return { from: `${end.slice(0, 8)}01`, to: end };
    }
    case '30d':
    case 'custom':
      return { from: shiftDay(today, -29), to: today };
  }
}

/** "1.2 KB" style size of a file. */
export function fileSize(bytes: number | null): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 102.4) / 10} KB`;
  return `${Math.round(bytes / (1024 * 102.4)) / 10} MB`;
}
