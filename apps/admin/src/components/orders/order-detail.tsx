'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { DataTable, Facts, PageHeader, Section, StatusTag } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  type DocumentRow,
  type OrderDetail,
  type RefundRow,
  type TimelineEntry,
  canEditOrder,
  canReprice,
  isOpenOrder,
  money,
  textOf,
  words,
} from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import {
  AmendDrawer,
  AssignBranchDrawer,
  AssignRiderDrawer,
  FailDeliveryDrawer,
  NoteDrawer,
  OrderReasonAction,
  RecordPaymentDrawer,
  RefundRequestDrawer,
} from './order-drawers';
import { RepriceDrawer } from './reprice-drawer';
import { useStaffNames } from './shared';

type Panel =
  | 'payment'
  | 'hold'
  | 'resume'
  | 'cancel'
  | 'return'
  | 'note'
  | 'amend'
  | 'reprice'
  | 'branch'
  | 'rider'
  | 'refund'
  | null;

const tone = (status: string) =>
  ['CANCELLED', 'FAILED', 'REJECTED', 'FAILED_DELIVERY'].includes(status)
    ? 'FAILED'
    : ['DELIVERED', 'COMPLETED', 'PAID', 'PICKED_UP'].includes(status)
      ? 'ACTIVE'
      : 'INACTIVE';

