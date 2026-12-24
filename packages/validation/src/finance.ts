import { z } from 'zod';
import { idempotencyKeySchema, machine } from './commerce.ts';
import { localDateSchema } from './delivery.ts';

/**
 * Shared contracts of finance and reporting (Phase 9, docs/PHASE-9-PLAN.md, decisions D9-01 to
 * D9-12). Nothing here moves money; it fixes the words, states and requests the API accepts.
 */

// ---------------------------------------------------------------- how money was taken

/**
 * Amounts staff type in finance: whole minor units up to 10 million in a 2-decimal currency, the
 * same ceiling as a manual payment, so a slip of the keyboard is a clear error and never a number
 * the database column cannot hold.
 */
export const MAX_FINANCE_AMOUNT_MINOR = 1_000_000_000;
const minorUnitsSchema = z.number().int().min(0).max(MAX_FINANCE_AMOUNT_MINOR);
const signedMinorUnitsSchema = z
  .number()
  .int()
  .min(-MAX_FINANCE_AMOUNT_MINOR)
  .max(MAX_FINANCE_AMOUNT_MINOR);

/** Ways money reaches the business. `ONLINE_CARD` is the website card payment (step 8.8, later). */
export const MONEY_METHODS = [
  'CASH',
  'CARD_MACHINE',
  'BANK_TRANSFER',
  'ONLINE_CARD',
  'OTHER',
] as const;
export const moneyMethodSchema = z.enum(MONEY_METHODS);
export type MoneyMethod = z.infer<typeof moneyMethodSchema>;

/** The methods staff may record by hand on an order; online card payments come from the gateway. */
export const MANUAL_MONEY_METHODS = [
  'BANK_TRANSFER',
  'CARD_MACHINE',
  'CASH',
  'OTHER',
] as const satisfies readonly MoneyMethod[];
export const manualMoneyMethodSchema = z.enum(MANUAL_MONEY_METHODS);

// ---------------------------------------------------------------- the money record (D9-01)

/**
 * One row of the append-only ledger. `RECEIPT` is money in and `REFUND` money out; a counted cash
 * difference and a staff correction carry their own sign. Rows are never edited (D9-06).
 */
export const FINANCE_ENTRY_KINDS = ['RECEIPT', 'REFUND', 'CASH_DIFFERENCE', 'CORRECTION'] as const;
export const financeEntryKindSchema = z.enum(FINANCE_ENTRY_KINDS);
export type FinanceEntryKind = z.infer<typeof financeEntryKindSchema>;

/** The sign an entry's amount must have: receipts add, refunds take away, the rest either way. */
export const entrySign = (kind: FinanceEntryKind): 1 | -1 | 0 =>
  kind === 'RECEIPT' ? 1 : kind === 'REFUND' ? -1 : 0;

/** True when the signed amount fits the kind (zero is never a movement). */
export const entryAmountFits = (kind: FinanceEntryKind, amountMinor: number): boolean => {
  if (!Number.isSafeInteger(amountMinor) || amountMinor === 0) return false;
  const sign = entrySign(kind);
  return sign === 0 || Math.sign(amountMinor) === sign;
};

