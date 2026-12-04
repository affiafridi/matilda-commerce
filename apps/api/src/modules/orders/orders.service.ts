import { Injectable } from '@nestjs/common';
import { FULFILLMENT_STATUSES, ORDER_SOURCES, z } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess } from '../admin/brand-access';
import { canOnOrder, orderVisibility } from './order-scope';

/** Orders are read through the brand scope with market and branch limits (Phase 5 step 5.12, Phase 6 step 6.3). */
@Injectable()
export class OrdersAccess extends BrandScopedAccess {}

const ORDER_STATUSES = [
  'DRAFT',
  'PENDING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'ON_HOLD',
  'CANCELLED',
] as const;
const PAYMENT_STATUSES = [
  'UNPAID',
  'PENDING',
  'COD_PENDING',
  'PARTIALLY_PAID',
  'PAID',
  'FAILED',
  'PARTIALLY_REFUNDED',
  'REFUNDED',
] as const;

export const orderListQuery = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  paymentStatus: z.enum(PAYMENT_STATUSES).optional(),
  marketId: z.uuid().optional(),
  branchId: z.uuid().optional(),
  source: z.enum(ORDER_SOURCES).optional(),
  fulfillmentStatus: z.enum(FULFILLMENT_STATUSES).optional(),
  /** Delivery date range, inclusive (YYYY-MM-DD). */
  deliveryFrom: z.iso.date().optional(),
  deliveryTo: z.iso.date().optional(),
  /** Order number, contact name or email, or recipient name. */
  q: z.string().trim().min(1).max(100).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type OrderListQuery = z.infer<typeof orderListQuery>;

const time = (d: Date | null): string | null => (d ? d.toISOString().slice(11, 16) : null);

/**
 * Read-only order views for staff (Phase 5 step 5.12, D5-18): what checkout produced, as the
 * frozen snapshot, with the payment and the status history. Needs `orders.view` over the order;
 * management (notes, hold, assignment) is in `OrderManagementService`.
 */
@Injectable()
export class OrdersService {
  constructor(private readonly access: OrdersAccess) {}

