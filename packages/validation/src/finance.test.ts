import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  EXPORT_KINDS,
  MAX_FINANCE_AMOUNT_MINOR,
  REPORTS,
  REPORT_MAX_DAYS,
  businessDay,
  cashCollectedError,
  cashHandoverCreateSchema,
  cashHandoverMachine,
  dayCloseListQuerySchema,
  dayCloseMachine,
  dayCloseSchema,
  entryAmountFits,
  exportMachine,
  exportPermission,
  exportRequestSchema,
  financeCorrectionSchema,
  handoverStartStatus,
  ledgerQuerySchema,
  reportFilterSchema,
  summaryRebuildSchema,
} from './finance.ts';

const UUID = '01a211a0-d43b-704f-a99f-aaa7df1472db';
const OTHER = '01a211a0-d43b-704f-a99f-aaa7df1472dc';
const KEY = 'abcd1234abcd1234';

test('ledger amounts carry the sign of their kind and are never zero', () => {
  assert.ok(entryAmountFits('RECEIPT', 21500));
  assert.ok(!entryAmountFits('RECEIPT', -21500));
  assert.ok(entryAmountFits('REFUND', -5000));
  assert.ok(!entryAmountFits('REFUND', 5000));
  assert.ok(entryAmountFits('CASH_DIFFERENCE', -100));
  assert.ok(entryAmountFits('CORRECTION', 100));
  for (const kind of ['RECEIPT', 'REFUND', 'CORRECTION'] as const) {
    assert.ok(!entryAmountFits(kind, 0));
  }
  assert.ok(!entryAmountFits('RECEIPT', 1.5));
});

test('the business day follows the market clock, midnight to midnight', () => {
  // 23:59 and 00:00 in Dubai (UTC+4) fall on different days.
  assert.equal(businessDay(new Date('2026-12-14T19:59:00Z'), 'Asia/Dubai'), '2026-12-14');
  assert.equal(businessDay(new Date('2026-12-14T20:00:00Z'), 'Asia/Dubai'), '2026-12-15');
  assert.equal(businessDay(new Date('2026-12-14T20:00:00Z'), 'UTC'), '2026-12-14');
});

test('a rider gives a reason only when the cash differs from what was due', () => {
  assert.equal(cashCollectedError(21500, { amountMinor: 21500 }), null);
  assert.match(cashCollectedError(21500, { amountMinor: 20000 }) ?? '', /Say why/);
  assert.equal(cashCollectedError(21500, { amountMinor: 20000, reason: 'No change' }), null);
});

test('a matching count is final; a difference waits for approval or a recount', () => {
  assert.equal(handoverStartStatus(50000, 50000), 'COUNTED');
  assert.equal(handoverStartStatus(50000, 49000), 'NEEDS_APPROVAL');
  assert.ok(cashHandoverMachine.isFinal('COUNTED'));
  assert.ok(cashHandoverMachine.can('NEEDS_APPROVAL', 'APPROVED'));
  assert.ok(cashHandoverMachine.can('NEEDS_APPROVAL', 'CANCELLED'));
  assert.ok(!cashHandoverMachine.can('APPROVED', 'CANCELLED'));
  assert.ok(dayCloseMachine.can('REOPENED', 'CLOSED'));
});

test('a handover lists each delivery once', () => {
  const base = { branchId: UUID, riderStaffId: UUID, countedMinor: 1000, idempotencyKey: KEY };
  assert.ok(cashHandoverCreateSchema.safeParse({ ...base, collectionIds: [UUID, OTHER] }).success);
  assert.ok(!cashHandoverCreateSchema.safeParse({ ...base, collectionIds: [UUID, UUID] }).success);
  assert.ok(!cashHandoverCreateSchema.safeParse({ ...base, collectionIds: [] }).success);
});

test('a correction needs a reason and cannot be zero', () => {
  const base = {
    branchId: UUID,
    day: '2026-12-14',
    method: 'CASH',
    reason: 'Counted twice',
    idempotencyKey: KEY,
  };
  assert.ok(financeCorrectionSchema.safeParse({ ...base, amountMinor: -500 }).success);
  assert.ok(!financeCorrectionSchema.safeParse({ ...base, amountMinor: 0 }).success);
  assert.ok(!financeCorrectionSchema.safeParse({ ...base, amountMinor: 500, reason: 'x' }).success);
});

