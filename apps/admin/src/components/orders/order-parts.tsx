'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useRef, useState } from 'react';
import { errorMessage } from '@/lib/auth';
import { type OrderDetail, type TimelineEntry, dayText, slotText, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { useBrandApi } from '@/lib/ops';
import { useDismiss } from '../shell/use-dismiss';
import { Button, FIELD_CONTROL, cx } from '../ui/primitives';

export const CARD = 'mb-4 rounded-lg border border-line bg-surface';

/** One part of the order's side card. */
export function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="border-b border-line px-4 py-3 last:border-b-0">
      <h2 className="mb-1 text-xs font-medium text-muted">{title}</h2>
      <div className="text-[13px]">{children}</div>
    </section>
  );
}

/** The less frequent things to do with an order. */
export function MoreActions({
  actions,
}: {
  actions: Array<(string | (() => void))[] | false | null | undefined>;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useDismiss(open, root, trigger, () => setOpen(false));
  const list = actions.filter(Boolean) as Array<[string, () => void]>;
  if (list.length === 0) return null;
  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="inline-flex h-8 items-center rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken"
      >
        More actions
      </button>
      {open && (
        <ul className="absolute end-0 top-9 z-10 w-52 rounded-lg border border-line bg-surface p-1 shadow-pop">
          {list.map(([label, run]) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  run();
                }}
                className={cx(
                  'w-full rounded-md px-2.5 py-1.5 text-start text-[13px] hover:bg-hover',
                  label.startsWith('Cancel') && 'text-danger',
                )}
              >
                {label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Where the order is on its way from received to delivered. */
export function Progress({
  order: o,
  pickup,
  today,
}: {
  order: OrderDetail;
  pickup: boolean;
  today: string;
}) {
  const steps = pickup
    ? ['Received', 'Confirmed', 'In production', 'Ready', 'Picked up']
    : ['Received', 'Confirmed', 'In production', 'Ready', 'Out for delivery', 'Delivered'];
  const done = ['DELIVERED', 'PICKED_UP'].includes(o.fulfillmentStatus);
  const reached = done
    ? steps.length - 1
    : o.fulfillmentStatus === 'OUT_FOR_DELIVERY'
      ? 4
      : o.productionReadyAt || o.fulfillmentStatus === 'PICKUP_READY'
        ? 3
        : o.productionStartedAt
          ? 2
          : o.confirmedAt
            ? 1
            : 0;
  return (
    <section aria-labelledby="progress-h" className={cx(CARD, 'px-4 py-3.5')}>
      <div className="mb-3 flex justify-between gap-3">
        <h2 id="progress-h" className="text-sm font-semibold">
          Progress
        </h2>
        {o.delivery.date && (
          <p className="text-[13px] text-muted">
            {pickup ? 'Collect' : 'Deliver'} {dayText(o.delivery.date, today)}
            {o.delivery.start ? `, ${slotText(o.delivery.start, o.delivery.end)}` : ''}
          </p>
        )}
      </div>
      <ol className="flex gap-1">
        {steps.map((step, i) => (
          <li
            key={step}
            aria-current={i === reached ? 'step' : undefined}
            className={cx(
              'min-w-0 flex-1 border-t-[3px] pt-2 text-xs',
              i <= reached ? 'border-ink' : 'border-sunken text-muted',
              i === reached && 'font-semibold',
            )}
          >
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A place to leave an internal note, and everything that happened, newest first. */
export function Activity({
  orderId,
  canNote,
  notes,
  entries,
  failed,
  nameOf,
}: {
  orderId: string;
  canNote: boolean;
  notes: OrderDetail['notes'];
  entries: TimelineEntry[];
  failed: boolean;
  nameOf: (id: string) => string;
}) {
  const { brandId, api } = useBrandApi('orders');
  const queryClient = useQueryClient();
  const [text, setText] = useState('');
  const add = useMutation({
    mutationFn: () => api.post(`${orderId}/notes`, { body: text.trim(), internal: true }),
    onSuccess: async () => {
      setText('');
      await queryClient.invalidateQueries({ queryKey: ['orders', brandId] });
      await queryClient.invalidateQueries({ queryKey: ['order-extras', brandId] });
    },
  });
  const events = [
    ...notes.map((n) => ({
      at: n.at,
      title: n.body,
      by: `${nameOf(n.staffId)} · ${n.internal ? 'internal note' : 'shown to the customer'}`,
    })),
    ...entries
      .filter((e) => e.type !== 'NOTE')
      .map((e) => ({
        at: e.at,
        title: [
          words(e.type === 'STATUS' ? (e.dimension ?? '') : e.type),
          e.to ? `${e.from ? `${words(e.from)} to ` : ''}${words(e.to)}` : '',
          e.reason ?? '',
        ]
          .filter(Boolean)
          .join(' · '),
        by: e.actorStaffId ? nameOf(e.actorStaffId) : e.actorCustomerId ? 'Customer' : 'System',
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <section aria-labelledby="activity-h" className={cx(CARD, 'p-4')}>
      <h2 id="activity-h" className="mb-3 text-sm font-semibold">
        Activity
      </h2>
      {canNote && (
        <div className="mb-4">
          <textarea
            aria-label="Internal note"
            placeholder="Add an internal note. Customers never see it."
            rows={2}
            maxLength={2000}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className={cx(FIELD_CONTROL, '!h-16 border-line-strong py-2')}
          />
          {text.trim() && (
            <Button size="sm" className="mt-2" busy={add.isPending} onClick={() => add.mutate()}>
              Add note
            </Button>
          )}
          {add.isError && (
            <p role="alert" className="mt-2 text-[13px] text-danger">
              {errorMessage(add.error)}
            </p>
          )}
        </div>
      )}
      {failed && <p className="text-[13px] text-danger">We could not load the history.</p>}
      <ol className="text-[13px]">
        {events.map((e, i) => (
          <li key={`${e.at}-${i}`} className="relative pb-3 ps-5 last:pb-0">
            <span
              aria-hidden
              className={cx(
                'absolute start-0 top-1.5 size-2 rounded-full',
                i === 0 ? 'bg-ink' : 'bg-line-strong',
              )}
            />
            <p className="whitespace-pre-wrap">{e.title}</p>
            <p className="text-xs text-muted">
              {formatDateTime(e.at)} · {e.by}
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