  list(actor: AdminActor, brandId: string, query: OrderListQuery) {
    return this.access.runReaching(actor, brandId, ['orders.view'], async (tx) => {
      const where: Prisma.CustomerOrderWhereInput = {
        AND: [orderVisibility(actor, brandId, 'orders.view')],
        brandId,
        status: query.status ?? { not: 'DRAFT' },
        ...(query.branchId ? { branchId: query.branchId } : {}),
        ...(query.source ? { source: query.source } : {}),
        ...(query.fulfillmentStatus ? { fulfillmentStatus: query.fulfillmentStatus } : {}),
        ...(query.deliveryFrom || query.deliveryTo
          ? {
              deliveryDate: {
                ...(query.deliveryFrom ? { gte: new Date(`${query.deliveryFrom}T00:00:00Z`) } : {}),
                ...(query.deliveryTo ? { lte: new Date(`${query.deliveryTo}T00:00:00Z`) } : {}),
              },
            }
          : {}),
        ...(query.paymentStatus ? { paymentStatus: query.paymentStatus } : {}),
        ...(query.marketId ? { marketId: query.marketId } : {}),
        ...(query.q
          ? {
              OR: [
                { number: { contains: query.q, mode: 'insensitive' } },
                { contactName: { contains: query.q, mode: 'insensitive' } },
                { contactEmail: { contains: query.q, mode: 'insensitive' } },
                { recipientName: { contains: query.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [rows, total] = await Promise.all([
        tx.customerOrder.findMany({
          where,
          orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * query.limit,
          take: query.limit,
        }),
        tx.customerOrder.count({ where }),
      ]);
      return {
        items: rows.map((o) => ({
          id: o.id,
          number: o.number,
          marketId: o.marketId,
          branchId: o.branchId,
          source: o.source,
          status: o.status,
          paymentStatus: o.paymentStatus,
          fulfillmentStatus: o.fulfillmentStatus,
          contactName: o.contactName,
          contactEmail: o.contactEmail,
          recipientName: o.recipientName,
          totalMinor: o.totalMinor,
          currency: o.currencyCode,
          deliveryDate: o.deliveryDate?.toISOString().slice(0, 10) ?? null,
          paymentProvider: o.paymentProvider,
          placedAt: o.placedAt.toISOString(),
        })),
        total,
        page: query.page,
        limit: query.limit,
      };
    });
  }

  get(actor: AdminActor, brandId: string, orderId: string) {
    return this.access.runReaching(actor, brandId, ['orders.view'], async (tx) => {
      const o = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        include: {
          lines: { orderBy: { position: 'asc' } },
          promotions: true,
          history: { orderBy: { createdAt: 'asc' } },
          payment: { include: { attempts: { orderBy: { createdAt: 'asc' } } } },
          orderNotes: { orderBy: { createdAt: 'desc' }, take: 50 },
          deliveryAssignments: { orderBy: { attempt: 'asc' } },
        },
      });
      if (!o || !canOnOrder(actor, 'orders.view', o)) throw notFound('Order');
      return {
        id: o.id,
        number: o.number,
        marketId: o.marketId,
        source: o.source,
        currentRevision: o.currentRevision,
        status: o.status,
        paymentStatus: o.paymentStatus,
        fulfillmentStatus: o.fulfillmentStatus,
        cancelReason: o.cancelReason,
        productionStartedAt: o.productionStartedAt?.toISOString() ?? null,
        productionReadyAt: o.productionReadyAt?.toISOString() ?? null,
        placedAt: o.placedAt.toISOString(),
        confirmedAt: o.confirmedAt?.toISOString() ?? null,
        cancelledAt: o.cancelledAt?.toISOString() ?? null,
        customerId: o.customerId,
        contact: { name: o.contactName, email: o.contactEmail, phone: o.contactPhone },
        recipient: { name: o.recipientName, phone: o.recipientPhone },
        deliveryAddress: o.deliveryAddress,
        billingAddress: o.billingAddress,
        delivery: {
          areaId: o.deliveryAreaId,
          zoneId: o.zoneId,
          methodKind: o.deliveryMethodKind,
          date: o.deliveryDate?.toISOString().slice(0, 10) ?? null,
          start: time(o.slotStart),
          end: time(o.slotEnd),
          branchId: o.branchId,
        },
        giftMessage: o.giftMessage,
        anonymousGift: o.anonymousGift,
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
        },
        lines: o.lines
          .filter((l) => l.revision === o.currentRevision)
          .map((l) => ({
            position: l.position,
            kind: l.kind,
            name: l.name,
            sku: l.sku,
            options: l.options,
            quantity: l.quantity,
            unitMinor: l.unitMinor,
            discountMinor: l.discountMinor,
            taxMinor: l.taxMinor,
            totalMinor: l.totalMinor,
          })),
        promotions: o.promotions
          .filter((p) => p.revision === o.currentRevision)
          .map((p) => ({
            name: p.name,
            kind: p.kind,
            couponCode: p.couponCode,
            amountMinor: p.amountMinor,
          })),
        payment: o.payment && {
          provider: o.payment.provider,
          configVersion: o.payment.configVersion,
          status: o.payment.status,
          amountMinor: o.payment.amountMinor,
          paidMinor: o.payment.paidMinor,
          refundedMinor: o.payment.refundedMinor,
          attempts: o.payment.attempts.map((a) => ({
            reference: a.reference,
            status: a.status,
            amountMinor: a.amountMinor,
            providerReference: a.providerReference,
            createdAt: a.createdAt.toISOString(),
          })),
        },
        notes: o.orderNotes.map((n) => ({
          id: n.id,
          staffId: n.staffId,
          body: n.body,
          internal: n.internal,
          at: n.createdAt.toISOString(),
        })),
        deliveryAssignments: o.deliveryAssignments.map((a) => ({
          id: a.id,
          attempt: a.attempt,
          riderStaffId: a.riderStaffId,
          status: a.status,
          assignedAt: a.assignedAt.toISOString(),
          outForDeliveryAt: a.outForDeliveryAt?.toISOString() ?? null,
          finishedAt: a.finishedAt?.toISOString() ?? null,
          failureReason: a.failureReason,
          proofNote: a.proofNote,
        })),
        history: o.history.map((h) => ({
          dimension: h.dimension,
          from: h.fromStatus,
          to: h.toStatus,
          reason: h.reason,
          at: h.createdAt.toISOString(),
        })),
      };
    });
  }
}
