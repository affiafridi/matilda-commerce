'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useRef, useState } from 'react';
import {
  DataTable,
  Facts,
  PageHeader,
  Section,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { fromMinor, toMinor } from '@/lib/catalog';
import { money, words } from '@/lib/commerce';
import {
  type DayClose,
  type DayPreview,
  type DayTotals,
  methodWords,
  shiftDay,
} from '@/lib/finance';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { ReasonDrawer, TextAreaField, useStaffNames } from '../orders/shared';
import { useBrandToday } from './shared';

/**
 * Closing a branch day (D9-06): the day's money from the record, the cash the branch should hold,
 * and the cash counted. A closed day is locked; a finance approver can reopen it with a reason.
 */
export function DayCloseScreen() {
  const { brandId, ready, api } = useBrandApi('finance');
  const { branches, branchName } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  const canClose = useCan('finance.cash');
  const canReopen = useCan('finance.reconcile');
  const queryClient = useQueryClient();
  const [picked, setBranchId] = useState('');
  const branchId = picked || branches[0]?.id || '';
  const today = useBrandToday();
  // Yesterday in the market until a day is picked (the market's day is known once places load).
  const [pickedDay, setDay] = useState<string | null>(null);
  const day = pickedDay ?? shiftDay(today, -1);
  const [reopening, setReopening] = useState<DayClose | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const show = (r: DayClose) => {
    setBranchId(r.branchId);
    setDay(r.day);
    // The day opens above the list: take the reader there.
    panel.current?.scrollIntoView({ block: 'start' });
    panel.current?.focus({ preventScroll: true });
  };

  const preview = useQuery({
    queryKey: ['finance', brandId, 'day-close', 'preview', branchId, day],
    enabled: !!brandId && !!branchId,
    queryFn: () => api.get<DayPreview>(`day-close/preview?branchId=${branchId}&day=${day}`),
  });
  const history = useQuery({
    queryKey: ['finance', brandId, 'day-close', 'list', branchId, today],
    enabled: !!brandId,
    queryFn: () =>
      api.get<{ data: DayClose[] }>(
        `day-close?limit=100&from=${shiftDay(today, -60)}&to=${today}${branchId ? `&branchId=${branchId}` : ''}`,
      ),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['finance', brandId] });

  return (
    <>
      <PageHeader
        title="Day close"
        lede="At the end of each day, count the cash in the branch and close the day. Its money is then locked; a finance approver can reopen it with a reason."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Day close" />
      ) : branches.length === 0 ? (
        <Alert tone="info">
          There is no branch to close a day for. Days are closed per branch, for the branches you
          work in.
        </Alert>
      ) : (
        <>
          <Toolbar>
            <SelectField
              compact
              label="Branch"
              value={branchId}
              onChange={(e) => setBranchId(e.target.value)}
            >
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
          </Toolbar>
          {preview.isError && (
            <Alert tone="danger" className="mb-3">
              {errorMessage(preview.error, 'We could not load this day.')}
            </Alert>
          )}
          <div ref={panel} tabIndex={-1} className="scroll-mt-4 outline-none">
            {preview.isPending && (
              <p className="mb-3 text-[13px] text-muted" role="status">
                Loading the day…
              </p>
            )}
            {preview.data && (
              <DayPanel
                key={`${preview.data.branchId}:${preview.data.day}:${preview.data.expectedCashMinor}`}
                preview={preview.data}
                canClose={canClose}
                canReopen={canReopen}
                nameOf={nameOf}
                onReopen={setReopening}
                onDone={refresh}
              />
            )}
          </div>
          <h2 className="mb-2 mt-6 text-sm font-semibold">Closed days, last 60 days</h2>
          <DataTable
            stack
            caption="Closed days"
            rows={history.data?.data}
            rowKey={(r) => r.id}
            loading={history.isPending}
            error={
              history.isError ? errorMessage(history.error, 'We could not load closed days.') : null
            }
            onRetry={() => void history.refetch()}
            empty="No day has been closed yet."
            onRowClick={show}
            columns={[
              {
                id: 'day',
                header: 'Day',
                cell: (r) => (
                  <button
                    type="button"
                    className="font-semibold underline-offset-2 hover:underline"
                    onClick={() => show(r)}
                  >
                    {r.day}
                  </button>
                ),
              },
              { id: 'branch', header: 'Branch', cell: (r) => branchName(r.branchId) },
              {
                id: 'expected',
                header: 'Expected cash',
                className: 'text-end',
                cell: (r) => money(r.expectedCashMinor, r.currencyCode),
              },
              {
                id: 'counted',
                header: 'Counted',
                className: 'text-end',
                cell: (r) => money(r.countedCashMinor, r.currencyCode),
              },
              {
                id: 'diff',
                header: 'Difference',
                className: 'text-end',
                cell: (r) =>
                  r.differenceMinor === 0 ? (
                    '—'
                  ) : (
                    <span className="text-danger">{money(r.differenceMinor, r.currencyCode)}</span>
                  ),
              },
              {
                id: 'status',
                header: 'Status',
                cell: (r) => (
                  <>
                    <StatusTag value={r.status} label={words(r.status)} />
                    <span className="block text-xs text-muted">
                      {r.status === 'REOPENED'
                        ? `${nameOf(r.reopenedByStaffId)}: ${r.reopenReason ?? ''}`
                        : `${nameOf(r.closedByStaffId)}, ${formatDateTime(r.closedAt)}`}
                    </span>
                  </>
                ),
              },
            ]}
          />
          {reopening && (
            <ReasonDrawer
              open
              title={`Reopen ${reopening.day}`}
              intro="The day's money is unlocked so it can be corrected, and the counted cash difference is taken back. Close it again when done."
              submitLabel="Reopen day"
              danger
              onClose={() => setReopening(null)}
              onSubmit={async (reason) => {
                await api.post(`day-close/${reopening.id}/reopen`, { reason });
                await refresh();
              }}
            />
          )}
        </>
      )}
    </>
  );
}

