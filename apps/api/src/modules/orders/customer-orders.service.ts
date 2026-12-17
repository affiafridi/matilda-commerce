import { Injectable } from '@nestjs/common';
import type { GuestOrderLookupInput } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';

const time = (d: Date | null): string | null => (d ? d.toISOString().slice(11, 16) : null);

/** What a customer may see of an order: never staff, rider, notes, reasons, gateway or cost details. */
const CUSTOMER_ORDER = {
  id: true,
  number: true,
  status: true,
  paymentStatus: true,
  fulfillmentStatus: true,
  currentRevision: true,
  placedAt: true,
  confirmedAt: true,
  cancelledAt: true,
  currencyCode: true,
  subtotalMinor: true,
  discountMinor: true,
  deliveryFeeMinor: true,
  taxMinor: true,
  taxInclusive: true,
  totalMinor: true,
  recipientName: true,
  deliveryAddress: true,
  deliveryMethodKind: true,
  deliveryDate: true,
  slotStart: true,
  slotEnd: true,
  giftMessage: true,
  instructions: true,
  couponCode: true,
  lines: {
    orderBy: { position: 'asc' },
    select: {
      revision: true,
      kind: true,
      productId: true,
      name: true,
      sku: true,
      options: true,
      quantity: true,
      unitMinor: true,
      totalMinor: true,
    },
  },
  payment: { select: { status: true, paidMinor: true, refundedMinor: true } },
  history: {
    orderBy: { createdAt: 'asc' },
    select: { dimension: true, toStatus: true, createdAt: true },
  },
} as const;
type CustomerOrderRow = Prisma.CustomerOrderGetPayload<{ select: typeof CUSTOMER_ORDER }>;

const view = (o: CustomerOrderRow) => ({
  id: o.id,
  number: o.number,
  status: o.status,
  paymentStatus: o.paymentStatus,
  fulfillmentStatus: o.fulfillmentStatus,
  placedAt: o.placedAt.toISOString(),
  confirmedAt: o.confirmedAt?.toISOString() ?? null,
  cancelledAt: o.cancelledAt?.toISOString() ?? null,
  recipientName: o.recipientName,
  deliveryAddress: o.deliveryAddress,
  delivery: {
    methodKind: o.deliveryMethodKind,
    date: o.deliveryDate?.toISOString().slice(0, 10) ?? null,
    start: time(o.slotStart),
    end: time(o.slotEnd),
  },
  giftMessage: o.giftMessage,
  instructions: o.instructions,
  couponCode: o.couponCode,
  totals: {
    currency: o.currencyCode,
    subtotalMinor: o.subtotalMinor,
    discountMinor: o.discountMinor,
    deliveryFeeMinor: o.deliveryFeeMinor,
    taxMinor: o.taxMinor,
    taxInclusive: o.taxInclusive,
    totalMinor: o.totalMinor,
    paidMinor: o.payment?.paidMinor ?? 0,
    refundedMinor: o.payment?.refundedMinor ?? 0,
  },
  lines: o.lines
    .filter((l) => l.revision === o.currentRevision)
    .map((l) => ({
      kind: l.kind,
      productId: l.productId,
      name: l.name,
      sku: l.sku,
      options: l.options,
      quantity: l.quantity,
      unitMinor: l.unitMinor,
      totalMinor: l.totalMinor,
    })),
  progress: o.history.map((h) => ({
    dimension: h.dimension,
    status: h.toStatus,
    at: h.createdAt.toISOString(),
  })),
});

/**
 * The customer order API (Phase 6 step 6.11, D6-13): a signed-in customer's own orders, and a guest
 * looking up one order by its number and the email used. Everything is brand-scoped from the host
 * and answers "not found" the same way for a missing order, another customer's order and a wrong
 * email, so nothing about other people's orders can be learned.
 */
@Injectable()
export class CustomerOrdersService {
  constructor(private readonly prisma: PrismaService) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  list(brandId: string, customerId: string, page: number, limit: number) {
    const where: Prisma.CustomerOrderWhereInput = {
      brandId,
      customerId,
      status: { not: 'DRAFT' },
    };
    return this.scoped(brandId, async (tx) => {
      const [rows, total] = await Promise.all([
        tx.customerOrder.findMany({
          where,
          orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
          skip: (page - 1) * limit,
          take: limit,
          select: CUSTOMER_ORDER,
        }),
        tx.customerOrder.count({ where }),
      ]);
      return {
        items: rows.map((o) => {
          const v = view(o);
          return {
            id: v.id,
            number: v.number,
            status: v.status,
            paymentStatus: v.paymentStatus,
            fulfillmentStatus: v.fulfillmentStatus,
            placedAt: v.placedAt,
            deliveryDate: v.delivery.date,
            totalMinor: v.totals.totalMinor,
            currency: v.totals.currency,
            lines: v.lines.map((l) => ({
              productId: l.productId,
              name: l.name,
              quantity: l.quantity,
            })),
          };
        }),
        total,
        page,
        limit,
      };
    });
  }

  get(brandId: string, customerId: string, orderId: string) {
    return this.scoped(brandId, async (tx) => {
      const o = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId, customerId, status: { not: 'DRAFT' } },
        select: CUSTOMER_ORDER,
      });
      if (!o) throw notFound('Order');
      return view(o);
    });
  }

  /**
   * Guest orders only: an order of a signed-in customer is read after sign-in, not by email. A
   * market with tracking switched off answers as for an unknown order.
   */
  lookup(brandId: string, input: GuestOrderLookupInput) {
    return this.scoped(brandId, async (tx) => {
      const o = await tx.customerOrder.findFirst({
        where: {
          brandId,
          number: input.number,
          customerId: null,
          contactEmail: { equals: input.email, mode: 'insensitive' },
          status: { not: 'DRAFT' },
          market: { orderTrackingEnabled: true },
        },
        select: CUSTOMER_ORDER,
      });
      if (!o) throw notFound('Order');
      return view(o);
    });
  }
}
