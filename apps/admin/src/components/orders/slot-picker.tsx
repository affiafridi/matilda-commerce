'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { failure } from '@/components/delivery/shared';
import { Alert, Button, TextField, cx } from '@/components/ui/primitives';
import { dayText, money, slotText } from '@/lib/commerce';
import { useBrandApi } from '@/lib/ops';
import { type DraftLine, toCartLines } from './line-editor';

export interface ChosenSlot {
  date: string;
  slotId: string;
}

interface Availability {
  deliverable: boolean;
  reason: string | null;
  dates: Array<{
    date: string;
    slots: Array<{
      slotId: string;
      start: string;
      end: string;
      currencyCode: string;
      feeMinor: number;
    }>;
  }>;
}

/**
 * Asks the server which days and times these items can reach the area, and lets staff pick one. The
 * server checks the choice again when the order is saved. Remount (change `key`) when the items or
 * the area change, so old times are never offered for a new basket.
 */
export function SlotPicker({
  marketId,
  areaId,
  lines,
  value,
  onChange,
}: {
  marketId: string;
  areaId: string;
  lines: DraftLine[];
  value: ChosenSlot | null;
  onChange: (slot: ChosenSlot | null) => void;
}) {
  const { api } = useBrandApi('delivery');
  const [from, setFrom] = useState('');
  const [error, setError] = useState<string | null>(null);
  const check = useMutation({
    mutationFn: async () => {
      if (!areaId) throw new Error('Choose the delivery area.');
      return api.post<Availability>('availability-test', {
        marketId,
        areaId,
        lines: toCartLines(lines).map((l) => ({
          productId: l.productId,
          ...(l.variationId ? { variationId: l.variationId } : {}),
          quantity: l.quantity,
        })),
        ...(from ? { from } : {}),
      });
    },
    onMutate: () => onChange(null),
    onSuccess: () => setError(null),
    onError: (e) => setError(failure(e)),
  });
  const result = check.data;

  return (
    <div>
      <div className="flex flex-wrap items-end gap-3">
        <TextField
          label="From day (optional)"
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <Button busy={check.isPending} onClick={() => check.mutate()}>
          Show delivery times
        </Button>
      </div>
      {error && (
        <Alert tone="danger" className="mt-3">
          {error}
        </Alert>
      )}
      {result && !result.deliverable && (
        <Alert tone="info" className="mt-3">
          These items cannot be delivered there on the days checked.
        </Alert>
      )}
      {result?.deliverable && (
        <div className="mt-3" aria-live="polite">
          <p className="mb-2 text-[13px] font-medium">Choose a delivery time</p>
          {result.dates
            .filter((d) => d.slots.length > 0)
            .map((d) => (
              // One group per day, so each time is read with its day.
              <fieldset key={d.date} className="mb-3">
                <legend className="mb-1 text-xs font-semibold text-muted">
                  {dayText(d.date, new Date().toLocaleDateString('en-CA'))}
                </legend>
                <div className="grid gap-1.5 sm:grid-cols-2">
                  {d.slots.map((s) => {
                    const chosen = value?.date === d.date && value.slotId === s.slotId;
                    return (
                      <label
                        key={s.slotId}
                        className={cx(
                          'flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-2 text-[13px]',
                          chosen ? 'border-ink bg-sunken' : 'border-line hover:border-line-strong',
                        )}
                      >
                        <input
                          type="radio"
                          name="delivery-slot"
                          className="size-4"
                          checked={chosen}
                          onChange={() => onChange({ date: d.date, slotId: s.slotId })}
                        />
                        <span className="font-medium">{slotText(s.start, s.end)}</span>
                        <span className="ms-auto text-xs text-muted">
                          {s.feeMinor ? money(s.feeMinor, s.currencyCode) : 'Free'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
        </div>
      )}
    </div>
  );
}
