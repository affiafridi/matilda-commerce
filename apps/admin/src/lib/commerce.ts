import type { Tone } from './status-tone';
import { fromMinor } from '@/lib/catalog';

/** Shapes returned by the staff orders API (Phase 5 step 5.12, Phase 6). Amounts are whole minor units. */
export interface OrderRow {
  id: string;
  number: string;
  marketId: string;
  branchId: string | null;
  source: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  contactName: string;
  contactEmail: string;
  recipientName: string;
  totalMinor: number;
  currency: string;
  deliveryDate: string | null;
  paymentProvider: string | null;
  placedAt: string;
  deliveryArea?: string | null;
  slotStart?: string | null;
  slotEnd?: string | null;
  productionStartedAt?: string | null;
  productionReadyAt?: string | null;
  originChannel?: string | null;
  originSource?: string | null;
  originCampaign?: string | null;
}

export interface Visit {
  channel: string;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  landingPath: string | null;
}

const ORIGINS: Record<string, string> = {
  DIRECT: 'Direct',
  ORGANIC_SEARCH: 'Organic search',
  PAID: 'Paid ads',
  SOCIAL: 'Social',
  EMAIL: 'Email',
  REFERRAL: 'Referral',
  NONE: 'Not recorded',
};
/** Filter choices for where an order came from. */
export const ORIGIN_OPTIONS = Object.entries(ORIGINS);
export const originLabel = (channel: string | null | undefined): string =>
  ORIGINS[channel ?? 'NONE'] ?? 'Not recorded';

export interface OrderDetail {
  id: string;
  number: string;
  marketId: string;
  source: string;
  currentRevision: number;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  cancelReason: string | null;
  productionStartedAt: string | null;
  productionReadyAt: string | null;
  placedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  customerId: string | null;
  contact: { name: string; email: string; phone: string };
  recipient: { name: string; phone: string };
  deliveryAddress: { line1?: string; line2?: string; city?: string; notes?: string };
  delivery: {
    areaId: string | null;
    methodKind: string | null;
    date: string | null;
    start: string | null;
    end: string | null;
    branchId: string | null;
  };
  giftMessage: string | null;
  anonymousGift: boolean;
  instructions: string | null;
  couponCode: string | null;
  originChannel?: string | null;
  attribution?: (Visit & { first?: Visit & { at: string } }) | null;
  totals: {
    currency: string;
    subtotalMinor: number;
    discountMinor: number;
    deliveryFeeMinor: number;
    taxMinor: number;
    taxInclusive: boolean;
    totalMinor: number;
  };
  lines: Array<{
    position: number;
    kind: string;
    name: Record<string, string>;
    sku: string | null;
    imageId?: string | null;
    options?: Array<{
      optionKey?: string;
      choiceKey?: string | null;
      text?: string | null;
    }>;
    quantity: number;
    unitMinor: number;
    discountMinor: number;
    totalMinor: number;
  }>;
  promotions: Array<{
    name: Record<string, string>;
    kind: string;
    couponCode: string | null;
    amountMinor: number;
  }>;
  payment: {
    provider: string;
    configVersion: number;
    status: string;
    amountMinor: number;
    paidMinor: number;
    refundedMinor: number;
    attempts: Array<{
      reference: string;
      status: string;
      amountMinor: number;
      providerReference: string | null;
      createdAt: string;
    }>;
  } | null;
  notes: Array<{ id: string; staffId: string; body: string; internal: boolean; at: string }>;
  deliveryAssignments: Array<{
    id: string;
    attempt: number;
    riderStaffId: string;
    status: string;
    assignedAt: string;
    outForDeliveryAt: string | null;
    finishedAt: string | null;
    failureReason: string | null;
    proofNote: string | null;
  }>;
  history: Array<{
    dimension: string;
    from: string | null;
    to: string;
    reason: string | null;
    at: string;
  }>;
}

export interface TimelineEntry {
  at: string;
  type: string;
  dimension: string | null;
  from: string | null;
  to: string | null;
  reason: string | null;
  actorStaffId: string | null;
  actorCustomerId: string | null;
  detail: Record<string, unknown> | null;
}

