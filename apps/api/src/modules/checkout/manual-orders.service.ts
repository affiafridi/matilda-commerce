import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { ManualOrderInput } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, assertCan, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { AvailabilityService } from '../availability/availability.service';
import { ReservationsService } from '../inventory/reservations.service';
import { canOnOrder } from '../orders/order-scope';
import { OrdersAccess } from '../orders/orders.service';
import { type QuoteContext, QuoteService } from '../pricing/quote.service';
import { CheckoutService } from './checkout.service';
import { writeOrder } from './order-writer';

/**
 * Manual orders (Phase 6 step 6.4, D6-02, D6-03): staff create an order for a customer who ordered
 * by phone, WhatsApp or in person. The order goes through exactly the checkout path of the website:
 * the lines are priced by the engine, the delivery day and slot must be offered by the availability
 * service, the fee comes from the zone, and stock and the slot are held at the slot's branch. What
 * differs is who acts and what is recorded: the source and the staff member are stored on the order,
 * and the only ways to change a price are the two overrides, each needing `orders.override_price`,
 * a written reason, an internal note and an audit row.
 *
 * The hold is anchored to a technical cart that nobody can open (it carries a random secret that is
 * never stored in readable form), so payment, expiry and cancellation treat the order like any other.
 * The order starts unpaid; payment is recorded with the order's payment routes.
 */
@Injectable()
export class ManualOrdersService {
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

