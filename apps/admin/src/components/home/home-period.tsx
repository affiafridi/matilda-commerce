'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useScope } from '@/components/scope-context';
import { Alert } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { money } from '@/lib/commerce';
import { type PeriodKey, periodRange } from '@/lib/finance';
import { http } from '@/lib/http';
import { useBrandToday } from '../finance/shared';

const CHOICES: Array<[PeriodKey, string]> = [
  ['today', 'Today'],
  ['week', 'This week'],
  ['month', 'This month'],
];

interface ValueTotals {
  currencyCode: string;
  orders: number;
  totalMinor: number;
  averageOrderMinor: number;
  itemsPerOrder: number;
}

/**
 * Home's period picker (step 9.11): orders, sales and average order for today, this week or this
 * month, from the order value report, with links into the reports. Needs `reports.view`.
 */
export function HomePeriod() {
  const { scope, ready, key } = useScope();
  const canView = useCan('reports.view');
  const canMoney = useCan('finance.view');
  const [choice, setChoice] = useState<PeriodKey>('week');
  const range = periodRange(choice, useBrandToday());
  const params = new URLSearchParams({ ...range, groupBy: 'day' });
  if (scope.marketId) params.set('marketId', scope.marketId);
  if (scope.branchId) params.set('branchId', scope.branchId);
  const report = useQuery({
    queryKey: ['home-period', key, choice, range.from, range.to],
    enabled: ready && canView && !!scope.brandId,
    queryFn: () =>
      http.get<{ totals: ValueTotals[] }>(
        `/admin/brands/${scope.brandId}/reports/order-value?${params}`,
      ),
  });
  if (!ready || !canView || !scope.brandId) return null;

  return (
    <section aria-labelledby="home-period" className="mt-6">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 id="home-period" className="text-sm font-semibold text-ink">
          Sales
        </h2>
        <div role="group" aria-label="Period" className="flex gap-0.5 rounded-md bg-sunken p-0.5">
          {CHOICES.map(([k, label]) => (
            <button
              key={k}
              type="button"
              aria-pressed={choice === k}
              onClick={() => setChoice(k)}
              className={
                choice === k
                  ? 'rounded bg-surface px-2.5 py-1 text-[13px] font-medium text-ink shadow-btn'
                  : 'rounded px-2.5 py-1 text-[13px] text-muted hover:text-ink'
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <Link
          href={canMoney ? '/reports/sales-summary' : '/reports/order-value'}
          className="text-[13px] text-link underline underline-offset-2"
        >
          Open reports
        </Link>
      </div>
      {report.isError ? (
        <Alert tone="danger">{errorMessage(report.error, 'We could not load sales.')}</Alert>
      ) : (
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
          {(report.data?.totals.length
            ? report.data.totals
            : [
                {
                  currencyCode: '',
                  orders: 0,
                  totalMinor: 0,
                  averageOrderMinor: 0,
                  itemsPerOrder: 0,
                },
              ]
          ).flatMap((t) =>
            [
              ['Orders', report.data ? String(t.orders) : '…'],
              ['Sales', report.data && t.currencyCode ? money(t.totalMinor, t.currencyCode) : '—'],
              [
                'Average order',
                report.data && t.currencyCode ? money(t.averageOrderMinor, t.currencyCode) : '—',
              ],
              ['Items per order', report.data && t.orders ? String(t.itemsPerOrder) : '—'],
            ].map(([label, value]) => (
              <div key={`${t.currencyCode}:${label}`} className="bg-surface px-4 py-3">
                <dt className="text-xs text-muted">
                  {label}
                  {report.data && report.data.totals.length > 1 ? ` (${t.currencyCode})` : ''}
                </dt>
                <dd className="tabular mt-1 text-lg font-semibold">{value}</dd>
              </div>
            )),
          )}
        </dl>
      )}
      <p className="mt-2 text-xs text-muted">
        Confirmed orders, without cancelled ones. See{' '}
        <Link href="/reports/products" className="underline underline-offset-2">
          what sold
        </Link>
        ,{' '}
        <Link href="/reports/deliveries" className="underline underline-offset-2">
          deliveries
        </Link>{' '}
        and{' '}
        <Link href="/reports/channels" className="underline underline-offset-2">
          channels
        </Link>
        .
      </p>
    </section>
  );
}