export interface RefundRow {
  id: string;
  orderId: string;
  orderNumber: string;
  provider: string;
  currency: string;
  amountMinor: number;
  status: string;
  reason: string;
  requestedByStaffId: string;
  requestedAt: string;
  approvedByStaffId: string | null;
  needsSecondApproval: boolean;
  awaitingSecondApproval: boolean;
  decidedAt: string | null;
  rejectionReason: string | null;
  providerReference: string | null;
  failureReason: string | null;
  completedAt: string | null;
}

export interface DocumentRow {
  id: string;
  kind: string;
  number: string;
  orderId: string;
  orderNumber: string;
  currency: string;
  totalMinor: number | null;
  issuedAt: string;
}

export interface ProductionTask {
  id: string;
  status: string;
  branchId: string;
  assigneeStaffId: string | null;
  dueAt: string;
  startedAt: string | null;
  readyAt: string | null;
  instructions: string | null;
  order: {
    id: string;
    number: string;
    status: string;
    deliveryDate: string | null;
    slotStart: string | null;
    slotEnd: string | null;
    deliveryMethodKind: string | null;
    giftMessage: string | null;
  };
  item: {
    name: Record<string, string>;
    sku: string | null;
    quantity: number;
    options: unknown;
    addOns: unknown;
    bundleItems: unknown;
  };
}

export interface DeliveryTrip {
  id: string;
  attempt: number;
  status: string;
  riderStaffId: string;
  assignedAt: string;
  outForDeliveryAt: string | null;
  finishedAt: string | null;
  failureReason: string | null;
  proofNote: string | null;
  order: {
    id: string;
    number: string;
    status: string;
    fulfillmentStatus: string;
    branchId: string | null;
    deliveryDate: string | null;
    slotStart: string | null;
    slotEnd: string | null;
    recipientName: string;
    recipientPhone: string;
    address: { line1?: string; line2?: string; city?: string };
    instructions: string | null;
    collect: { amountMinor: number; currency: string } | null;
  };
}

/**
 * Order, payment and delivery codes whose plain spelling would confuse ("Cod pending"). Only codes
 * that mean the same everywhere they appear: `words` is also used outside orders.
 */
const PLAIN: Record<string, string> = {
  PENDING_PAYMENT: 'Waiting for payment',
  COD_PENDING: 'Cash to collect',
  PARTIALLY_PAID: 'Part paid',
  PARTIALLY_REFUNDED: 'Part refunded',
  FAILED_DELIVERY: 'Delivery failed',
  PICKUP_READY: 'Ready for pickup',
  IN_PREPARATION: 'Being prepared',
  COD: 'Cash on delivery',
  CCAVENUE: 'Card (CCAvenue)',
  WALK_IN: 'Walk-in',
  WHATSAPP: 'WhatsApp',
};

/** "CONFIRMED" as "Confirmed"; a few codes have a plainer name. */
export const words = (value: string): string =>
  PLAIN[value] ?? value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');

/** "13:00" as "1 PM", "09:30" as "9:30 AM". */
export function timeText(hhmm: string): string {
  const [h = 0, m = 0] = hhmm.split(':').map(Number);
  const hour = h % 12 || 12;
  return `${m ? `${hour}:${String(m).padStart(2, '0')}` : hour} ${h < 12 ? 'AM' : 'PM'}`;
}

/** A delivery window: "1–3 PM", "11 AM–1 PM". Empty without a start. */
export function slotText(start: string | null | undefined, end: string | null | undefined): string {
  if (!start) return '';
  if (!end) return timeText(start);
  const [a, b] = [timeText(start), timeText(end)];
  const samePart = a.slice(-2) === b.slice(-2);
  return `${samePart ? a.slice(0, -3) : a}–${b}`;
}

