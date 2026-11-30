'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable, Drawer, Facts, PageHeader, Section, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { toMinor } from '@/lib/catalog';
import { type OrderDetail, money, textOf, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

const METHODS = [
  ['BANK_TRANSFER', 'Bank transfer'],
  ['CARD_MACHINE', 'Card machine'],
  ['CASH', 'Cash'],
  ['OTHER', 'Other'],
] as const;

/** One order as it was placed, with its payment and history. Read-only apart from recording money received. */
export function OrderDetailScreen({ orderId }: { orderId: string }) {
  const { brandId, ready, api } = useBrandApi('orders');
  const canRecord = useCan('orders.edit');
  const [recording, setRecording] = useState(false);

  const order = useQuery({
    queryKey: ['orders', brandId, orderId],
    enabled: !!brandId,
    queryFn: () => api.get<OrderDetail>(orderId),
  });
  const o = order.data;
  const due = o
    ? o.payment
      ? o.payment.amountMinor - o.payment.paidMinor
      : o.totals.totalMinor
    : 0;
  const canTakePayment =
    !!o &&
    canRecord &&
    ['UNPAID', 'PENDING', 'COD_PENDING', 'PARTIALLY_PAID'].includes(o.paymentStatus) &&
    o.status !== 'CANCELLED' &&
    o.status !== 'COMPLETED';

  return (
    <>
      <PageHeader
        title={o ? `Order ${o.number}` : 'Order'}
        crumbs={[{ label: 'Orders', href: '/orders' }, { label: o?.number ?? 'Order' }]}
        actions={
          canTakePayment && (
            <Button variant="primary" onClick={() => setRecording(true)}>
              Record a payment
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : order.isError ? (
        <Alert tone="danger">{errorMessage(order.error, 'We could not load this order.')}</Alert>
      ) : !o ? (
        <p className="text-[13px] text-muted">Loading the order…</p>
      ) : (
        <>
          <Facts
            items={[
              ['Order status', words(o.status)],
              ['Payment', words(o.paymentStatus)],
              ['Fulfillment', words(o.fulfillmentStatus)],
              ['Placed', formatDateTime(o.placedAt)],
              ['Confirmed', o.confirmedAt ? formatDateTime(o.confirmedAt) : '—'],
              ['Cancelled', o.cancelledAt ? formatDateTime(o.cancelledAt) : '—'],
            ]}
          />

          <div className="mt-6" />
          <Section title="Customer and delivery">
            <Facts
              items={[
                ['Ordered by', `${o.contact.name}, ${o.contact.email}, ${o.contact.phone}`],
                ['Recipient', `${o.recipient.name}, ${o.recipient.phone}`],
                [
                  'Address',
                  [
                    o.deliveryAddress.line1,
                    o.deliveryAddress.line2,
                    o.deliveryAddress.city,
                    o.deliveryAddress.notes,
                  ]
                    .filter(Boolean)
                    .join(', ') || '—',
                ],
                [
                  'Delivery',
                  o.delivery.date
                    ? `${o.delivery.date}, ${o.delivery.start ?? ''} to ${o.delivery.end ?? ''} (${words(o.delivery.methodKind ?? '')})`
                    : '—',
                ],
                ['Gift message', o.giftMessage ?? '—'],
                ['Anonymous gift', o.anonymousGift ? 'Yes' : 'No'],
                ['Instructions', o.instructions ?? '—'],
              ]}
            />
          </Section>

          <Section title="Items">
            <DataTable
              caption="Order items"
              rows={o.lines}
              rowKey={(l) => String(l.position)}
              empty="No items."
              columns={[
                {
                  id: 'name',
                  header: 'Item',
                  cell: (l) => (
                    <>
                      {textOf(l.name)}
                      {l.kind === 'GIFT' && (
                        <span className="ms-2 text-xs text-muted">Free gift</span>
                      )}
                      {l.sku && <span className="block text-xs text-muted">{l.sku}</span>}
                    </>
                  ),
                },
                { id: 'qty', header: 'Qty', className: 'text-end', cell: (l) => l.quantity },
                {
                  id: 'unit',
                  header: 'Price',
                  className: 'text-end',
                  cell: (l) => money(l.unitMinor, o.totals.currency),
                },
                {
                  id: 'discount',
                  header: 'Discount',
                  className: 'text-end',
                  cell: (l) => (l.discountMinor ? money(l.discountMinor, o.totals.currency) : '—'),
                },
                {
                  id: 'total',
                  header: 'Total',
                  className: 'text-end',
                  cell: (l) => money(l.totalMinor, o.totals.currency),
                },
              ]}
            />
            <div className="mt-4 ms-auto max-w-xs text-[13px]">
              <Facts
                items={[
                  ['Subtotal', money(o.totals.subtotalMinor, o.totals.currency)],
                  [
                    o.couponCode ? `Discount (${o.couponCode})` : 'Discount',
                    money(o.totals.discountMinor, o.totals.currency),
                  ],
                  ['Delivery', money(o.totals.deliveryFeeMinor, o.totals.currency)],
                  [
                    o.totals.taxInclusive ? 'Tax included' : 'Tax',
                    money(o.totals.taxMinor, o.totals.currency),
                  ],
                  [
                    'Total',
                    <strong key="t">{money(o.totals.totalMinor, o.totals.currency)}</strong>,
                  ],
                ]}
              />
            </div>
          </Section>

          <Section title="Payment">
            {o.payment ? (
              <>
                <Facts
                  items={[
                    ['Method', words(o.payment.provider)],
                    ['Status', words(o.payment.status)],
                    ['Amount', money(o.payment.amountMinor, o.totals.currency)],
                    ['Received', money(o.payment.paidMinor, o.totals.currency)],
                    ['Still due', money(due, o.totals.currency)],
                    ['Settings version', String(o.payment.configVersion)],
                  ]}
                />
                <div className="mt-4" />
                <DataTable
                  caption="Payment attempts and receipts"
                  rows={o.payment.attempts}
                  rowKey={(a) => a.reference}
                  empty="No payment attempts yet."
                  columns={[
                    {
                      id: 'ref',
                      header: 'Reference',
                      cell: (a) => <code className="text-xs">{a.reference}</code>,
                    },
                    {
                      id: 'provider',
                      header: 'Provider reference',
                      cell: (a) => a.providerReference ?? '—',
                    },
                    { id: 'status', header: 'Result', cell: (a) => words(a.status) },
                    {
                      id: 'amount',
                      header: 'Amount',
                      className: 'text-end',
                      cell: (a) => money(a.amountMinor, o.totals.currency),
                    },
                    { id: 'at', header: 'When', cell: (a) => formatDateTime(a.createdAt) },
                  ]}
                />
              </>
            ) : (
              <p className="text-[13px] text-muted">No payment has been started for this order.</p>
            )}
          </Section>

          <Section title="History">
            <DataTable
              caption="Status history"
              rows={o.history}
              rowKey={(h) => `${h.dimension}-${h.at}-${h.to}`}
              empty="Nothing recorded."
              columns={[
                { id: 'at', header: 'When', cell: (h) => formatDateTime(h.at) },
                { id: 'what', header: 'What', cell: (h) => words(h.dimension) },
                { id: 'from', header: 'From', cell: (h) => (h.from ? words(h.from) : '—') },
                { id: 'to', header: 'To', cell: (h) => words(h.to) },
              ]}
            />
          </Section>

          <RecordPaymentDrawer
            key={recording ? 'open' : 'closed'}
            open={recording}
            orderId={orderId}
            currency={o.totals.currency}
            dueMinor={due}
            onClose={() => setRecording(false)}
          />
        </>
      )}
    </>
  );
}

/** Money received outside the gateway: bank transfer, card machine or cash. */
function RecordPaymentDrawer({
  open,
  orderId,
  currency,
  dueMinor,
  onClose,
}: {
  open: boolean;
  orderId: string;
  currency: string;
  dueMinor: number;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // One key per opening of the form: a double click records the receipt once.
  const [key] = useState(() => `staff-${crypto.randomUUID()}`);

  const save = useMutation({
    mutationFn: () => {
      const amountMinor = toMinor(amount, currency);
      if (!amountMinor) throw new Error('Enter the amount received, for example 120 or 120.50.');
      if (amountMinor > dueMinor) throw new Error('That is more than the order still owes.');
      if (!reference.trim()) throw new Error('Enter the bank, receipt or machine reference.');
      return api.post(`${orderId}/payments/manual`, {
        amountMinor,
        method,
        reference: reference.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
        idempotencyKey: key,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['orders', brandId] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  return (
    <Drawer
      open={open}
      title="Record a payment"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Record payment
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        Use this for money that arrived outside the card gateway. It is kept with its reference and
        your name. Still due: {money(dueMinor, currency)}.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField
        label={`Amount received (${currency})`}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <SelectField
        label="How it was paid"
        value={method}
        onChange={(e) => setMethod(e.target.value)}
      >
        {METHODS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Reference"
        help="Bank transfer number, receipt or card machine slip."
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
    </Drawer>
  );
}