  async create(actor: AdminActor, brandId: string, body: ManualOrderInput, now = new Date()) {
    const { marketId } = body;
    assertCan(actor.grants, 'orders.create', { brandId, marketId });
    if (body.overrides) assertCan(actor.grants, 'orders.override_price', { brandId, marketId });

    // The same key returns the same order.
    const earlier = await this.scoped(brandId, (tx) =>
      tx.customerOrder.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: body.idempotencyKey } },
      }),
    );
    if (earlier) return this.summary(earlier, true);

    const context = await this.scoped(brandId, async (tx) => {
      const market = await tx.market.findFirst({
        where: { id: marketId, brandId },
        select: {
          id: true,
          currencies: { where: { isDefault: true }, select: { currencyCode: true } },
        },
      });
      const currency = market?.currencies[0]?.currencyCode;
      if (!market || !currency) throw notFound('Market');
      if (body.customerId) {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, brandId },
          select: { id: true },
        });
        if (!customer) throw notFound('Customer');
      }
      const brand = await tx.brand.findFirstOrThrow({
        where: { id: brandId },
        select: { slug: true },
      });
      return { currency, slug: brand.slug };
    });

    const base: QuoteContext = {
      brandId,
      marketId,
      currency: context.currency,
      at: now,
      customerId: body.customerId ?? null,
      couponCode: body.couponCode ?? null,
    };
    const { areaId } = body.address;
    const { date, slotId } = body.delivery;

    // What the lines are worth, with the free gifts that come with them.
    const priced = await this.scoped(brandId, (tx) => this.quotes.price(tx, base, body.lines));
    const wanted = this.checkout.wantedLines(body.lines, priced.lines);

    const offer = await this.availability.evaluate(
      brandId,
      marketId,
      { areaId, lines: wanted, from: date, days: 1 },
      now,
    );
    if (!offer.deliverable && offer.reason !== 'NO_SLOTS') {
      throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this order there', [
        { path: 'address.areaId', message: offer.reason ?? 'AREA_NOT_COVERED' },
      ]);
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
    if (!canOnOrder(actor, 'orders.create', { brandId, marketId, branchId: slot.branchId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }

    const overrides = body.overrides
      ? {
          ...(body.overrides.deliveryFeeMinor !== undefined
            ? { deliveryFeeMinor: body.overrides.deliveryFeeMinor }
            : {}),
          ...(body.overrides.extraDiscountMinor !== undefined
            ? { extraDiscountMinor: body.overrides.extraDiscountMinor }
            : {}),
        }
      : undefined;
    const quote = await this.scoped(brandId, (tx) =>
      this.quotes.price(
        tx,
        {
          ...base,
          delivery: { areaId, methodId: slot.method.id },
          ...(overrides ? { overrides } : {}),
        },
        body.lines,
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

    const slotRow = await this.scoped(brandId, (tx) =>
      tx.deliverySlot.findFirst({
        where: { id: slotId, marketId, status: 'ACTIVE' },
        select: { branchId: true, startTime: true, endTime: true },
      }),
    );
    const method = await this.scoped(brandId, (tx) =>
      tx.deliveryMethod.findFirst({
        where: { id: slot.method.id, marketId },
        select: { kind: true },
      }),
    );
    if (!slotRow || !method) {
      throw new ApiException(
        409,
        'SLOT_UNAVAILABLE',
        'That delivery date and time is not available',
      );
    }

    // A cart nobody can open anchors the hold, so payment, expiry and cancellation need no special case.
    const secret = createHash('sha256').update(randomBytes(32)).digest('hex');
    const cart = await this.scoped(brandId, (tx) =>
      tx.cart.create({
        data: {
          brandId,
          marketId,
          currencyCode: context.currency,
          guestTokenHash: createHash('sha256').update(secret).digest('hex'),
          couponCode: body.couponCode ?? null,
          contactEmail: body.contact.email,
          contactPhone: body.contact.phone,
        },
        select: { id: true },
      }),
    );
    const checkoutRef = `cart:${cart.id}`;
    const abandon = async () => {
      await this.reservations.release(brandId, checkoutRef).catch(() => undefined);
      await this.scoped(brandId, (tx) =>
        tx.cart.update({ where: { id: cart.id }, data: { status: 'ABANDONED', abandonedAt: now } }),
      );
    };

    try {
      const held = await this.checkout.holdPlan(brandId, marketId, slotRow.branchId, wanted, now);
      const hold = await this.reservations.hold(
        {
          brandId,
          marketId,
          checkoutRef,
          lines: [...held].map(([stockLevelId, quantity]) => ({ stockLevelId, quantity })),
          slot: { slotId, date, units: 1 },
        },
        now,
      );

      const placed = await this.scoped(brandId, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${checkoutRef}))`;
        await tx.$executeRaw`SELECT set_config('app.actor_staff_id', ${actor.staffId}, true)`;
        if (body.overrides) {
          await tx.$executeRaw`SELECT set_config('app.status_reason', ${`Created with a staff override: ${body.overrides.reason}`}, true)`;
        }
        const order = await writeOrder(tx, quote, body, {
          brandId,
          brandSlug: context.slug,
          marketId,
          customerId: body.customerId ?? null,
          cartId: cart.id,
          zoneId: fee.zoneId,
          methodId: slot.method.id,
          methodKind: method.kind,
          branchId: slotRow.branchId,
          slotStart: slotRow.startTime,
          slotEnd: slotRow.endTime,
          couponCode: body.couponCode ?? null,
          source: body.source,
          createdByStaffId: actor.staffId,
        });
        if (body.overrides) {
          const note = await tx.orderNote.create({
            data: {
              brandId,
              orderId: order.id,
              staffId: actor.staffId,
              body: `Price override: ${body.overrides.reason}`,
              internal: true,
            },
          });
          await tx.orderActivity.create({
            data: {
              brandId,
              orderId: order.id,
              kind: 'NOTE',
              refType: 'order_note',
              refId: note.id,
              actorStaffId: actor.staffId,
              detail: { override: true },
            },
          });
        }
        await this.access.recordFor(tx, actor, {
          brandId,
          marketId,
          branchId: slotRow.branchId,
          action: 'order.create_manual',
          targetType: 'order',
          targetId: order.id,
          after: {
            source: body.source,
            totalMinor: quote.totals.totalMinor,
            overrides: body.overrides ?? null,
          },
        });
        return order;
      });
      return {
        replayed: false,
        order: {
          id: placed.id,
          number: placed.number,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'UNPAID',
          source: body.source,
          totals: quote.totals,
          placedAt: placed.placedAt,
          holdExpiresAt: hold.expiresAt,
        },
      };
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') {
        const raced = await this.scoped(brandId, (tx) =>
          tx.customerOrder.findUnique({
            where: { brandId_idempotencyKey: { brandId, idempotencyKey: body.idempotencyKey } },
          }),
        );
        if (raced) return this.summary(raced, true);
      }
      await abandon();
      throw error;
    }
  }

  private summary(
    order: {
      id: string;
      number: string;
      status: string;
      paymentStatus: string;
      source: string;
      currencyCode: string;
      subtotalMinor: number;
      discountMinor: number;
      deliveryFeeMinor: number;
      taxMinor: number;
      totalMinor: number;
      taxInclusive: boolean;
      placedAt: Date;
    },
    replayed: boolean,
  ) {
    return {
      replayed,
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        paymentStatus: order.paymentStatus,
        source: order.source,
        totals: {
          currency: order.currencyCode,
          subtotalMinor: order.subtotalMinor,
          discountMinor: order.discountMinor,
          deliveryFeeMinor: order.deliveryFeeMinor,
          taxMinor: order.taxMinor,
          taxInclusive: order.taxInclusive,
          totalMinor: order.totalMinor,
        },
        placedAt: order.placedAt,
        holdExpiresAt: null,
      },
    };
  }
}
