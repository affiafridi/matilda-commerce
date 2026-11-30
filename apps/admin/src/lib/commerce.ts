import { fromMinor } from '@/lib/catalog';

/** Shapes returned by the staff orders API (Phase 5 step 5.12). Amounts are whole minor units. */
export interface OrderRow {
  id: string;
  number: string;
  marketId: string;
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
}

export interface OrderDetail {
  id: string;
  number: string;
  status: string;
  paymentStatus: string;
  fulfillmentStatus: string;
  placedAt: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  contact: { name: string; email: string; phone: string };
  recipient: { name: string; phone: string };
  deliveryAddress: { line1?: string; line2?: string; city?: string; notes?: string };
  delivery: {
    methodKind: string | null;
    date: string | null;
    start: string | null;
    end: string | null;
  };
  giftMessage: string | null;
  anonymousGift: boolean;
  instructions: string | null;
  couponCode: string | null;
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
    attempts: Array<{
      reference: string;
      status: string;
      amountMinor: number;
      providerReference: string | null;
      createdAt: string;
    }>;
  } | null;
  history: Array<{ dimension: string; from: string | null; to: string; at: string }>;
}

/** "PENDING_PAYMENT" as "Pending payment". */
export const words = (value: string): string =>
  value.charAt(0) + value.slice(1).toLowerCase().replaceAll('_', ' ');

export const money = (minor: number, currency: string): string =>
  `${currency} ${fromMinor(minor, currency)}`;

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