/** A correction after a day is closed: a signed amount with a reason, never an edit (D9-06). */
export const financeCorrectionSchema = z
  .object({
    branchId: z.uuid(),
    day: localDateSchema,
    method: moneyMethodSchema,
    amountMinor: signedMinorUnitsSchema.refine((n) => n !== 0, 'A correction cannot be zero.'),
    orderId: z.uuid().optional(),
    reason: z.string().trim().min(5, 'Say why, in a few words.').max(300),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict();
export type FinanceCorrection = z.infer<typeof financeCorrectionSchema>;

/** Filters of the money record list: business days (inclusive), and optional branch, method, kind and order. */
export const ledgerQuerySchema = z
  .object({
    from: localDateSchema,
    to: localDateSchema,
    branchId: z.uuid().optional(),
    method: moneyMethodSchema.optional(),
    kind: financeEntryKindSchema.optional(),
    orderId: z.uuid().optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'The start is after the end.', path: ['to'] });
export type LedgerQuery = z.infer<typeof ledgerQuerySchema>;

// ---------------------------------------------------------------- business day (D9-02)

/**
 * The market-local calendar day an instant belongs to, `YYYY-MM-DD`, midnight to midnight in the
 * market's time zone. Reports use the same rule in SQL; this is for filters and checks.
 */
export const businessDay = (instant: Date, timeZone: string): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

// ---------------------------------------------------------------- cash on delivery (D9-05, D9-12)

/** Cash the rider says they took at the door stays with them until a branch person counts it. */
export const CASH_COLLECTION_STATUSES = ['WITH_RIDER', 'HANDED_OVER'] as const;
export const cashCollectionStatusSchema = z.enum(CASH_COLLECTION_STATUSES);
export type CashCollectionStatus = z.infer<typeof cashCollectionStatusSchema>;
export const cashCollectionMachine = machine<CashCollectionStatus>({
  WITH_RIDER: ['HANDED_OVER'],
  HANDED_OVER: ['WITH_RIDER'],
});

/** What the rider enters when finishing a cash delivery; a different amount needs a reason. */
export const cashCollectedSchema = z
  .object({
    amountMinor: minorUnitsSchema,
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();
export type CashCollected = z.infer<typeof cashCollectedSchema>;

/** A reason is required when the rider collected something other than the amount due. */
export const cashCollectedError = (dueMinor: number, input: CashCollected): string | null =>
  input.amountMinor !== dueMinor && !input.reason
    ? 'The amount differs from what was due. Say why.'
    : null;

/**
 * A handover counted at the branch. It is final at once when the count matches; otherwise it waits
 * for someone with `finance.reconcile`, who approves the difference or cancels it for a recount.
 */
export const CASH_HANDOVER_STATUSES = [
  'COUNTED',
  'NEEDS_APPROVAL',
  'APPROVED',
  'CANCELLED',
] as const;
export const cashHandoverStatusSchema = z.enum(CASH_HANDOVER_STATUSES);
export type CashHandoverStatus = z.infer<typeof cashHandoverStatusSchema>;
export const cashHandoverMachine = machine<CashHandoverStatus>({
  COUNTED: [],
  NEEDS_APPROVAL: ['APPROVED', 'CANCELLED'],
  APPROVED: [],
  CANCELLED: [],
});

/** The state a new handover starts in. */
export const handoverStartStatus = (expectedMinor: number, countedMinor: number) =>
  expectedMinor === countedMinor ? ('COUNTED' as const) : ('NEEDS_APPROVAL' as const);

export const cashHandoverCreateSchema = z
  .object({
    branchId: z.uuid(),
    riderStaffId: z.uuid(),
    collectionIds: z.array(z.uuid()).min(1, 'Choose at least one delivery.').max(200),
    countedMinor: minorUnitsSchema,
    note: z.string().trim().max(300).optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .strict()
  .refine((v) => new Set(v.collectionIds).size === v.collectionIds.length, {
    message: 'A delivery is listed twice.',
    path: ['collectionIds'],
  });
export type CashHandoverCreate = z.infer<typeof cashHandoverCreateSchema>;

export const cashHandoverDecisionSchema = z
  .object({
    decision: z.enum(['APPROVE', 'CANCEL']),
    note: z.string().trim().min(5, 'Say why, in a few words.').max(300),
  })
  .strict();
export type CashHandoverDecision = z.infer<typeof cashHandoverDecisionSchema>;

/** Handover list filters. */
export const cashHandoverQuerySchema = z
  .object({
    status: cashHandoverStatusSchema.optional(),
    branchId: z.uuid().optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
  })
  .strict();
export type CashHandoverQuery = z.infer<typeof cashHandoverQuerySchema>;

/** A branch's rider cash limit; empty means no limit (a warning only, D9-12). */
export const branchFinanceSettingSchema = z
  .object({ riderCashLimitMinor: minorUnitsSchema.nullable() })
  .strict();
export type BranchFinanceSettingInput = z.infer<typeof branchFinanceSettingSchema>;

// ---------------------------------------------------------------- day close (D9-06)

export const DAY_CLOSE_STATUSES = ['CLOSED', 'REOPENED'] as const;
export const dayCloseStatusSchema = z.enum(DAY_CLOSE_STATUSES);
export type DayCloseStatus = z.infer<typeof dayCloseStatusSchema>;
export const dayCloseMachine = machine<DayCloseStatus>({
  CLOSED: ['REOPENED'],
  REOPENED: ['CLOSED'],
});

export const dayCloseSchema = z
  .object({
    branchId: z.uuid(),
    day: localDateSchema,
    /** Cash physically counted in the branch at closing. */
    countedCashMinor: minorUnitsSchema,
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type DayCloseInput = z.infer<typeof dayCloseSchema>;

export const dayReopenSchema = z
  .object({ reason: z.string().trim().min(5, 'Say why, in a few words.').max(300) })
  .strict();
export type DayReopenInput = z.infer<typeof dayReopenSchema>;

/** One branch day before closing: its totals, expected cash and anything that blocks closing. */
export const dayClosePreviewQuerySchema = z
  .object({ branchId: z.uuid(), day: localDateSchema })
  .strict();
export type DayClosePreviewQuery = z.infer<typeof dayClosePreviewQuerySchema>;

/** Closed and reopened days, newest first. */
export const dayCloseListQuerySchema = z
  .object({
    from: localDateSchema,
    to: localDateSchema,
    branchId: z.uuid().optional(),
    status: dayCloseStatusSchema.optional(),
    page: z.coerce.number().int().min(1).max(10_000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(31),
  })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'The start is after the end.', path: ['to'] });
export type DayCloseListQuery = z.infer<typeof dayCloseListQuerySchema>;

/** Money in and out per method on a day, as written on a day close (from the money record). */
export interface DayTotals {
  methods: Record<string, { inMinor: number; outMinor: number; netMinor: number }>;
  entries: number;
}

// ---------------------------------------------------------------- reports (D9-03, D9-04)

/**
 * Every report, with the permission that opens it: money figures need `finance.view`, operations
 * and sales reports `reports.view`. The API checks the permission; the admin only hides links.
 */
export const REPORTS = {
  'sales-summary': 'finance.view',
  'money-received': 'finance.view',
  outstanding: 'finance.view',
  refunds: 'finance.view',
  tax: 'finance.view',
  'cash-days': 'finance.view',
  deliveries: 'reports.view',
  riders: 'reports.view',
  orders: 'reports.view',
  production: 'reports.view',
  products: 'reports.view',
  customers: 'reports.view',
  channels: 'reports.view',
  'order-value': 'reports.view',
} as const satisfies Record<string, 'finance.view' | 'reports.view'>;
export type ReportKey = keyof typeof REPORTS;
export const REPORT_KEYS = Object.keys(REPORTS) as ReportKey[];
export const reportKeySchema = z.enum(REPORT_KEYS as [ReportKey, ...ReportKey[]]);

export const REPORT_GROUPINGS = ['day', 'week', 'month'] as const;
export const REPORT_COMPARISONS = ['none', 'previous', 'last-year'] as const;

/** Longest period one report may cover, so a request cannot scan years of orders at once. */
export const REPORT_MAX_DAYS = 366;

const dayNumber = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000;

/** Period and scope of any report. Days are market-local (D9-02); both ends are included. */
export const reportFilterSchema = z
  .object({
    from: localDateSchema,
    to: localDateSchema,
    marketId: z.uuid().optional(),
    branchId: z.uuid().optional(),
    groupBy: z.enum(REPORT_GROUPINGS).default('day'),
    compare: z.enum(REPORT_COMPARISONS).default('none'),
    /** Money record export only: the method and kind the Transactions page is filtered on. */
    method: moneyMethodSchema.optional(),
    kind: financeEntryKindSchema.optional(),
  })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'The start is after the end.', path: ['to'] })
  .refine((v) => dayNumber(v.to) - dayNumber(v.from) + 1 <= REPORT_MAX_DAYS, {
    message: `Choose at most ${REPORT_MAX_DAYS} days.`,
    path: ['to'],
  });
export type ReportFilter = z.infer<typeof reportFilterSchema>;

/** Rebuild the daily sales summary for these days (D9-08); days not yet ended are skipped. */
export const summaryRebuildSchema = z
  .object({ from: localDateSchema, to: localDateSchema })
  .strict()
  .refine((v) => v.from <= v.to, { message: 'The start is after the end.', path: ['to'] })
  .refine((v) => dayNumber(v.to) - dayNumber(v.from) + 1 <= REPORT_MAX_DAYS, {
    message: `Choose at most ${REPORT_MAX_DAYS} days.`,
    path: ['to'],
  });
export type SummaryRebuildInput = z.infer<typeof summaryRebuildSchema>;

// ---------------------------------------------------------------- exports (D9-07)

/** What can be exported: any report, the ledger, and the order list. */
export const EXPORT_KINDS = [...REPORT_KEYS, 'ledger', 'order-list'] as const;
export type ExportKind = (typeof EXPORT_KINDS)[number];
export const exportKindSchema = z.enum(EXPORT_KINDS as unknown as [ExportKind, ...ExportKind[]]);

/** The permission an export needs on top of the report's own: the order list is an order export. */
export const exportPermission = (kind: ExportKind): 'finance.export' | 'orders.export' =>
  kind === 'order-list' ? 'orders.export' : 'finance.export';

export const EXPORT_STATUSES = ['QUEUED', 'RUNNING', 'READY', 'FAILED', 'EXPIRED'] as const;
export const exportStatusSchema = z.enum(EXPORT_STATUSES);
export type ExportStatus = z.infer<typeof exportStatusSchema>;
export const exportMachine = machine<ExportStatus>({
  QUEUED: ['RUNNING', 'FAILED'],
  RUNNING: ['READY', 'FAILED'],
  READY: ['EXPIRED'],
  FAILED: [],
  EXPIRED: [],
});

/** Hours an export file stays downloadable. */
export const EXPORT_TTL_HOURS = 24;

export const exportRequestSchema = z
  .object({
    kind: exportKindSchema,
    filter: reportFilterSchema,
    /** Customer names, phones and addresses; allowed only with `customers.view`. */
    includePersonalData: z.boolean().default(false),
  })
  .strict();
export type ExportRequest = z.infer<typeof exportRequestSchema>;

/** The order list export (its own route, `orders.export`). */
export const orderListExportSchema = z
  .object({
    filter: reportFilterSchema,
    includePersonalData: z.boolean().default(false),
  })
  .strict();
export type OrderListExportRequest = z.infer<typeof orderListExportSchema>;
