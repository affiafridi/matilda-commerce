import { Injectable } from '@nestjs/common';
import type { CheckoutStartInput } from '@matilda/validation';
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
    const wanted = new Map<string, { productId: string; variationId?: string; quantity: number }>();
    const want = (productId: string, variationId: string | null | undefined, quantity: number) => {
      const key = `${productId}|${variationId ?? ''}`;
      const have = wanted.get(key);
      if (have) have.quantity += quantity;
      else wanted.set(key, { productId, ...(variationId ? { variationId } : {}), quantity });
    };
    for (const l of cart.lines) want(l.productId, l.variationId, l.quantity);
    for (const g of priced.lines) {
      if (g.kind === 'GIFT' && g.productId) want(g.productId, g.variationId, g.quantity);
    }
    const lines = [...wanted.values()];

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
    const needs = (await this.availability.stockNeeds(brandId, cart.marketId, lines, now)).filter(
      (n) => !n.madeToOrder,
    );
    const stock = needs.length
      ? await this.scoped(brandId, (tx) =>
          tx.stockLevel.findMany({
            where: {
              branchId: slot.branchId,
              productId: { in: [...new Set(needs.map((n) => n.productId))] },
            },
            select: { id: true, productId: true, variationId: true },
          }),
        )
      : [];
    const held = new Map<string, number>();
    for (const n of needs) {
      const row = stock.find(
        (s) => s.productId === n.productId && (s.variationId ?? null) === n.variationId,
      );
      if (!row) {
        throw new ApiException(409, 'INSUFFICIENT_STOCK', 'Not enough stock is available');
      }
      held.set(row.id, (held.get(row.id) ?? 0) + n.quantity);
    }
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
