'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Drawer } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { type OrderDetail, money, textOf } from '@/lib/commerce';
import { useBrandApi } from '@/lib/ops';
import { type DraftLine, LineEditor, emptyLine, toCartLines } from './line-editor';
import { TextAreaField } from './shared';
import { type ChosenSlot, SlotPicker } from './slot-picker';

/**
 * Replaces the items (and optionally the delivery time) of an order that is still waiting for
 * payment. The items are entered again in full; the server prices them and records a new version.
 */
export function RepriceDrawer({ order, onClose }: { order: OrderDetail; onClose: () => void }) {
  const { brandId, api } = useBrandApi('orders');
  const queryClient = useQueryClient();
  const [lines, setLines] = useState<DraftLine[]>(() => [emptyLine()]);
  const [moveTime, setMoveTime] = useState(false);
  const [slot, setSlot] = useState<ChosenSlot | null>(null);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: async () => {
      const items = toCartLines(lines);
      if (moveTime && !slot) throw new Error('Show the delivery times and choose one.');
      if (reason.trim().length < 3) throw new Error('Give a reason.');
      return api.post(`${order.id}/reprice`, {
        reason: reason.trim(),
        lines: items,
        ...(moveTime && slot ? { delivery: slot } : {}),
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders', brandId] }),
        queryClient.invalidateQueries({ queryKey: ['order-extras', brandId] }),
      ]);
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  return (
    <Drawer
      open
      title="Change items"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Price and save
          </Button>
        </>
      }
    >
      <p className="mb-2 text-[13px] text-muted">
        Enter every item the order should now contain. These replace the current items:
      </p>
      <ul className="mb-4 text-[13px]">
        {order.lines.map((l) => (
          <li key={l.position}>
            {l.quantity} × {textOf(l.name)} ({money(l.totalMinor, order.totals.currency)})
          </li>
        ))}
      </ul>
      {error && (
        <Alert tone="danger" className="mb-3">
          {error}
        </Alert>
      )}
      {brandId && (
        <LineEditor
          brandId={brandId}
          lines={lines}
          onChange={(next) => {
            setLines(next);
            setSlot(null);
          }}
        />
      )}
      <label className="mt-4 flex items-center gap-2 text-[13px]">
        <input
          type="checkbox"
          className="size-4"
          checked={moveTime}
          onChange={(e) => {
            setMoveTime(e.target.checked);
            setSlot(null);
          }}
        />
        Also change the delivery day or time
      </label>
      {moveTime && (
        <div className="mt-3">
          <SlotPicker
            key={JSON.stringify(lines)}
            marketId={order.marketId}
            areaId={order.delivery.areaId ?? ''}
            lines={lines}
            value={slot}
            onChange={setSlot}
          />
        </div>
      )}
      <TextAreaField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
    </Drawer>
  );
}
