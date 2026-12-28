'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { type ReactNode, useMemo, useState } from 'react';
import { PageHeader, SelectField, Toolbar } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { http } from '@/lib/http';
import { fromMinor } from '@/lib/catalog';
import { money, words } from '@/lib/commerce';
import { NeedsBrand, WEEKDAYS, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { HIDDEN_COLUMNS, type ReportDef, heading, reportDef } from '@/lib/reports';
import { ExportButton, PeriodPicker, usePeriod } from '../finance/shared';
import { useStaffNames } from '../orders/shared';
import { useScope } from '../scope-context';

type Row = Record<string, unknown>;
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v);
const MAX_ROWS = 500;

/** One report: filters, the parts of the answer as tables, a small trend chart, and Export. */
export function ReportScreen({ reportKey }: { reportKey: string }) {
  const def = reportDef(reportKey);
  if (!def) {
    return (
      <>
        <PageHeader title="Report not found" />
        <Alert tone="info">
          There is no report at this address. Choose one from Reports in the menu.
        </Alert>
      </>
    );
  }
  return <Report def={def} />;
}

function Report({ def }: { def: ReportDef }) {
  const { brandId, ready, api } = useBrandApi('reports');
  const { choices } = useScope();
  const { markets, branches } = useBrandPlaces();
  const allowed = useCan(def.permission);
  const [period, setPeriod] = usePeriod('7d');
  const [groupBy, setGroupBy] = useState('day');
  const [compare, setCompare] = useState('none');
  const [marketId, setMarketId] = useState('');
  const [pickedBranch, setBranchId] = useState('');
  // Branches of the chosen market only; a branch of another market is dropped when it changes.
  const shownBranches = marketId
    ? branches.filter((b) => b.markets.some((l) => l.marketId === marketId))
    : branches;
  const branchId = shownBranches.some((b) => b.id === pickedBranch) ? pickedBranch : '';

  const filter = useMemo(
    () => ({
      from: period.from,
      to: period.to,
      ...(def.grouped ? { groupBy } : {}),
      ...(def.comparable ? { compare } : {}),
      ...(marketId ? { marketId } : {}),
      ...(branchId ? { branchId } : {}),
    }),
    [period, groupBy, compare, marketId, branchId, def],
  );
  const query = useQuery({
    queryKey: ['reports', brandId, def.key, filter],
    enabled: !!brandId && allowed,
    queryFn: () => api.get<Row>(`${def.key}?${new URLSearchParams(filter)}`),
  });

  return (
    <>
      <PageHeader
        title={def.title}
        crumbs={[{ label: 'Reports' }, { label: def.title }]}
        lede={def.lede}
        actions={
          brandId &&
          allowed && (
            <ExportButton
              kind={def.key}
              filter={{
                from: period.from,
                to: period.to,
                marketId,
                branchId,
                ...(def.grouped ? { groupBy } : {}),
              }}
              personalData={def.personalData}
            />
          )
        }
      />
      {!brandId && ready && choices.allowAllBrands && allowed ? (
        <AllBrandsReport def={def} />
      ) : !brandId ? (
        <NeedsBrand ready={ready} what="Reports" />
      ) : !allowed ? (
        <Alert tone="info">
          You do not have permission to see this report. Ask an administrator for{' '}
          {def.permission === 'finance.view' ? 'finance' : 'reports'} access.
        </Alert>
      ) : (
        <>
          <Toolbar>
            <PeriodPicker value={period} onChange={setPeriod} />
            {def.grouped && (
              <SelectField
                compact
                label="Show by"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value)}
              >
                <option value="day">Day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
              </SelectField>
            )}
            {def.comparable && (
              <SelectField
                compact
                label="Compare with"
                value={compare}
                onChange={(e) => setCompare(e.target.value)}
              >
                <option value="none">Nothing</option>
                <option value="previous">The period before</option>
                <option value="last-year">The same days last year</option>
              </SelectField>
            )}
            {markets.length > 1 && (
              <SelectField
                compact
                label="Market"
                value={marketId}
                onChange={(e) => setMarketId(e.target.value)}
              >
                <option value="">All markets</option>
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code.toUpperCase()}
                  </option>
                ))}
              </SelectField>
            )}
            {shownBranches.length > 1 && (
              <SelectField
                compact
                label="Branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
              >
                <option value="">All branches</option>
                {shownBranches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </SelectField>
            )}
          </Toolbar>
          {query.isError && (
            <div className="grid justify-items-start gap-2">
              <Alert tone="danger">
                {errorMessage(query.error, 'We could not load this report.')}
              </Alert>
              <Button onClick={() => void query.refetch()}>Try again</Button>
            </div>
          )}
          {query.isPending && (
            <p className="text-[13px] text-muted" role="status">
              Loading the report…
            </p>
          )}
          {query.data &&
            def.parts.map((part) => (
              <Part
                key={part.key}
                title={part.title}
                value={query.data[part.key]}
                chart={part.chart}
              />
            ))}
        </>
      )}
    </>
  );
}

