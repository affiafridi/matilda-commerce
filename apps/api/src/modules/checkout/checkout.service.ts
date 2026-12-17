import { Injectable } from '@nestjs/common';
import type { CheckoutStartInput, PlaceOrderInput } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { AvailabilityService } from '../availability/availability.service';
import type { Tx } from '../admin/brand-access';
import { type CartIdentity, CartService } from '../carts/carts.service';
import { ReservationsService } from '../inventory/reservations.service';
import { QuoteSigner } from '../pricing/quote-signer.service';
import { type QuoteContext, QuoteService } from '../pricing/quote.service';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { classifyAttribution } from './attribution';
import { writeOrder } from './order-writer';

/**
 * Add-on group keys that mean a handwritten card (the storefront asks for its text for the same
 * keys, see apps/storefront/src/lib/card.ts).
 */
const CARD_ADDON_GROUPS = ['cards', 'card', 'greeting-cards'];

/**
 * Checkout start (Phase 5 step 5.7, D5-14, D5-15). One call validates what the shopper chose and
 * holds it: the cart is priced again, the delivery date and slot must be offered by the availability
 * service for this cart and address, the fee comes from the zone charge, and the stock of every
 * line (and free gift) plus one place in the slot are held at the slot's branch through the
 * reservation service. The branch is never taken from the client. Order creation (step 5.8)
 * validates all of it again and confirms the hold.
 *
 * A cart has one hold, named after the cart. Starting again releases the old hold first (so the
 * cart's own stock and slot do not count against it) and holds the new choice.
 */