function TotalsTable({ totals, currency }: { totals: DayTotals; currency: string }) {
  const methods = Object.entries(totals.methods);
  if (methods.length === 0) {
    return (
      <p className="text-[13px] text-muted">No money was recorded at this branch on this day.</p>
    );
  }
  return (
    <table className="tabular w-full text-[13px]">
      <caption className="sr-only">Money by method</caption>
      <thead>
        <tr className="border-b border-line text-muted">
          <th className="py-1.5 text-start font-medium">Method</th>
          <th className="py-1.5 text-end font-medium">In</th>
          <th className="py-1.5 text-end font-medium">Out</th>
          <th className="py-1.5 text-end font-medium">Net</th>
        </tr>
      </thead>
      <tbody>
        {methods.map(([m, t]) => (
          <tr key={m} className="border-b border-line last:border-0">
            <td className="py-1.5">{methodWords(m)}</td>
            <td className="py-1.5 text-end">{money(t.inMinor, currency)}</td>
            <td className="py-1.5 text-end">{money(t.outMinor, currency)}</td>
            <td className="py-1.5 text-end font-semibold">{money(t.netMinor, currency)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DayPanel({
  preview,
  canClose,
  canReopen,
  nameOf,
  onReopen,
  onDone,
}: {
  preview: DayPreview;
  canClose: boolean;
  canReopen: boolean;
  nameOf: (id: string | null) => string;
  onReopen: (close: DayClose) => void;
  onDone: () => Promise<unknown>;
}) {
  const { api } = useBrandApi('finance');
  const currency = preview.currencyCode;
  const closed = preview.close?.status === 'CLOSED' ? preview.close : null;
  const [counted, setCounted] = useState(() => fromMinor(preview.expectedCashMinor, currency));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const countedMinor = toMinor(counted, currency);
  const differs = countedMinor !== null && countedMinor !== preview.expectedCashMinor;
  const close = useMutation({
    mutationFn: () => {
      if (countedMinor === null)
        throw new Error('Enter the cash counted, for example 1200 or 1200.50.');
      if (differs && note.trim().length < 3) throw new Error('Say why the cash is different.');
      return api.post('day-close', {
        branchId: preview.branchId,
        day: preview.day,
        countedCashMinor: countedMinor,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
    },
    onSuccess: onDone,
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  const blockers = [
    !preview.dayEnded && 'This day has not ended yet in the market. Close it after midnight.',
    preview.waitingHandovers > 0 &&
      `${preview.waitingHandovers} cash count${preview.waitingHandovers === 1 ? '' : 's'} with a difference still wait${preview.waitingHandovers === 1 ? 's' : ''} for approval.`,
  ].filter((b): b is string => !!b);

  return (
    <Section
      title={`${preview.day}`}
      description={closed ? 'This day is closed.' : 'Not closed yet.'}
      action={
        closed && canReopen ? (
          <Button variant="danger" onClick={() => onReopen(closed)}>
            Reopen day
          </Button>
        ) : undefined
      }
    >
      <TotalsTable totals={closed ? closed.totals : preview.totals} currency={currency} />
      {preview.cashWithRiders.deliveries > 0 && (
        <p className="mt-3 text-[13px] text-muted">
          Riders still hold {money(preview.cashWithRiders.amountMinor, currency)} from{' '}
          {preview.cashWithRiders.deliveries} deliver
          {preview.cashWithRiders.deliveries === 1 ? 'y' : 'ies'}. It is not part of this day until
          it is{' '}
          <Link href="/finance/cash" className="underline underline-offset-2">
            counted at the branch
          </Link>
          .
        </p>
      )}
      {closed ? (
        <div className="mt-4">
          <Facts
            items={[
              ['Expected cash', money(closed.expectedCashMinor, currency)],
              ['Counted', money(closed.countedCashMinor, currency)],
              [
                'Difference',
                closed.differenceMinor === 0 ? 'None' : money(closed.differenceMinor, currency),
              ],
              [
                'Closed by',
                `${nameOf(closed.closedByStaffId)}, ${formatDateTime(closed.closedAt)}`,
              ],
              ...(closed.note ? [['Note', closed.note] as [string, string]] : []),
            ]}
          />
        </div>
      ) : (
        <div className="mt-4 max-w-md">
          {preview.close?.status === 'REOPENED' && (
            <Alert tone="info" className="mb-3">
              Reopened by {nameOf(preview.close.reopenedByStaffId)}: {preview.close.reopenReason}
            </Alert>
          )}
          {blockers.map((b) => (
            <Alert key={b} tone="warn" className="mb-3">
              {b}
            </Alert>
          ))}
          {error && (
            <Alert tone="danger" className="mb-3">
              {error}
            </Alert>
          )}
          <p className="text-[13px]">
            Cash the branch should hold:{' '}
            <strong>{money(preview.expectedCashMinor, currency)}</strong>
          </p>
          {!canClose && (
            <p className="mt-2 text-[13px] text-muted">
              You can see this day but not close it. Closing a day needs the cash permission.
            </p>
          )}
          {canClose && blockers.length === 0 && (
            <>
              <TextField
                label={`Cash counted (${currency})`}
                inputMode="decimal"
                value={counted}
                onChange={(e) => setCounted(e.target.value)}
              />
              {differs && (
                <TextAreaField
                  label="Why is it different?"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                />
              )}
              <Button
                className="mt-4"
                variant="primary"
                busy={close.isPending}
                onClick={() => close.mutate()}
              >
                Close the day
              </Button>
            </>
          )}
        </div>
      )}
    </Section>
  );
}