interface AllBrandsAnswer {
  brands: { id: string; name: string }[];
  combined: Row[] | null;
  byBrand: Row[] | null;
}

/**
 * "All brands" chosen in the top bar (D9-04): each brand's headline figures side by side and added
 * up within one currency. The server allows it only to people who reach the whole of every brand.
 */
function AllBrandsReport({ def }: { def: ReportDef }) {
  const { selectBrand } = useScope();
  const [period, setPeriod] = usePeriod('7d');
  const query = useQuery({
    queryKey: ['reports', 'all-brands', def.key, period.from, period.to],
    queryFn: () =>
      http.get<AllBrandsAnswer>(
        `/admin/reports/${def.key}?${new URLSearchParams({ from: period.from, to: period.to })}`,
      ),
  });
  return (
    <>
      <Toolbar>
        <PeriodPicker value={period} onChange={setPeriod} />
      </Toolbar>
      <p className="mb-4 max-w-3xl text-[13px] text-muted">
        All brands. Figures are added up only within the same currency; averages and percentages are
        shown for each brand, never added. To filter by market or branch, see trends or export, open
        one brand.
      </p>
      {query.isError && (
        <div className="grid justify-items-start gap-2">
          <Alert tone="danger">
            {errorMessage(query.error, 'We could not load this report for all brands.')}
          </Alert>
          <Button onClick={() => void query.refetch()}>Try again</Button>
        </div>
      )}
      {query.isPending && (
        <p className="text-[13px] text-muted" role="status">
          Loading the report for every brand…
        </p>
      )}
      {query.data && (
        <>
          {query.data.combined ? (
            <>
              <Part title="All brands together" value={query.data.combined} />
              <Part title="By brand" value={query.data.byBrand} />
            </>
          ) : (
            <Alert tone="info">
              This report lists the details of each brand, which cannot be added together. Open one
              brand to see it.
            </Alert>
          )}
          <section className="mb-5" aria-label="Open one brand">
            <h2 className="mb-2 text-sm font-semibold text-ink">Open one brand</h2>
            <div className="flex flex-wrap gap-2">
              {query.data.brands.map((b) => (
                <Button key={b.id} onClick={() => void selectBrand(b.id)}>
                  {b.name}
                </Button>
              ))}
            </div>
          </section>
        </>
      )}
    </>
  );
}
/** One part of the answer: a table of rows, a set of figures, or nested parts. */
function Part({ title, value, chart }: { title: string; value: unknown; chart?: string }) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const rows = value.filter(isRow);
    return (
      <section className="mb-5" aria-label={title}>
        <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-line bg-surface px-4 py-3 text-[13px] text-muted">
            Nothing in this period.
          </p>
        ) : (
          <>
            {chart && <TrendBars rows={rows} metric={chart} />}
            <RowsTable rows={rows} caption={title} />
          </>
        )}
      </section>
    );
  }
  if (isRow(value)) {
    const nested = Object.entries(value).filter(([, v]) => Array.isArray(v) || isRow(v));
    const plain = Object.entries(value).filter(([, v]) => !Array.isArray(v) && !isRow(v));
    return (
      <section className="mb-5" aria-label={title}>
        <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
        {plain.length > 0 && <Figures row={value} keys={plain.map(([k]) => k)} />}
        {nested.map(([k, v]) => (
          <Part key={k} title={heading(k)} value={v} />
        ))}
      </section>
    );
  }
  return null;
}

/** Single figures shown side by side. */
function Figures({ row, keys }: { row: Row; keys: string[] }) {
  const cell = useCell();
  return (
    <dl className="mb-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
      {keys.map((k) => (
        <div key={k} className="bg-surface px-4 py-3">
          <dt className="text-xs text-muted">{heading(k)}</dt>
          <dd className="tabular mt-1 text-base font-semibold">{cell(row, k)}</dd>
        </div>
      ))}
    </dl>
  );
}