/** "2026-12-14" as "Mon 14 Dec"; "Today" and "Tomorrow" when `today` is given. */
export function dayText(date: string, today?: string): string {
  if (today && date === today) return 'Today';
  if (today) {
    const next = new Date(`${today}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    if (next.toISOString().slice(0, 10) === date) return 'Tomorrow';
  }
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
}

export const money = (minor: number, currency: string): string => {
  const [whole = '', fraction] = fromMinor(minor, currency).split('.');
  // Thousands separators, without passing the amount through floating point.
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${currency} ${fraction === undefined ? grouped : `${grouped}.${fraction}`}`;
};

/** The English text of a translated snapshot, else the first language there is. */
export const textOf = (value: Record<string, string> | undefined): string =>
  value?.en ?? Object.values(value ?? {})[0] ?? '';

export const ORDER_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'ON_HOLD',
  'CANCELLED',
] as const;

export const PAYMENT_STATUSES = [
  'UNPAID',
  'PENDING',
  'COD_PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

export const FULFILLMENT_STATUSES = [
  'UNASSIGNED',
  'ASSIGNED',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED_DELIVERY',
  'RETURNED',
  'PICKUP_READY',
  'PICKED_UP',
] as const;

export const ORDER_SOURCES = [
  'WEBSITE',
  'WHATSAPP',
  'PHONE',
  'WALK_IN',
  'MANUAL',
  'EXTERNAL',
] as const;

export const REFUND_STATUSES = [
  'REQUESTED',
  'APPROVED',
  'REJECTED',
  'PROCESSING',
  'COMPLETED',
  'FAILED',
] as const;

export const PRODUCTION_STATUSES = [
  'QUEUED',
  'ASSIGNED',
  'IN_PREPARATION',
  'QUALITY_CHECK',
  'READY',
  'REWORK',
] as const;

/** Changes to the order that stop once preparation has begun (D6-04). */
export const canEditOrder = (o: Pick<OrderDetail, 'status' | 'productionStartedAt'>): boolean =>
  ['PENDING_PAYMENT', 'CONFIRMED', 'ON_HOLD'].includes(o.status) && !o.productionStartedAt;

/** Items may be replaced only while nothing has been paid and no discount applies (step 6.5). */
export const canReprice = (
  o: Pick<OrderDetail, 'status' | 'productionStartedAt' | 'payment' | 'promotions'>,
): boolean =>
  o.status === 'PENDING_PAYMENT' &&
  !o.productionStartedAt &&
  !o.payment &&
  o.promotions.length === 0;

export const isOpenOrder = (status: string): boolean =>
  !['CANCELLED', 'COMPLETED', 'DRAFT'].includes(status);

/** One word for where an order stands, from its order, production and delivery states. */
export function progress(
  o: Pick<
    OrderRow,
    'status' | 'fulfillmentStatus' | 'deliveryDate' | 'productionStartedAt' | 'productionReadyAt'
  >,
  today: string,
): { label: string; tone: Tone } {
  if (o.status === 'CANCELLED') return { label: 'Cancelled', tone: 'off' };
  if (o.status === 'ON_HOLD') return { label: 'On hold', tone: 'warn' };
  if (o.status === 'PENDING_PAYMENT') return { label: 'Waiting for payment', tone: 'draft' };
  if (o.fulfillmentStatus === 'DELIVERED') return { label: 'Delivered', tone: 'ok' };
  if (o.fulfillmentStatus === 'PICKED_UP') return { label: 'Picked up', tone: 'ok' };
  if (o.status === 'COMPLETED') return { label: 'Completed', tone: 'ok' };
  if (o.fulfillmentStatus === 'OUT_FOR_DELIVERY')
    return { label: 'Out for delivery', tone: 'info' };
  if (o.fulfillmentStatus === 'FAILED_DELIVERY')
    return { label: 'Delivery failed', tone: 'danger' };
  const stage =
    o.fulfillmentStatus === 'PICKUP_READY'
      ? 'Ready for pickup'
      : o.fulfillmentStatus === 'ASSIGNED'
        ? 'Rider assigned'
        : o.productionReadyAt
          ? 'Ready'
          : o.productionStartedAt
            ? 'In production'
            : null;
  // The day has come or gone and the order has not left: say so first, then where it stands.
  if (o.deliveryDate && o.deliveryDate < today) {
    return { label: `Late, ${(stage ?? 'not started').toLowerCase()}`, tone: 'danger' };
  }
  if (o.deliveryDate === today) {
    return { label: `Today, ${(stage ?? 'not started').toLowerCase()}`, tone: 'warn' };
  }
  return { label: stage ?? words(o.status), tone: stage ? 'info' : 'draft' };
}

/**
 * What a coordinator should do next with an order, in one or two plain sentences, or null when
 * nothing is left to do. Mirrors the buttons on the order page, so the words name them.
 */
export function nextStep(
  o: Pick<
    OrderDetail,
    | 'status'
    | 'fulfillmentStatus'
    | 'paymentStatus'
    | 'productionStartedAt'
    | 'productionReadyAt'
    | 'delivery'
  > & { collectMinor?: number; currency: string },
  today: string,
  rider: string | null,
): { text: string; tone: 'info' | 'warn' | 'danger' } | null {
  if (['CANCELLED', 'COMPLETED', 'DRAFT', 'ON_HOLD'].includes(o.status)) return null;
  if (['DELIVERED', 'PICKED_UP', 'RETURNED'].includes(o.fulfillmentStatus)) return null;
  const pickup = o.delivery.methodKind === 'PICKUP';
  const late = !!o.delivery.date && o.delivery.date < today;
  const when = o.delivery.date
    ? `${dayText(o.delivery.date, today)}${o.delivery.start ? `, ${slotText(o.delivery.start, o.delivery.end)}` : ''}`
    : '';
  const lead = late
    ? `This order was due ${when} and has not been ${pickup ? 'collected' : 'delivered'}. `
    : '';
  const cash =
    o.paymentStatus === 'COD_PENDING' && o.collectMinor
      ? ` The ${pickup ? 'customer pays' : 'rider collects'} ${money(o.collectMinor, o.currency)} in cash.`
      : '';
  const tone = late ? 'danger' : 'info';

  if (o.status === 'PENDING_PAYMENT') {
    return {
      text: 'Waiting for the customer to pay online. If they paid another way, such as cash or bank transfer, press Record a payment.',
      tone: 'warn',
    };
  }
  if (!o.delivery.branchId) {
    return {
      text: `${lead}Choose which branch makes and sends this order: press Assign a branch.`,
      tone: late ? 'danger' : 'warn',
    };
  }
  if (o.fulfillmentStatus === 'FAILED_DELIVERY') {
    return {
      text: `${lead}The last delivery did not succeed. Assign a rider to try again, or, if it will not be tried again, choose More actions, then Goods came back.`,
      tone: 'danger',
    };
  }
  if (o.fulfillmentStatus === 'OUT_FOR_DELIVERY') {
    return {
      text: `${rider ?? 'The rider'} is on the way. When it is handed over, press Delivered under Delivery attempts, or Failed if it could not be delivered.${cash}`,
      tone,
    };
  }
  if (pickup) {
    return o.fulfillmentStatus === 'PICKUP_READY'
      ? {
          text: `${lead}Waiting for the customer to collect it. Press Picked up when they do.${cash}`,
          tone,
        }
      : {
          text: `${lead}${o.productionStartedAt && !o.productionReadyAt ? 'It is being prepared. ' : ''}When it is ready, press Ready for pickup under Delivery attempts.`,
          tone,
        };
  }
  if (o.fulfillmentStatus === 'ASSIGNED') {
    return {
      text: `${lead}${rider ?? 'A rider'} will deliver it. Press Out for delivery under Delivery attempts when the rider leaves.${cash}`,
      tone,
    };
  }
  if (o.productionStartedAt && !o.productionReadyAt) {
    return {
      text: `${lead}It is being prepared at the branch (see Production). Assign a rider so it can go out once ready.`,
      tone,
    };
  }
  return {
    text: `${lead}Prepare the order${when && !late ? ` for ${when}` : ''}, then press Assign a rider in the Delivery box.${cash}`,
    tone,
  };
}