test('finance amounts stop at a ceiling the database column holds', () => {
  const count = { branchId: UUID, riderStaffId: UUID, collectionIds: [UUID], idempotencyKey: KEY };
  assert.ok(
    cashHandoverCreateSchema.safeParse({ ...count, countedMinor: MAX_FINANCE_AMOUNT_MINOR })
      .success,
  );
  assert.ok(
    !cashHandoverCreateSchema.safeParse({ ...count, countedMinor: MAX_FINANCE_AMOUNT_MINOR + 1 })
      .success,
  );
  assert.ok(!cashHandoverCreateSchema.safeParse({ ...count, countedMinor: 2 ** 31 }).success);
  const correction = {
    branchId: UUID,
    day: '2026-12-14',
    method: 'CASH',
    reason: 'Counted twice',
    idempotencyKey: KEY,
  };
  assert.ok(
    !financeCorrectionSchema.safeParse({
      ...correction,
      amountMinor: -MAX_FINANCE_AMOUNT_MINOR - 1,
    }).success,
  );
  assert.ok(MAX_FINANCE_AMOUNT_MINOR < 2 ** 31);
});

test('a money record export keeps the method and kind the page is filtered on', () => {
  const ok = reportFilterSchema.safeParse({
    from: '2026-12-01',
    to: '2026-12-07',
    method: 'CASH',
    kind: 'REFUND',
  });
  assert.ok(ok.success);
  assert.equal(ok.data?.method, 'CASH');
  assert.equal(ok.data?.kind, 'REFUND');
  assert.ok(
    !reportFilterSchema.safeParse({ from: '2026-12-01', to: '2026-12-07', method: 'CHEQUE' })
      .success,
  );
});

test('report periods run forwards and are at most a year', () => {
  const ok = reportFilterSchema.safeParse({ from: '2026-01-01', to: '2026-12-31' });
  assert.ok(ok.success);
  assert.equal(ok.data?.groupBy, 'day');
  assert.ok(!reportFilterSchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success);
  assert.ok(!reportFilterSchema.safeParse({ from: '2025-01-01', to: '2026-12-31' }).success);
  assert.ok(!reportFilterSchema.safeParse({ from: '2026-02-30', to: '2026-03-01' }).success);
  assert.equal(REPORT_MAX_DAYS, 366);
});

test('a summary rebuild covers at most a year, forwards', () => {
  assert.ok(summaryRebuildSchema.safeParse({ from: '2026-01-01', to: '2026-12-31' }).success);
  assert.ok(!summaryRebuildSchema.safeParse({ from: '2026-12-02', to: '2026-12-01' }).success);
  assert.ok(!summaryRebuildSchema.safeParse({ from: '2024-01-01', to: '2026-12-31' }).success);
  assert.ok(
    !summaryRebuildSchema.safeParse({ from: '2026-01-01', to: '2026-01-02', x: 1 }).success,
  );
});

test('money reports need finance.view, the rest reports.view', () => {
  for (const key of ['sales-summary', 'money-received', 'outstanding', 'refunds', 'tax'] as const) {
    assert.equal(REPORTS[key], 'finance.view');
  }
  for (const key of ['deliveries', 'riders', 'products', 'customers', 'channels'] as const) {
    assert.equal(REPORTS[key], 'reports.view');
  }
});

test('exports name their permission and expire', () => {
  assert.ok(EXPORT_KINDS.includes('ledger'));
  assert.equal(exportPermission('order-list'), 'orders.export');
  assert.equal(exportPermission('tax'), 'finance.export');
  assert.ok(exportMachine.can('READY', 'EXPIRED'));
  assert.ok(exportMachine.isFinal('EXPIRED'));
  const req = exportRequestSchema.parse({
    kind: 'sales-summary',
    filter: { from: '2026-12-01', to: '2026-12-31' },
  });
  assert.equal(req.includePersonalData, false);
  assert.ok(!exportRequestSchema.safeParse({ kind: 'everything', filter: req.filter }).success);
});

test('the money record list pages through business days in order', () => {
  const q = ledgerQuerySchema.parse({ from: '2026-12-01', to: '2026-12-31', page: '2' });
  assert.equal(q.page, 2);
  assert.equal(q.limit, 50);
  assert.ok(!ledgerQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success);
  assert.ok(
    !ledgerQuerySchema.safeParse({ from: '2026-12-01', to: '2026-12-31', method: 'GOLD' }).success,
  );
});

test('a day close counts cash in minor units and lists days in order', () => {
  assert.ok(
    dayCloseSchema.safeParse({ branchId: UUID, day: '2026-12-17', countedCashMinor: 0 }).success,
  );
  assert.ok(
    !dayCloseSchema.safeParse({ branchId: UUID, day: '2026-12-17', countedCashMinor: -1 }).success,
  );
  assert.ok(dayCloseMachine.can('CLOSED', 'REOPENED') && dayCloseMachine.can('REOPENED', 'CLOSED'));
  assert.ok(!dayCloseListQuerySchema.safeParse({ from: '2026-12-31', to: '2026-12-01' }).success);
});