function RowsTable({ rows, caption }: { rows: Row[]; caption: string }) {
  const cell = useCell();
  const columns = useMemo(() => {
    const keys: string[] = [];
    for (const r of rows.slice(0, 50)) {
      for (const k of Object.keys(r)) if (!keys.includes(k) && !HIDDEN_COLUMNS.has(k)) keys.push(k);
    }
    // The currency is shown with each amount, so its own column is only kept when nothing else shows it.
    const hasMoney = keys.some((k) => k.endsWith('Minor'));
    return keys.filter((k) => !(hasMoney && (k === 'currencyCode' || k === 'currency')));
  }, [rows]);
  const numeric = (k: string) => rows.some((r) => typeof r[k] === 'number');
  return (
    <div className="overflow-x-auto rounded-lg border border-line bg-surface">
      <table className="tabular w-full text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-line text-muted">
            {columns.map((k) => (
              <th
                key={k}
                scope="col"
                className={`whitespace-nowrap px-3 py-2 font-medium ${numeric(k) ? 'text-end' : 'text-start'}`}
              >
                {heading(k)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, MAX_ROWS).map((r, i) => (
            <tr key={i} className="border-b border-line last:border-0">
              {columns.map((k) => (
                <td key={k} className={`px-3 py-2 ${numeric(k) ? 'text-end' : ''}`}>
                  {cell(r, k)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > MAX_ROWS && (
        <p className="border-t border-line px-3 py-2 text-xs text-muted">
          Showing the first {MAX_ROWS}. Export to see every row.
        </p>
      )}
    </div>
  );
}

/** How one value is written: money with its currency, names for ids, links for orders. */
function useCell() {
  const { branchName, markets } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  // A figure without its own currency is in the brand's currency (its first market's).
  const brandCurrency =
    markets[0]?.currencies.find((c) => c.isDefault)?.currencyCode ??
    markets[0]?.currencies[0]?.currencyCode ??
    null;
  return function cellOf(row: Row, key: string): ReactNode {
    const v = row[key];
    const currency =
      typeof row.currencyCode === 'string'
        ? row.currencyCode
        : typeof row.currency === 'string'
          ? row.currency
          : null;
    if (v === null || v === undefined || v === '') {
      return key === 'branchId' ? 'No branch yet' : '—';
    }
    if (key.endsWith('Minor') && typeof v === 'number') {
      if (currency) return money(v, currency);
      return brandCurrency ? fromMinor(v, brandCurrency) : v.toLocaleString('en');
    }
    if (key === 'branchId' && typeof v === 'string') return branchName(v);
    if ((key === 'riderStaffId' || key === 'staffId') && typeof v === 'string') return nameOf(v);
    if (key === 'orderNumber' && typeof row.orderId === 'string') {
      return (
        <Link href={`/orders/${row.orderId}`} className="underline-offset-2 hover:underline">
          {String(v)}
        </Link>
      );
    }
    if (key === 'weekday' && typeof v === 'number') return WEEKDAYS[v] ?? v;
    if (key === 'hour' && typeof v === 'number') return `${String(v).padStart(2, '0')}:00`;
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (typeof v === 'number') return v.toLocaleString('en');
    if (Array.isArray(v))
      return v.map((x) => (isRow(x) ? Object.values(x).join(' ') : String(x))).join(', ');
    if (isRow(v)) {
      return Object.entries(v)
        .map(([k, x]) => `${words(k)}: ${String(x)}`)
        .join(', ');
    }
    const text = String(v);
    return /^[A-Z][A-Z_]+$/.test(text) ? words(text) : text;
  };
}

/** A small bar chart of one column over the period (D9-10: our own drawing, no chart library). */
function TrendBars({ rows, metric }: { rows: Row[]; metric: string }) {
  const currency = typeof rows[0]?.currencyCode === 'string' ? rows[0].currencyCode : null;
  // One currency per chart: the first one listed.
  const points = rows
    .filter((r) => !currency || r.currencyCode === currency)
    .filter((r) => typeof r.bucket === 'string' && typeof r[metric] === 'number')
    .map((r) => ({ label: r.bucket as string, value: r[metric] as number }));
  if (points.length < 2) return null;
  const max = Math.max(...points.map((p) => p.value), 1);
  const width = 100 / points.length;
  const show = (v: number) =>
    metric.endsWith('Minor') && currency ? money(v, currency) : v.toLocaleString('en');
  const peak = points.reduce((a, b) => (b.value > a.value ? b : a));
  return (
    <figure className="mb-3 rounded-lg border border-line bg-surface px-4 pb-2 pt-3">
      <svg
        viewBox="0 0 100 40"
        preserveAspectRatio="none"
        className="h-28 w-full"
        role="img"
        aria-label={`${heading(metric)} from ${points[0]?.label} to ${points.at(-1)?.label}; highest ${show(peak.value)} on ${peak.label}.`}
      >
        {points.map((p, i) => {
          const h = (Math.max(p.value, 0) / max) * 38;
          return (
            <rect
              key={p.label}
              x={i * width + width * 0.15}
              y={40 - h}
              width={width * 0.7}
              height={h}
              className="fill-[var(--ink-2)]"
            >
              <title>{`${p.label}: ${show(p.value)}`}</title>
            </rect>
          );
        })}
      </svg>
      <figcaption className="mt-1 flex justify-between text-xs text-muted">
        <span>{points[0]?.label}</span>
        <span>
          {heading(metric)}
          {currency ? ` (${currency})` : ''}, highest {show(peak.value)}
        </span>
        <span>{points.at(-1)?.label}</span>
      </figcaption>
    </figure>
  );
}
