'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import {
  DataTable,
  Drawer,
  Fields,
  PageHeader,
  Pager,
  SelectField,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { toMinor } from '@/lib/catalog';
import { money } from '@/lib/commerce';
import {
  ENTRY_KINDS,
  type LedgerPage,
  MONEY_METHODS,
  type Mismatch,
  kindWords,
  methodWords,
} from '@/lib/finance';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { TextAreaField, useStaffNames } from '../orders/shared';
import { ExportButton, PeriodPicker, useBrandToday, usePeriod } from './shared';

/**
 * The money record: every payment taken, refund given and cash difference, by business day (the
 * market's calendar day). Entries are never edited; a mistake is put right with a correction.
 */
export function TransactionsScreen() {
  const { brandId, ready, api } = useBrandApi('finance');
  const { branches, branchName } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  const canCorrect = useCan('finance.reconcile');
  const [period, setPeriod] = usePeriod('7d');
  const [branchId, setBranchId] = useState('');
  const [method, setMethod] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [correcting, setCorrecting] = useState(false);

  const params = useMemo(() => {
    const p = new URLSearchParams({ from: period.from, to: period.to, page: String(page) });
    if (branchId) p.set('branchId', branchId);
    if (method) p.set('method', method);
    if (kind) p.set('kind', kind);
    return p.toString();
  }, [period, branchId, method, kind, page]);

  const list = useQuery({
    queryKey: ['finance', brandId, 'ledger', params],
    enabled: !!brandId,
    queryFn: () => api.get<LedgerPage>(`ledger?${params}`),
  });
  const mismatches = useQuery({
    queryKey: ['finance', brandId, 'mismatches'],
    enabled: !!brandId,
    retry: false,
    queryFn: () => api.get<{ data: Mismatch[] }>('ledger/mismatches'),
  });

  // Totals per currency and method, money in and out apart.
  const summary = useMemo(() => {
    const rows = new Map<
      string,
      { currency: string; method: string; inMinor: number; outMinor: number }
    >();
    for (const t of list.data?.totals ?? []) {
      const key = `${t.currencyCode}:${t.method}`;
      const row = rows.get(key) ?? {
        currency: t.currencyCode,
        method: t.method,
        inMinor: 0,
        outMinor: 0,
      };
      if (t.amountMinor >= 0) row.inMinor += t.amountMinor;
      else row.outMinor += t.amountMinor;
      rows.set(key, row);
    }
    return [...rows.values()];
  }, [list.data]);
  const manyCurrencies = new Set(summary.map((s) => s.currency)).size > 1;

  const reset = (fn: () => void) => {
    fn();
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Transactions"
        lede="Every payment taken, refund given and cash difference, on the day it happened in the market. Entries are never changed; a mistake is put right with a correction."
        actions={
          brandId && (
            <>
              {canCorrect && (
                <Button onClick={() => setCorrecting(true)}>Record a correction</Button>
              )}
              <ExportButton
                kind="ledger"
                filter={{
                  from: period.from,
                  to: period.to,
                  branchId: branchId || undefined,
                  method: method || undefined,
                  kind: kind || undefined,
                }}
              />
            </>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Transactions" />
      ) : (
        <>
          {(mismatches.data?.data.length ?? 0) > 0 && (
            <Alert tone="warn" className="mb-3">
              {mismatches.data?.data.length} order
              {mismatches.data?.data.length === 1 ? '' : 's'} where the record and the payment
              differ:{' '}
              {mismatches.data?.data.slice(0, 5).map((m, i) => (
                <span key={m.orderId}>
                  {i > 0 && ', '}
                  <Link href={`/orders/${m.orderId}`} className="underline underline-offset-2">
                    {m.orderNumber}
                  </Link>
                </span>
              ))}
              . Check each order, then record a correction if money was missed.
            </Alert>
          )}
          <Toolbar>
            <PeriodPicker value={period} onChange={(p) => reset(() => setPeriod(p))} />
            {branches.length > 1 && (
              <SelectField
                compact
                label="Branch"
                value={branchId}
                onChange={(e) => reset(() => setBranchId(e.target.value))}
              >
                <option value="">All branches</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            )}
            <SelectField
              compact
              label="Method"
              value={method}
              onChange={(e) => reset(() => setMethod(e.target.value))}
            >
              <option value="">All methods</option>
              {MONEY_METHODS.map((m) => (
                <option key={m} value={m}>
                  {methodWords(m)}
                </option>
              ))}
            </SelectField>
            <SelectField
              compact
              label="Type"
              value={kind}
              onChange={(e) => reset(() => setKind(e.target.value))}
            >
              <option value="">All types</option>
              {ENTRY_KINDS.map((k) => (
                <option key={k} value={k}>
                  {kindWords(k)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          {summary.length > 0 && (
            <div className="mb-3 overflow-x-auto rounded-lg border border-line bg-surface">
              <table className="tabular w-full text-[13px]">
                <caption className="sr-only">Totals for the period</caption>
                <thead>
                  <tr className="border-b border-line text-start text-muted">
                    <th className="px-3 py-2 text-start font-medium">Method</th>
                    <th className="px-3 py-2 text-end font-medium">In</th>
                    <th className="px-3 py-2 text-end font-medium">Out</th>
                    <th className="px-3 py-2 text-end font-medium">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((s) => (
                    <tr
                      key={`${s.currency}:${s.method}`}
                      className="border-b border-line last:border-0"
                    >
                      <td className="px-3 py-2">
                        {methodWords(s.method)}
                        {manyCurrencies && <span className="text-muted"> ({s.currency})</span>}
                      </td>
                      <td className="px-3 py-2 text-end">{money(s.inMinor, s.currency)}</td>
                      <td className="px-3 py-2 text-end">{money(s.outMinor, s.currency)}</td>
                      <td className="px-3 py-2 text-end font-semibold">
                        {money(s.inMinor + s.outMinor, s.currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <DataTable
            stack
            caption="Transactions"
            rows={list.data?.data}
            rowKey={(r) => r.id}
            loading={list.isPending}
            error={
              list.isError ? errorMessage(list.error, 'We could not load transactions.') : null
            }
            onRetry={() => void list.refetch()}
            empty="Nothing in this period. Payments appear here when they are taken, and cash on delivery when it is counted at the branch."
            columns={[
              {
                id: 'day',
                header: 'Day',
                cell: (r) => (
                  <>
                    {r.businessDay}
                    <span className="block text-xs text-muted">{formatDateTime(r.occurredAt)}</span>
                  </>
                ),
              },
              { id: 'kind', header: 'Type', cell: (r) => kindWords(r.kind) },
              { id: 'method', header: 'Method', cell: (r) => methodWords(r.method) },
              {
                id: 'order',
                header: 'Order',
                cell: (r) =>
                  r.orderId ? (
                    <Link
                      href={`/orders/${r.orderId}`}
                      className="underline-offset-2 hover:underline"
                    >
                      {r.orderNumber}
                    </Link>
                  ) : (
                    '—'
                  ),
              },
              {
                id: 'branch',
                header: 'Branch',
                cell: (r) => (r.branchId ? branchName(r.branchId) : 'Not yet given a branch'),
              },
              {
                id: 'why',
                header: 'Note',
                cell: (r) =>
                  r.reason || r.recordedByStaffId ? (
                    <>
                      {r.reason}
                      {r.recordedByStaffId && (
                        <span className="block text-xs text-muted">
                          By {nameOf(r.recordedByStaffId)}
                        </span>
                      )}
                    </>
                  ) : (
                    '—'
                  ),
              },
              {
                id: 'amount',
                header: 'Amount',
                className: 'text-end',
                cell: (r) => (
                  <span className={r.amountMinor < 0 ? 'text-danger' : undefined}>
                    {money(r.amountMinor, r.currencyCode)}
                  </span>
                ),
              },
            ]}
            footer={
              list.data && (
                <Pager
                  page={list.data.page}
                  pageSize={list.data.limit}
                  total={list.data.total}
                  onPage={setPage}
                />
              )
            }
          />
          <p className="mt-3 text-[13px] text-muted">
            Refunds are asked for and approved under{' '}
            <Link href="/refunds" className="underline underline-offset-2">
              Refunds
            </Link>
            ; invoices and credit notes are under{' '}
            <Link href="/documents" className="underline underline-offset-2">
              Documents
            </Link>
            .
          </p>
          {correcting && <CorrectionDrawer onClose={() => setCorrecting(false)} />}
        </>
      )}
    </>
  );
}

/** A signed amount on a past day with a reason; the original entries stay as they were. */
function CorrectionDrawer({ onClose }: { onClose: () => void }) {
  const { brandId, api } = useBrandApi('finance');
  const { branches, markets } = useBrandPlaces();
  const queryClient = useQueryClient();
  const [key] = useState(() => `correction-${crypto.randomUUID()}`);
  // The first branch until one is picked, also when the branches load after the drawer opened.
  const [pickedBranch, setBranchId] = useState('');
  const branchId = pickedBranch || branches[0]?.id || '';
  const today = useBrandToday();
  const [pickedDay, setDay] = useState<string | null>(null);
  const day = pickedDay ?? today;
  const [method, setMethod] = useState<string>('CASH');
  const [direction, setDirection] = useState<'in' | 'out'>('in');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  // The branch's market in this brand decides the currency, as on the server.
  const market = markets.find((m) =>
    branches.find((b) => b.id === branchId)?.markets.some((l) => l.marketId === m.id),
  );
  const currency =
    market?.currencies.find((c) => c.isDefault)?.currencyCode ??
    market?.currencies[0]?.currencyCode ??
    '';
  const save = useMutation({
    mutationFn: () => {
      if (!currency) throw new Error('This branch has no market currency set up.');
      const minor = toMinor(amount, currency);
      if (!branchId) throw new Error('Choose the branch.');
      if (minor === null || minor === 0)
        throw new Error('Enter the amount, for example 50 or 12.50.');
      if (reason.trim().length < 5) throw new Error('Say why, in a few words.');
      return api.post('corrections', {
        branchId,
        day,
        method,
        amountMinor: direction === 'in' ? minor : -minor,
        reason: reason.trim(),
        idempotencyKey: key,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['finance', brandId] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });
  return (
    <Drawer
      open
      title="Record a correction"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Record correction
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        For money that was missed or recorded wrongly. It is added on the day you choose, with your
        reason, and shows in every report. A closed day must be reopened first.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <Fields>
        <SelectField label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          {branches.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
        <TextField
          label="Day"
          type="date"
          value={day}
          max={today}
          onChange={(e) => e.target.value && setDay(e.target.value)}
        />
        <SelectField label="Method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {MONEY_METHODS.map((m) => (
            <option key={m} value={m}>
              {methodWords(m)}
            </option>
          ))}
        </SelectField>
        <SelectField
          label="Direction"
          value={direction}
          onChange={(e) => setDirection(e.target.value === 'out' ? 'out' : 'in')}
        >
          <option value="in">Money in (adds)</option>
          <option value="out">Money out (takes away)</option>
        </SelectField>
      </Fields>
      <TextField
        label={`Amount (${currency})`}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <TextAreaField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
    </Drawer>
  );
}
