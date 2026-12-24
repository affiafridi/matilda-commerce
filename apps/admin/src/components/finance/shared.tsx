'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Checkbox, Drawer, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { type ExportJob, PERIODS, type PeriodKey, periodRange, todayText } from '@/lib/finance';
import { useBrandApi, useBrandPlaces } from '@/lib/ops';
import { useScope } from '../scope-context';

export interface Period {
  key: PeriodKey;
  from: string;
  to: string;
}

/**
 * Today in the market the person works in (the one chosen in the top bar, else the brand's first),
 * so "Today" means the same day as the reports and the day close, wherever the computer is. Checked
 * every minute, so a screen left open past midnight moves on to the new day.
 */
export function useBrandToday(): string {
  const { scope } = useScope();
  const { markets } = useBrandPlaces();
  const timeZone = (markets.find((m) => m.id === scope.marketId) ?? markets[0])?.timezone;
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  return todayText(timeZone);
}

export function usePeriod(initial: PeriodKey = '7d') {
  const today = useBrandToday();
  const [period, setPeriod] = useState<Period>(() => ({
    key: initial,
    ...periodRange(initial, today),
  }));
  // A named period follows the market's day once it is known, and when the day changes.
  const [seen, setSeen] = useState(today);
  if (seen !== today) {
    setSeen(today);
    if (period.key !== 'custom') setPeriod({ key: period.key, ...periodRange(period.key, today) });
  }
  return [period, setPeriod] as const;
}

/** A named period (Today, Last 7 days...) or two dates. */
export function PeriodPicker({
  value,
  onChange,
}: {
  value: Period;
  onChange: (next: Period) => void;
}) {
  const today = useBrandToday();
  return (
    <>
      <SelectField
        compact
        label="Period"
        value={value.key}
        onChange={(e) => {
          const key = e.target.value as PeriodKey;
          onChange(key === 'custom' ? { ...value, key } : { key, ...periodRange(key, today) });
        }}
      >
        {PERIODS.map(([k, text]) => (
          <option key={k} value={k}>
            {text}
          </option>
        ))}
      </SelectField>
      {value.key === 'custom' && (
        <>
          <TextField
            label="From"
            type="date"
            value={value.from}
            max={value.to}
            onChange={(e) => e.target.value && onChange({ ...value, from: e.target.value })}
          />
          <TextField
            label="To"
            type="date"
            value={value.to}
            min={value.from}
            onChange={(e) => e.target.value && onChange({ ...value, to: e.target.value })}
          />
        </>
      )}
    </>
  );
}

/**
 * Export as CSV: asks for the file, which is prepared in the background and listed under Finance,
 * Exports for 24 hours. The server asks for a fresh two-factor code first.
 */
export function ExportButton({
  kind,
  filter,
  personalData = false,
}: {
  kind: string;
  filter: Record<string, string | undefined>;
  /** Offer customer details (only shown to people who may view customers). */
  personalData?: boolean;
}) {
  const orderList = kind === 'order-list';
  const allowed = useCan(orderList ? 'orders.export' : 'finance.export');
  const mayPersonal = useCan('customers.view');
  const { api } = useBrandApi('exports');
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [personal, setPersonal] = useState(false);
  const [done, setDone] = useState<ExportJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ask = useMutation({
    mutationFn: () => {
      const clean = Object.fromEntries(Object.entries(filter).filter(([, v]) => v));
      const body = { filter: clean, includePersonalData: personal };
      return orderList
        ? api.post<ExportJob>('orders', body)
        : api.post<ExportJob>('', { kind, ...body });
    },
    onSuccess: async (job) => {
      setDone(job);
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['exports'] });
    },
    onError: (e) => setError(errorMessage(e)),
  });
  if (!allowed) return null;
  const close = () => {
    setOpen(false);
    setDone(null);
    setError(null);
  };
  return (
    <>
      <Button onClick={() => setOpen(true)}>Export</Button>
      <Drawer
        open={open}
        title="Export as a spreadsheet"
        onClose={close}
        footer={
          done ? (
            <Button onClick={close}>Close</Button>
          ) : (
            <>
              <Button onClick={close}>Cancel</Button>
              <Button variant="primary" busy={ask.isPending} onClick={() => ask.mutate()}>
                Prepare the file
              </Button>
            </>
          )
        }
      >
        {done ? (
          <Alert tone={done.status === 'FAILED' ? 'danger' : 'ok'}>
            {done.status === 'FAILED'
              ? (done.error ?? 'The export could not be prepared.')
              : done.status === 'READY'
                ? 'Your file is ready.'
                : 'Your file is being prepared.'}{' '}
            Find it under{' '}
            <Link href="/finance/exports" className="underline underline-offset-2">
              Finance, Exports
            </Link>
            . It is kept for 24 hours.
          </Alert>
        ) : (
          <>
            <p className="mb-4 text-[13px] text-muted">
              A CSV file for Excel with what this page shows for the chosen period and places.
              Exports are recorded in the audit log, and you will be asked for your two-factor code.
            </p>
            {error && (
              <Alert tone="danger" className="mb-4">
                {error}
              </Alert>
            )}
            {personalData && mayPersonal && (
              <Checkbox
                label="Include customer names, phones and addresses"
                help="Only include these if you need them. Keep the file safe and delete it after use."
                checked={personal}
                onChange={(e) => setPersonal(e.target.checked)}
              />
            )}
          </>
        )}
      </Drawer>
    </>
  );
}
