'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHeader, Section, SplitLayout, StatusTag } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import {
  type DocumentRow,
  type OrderDetail,
  type RefundRow,
  type TimelineEntry,
  canEditOrder,
  canReprice,
  dayText,
  isOpenOrder,
  money,
  nextStep,
  originLabel,
  progress,
  slotText,
  textOf,
  words,
} from '@/lib/commerce';
import { mediaUrl } from '@/lib/catalog';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import {
  AmendDrawer,
  AssignBranchDrawer,
  AssignRiderDrawer,
  DeliveredWithCashDrawer,
  FailDeliveryDrawer,
  OrderReasonAction,
  RecordPaymentDrawer,
  RefundRequestDrawer,
} from './order-drawers';
import { Activity, Block, CARD, MoreActions, Progress } from './order-parts';
import { RepriceDrawer } from './reprice-drawer';
import { useStaffNames } from './shared';

type Panel =
  | 'payment'
  | 'hold'
  | 'resume'
  | 'cancel'
  | 'return'
  | 'amend'
  | 'reprice'
  | 'branch'
  | 'rider'
  | 'refund'
  | null;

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
  const [cashTrip, setCashTrip] = useState<string | null>(null);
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
  // The rider enters the cash taken at the door when finishing a cash on delivery trip.
  const cashOnDelivery =
    !!o?.payment &&
    o.payment.provider === 'COD' &&
    ['COD_PENDING', 'PARTIALLY_PAID'].includes(o.paymentStatus) &&
    due > 0;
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
  // The usual next step once a branch has the order: the header offers it as the main button.
  const needsRider =
    !!o &&
    can.rider &&
    !pickup &&
    !!o.delivery.branchId &&
    ['CONFIRMED', 'IN_PROGRESS'].includes(o.status) &&
    ['UNASSIGNED', 'FAILED_DELIVERY'].includes(o.fulfillmentStatus);
  const today = new Date().toLocaleDateString('en-CA');
  const state = o ? progress({ ...o, deliveryDate: o.delivery.date }, today) : null;
  const next = o
    ? nextStep(
        { ...o, currency: o.totals.currency, collectMinor: due },
        today,
        activeTrip ? nameOf(activeTrip.riderStaffId) : null,
      )
    : null;

  const address = o
    ? [o.deliveryAddress.line1, o.deliveryAddress.line2, o.deliveryAddress.city]
        .filter(Boolean)
        .join(', ')
    : '';

  return (
    <>
      <PageHeader
        title={o?.number ?? 'Order'}
        crumbs={[{ label: 'Orders', href: '/orders' }, { label: o?.number ?? 'Order' }]}
        status={
          o &&
          state && (
            <span className="flex gap-1.5">
              <StatusTag value={o.paymentStatus} label={words(o.paymentStatus)} />
              <StatusTag value={o.status} label={state.label} tone={state.tone} />
            </span>
          )
        }
        actions={
          o && (
            <div className="flex flex-wrap justify-end gap-2">
              {documentList.data?.items[0] && (
                <a
                  href={`/api/v1/admin/brands/${brandId}/documents/${documentList.data.items[0].id}/print`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-8 items-center rounded-md border border-line-strong px-3 text-[13px] font-medium hover:bg-sunken"
                >
                  Print
                </a>
              )}
              <MoreActions
                actions={[
                  can.edit && canEditOrder(o) && ['Change details', () => setPanel('amend')],
                  can.edit && canReprice(o) && ['Change items', () => setPanel('reprice')],
                  can.edit &&
                    open &&
                    o.status !== 'ON_HOLD' && ['Put on hold', () => setPanel('hold')],
                  can.refund && refundable > 0 && ['Ask for a refund', () => setPanel('refund')],
                  can.edit &&
                    o.fulfillmentStatus === 'FAILED_DELIVERY' && [
                      'Goods came back',
                      () => setPanel('return'),
                    ],
                  can.cancel && open && ['Cancel order', () => setPanel('cancel')],
                ]}
              />
              {can.edit && o.status === 'ON_HOLD' && (
                <Button variant="primary" onClick={() => setPanel('resume')}>
                  Resume
                </Button>
              )}
              {canTakePayment && (
                // Cash on delivery is collected by the rider; recording it here is the exception.
                <Button
                  variant={o.paymentStatus === 'COD_PENDING' ? 'secondary' : 'primary'}
                  onClick={() => setPanel('payment')}
                >
                  Record a payment
                </Button>
              )}
              {can.assign && open && !o.delivery.branchId && (
                <Button variant="primary" onClick={() => setPanel('branch')}>
                  Assign a branch
                </Button>
              )}
              {needsRider && (
                <Button variant="primary" onClick={() => setPanel('rider')}>
                  Assign a rider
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
          {next && (
            <Alert tone={next.tone} className="mb-4">
              <strong>Next step: </strong>
              {next.text}
            </Alert>
          )}
          <SplitLayout
            main={
              <>
                <Progress order={o} pickup={pickup} today={today} />
                <section aria-labelledby="items-h" className={CARD}>
                  <div className="flex items-center justify-between px-4 py-3">
                    <h2 id="items-h" className="text-sm font-semibold">
                      Items
                    </h2>
                    {can.edit && canReprice(o) && (
                      <Button size="sm" onClick={() => setPanel('reprice')}>
                        Edit order
                      </Button>
                    )}
                  </div>
                  <ul>
                    {o.lines.map((l) => (
                      <li
                        key={l.position}
                        className="flex gap-3.5 border-t border-line px-4 py-3.5"
                      >
                        {l.imageId ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={mediaUrl(brandId, l.imageId, 'thumbnail')}
                            alt=""
                            className="size-14 shrink-0 rounded-md border border-line object-cover"
                          />
                        ) : (
                          <span aria-hidden className="size-14 shrink-0 rounded-md bg-sunken" />
                        )}
                        <div className="min-w-0 flex-1 text-[13px]">
                          <p className="font-semibold">
                            {textOf(l.name)}
                            {l.kind === 'GIFT' && (
                              <span className="ms-2 font-normal text-muted">Free gift</span>
                            )}
                          </p>
                          {l.sku && <p className="text-muted">SKU {l.sku}</p>}
                          {l.options?.map((x, i) =>
                            x.text ? (
                              <p
                                key={i}
                                className="mt-2 rounded-md border border-line bg-warn-bg px-2.5 py-2"
                              >
                                <strong className="block">{words(x.optionKey ?? 'Note')}</strong>
                                {x.text}
                              </p>
                            ) : (
                              <p key={i} className="text-muted">
                                {words(x.optionKey ?? '')}: {words(x.choiceKey ?? '')}
                              </p>
                            ),
                          )}
                          {l.discountMinor > 0 && (
                            <p className="text-muted">
                              Discount {money(l.discountMinor, o.totals.currency)}
                            </p>
                          )}
                        </div>
                        <span className="tabular shrink-0 text-[13px] text-muted">
                          × {l.quantity}
                        </span>
                        <span className="tabular w-28 shrink-0 text-end text-[13px]">
                          {money(l.totalMinor, o.totals.currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <dl className="tabular border-t border-line px-4 py-3 text-[13px]">
                    {(
                      [
                        ['Subtotal', o.totals.subtotalMinor],
                        [
                          o.couponCode ? `Discount (${o.couponCode})` : 'Discount',
                          -o.totals.discountMinor,
                        ],
                        ['Delivery', o.totals.deliveryFeeMinor],
                        [o.totals.taxInclusive ? 'Tax included' : 'Tax', o.totals.taxMinor],
                      ] as Array<[string, number]>
                    )
                      .filter(([label, minor]) => !label.startsWith('Discount') || minor !== 0)
                      .map(([label, minor]) => (
                        <div key={label} className="flex justify-between py-0.5">
                          <dt className="text-muted">{label}</dt>
                          <dd>{money(minor, o.totals.currency)}</dd>
                        </div>
                      ))}
                    <div className="mt-1.5 flex justify-between border-t border-line pt-2 font-semibold">
                      <dt>Total</dt>
                      <dd>{money(o.totals.totalMinor, o.totals.currency)}</dd>
                    </div>
                  </dl>
                </section>
                {(o.deliveryAssignments.length > 0 || pickup) && (
                  <>
                    <Section title="Delivery attempts">
                      {pickup && can.update && ['CONFIRMED', 'IN_PROGRESS'].includes(o.status) && (
                        <div className="mb-3 flex gap-2">
                          {o.fulfillmentStatus !== 'PICKUP_READY' &&
                            o.fulfillmentStatus !== 'PICKED_UP' && (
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
                            cell: (a) => <StatusTag value={a.status} label={words(a.status)} />,
                          },
                          {
                            id: 'at',
                            header: 'Assigned',
                            cell: (a) => formatDateTime(a.assignedAt),
                          },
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
                                    step.mutate({
                                      assignmentId: a.id,
                                      body: { status: 'OUT_FOR_DELIVERY' },
                                    })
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
                                      cashOnDelivery
                                        ? setCashTrip(a.id)
                                        : step.mutate({
                                            assignmentId: a.id,
                                            body: {
                                              status: 'DELIVERED',
                                              proofNote: 'Handed to the recipient',
                                            },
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
                  </>
                )}
                {can.refund && !!refundList.data?.items.length && (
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
                          cell: (r) => <StatusTag value={r.status} label={words(r.status)} />,
                        },
                        { id: 'reason', header: 'Reason', cell: (r) => r.reason },
                      ]}
                    />
                  </Section>
                )}
                {can.documents && !!documentList.data?.items.length && (
                  <Section title="Documents">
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
                          cell: (d) =>
                            d.totalMinor === null ? '—' : money(d.totalMinor, d.currency),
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
                <Activity
                  orderId={orderId}
                  canNote={can.edit && open}
                  notes={o.notes}
                  entries={timeline.data?.entries ?? []}
                  failed={timeline.isError}
                  nameOf={nameOf}
                />
              </>
            }
            side={
              <div className={CARD}>
                <Block title="Customer">
                  {o.customerId ? (
                    <Link href={`/customers/${o.customerId}`} className="text-link">
                      {o.contact.name}
                    </Link>
                  ) : (
                    <p>{o.contact.name}</p>
                  )}
                  <p className="break-words text-muted">{o.contact.email}</p>
                  <p className="text-muted">{o.contact.phone}</p>
                </Block>
                <Block title="Recipient">
                  <p>{o.recipient.name}</p>
                  <p className="text-muted">{o.recipient.phone}</p>
                  {address && (
                    <>
                      <p>{address}</p>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-link"
                      >
                        Open in maps
                      </a>
                    </>
                  )}
                  {o.deliveryAddress.notes && <p>{o.deliveryAddress.notes}</p>}
                </Block>
                <Block title="Delivery">
                  <p className="font-medium">
                    {o.delivery.date
                      ? `${dayText(o.delivery.date, today)}, ${slotText(o.delivery.start, o.delivery.end)}`
                      : '—'}
                  </p>
                  {o.delivery.methodKind && (
                    <p className="text-muted">{words(o.delivery.methodKind)}</p>
                  )}
                  <p className="text-muted">
                    {o.delivery.branchId
                      ? `From ${branchName(o.delivery.branchId)}`
                      : 'No branch yet'}
                    {!pickup &&
                      ` · ${activeTrip ? nameOf(activeTrip.riderStaffId) : 'Rider not assigned'}`}
                  </p>
                  {can.rider && open && o.delivery.branchId && !pickup && (
                    <Button size="sm" className="mt-2" onClick={() => setPanel('rider')}>
                      {activeTrip ? 'Change rider' : 'Assign a rider'}
                    </Button>
                  )}
                </Block>
                {(o.giftMessage || o.anonymousGift || o.instructions) && (
                  <Block title="Gift and instructions">
                    {o.giftMessage && <p className="whitespace-pre-wrap">{o.giftMessage}</p>}
                    {o.anonymousGift && <p>Anonymous gift</p>}
                    {o.instructions && <p className="text-muted">{o.instructions}</p>}
                  </Block>
                )}
                <Block title="Payment">
                  {o.payment ? (
                    <>
                      <p>
                        {words(o.payment.provider)} · {words(o.paymentStatus)}
                      </p>
                      <p className="text-muted">
                        Received {money(o.payment.paidMinor, o.totals.currency)}, still to pay{' '}
                        {money(due, o.totals.currency)}
                        {o.payment.refundedMinor > 0 &&
                          `, refunded ${money(o.payment.refundedMinor, o.totals.currency)}`}
                      </p>
                      {o.payment.attempts.map((a) => (
                        <p key={a.reference} className="break-words text-muted">
                          Reference {a.providerReference ?? a.reference} · {words(a.status)}
                        </p>
                      ))}
                    </>
                  ) : (
                    <p className="text-muted">No payment has been started.</p>
                  )}
                </Block>
                {(o.originChannel || o.attribution) && (
                  <Block title="Where the customer came from">
                    <p>{originLabel(o.originChannel)}</p>
                    {o.attribution && (
                      <>
                        {o.attribution.source && (
                          <p className="text-muted">
                            Source{' '}
                            {[o.attribution.source, o.attribution.medium]
                              .filter(Boolean)
                              .join(' / ')}
                          </p>
                        )}
                        {o.attribution.campaign && (
                          <p className="text-muted">Campaign {o.attribution.campaign}</p>
                        )}
                        {o.attribution.landingPath && (
                          <p className="break-all text-muted">
                            Landed on {o.attribution.landingPath}
                          </p>
                        )}
                        {o.attribution.first && (
                          <p className="text-muted">
                            First visit {formatDateTime(o.attribution.first.at)},{' '}
                            {originLabel(o.attribution.first.channel).toLowerCase()}
                          </p>
                        )}
                      </>
                    )}
                  </Block>
                )}
                <Block title="Order">
                  <p className="text-muted">
                    {words(o.source)}
                    {o.currentRevision === 2 && ' · changed once'}
                    {o.currentRevision > 2 && ` · changed ${o.currentRevision - 1} times`}
                  </p>
                  <p className="text-muted">Placed {formatDateTime(o.placedAt)}</p>
                </Block>
              </div>
            }
          />

          <RecordPaymentDrawer
            key={`pay-${panel === 'payment'}`}
            open={panel === 'payment'}
            orderId={orderId}
            currency={o.totals.currency}
            dueMinor={due}
            onClose={close}
          />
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
          {cashTrip && (
            <DeliveredWithCashDrawer
              open
              orderId={orderId}
              assignmentId={cashTrip}
              dueMinor={due}
              currency={o.totals.currency}
              onClose={() => setCashTrip(null)}
            />
          )}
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
