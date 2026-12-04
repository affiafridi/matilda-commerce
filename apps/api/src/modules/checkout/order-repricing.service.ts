import { Injectable } from '@nestjs/common';
import type { RepriceOrderInput } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { AvailabilityService } from '../availability/availability.service';
import { ReservationsService } from '../inventory/reservations.service';
import { canOnOrder } from '../orders/order-scope';
import { OrdersAccess } from '../orders/orders.service';
import { type QuoteContext, QuoteService } from '../pricing/quote.service';
import { CheckoutService } from './checkout.service';

const conflict = (message: string) => new ApiException(409, 'ORDER_STATE_CONFLICT', message);
const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');

interface Held {
  stock: { stockLevelId: string; quantity: number }[];
  slot: { slotId: string; date: string; units: number } | null;
}

/**
 * Repricing amendments (Phase 6 step 6.5, D6-04): staff change the lines, and optionally the delivery
 * day and slot, of an order that is still waiting for payment. Everything is decided by the server
 * again: the lines are priced by the engine, the day and slot must be offered by availability, the fee
 * comes from the zone, and the hold moves to the new stock and slot. The change is recorded as a new
 * revision of the order with its price effect, the reason and a timeline entry.
 *
 * Owner decision (2026-12-01): only orders with no payment record yet. A payment's amount is fixed
 * at the order total, so paid and cash-on-delivery orders are changed by cancelling or refunding
 * instead. Orders with a discount or a staff price override cannot be repriced either, because the
 * discount would have to be re-decided and the override would be silently lost.
 *
 * The old hold is released before the new lines are checked, so the order's own hold never counts
 * against it; if anything fails afterwards the old hold is put back.
 */
