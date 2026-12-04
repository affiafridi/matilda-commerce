'use client';

import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { failure } from '@/components/delivery/shared';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { money } from '@/lib/commerce';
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
          label="Look from"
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
        <fieldset className="mt-3" aria-live="polite">
          <legend className="mb-1 text-[13px] font-medium">Delivery time</legend>
          {result.dates.flatMap((d) =>
            d.slots.map((s) => (
              <label
                key={`${d.date}-${s.slotId}`}
                className="flex items-center gap-2 py-1 text-[13px]"
              >
                <input
                  type="radio"
                  name="delivery-slot"
                  className="size-4"
                  checked={value?.date === d.date && value.slotId === s.slotId}
                  onChange={() => onChange({ date: d.date, slotId: s.slotId })}
                />
                {d.date}, {s.start} to {s.end} (delivery {money(s.feeMinor, s.currencyCode)})
              </label>
            )),
          )}
        </fieldset>
      )}
    </div>
  );
}