@Injectable()
export class CheckoutService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly carts: CartService,
    private readonly quotes: QuoteService,
    private readonly signer: QuoteSigner,
    private readonly availability: AvailabilityService,
    private readonly reservations: ReservationsService,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  async start(
    tenant: ResolvedTenant,
    identity: CartIdentity,
    body: CheckoutStartInput,
    now = new Date(),
  ) {
    const brandId = tenant.brand.id;
    const cart = await this.carts.checkoutSnapshot(tenant, identity);
    await this.requireCardMessage(brandId, cart.lines, body.giftMessage);
    const checkoutRef = `cart:${cart.cartId}`;
    const base: QuoteContext = {
      brandId,
      marketId: cart.marketId,
      currency: cart.currency,
      at: now,
      customerId: cart.customerId,
      couponCode: cart.couponCode,
    };
    const { areaId } = body.address;
    const { date, slotId } = body.delivery;

    await this.reservations.release(brandId, checkoutRef, now);

    // What the cart is worth and which free gifts come with it (gifts reserve their own stock).
    const priced = await this.scoped(brandId, (tx) => this.quotes.price(tx, base, cart.lines));
    const lines = this.wantedLines(cart.lines, priced.lines);

    // Is the slot offered for this cart, address and day right now?
    const offer = await this.availability.evaluate(
      brandId,
      cart.marketId,
      { areaId, lines, from: date, days: 1 },
      now,
    );
    if (!offer.deliverable && offer.reason !== 'NO_SLOTS') {
      throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this cart there', [
        { path: 'address.areaId', message: offer.reason ?? 'AREA_NOT_COVERED' },
      ]);
    }
    const slot = offer.dates.find((d) => d.date === date)?.slots.find((s) => s.slotId === slotId);
    if (!slot) {
      throw new ApiException(
        409,
        'SLOT_UNAVAILABLE',
        'That delivery date and time is no longer available',
        [{ path: 'delivery.slotId', message: 'Choose another slot' }],
      );
    }

    // The fee and total with the delivery chosen.
    const quote = await this.scoped(brandId, (tx) =>
      this.quotes.price(
        tx,
        { ...base, delivery: { areaId, methodId: slot.method.id } },
        cart.lines,
      ),
    );
    const fee = quote.delivery;
    if (!fee || fee.problem === 'NOT_SERVICEABLE') {
      throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this cart there');
    }
    if (fee.problem === 'BELOW_MINIMUM') {
      throw new ApiException(
        422,
        'BELOW_MINIMUM_ORDER',
        'The order is below the minimum for this delivery area',
        [{ path: 'cart', message: `Minimum order ${fee.minimumOrderMinor} (minor units)` }],
      );
    }

    // Hold the stock at the slot's branch and one place in the slot.
    const held = await this.holdPlan(brandId, cart.marketId, slot.branchId, lines, now);
    const hold = await this.reservations.hold(
      {
        brandId,
        marketId: cart.marketId,
        checkoutRef,
        lines: [...held].map(([stockLevelId, quantity]) => ({ stockLevelId, quantity })),
        slot: { slotId, date, units: 1 },
      },
      now,
    );

    await this.carts.saveCheckoutHints(brandId, cart.cartId, {
      areaId,
      date,
      methodId: slot.method.id,
      slotId,
      email: body.contact.email,
      phone: body.contact.phone,
    });

    return {
      checkoutRef,
      holdExpiresAt: hold.expiresAt,
      delivery: {
        areaId,
        date,
        slotId,
        start: slot.start,
        end: slot.end,
        method: slot.method,
      },
      quote: {
        lines: quote.lines,
        totals: quote.totals,
        delivery: quote.delivery,
        tax: quote.tax,
        promotions: quote.promotions,
        ...this.signer.sign(brandId, quote, now),
      },
    };
  }

  /** A card in the cart is written by hand, so it must say something. */
  private async requireCardMessage(
    brandId: string,
    lines: ReadonlyArray<{ addOns: ReadonlyArray<{ addOnId: string }> }>,
    message: string | undefined,
  ): Promise<void> {
    const ids = lines.flatMap((l) => l.addOns.map((a) => a.addOnId));
    if (message?.trim() || !ids.length) return;
    const cards = await this.scoped(brandId, (tx) =>
      tx.addonItem.count({
        where: { id: { in: ids }, addonGroup: { key: { in: CARD_ADDON_GROUPS } } },
      }),
    );
    if (cards) {
      throw new ApiException(422, 'CARD_MESSAGE_REQUIRED', 'Write the message for the card', [
        { path: 'giftMessage', message: 'Required when a card is in the cart' },
      ]);
    }
  }

  /** The cart's lines plus the free gifts the quote added: what the shopper will receive. */
  wantedLines(
    cartLines: ReadonlyArray<{ productId: string; variationId?: string | null; quantity: number }>,
    quoted: ReadonlyArray<{
      kind: string;
      productId: string | null;
      variationId: string | null;
      quantity: number;
    }>,
  ) {
    const wanted = new Map<string, { productId: string; variationId?: string; quantity: number }>();
    const want = (productId: string, variationId: string | null | undefined, quantity: number) => {
      const key = `${productId}|${variationId ?? ''}`;
      const have = wanted.get(key);
      if (have) have.quantity += quantity;
      else wanted.set(key, { productId, ...(variationId ? { variationId } : {}), quantity });
    };
    for (const l of cartLines) want(l.productId, l.variationId, l.quantity);
    for (const g of quoted) {
      if (g.kind === 'GIFT' && g.productId) want(g.productId, g.variationId, g.quantity);
    }
    return [...wanted.values()];
  }

  /** The stock rows to hold at one branch for these lines, with the quantity of each. */
  async holdPlan(
    brandId: string,
    marketId: string,
    branchId: string,
    lines: ReturnType<CheckoutService['wantedLines']>,
    now: Date,
  ): Promise<Map<string, number>> {
    const needs = (await this.availability.stockNeeds(brandId, marketId, lines, now)).filter(
      (n) => !n.madeToOrder,
    );
    const stock = needs.length
      ? await this.scoped(brandId, (tx) =>
          tx.stockLevel.findMany({
            where: { branchId, productId: { in: [...new Set(needs.map((n) => n.productId))] } },
            select: { id: true, productId: true, variationId: true },
          }),
        )
      : [];
    const held = new Map<string, number>();
    for (const n of needs) {
      const row = stock.find(
        (s) => s.productId === n.productId && (s.variationId ?? null) === n.variationId,
      );
      if (!row) throw new ApiException(409, 'INSUFFICIENT_STOCK', 'Not enough stock is available');
      held.set(row.id, (held.get(row.id) ?? 0) + n.quantity);
    }
    return held;
  }

  /**
   * Places the order (Phase 5 step 5.8, D5-06, D5-07). Nothing the client says about money is
   * believed: the cart is priced again with the delivery chosen at checkout start, and the hold
   * made there must still be alive and must match what the cart needs now. The order, its frozen
   * snapshots, the promotion usage claims and the cart's conversion are written in one
   * transaction, so a failure leaves nothing behind. The same idempotency key returns the same
   * order. The hold stays active: payment (step 5.9) confirms it, and the expiry job releases it.
   */
  async placeOrder(
    tenant: ResolvedTenant,
    identity: CartIdentity,
    body: PlaceOrderInput,
    now = new Date(),
  ) {
    const brandId = tenant.brand.id;

    // A repeat of an order already placed (double click, retried request) returns that order.
    const earlier = await this.scoped(brandId, (tx) =>
      tx.customerOrder.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: body.idempotencyKey } },
      }),
    );
    if (earlier) return this.replay(earlier, identity, body);

    const cart = await this.carts.checkoutSnapshot(tenant, identity);
    const checkoutRef = `cart:${cart.cartId}`;
    const { areaId } = body.address;
    const { date, slotId } = body.delivery;
    if (
      cart.hints.areaId !== areaId ||
      cart.hints.date !== date ||
      cart.hints.slotId !== slotId ||
      !cart.hints.methodId
    ) {
      throw new ApiException(
        409,
        'CHECKOUT_STALE',
        'Start checkout again before placing the order',
      );
    }
    await this.requireCardMessage(brandId, cart.lines, body.giftMessage);
    const base: QuoteContext = {
      brandId,
      marketId: cart.marketId,
      currency: cart.currency,
      at: now,
      customerId: cart.customerId,
      couponCode: cart.couponCode,
    };

    // Everything is priced again, delivery included.
    const quote = await this.scoped(brandId, (tx) =>
      this.quotes.price(
        tx,
        { ...base, delivery: { areaId, methodId: cart.hints.methodId } },
        cart.lines,
      ),
    );
    const fee = quote.delivery;
    if (!fee || fee.problem === 'NOT_SERVICEABLE') {
      throw new ApiException(409, 'DELIVERY_UNAVAILABLE', 'We cannot deliver this cart there');
    }
    if (fee.problem === 'BELOW_MINIMUM') {
      throw new ApiException(
        422,
        'BELOW_MINIMUM_ORDER',
        'The order is below the minimum for this delivery area',
      );
    }
    if (quote.totals.totalMinor !== body.expectedTotalMinor) {
      throw new ApiException(409, 'TOTAL_CHANGED', 'The total changed since it was shown', [
        {
          path: 'expectedTotalMinor',
          message: `The total is now ${quote.totals.totalMinor} (minor units)`,
        },
      ]);
    }

    const slot = await this.scoped(brandId, (tx) =>
      tx.deliverySlot.findFirst({
        where: { id: slotId, marketId: cart.marketId, status: 'ACTIVE' },
        select: { branchId: true, startTime: true, endTime: true },
      }),
    );
    const method = await this.scoped(brandId, (tx) =>
      tx.deliveryMethod.findFirst({
        where: { id: cart.hints.methodId ?? '', marketId: cart.marketId },
        select: { kind: true },
      }),
    );
    if (!slot || !method) {
      throw new ApiException(
        409,
        'SLOT_UNAVAILABLE',
        'That delivery date and time is no longer available',
      );
    }
    const expected = await this.holdPlan(
      brandId,
      cart.marketId,
      slot.branchId,
      this.wantedLines(cart.lines, quote.lines),
      now,
    );

    try {
      const placed = await this.scoped(brandId, async (tx) => {
        // One order per cart, even when two requests with different keys arrive together.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${checkoutRef}))`;
        const open = await tx.cart.findFirst({
          where: { id: cart.cartId, status: 'OPEN' },
          select: { id: true },
        });
        if (!open) throw new ApiException(409, 'CART_EMPTY', 'Your cart is empty');

        // The hold made at checkout start must be alive and match what the cart needs now.
        const slotHold = await tx.slotReservation.findFirst({
          where: { checkoutRef, status: 'ACTIVE', expiresAt: { gt: now }, slotId },
        });
        const stockHolds = await tx.stockReservation.findMany({
          where: { checkoutRef, status: 'ACTIVE', expiresAt: { gt: now } },
          include: { lines: true },
        });
        const held = new Map<string, number>();
        for (const r of stockHolds) {
          for (const l of r.lines)
            held.set(l.stockLevelId, (held.get(l.stockLevelId) ?? 0) + l.quantity);
        }
        const sameStock =
          held.size === expected.size && [...expected].every(([id, q]) => held.get(id) === q);
        if (!slotHold || slotHold.deliveryDate.toISOString().slice(0, 10) !== date || !sameStock) {
          throw new ApiException(
            409,
            'HOLD_EXPIRED',
            'Your reservation has expired or changed; start checkout again',
          );
        }

        if (cart.customerId) {
          await tx.$executeRaw`SELECT set_config('app.actor_customer_id', ${cart.customerId}, true)`;
        }
        const order = await writeOrder(tx, quote, body, {
          brandId,
          brandSlug: tenant.brand.slug,
          marketId: cart.marketId,
          customerId: cart.customerId,
          cartId: cart.cartId,
          zoneId: fee.zoneId,
          methodId: cart.hints.methodId ?? '',
          methodKind: method.kind,
          branchId: slot.branchId,
          slotStart: slot.startTime,
          slotEnd: slot.endTime,
          couponCode: cart.couponCode,
          ...(body.attribution
            ? {
                attribution: classifyAttribution(
                  body.attribution,
                  (
                    await tx.brandDomain.findMany({
                      where: { brandId },
                      select: { hostname: true },
                    })
                  ).map((d) => d.hostname),
                ),
              }
            : {}),
        });
        return { ...order, holdExpiresAt: slotHold.expiresAt };
      });
      return {
        replayed: false,
        order: {
          id: placed.id,
          number: placed.number,
          status: 'PENDING_PAYMENT',
          paymentStatus: 'UNPAID',
          totals: quote.totals,
          placedAt: placed.placedAt,
          holdExpiresAt: placed.holdExpiresAt,
        },
      };
    } catch (error) {
      // Two requests with one key at once: the database kept one, so return that order.
      if ((error as { code?: string }).code === 'P2002') {
        const raced = await this.scoped(brandId, (tx) =>
          tx.customerOrder.findUnique({
            where: { brandId_idempotencyKey: { brandId, idempotencyKey: body.idempotencyKey } },
          }),
        );
        if (raced) return this.replay(raced, identity, body);
      }
      throw error;
    }
  }

  /** The answer for a key that already made an order; only the same shopper may see it. */
  private replay(
    order: {
      id: string;
      number: string;
      status: string;
      paymentStatus: string;
      customerId: string | null;
      contactEmail: string;
      currencyCode: string;
      subtotalMinor: number;
      discountMinor: number;
      deliveryFeeMinor: number;
      taxMinor: number;
      totalMinor: number;
      taxInclusive: boolean;
      placedAt: Date;
    },
    identity: CartIdentity,
    body: PlaceOrderInput,
  ) {
    const mine = order.customerId
      ? order.customerId === identity.customerId
      : order.contactEmail === body.contact.email;
    if (!mine) {
      throw new ApiException(
        409,
        'IDEMPOTENCY_CONFLICT',
        'This key was already used for another order',
      );
    }
    return {
      replayed: true,
      order: {
        id: order.id,
        number: order.number,
        status: order.status,
        paymentStatus: order.paymentStatus,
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

  /** Gives the hold another window (up to the brand's limit); used when payment begins. */
  async extend(tenant: ResolvedTenant, identity: CartIdentity, now = new Date()) {
    const cart = await this.carts.checkoutSnapshot(tenant, identity);
    return this.reservations.extend(tenant.brand.id, `cart:${cart.cartId}`, now);
  }

  /** Frees the stock and slot the cart holds. Safe to repeat. */
  async release(tenant: ResolvedTenant, identity: CartIdentity) {
    const cart = await this.carts.checkoutSnapshot(tenant, identity);
    return this.reservations.release(tenant.brand.id, `cart:${cart.cartId}`);
  }
}