@Injectable()
export class OrderRepricingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: OrdersAccess,
    private readonly checkout: CheckoutService,
    private readonly quotes: QuoteService,
    private readonly availability: AvailabilityService,
    private readonly reservations: ReservationsService,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  async reprice(
    actor: AdminActor,
    brandId: string,
    orderId: string,
    input: RepriceOrderInput,
    now = new Date(),
  ) {
    // 1. Read and check what may be changed.
    const order = await this.access.runReaching(actor, brandId, ['orders.edit'], async (tx) => {
      const row = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        select: {
          id: true,
          brandId: true,
          marketId: true,
          branchId: true,
          status: true,
          productionStartedAt: true,
          currencyCode: true,
          customerId: true,
          currentRevision: true,
          deliveryAreaId: true,
          deliveryDate: true,
          slotId: true,
          subtotalMinor: true,
          discountMinor: true,
          deliveryFeeMinor: true,
          taxMinor: true,
          totalMinor: true,
          taxInclusive: true,
        },
      });
      if (!row) throw notFound('Order');
      if (!canOnOrder(actor, 'orders.edit', row)) {
        throw canOnOrder(actor, 'orders.view', row) ? forbidden() : notFound('Order');
      }
      if (row.status !== 'PENDING_PAYMENT' || row.productionStartedAt) {
        throw conflict('Only an order still waiting for payment can be repriced');
      }
      if (await tx.payment.findFirst({ where: { orderId }, select: { id: true } })) {
        throw conflict(
          'This order already has a payment, so its total cannot change; cancel it or refund instead',
        );
      }
      const discounted = await tx.orderPromotion.count({
        where: { orderId, revision: row.currentRevision },
      });
      const overridden = await tx.orderNote.count({
        where: { orderId, body: { startsWith: 'Price override:' } },
      });
      if (discounted > 0 || overridden > 0) {
        throw conflict(
          'An order with a discount or a price override cannot be repriced; create a new order instead',
        );
      }
      if (!row.deliveryAreaId || !row.branchId || !row.deliveryDate || !row.slotId) {
        throw conflict('This order has no delivery details to reprice');
      }
      const cart = await tx.cart.findFirst({
        where: { brandId, convertedOrderId: orderId },
        select: { id: true },
      });
      if (!cart) throw conflict('This order has no hold to move');
      const ref = `cart:${cart.id}`;
      const stock = await tx.stockReservation.findMany({
        where: { checkoutRef: ref, status: 'ACTIVE', expiresAt: { gt: now } },
        include: { lines: true },
      });
      const slot = await tx.slotReservation.findFirst({
        where: { checkoutRef: ref, status: 'ACTIVE', expiresAt: { gt: now } },
      });
      if (!slot && stock.length === 0) {
        throw conflict('The hold on this order has ended; it can no longer be changed');
      }
      const held: Held = {
        stock: stock.flatMap((r) =>
          r.lines.map((l) => ({ stockLevelId: l.stockLevelId, quantity: l.quantity })),
        ),
        slot: slot
          ? {
              slotId: slot.slotId,
              date: slot.deliveryDate.toISOString().slice(0, 10),
              units: slot.units,
            }
          : null,
      };
      return {
        ...row,
        areaId: row.deliveryAreaId,
        branchId: row.branchId,
        date: row.deliveryDate.toISOString().slice(0, 10),
        slotId: row.slotId,
        ref,
        held,
      };
    });

    // 2. Price the new lines and check the day and slot (no hold is touched yet).
    const date = input.delivery?.date ?? order.date;
    const slotId = input.delivery?.slotId ?? order.slotId;
    const base: QuoteContext = {
      brandId,
      marketId: order.marketId,
      currency: order.currencyCode,
      at: now,
      customerId: order.customerId,
      couponCode: null,
    };
    const priced = await this.scoped(brandId, (tx) => this.quotes.price(tx, base, input.lines));
    if (priced.promotions.applied.length > 0) {
      throw conflict(
        'These lines carry an automatic discount or a free gift; create a new order instead',
      );
    }
    const wanted = this.checkout.wantedLines(input.lines, priced.lines);

    // 3. Move the hold: free the old one, then check and take the new one.
    await this.reservations.release(brandId, order.ref, now);
    const restore = () =>
      this.reservations
        .hold(
          {
            brandId,
            marketId: order.marketId,
            checkoutRef: order.ref,
            lines: order.held.stock,
            ...(order.held.slot ? { slot: order.held.slot } : {}),
          },
          now,
        )
        .catch(() => undefined);
    try {
      const offer = await this.availability.evaluate(
        brandId,
        order.marketId,
        { areaId: order.areaId, lines: wanted, from: date, days: 1 },
        now,
      );
      if (!offer.deliverable && offer.reason !== 'NO_SLOTS') {
        throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this order there');
      }
      const slot = offer.dates.find((d) => d.date === date)?.slots.find((s) => s.slotId === slotId);
      if (!slot) {
        throw new ApiException(
          409,
          'SLOT_UNAVAILABLE',
          'That delivery date and time is not available',
          [{ path: 'delivery.slotId', message: 'Choose another slot' }],
        );
      }
      if (slot.branchId !== order.branchId) {
        throw conflict('That slot belongs to another branch; the order stays with its branch');
      }
      const quote = await this.scoped(brandId, (tx) =>
        this.quotes.price(
          tx,
          { ...base, delivery: { areaId: order.areaId, methodId: slot.method.id } },
          input.lines,
        ),
      );
      const fee = quote.delivery;
      if (!fee || fee.problem === 'NOT_SERVICEABLE') {
        throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this order there');
      }
      if (fee.problem === 'BELOW_MINIMUM') {
        throw new ApiException(
          422,
          'BELOW_MINIMUM_ORDER',
          'The order is below the minimum for this delivery area',
          [{ path: 'lines', message: `Minimum order ${fee.minimumOrderMinor} (minor units)` }],
        );
      }
      const row = await this.scoped(brandId, async (tx) => ({
        slot: await tx.deliverySlot.findFirst({
          where: { id: slotId, marketId: order.marketId, status: 'ACTIVE' },
          select: { startTime: true, endTime: true },
        }),
        method: await tx.deliveryMethod.findFirst({
          where: { id: slot.method.id, marketId: order.marketId },
          select: { kind: true },
        }),
      }));
      if (!row.slot || !row.method) {
        throw new ApiException(
          409,
          'SLOT_UNAVAILABLE',
          'That delivery date and time is not available',
        );
      }
      const plan = await this.checkout.holdPlan(
        brandId,
        order.marketId,
        order.branchId,
        wanted,
        now,
      );
      const hold = await this.reservations.hold(
        {
          brandId,
          marketId: order.marketId,
          checkoutRef: order.ref,
          lines: [...plan].map(([stockLevelId, quantity]) => ({ stockLevelId, quantity })),
          slot: { slotId, date, units: 1 },
        },
        now,
      );

      // 4. Record the new revision in one transaction.
      try {
        return await this.scoped(brandId, async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
          const fresh = await tx.customerOrder.findFirstOrThrow({
            where: { id: orderId, brandId },
            select: { currentRevision: true, status: true, productionStartedAt: true },
          });
          if (
            fresh.currentRevision !== order.currentRevision ||
            fresh.status !== 'PENDING_PAYMENT' ||
            fresh.productionStartedAt ||
            (await tx.payment.findFirst({ where: { orderId }, select: { id: true } }))
          ) {
            throw conflict('The order changed while it was being repriced; try again');
          }
          const revision = order.currentRevision + 1;
          const before = {
            currency: order.currencyCode,
            subtotalMinor: order.subtotalMinor,
            discountMinor: order.discountMinor,
            deliveryFeeMinor: order.deliveryFeeMinor,
            taxMinor: order.taxMinor,
            totalMinor: order.totalMinor,
          };
          const after = {
            currency: quote.totals.currency,
            subtotalMinor: quote.totals.subtotalMinor,
            discountMinor: quote.totals.discountMinor,
            deliveryFeeMinor: quote.totals.deliveryFeeMinor,
            taxMinor: quote.totals.taxMinor,
            totalMinor: quote.totals.totalMinor,
          };
          const created = await tx.orderRevision.create({
            data: {
              brandId,
              orderId,
              revision,
              staffId: actor.staffId,
              reason: input.reason,
              beforeTotals: before,
              afterTotals: after,
              priceEffectMinor: after.totalMinor - before.totalMinor,
            },
          });
          await tx.$executeRaw`SELECT set_config('app.order_amendment_id', ${created.id}, true)`;
          await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${actor.staffId}, true)`;
          await tx.$executeRaw`SELECT set_config('app.status_reason', ${input.reason}, true)`;
          await tx.orderLine.createMany({
            data: quote.lines.map((l, i) => ({
              brandId,
              orderId,
              revision,
              position: i + 1,
              kind: l.kind,
              productId: l.productId,
              variationId: l.variationId,
              name: l.name,
              sku: l.sku,
              options: l.options,
              bundleItems: l.bundleItems,
              quantity: l.quantity,
              unitMinor: l.unitMinor,
              discountMinor: l.discountMinor,
              taxMinor: l.taxMinor,
              totalMinor: l.totalMinor,
            })),
          });
          await tx.customerOrder.update({
            where: { id: orderId },
            data: {
              subtotalMinor: after.subtotalMinor,
              discountMinor: after.discountMinor,
              deliveryFeeMinor: after.deliveryFeeMinor,
              taxMinor: after.taxMinor,
              totalMinor: after.totalMinor,
              taxInclusive: quote.totals.taxInclusive,
              zoneId: fee.zoneId,
              deliveryMethodId: slot.method.id,
              deliveryMethodKind: row.method!.kind,
              deliveryDate: new Date(`${date}T00:00:00.000Z`),
              slotId,
              slotStart: row.slot!.startTime,
              slotEnd: row.slot!.endTime,
              currentRevision: revision,
            },
          });
          await tx.orderActivity.create({
            data: {
              brandId,
              orderId,
              kind: 'REVISION',
              refType: 'order_revision',
              refId: created.id,
              actorStaffId: actor.staffId,
              detail: {
                revision,
                repriced: true,
                priceEffectMinor: after.totalMinor - before.totalMinor,
                reason: input.reason,
              },
            },
          });
          await this.access.recordFor(tx, actor, {
            brandId,
            marketId: order.marketId,
            branchId: order.branchId,
            action: 'order.reprice',
            targetType: 'order',
            targetId: orderId,
            before,
            after: { ...after, revision, date, slotId, reason: input.reason },
          });
          return {
            id: orderId,
            revision,
            totals: after,
            previousTotalMinor: before.totalMinor,
            priceEffectMinor: after.totalMinor - before.totalMinor,
            holdExpiresAt: hold.expiresAt,
          };
        });
      } catch (error) {
        await this.reservations.release(brandId, order.ref, now).catch(() => undefined);
        throw error;
      }
    } catch (error) {
      await restore();
      throw error;
    }
  }
}