/** One order as it was placed, with what staff can do to it and everything that happened since. */
export function OrderDetailScreen({ orderId }: { orderId: string }) {
  const { brandId, ready, api } = useBrandApi('orders');
  const refunds = useBrandApi('refunds');
  const documents = useBrandApi('documents');
  const { branchName } = useBrandPlaces();
  const { nameOf } = useStaffNames();
  const queryClient = useQueryClient();
  const can = {
    edit: useCan('orders.edit'),
    cancel: useCan('orders.cancel'),
    assign: useCan('orders.assign'),
    rider: useCan('delivery.assign'),
    update: useCan('delivery.update'),
    refund: useCan('refunds.create'),
    documents: useCan('documents.view'),
  };
  const [panel, setPanel] = useState<Panel>(null);
  const [failing, setFailing] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const close = () => setPanel(null);

  const order = useQuery({
    queryKey: ['orders', brandId, orderId],
    enabled: !!brandId,
    queryFn: () => api.get<OrderDetail>(orderId),
  });
  const timeline = useQuery({
    queryKey: ['order-extras', brandId, orderId, 'timeline'],
    enabled: !!brandId,
    queryFn: () => api.get<{ entries: TimelineEntry[] }>(`${orderId}/timeline`),
  });
  const refundList = useQuery({
    queryKey: ['order-extras', brandId, orderId, 'refunds'],
    enabled: !!brandId && can.refund,
    queryFn: () => refunds.api.get<{ items: RefundRow[] }>(`?orderId=${orderId}`),
  });
  const documentList = useQuery({
    queryKey: ['order-extras', brandId, orderId, 'documents'],
    enabled: !!brandId && can.documents,
    queryFn: () => documents.api.get<{ items: DocumentRow[] }>(`?orderId=${orderId}`),
  });

  const step = useMutation({
    mutationFn: (v: { assignmentId?: string; body: unknown; path?: string }) =>
      v.assignmentId
        ? api.patch(`${orderId}/delivery/${v.assignmentId}`, v.body)
        : api.post(`${orderId}/${v.path ?? 'pickup'}`, v.body),
    onSuccess: async () => {
      setProblem(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['orders', brandId] }),
        queryClient.invalidateQueries({ queryKey: ['order-extras', brandId] }),
      ]);
    },
    onError: (e) => setProblem(errorMessage(e)),
  });

  const o = order.data;
  const due = o
    ? o.payment
      ? o.payment.amountMinor - o.payment.paidMinor
      : o.totals.totalMinor
    : 0;
  const refundable = o?.payment ? o.payment.paidMinor - o.payment.refundedMinor : 0;
  const open = !!o && isOpenOrder(o.status);
  const canTakePayment =
    !!o &&
    can.edit &&
    ['UNPAID', 'PENDING', 'COD_PENDING', 'PARTIALLY_PAID'].includes(o.paymentStatus) &&
    o.status !== 'CANCELLED' &&
    o.status !== 'COMPLETED';
  const activeTrip = o?.deliveryAssignments.find((a) =>
    ['ASSIGNED', 'OUT_FOR_DELIVERY'].includes(a.status),
  );
  const pickup = o?.delivery.methodKind === 'PICKUP';

  return (
    <>
      <PageHeader
        title={o ? `Order ${o.number}` : 'Order'}
        crumbs={[{ label: 'Orders', href: '/orders' }, { label: o?.number ?? 'Order' }]}
        actions={
          o && (
            <div className="flex flex-wrap justify-end gap-2">
              {canTakePayment && (
                <Button variant="primary" onClick={() => setPanel('payment')}>
                  Record a payment
                </Button>
              )}
              {can.edit && open && <Button onClick={() => setPanel('note')}>Add a note</Button>}
              {can.edit && canEditOrder(o) && (
                <Button onClick={() => setPanel('amend')}>Change details</Button>
              )}
              {can.edit && canReprice(o) && (
                <Button onClick={() => setPanel('reprice')}>Change items</Button>
              )}
              {can.edit && open && o.status !== 'ON_HOLD' && (
                <Button onClick={() => setPanel('hold')}>Put on hold</Button>
              )}
              {can.edit && o.status === 'ON_HOLD' && (
                <Button onClick={() => setPanel('resume')}>Resume</Button>
              )}
              {can.assign && open && !o.delivery.branchId && (
                <Button onClick={() => setPanel('branch')}>Assign a branch</Button>
              )}
              {can.rider && open && o.delivery.branchId && !pickup && (
                <Button onClick={() => setPanel('rider')}>
                  {activeTrip ? 'Change rider' : 'Assign a rider'}
                </Button>
              )}
              {can.refund && refundable > 0 && (
                <Button onClick={() => setPanel('refund')}>Ask for a refund</Button>
              )}
              {can.cancel && open && (
                <Button variant="danger" onClick={() => setPanel('cancel')}>
                  Cancel order
                </Button>
              )}
            </div>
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
          {problem && (
            <Alert tone="danger" className="mb-4">
              {problem}
            </Alert>
          )}
          {o.status === 'ON_HOLD' && (
            <Alert tone="warn" className="mb-4">
              This order is on hold. Nothing moves until someone resumes it.
            </Alert>
          )}
          {o.cancelReason && (
            <Alert tone="info" className="mb-4">
              Cancelled: {o.cancelReason}
            </Alert>
          )}
          <Facts
            items={[
              [
                'Order status',
                <StatusTag key="s" value={tone(o.status)} label={words(o.status)} />,
              ],
              ['Payment', words(o.paymentStatus)],
              ['Delivery status', words(o.fulfillmentStatus)],
              ['Source', words(o.source)],
              ['Version', String(o.currentRevision)],
              ['Placed', formatDateTime(o.placedAt)],
              ['Confirmed', o.confirmedAt ? formatDateTime(o.confirmedAt) : '—'],
              [
                'Preparation',
                o.productionStartedAt
                  ? `Started ${formatDateTime(o.productionStartedAt)}`
                  : 'Not started',
              ],
              ['Ready', o.productionReadyAt ? formatDateTime(o.productionReadyAt) : '—'],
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
                ['Branch', o.delivery.branchId ? branchName(o.delivery.branchId) : 'Not assigned'],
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
                    ['Refunded', money(o.payment.refundedMinor, o.totals.currency)],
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

          <Section
            title="Delivery"
            description="Each attempt to deliver is kept, so a second try never hides the first."
            action={
              can.edit && o.fulfillmentStatus === 'FAILED_DELIVERY' ? (
                <Button onClick={() => setPanel('return')}>Goods came back</Button>
              ) : undefined
            }
          >
            {pickup && can.update && ['CONFIRMED', 'IN_PROGRESS'].includes(o.status) && (
              <div className="mb-3 flex gap-2">
                {o.fulfillmentStatus !== 'PICKUP_READY' && o.fulfillmentStatus !== 'PICKED_UP' && (
                  <Button
                    busy={step.isPending}
                    onClick={() => step.mutate({ body: { status: 'PICKUP_READY' } })}
                  >
                    Ready for pickup
                  </Button>
                )}
                {o.fulfillmentStatus === 'PICKUP_READY' && (
                  <Button
                    variant="primary"
                    busy={step.isPending}
                    onClick={() => step.mutate({ body: { status: 'PICKED_UP' } })}
                  >
                    Picked up
                  </Button>
                )}
              </div>
            )}
            <DataTable
              caption="Delivery attempts"
              rows={o.deliveryAssignments}
              rowKey={(a) => a.id}
              empty={pickup ? 'This is a pickup order.' : 'Nobody has been assigned yet.'}
              columns={[
                { id: 'attempt', header: 'Try', cell: (a) => a.attempt },
                { id: 'rider', header: 'Rider', cell: (a) => nameOf(a.riderStaffId) },
                {
                  id: 'status',
                  header: 'Status',
                  cell: (a) => <StatusTag value={tone(a.status)} label={words(a.status)} />,
                },
                { id: 'at', header: 'Assigned', cell: (a) => formatDateTime(a.assignedAt) },
                {
                  id: 'result',
                  header: 'Result',
                  cell: (a) =>
                    a.failureReason ??
                    a.proofNote ??
                    (a.finishedAt ? formatDateTime(a.finishedAt) : '—'),
                },
                {
                  id: 'act',
                  header: 'Next step',
                  hideHeader: true,
                  className: 'text-end',
                  cell: (a) =>
                    can.update && a.status === 'ASSIGNED' ? (
                      <Button
                        busy={step.isPending}
                        onClick={() =>
                          step.mutate({ assignmentId: a.id, body: { status: 'OUT_FOR_DELIVERY' } })
                        }
                      >
                        Out for delivery
                      </Button>
                    ) : can.update && a.status === 'OUT_FOR_DELIVERY' ? (
                      <span className="inline-flex gap-2">
                        <Button
                          variant="primary"
                          busy={step.isPending}
                          onClick={() =>
                            step.mutate({
                              assignmentId: a.id,
                              body: { status: 'DELIVERED', proofNote: 'Handed to the recipient' },
                            })
                          }
                        >
                          Delivered
                        </Button>
                        <Button variant="danger" onClick={() => setFailing(a.id)}>
                          Failed
                        </Button>
                      </span>
                    ) : null,
                },
              ]}
            />
          </Section>

          {can.refund && (
            <Section title="Refunds">
              <DataTable
                caption="Refunds of this order"
                rows={refundList.data?.items}
                rowKey={(r) => r.id}
                loading={refundList.isPending}
                error={refundList.isError ? errorMessage(refundList.error) : null}
                empty="No refunds have been asked for."
                columns={[
                  { id: 'at', header: 'Asked', cell: (r) => formatDateTime(r.requestedAt) },
                  {
                    id: 'amount',
                    header: 'Amount',
                    className: 'text-end',
                    cell: (r) => money(r.amountMinor, r.currency),
                  },
                  {
                    id: 'status',
                    header: 'Status',
                    cell: (r) => <StatusTag value={tone(r.status)} label={words(r.status)} />,
                  },
                  { id: 'reason', header: 'Reason', cell: (r) => r.reason },
                ]}
              />
            </Section>
          )}

          {can.documents && (
            <Section
              title="Documents"
              description="Invoices, receipts and credit notes issued for this order."
            >
              <DataTable
                caption="Documents of this order"
                rows={documentList.data?.items}
                rowKey={(d) => d.id}
                loading={documentList.isPending}
                error={documentList.isError ? errorMessage(documentList.error) : null}
                empty="Nothing has been issued yet."
                columns={[
                  {
                    id: 'number',
                    header: 'Number',
                    cell: (d) => <code className="text-xs">{d.number}</code>,
                  },
                  { id: 'kind', header: 'Kind', cell: (d) => words(d.kind) },
                  { id: 'at', header: 'Issued', cell: (d) => formatDateTime(d.issuedAt) },
                  {
                    id: 'total',
                    header: 'Amount',
                    className: 'text-end',
                    cell: (d) => (d.totalMinor === null ? '—' : money(d.totalMinor, d.currency)),
                  },
                  {
                    id: 'print',
                    header: 'Open',
                    hideHeader: true,
                    className: 'text-end',
                    cell: (d) => (
                      <a
                        className="underline underline-offset-2"
                        href={`/api/v1/admin/brands/${brandId}/documents/${d.id}/print`}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Open to print
                      </a>
                    ),
                  },
                ]}
              />
            </Section>
          )}

          <Section title="Notes">
            {o.notes.length === 0 ? (
              <p className="text-[13px] text-muted">No notes yet.</p>
            ) : (
              <ul className="space-y-3 text-[13px]">
                {o.notes.map((n) => (
                  <li key={n.id}>
                    <p className="whitespace-pre-wrap">{n.body}</p>
                    <p className="text-xs text-muted">
                      {nameOf(n.staffId)}, {formatDateTime(n.at)}
                      {n.internal ? ', internal' : ', shown to the customer'}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title="Timeline"
            description="Everything that happened to this order, oldest first."
          >
            <DataTable
              caption="Order timeline"
              rows={timeline.data?.entries}
              rowKey={(e) => `${e.at}-${e.type}-${e.to ?? ''}-${e.dimension ?? ''}`}
              loading={timeline.isPending}
              error={timeline.isError ? errorMessage(timeline.error) : null}
              empty="Nothing recorded."
              columns={[
                { id: 'at', header: 'When', cell: (e) => formatDateTime(e.at) },
                {
                  id: 'what',
                  header: 'What',
                  cell: (e) => (e.type === 'STATUS' ? words(e.dimension ?? '') : words(e.type)),
                },
                {
                  id: 'change',
                  header: 'Change',
                  cell: (e) =>
                    e.to ? `${e.from ? `${words(e.from)} to ` : ''}${words(e.to)}` : '—',
                },
                {
                  id: 'who',
                  header: 'By',
                  cell: (e) =>
                    e.actorStaffId
                      ? nameOf(e.actorStaffId)
                      : e.actorCustomerId
                        ? 'Customer'
                        : 'System',
                },
                { id: 'reason', header: 'Reason', cell: (e) => e.reason ?? '—' },
              ]}
            />
          </Section>

          <RecordPaymentDrawer
            key={`pay-${panel === 'payment'}`}
            open={panel === 'payment'}
            orderId={orderId}
            currency={o.totals.currency}
            dueMinor={due}
            onClose={close}
          />
          <NoteDrawer open={panel === 'note'} orderId={orderId} onClose={close} />
          <OrderReasonAction
            open={panel === 'hold'}
            orderId={orderId}
            path="hold"
            title="Put on hold"
            intro="A held order is not prepared or delivered until someone resumes it."
            submitLabel="Put on hold"
            onClose={close}
          />
          <OrderReasonAction
            open={panel === 'resume'}
            orderId={orderId}
            path="resume"
            title="Resume the order"
            intro="The order continues from where it was."
            submitLabel="Resume"
            onClose={close}
          />
          <OrderReasonAction
            open={panel === 'cancel'}
            orderId={orderId}
            path="cancel"
            title="Cancel this order"
            intro="Stock and the delivery place are given back. Money already received becomes a refund to ask for; nothing is refunded automatically."
            submitLabel="Cancel order"
            danger
            onClose={close}
          />
          <OrderReasonAction
            open={panel === 'return'}
            orderId={orderId}
            path="delivery-return"
            title="Goods came back"
            intro="Use this when a failed delivery will not be tried again and the goods are back at the branch."
            submitLabel="Mark as returned"
            onClose={close}
          />
          <AmendDrawer
            key={`amend-${panel === 'amend'}`}
            open={panel === 'amend'}
            order={o}
            onClose={close}
          />
          {panel === 'reprice' && <RepriceDrawer order={o} onClose={close} />}
          <AssignBranchDrawer
            open={panel === 'branch'}
            orderId={orderId}
            marketId={o.marketId}
            onClose={close}
          />
          <AssignRiderDrawer
            key={`rider-${panel === 'rider'}`}
            open={panel === 'rider'}
            orderId={orderId}
            onClose={close}
          />
          <RefundRequestDrawer
            open={panel === 'refund'}
            orderId={orderId}
            currency={o.totals.currency}
            availableMinor={refundable}
            onClose={close}
          />
          {failing && (
            <FailDeliveryDrawer
              open
              orderId={orderId}
              assignmentId={failing}
              onClose={() => setFailing(null)}
            />
          )}
        </>
      )}
    </>
  );
}
