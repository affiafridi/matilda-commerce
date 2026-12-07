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

/** "PENDING_PAYMENT" as "Pending payment". */
export const words = (value: string): string =>
  value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');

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
  if (o.fulfillmentStatus === 'PICKUP_READY' || o.productionReadyAt) {
    return { label: 'Ready', tone: 'info' };
  }
  if (o.productionStartedAt) return { label: 'In production', tone: 'info' };
  if (o.deliveryDate && o.deliveryDate <= today) return { label: 'Not started', tone: 'danger' };
  return { label: words(o.status), tone: 'draft' };
}
