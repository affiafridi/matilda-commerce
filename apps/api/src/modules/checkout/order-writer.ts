import type { PlaceOrderInput } from '@matilda/validation';
import type { DeliveryMethodKind, OrderSource, Prisma } from '../../generated/prisma/client';
import { ApiException } from '../../common/errors/api-exception';
import type { Tx } from '../admin/brand-access';
import type { Quote } from '../pricing/quote.service';
import type { StoredAttribution } from './attribution';

/** Everything the order snapshot needs that does not come from the quote or the request. */
export interface OrderFacts {
  brandId: string;
  brandSlug: string;
  marketId: string;
  customerId: string | null;
  cartId: string;
  zoneId: string | null;
  methodId: string;
  methodKind: DeliveryMethodKind;
  branchId: string;
  slotStart: Date;
  slotEnd: Date;
  couponCode: string | null;
  /** Where the order came from; the website unless staff created it (D6-02). */
  source?: OrderSource;
  createdByStaffId?: string | null;
  /** How a website shopper arrived; absent when not recorded. */
  attribution?: StoredAttribution;
}

/** Order numbers: a short brand prefix and a counter that only ever goes up (D5-04). */
const prefixOf = (slug: string): string => {
  const letters = slug
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 4);
  return letters.length >= 2 ? letters : 'ORD';
};

async function nextNumber(tx: Tx, brandId: string, slug: string): Promise<string> {
  await tx.$executeRaw`INSERT INTO "order_counter" ("brand_id", "prefix") VALUES (${brandId}::uuid, ${prefixOf(slug)}) ON CONFLICT ("brand_id") DO NOTHING`;
  // The update takes the row lock, so two orders of one brand never share a number.
  const rows = await tx.$queryRaw<{ prefix: string; n: number }[]>`
    UPDATE "order_counter" SET "next_value" = "next_value" + 1
    WHERE "brand_id" = ${brandId}::uuid RETURNING "prefix", "next_value" - 1 AS "n"`;
  const row = rows[0];
  if (!row) throw new ApiException(500, 'ORDER_NUMBER_FAILED', 'Could not number the order');
  return `${row.prefix}-${row.n}`;
}

const exhausted = (): ApiException =>
  new ApiException(
    409,
    'PROMOTION_UNAVAILABLE',
    'A discount on this order is no longer available',
    [{ path: 'cart', message: 'Review the cart and try again' }],
  );

/**
 * Counts the use of each applied promotion and coupon. The counters move with one conditional
 * update each, so two orders racing for the last use cannot both win; the whole order rolls back
 * when any claim fails (D5-11).
 */
async function claimUsage(tx: Tx, quote: Quote, customerId: string | null): Promise<void> {
  for (const applied of quote.promotions.applied) {
    const claimed = await tx.$executeRaw`
      UPDATE "promotion" SET "used_count" = "used_count" + 1
      WHERE "id" = ${applied.promotionId}::uuid AND ("usage_limit" IS NULL OR "used_count" < "usage_limit")`;
    if (claimed === 0) throw exhausted();
    if (applied.couponId) {
      const coupon = await tx.$executeRaw`
        UPDATE "coupon" SET "used_count" = "used_count" + 1
        WHERE "id" = ${applied.couponId}::uuid AND "status" = 'ACTIVE'
          AND ("usage_limit" IS NULL OR "used_count" < "usage_limit")`;
      if (coupon === 0) throw exhausted();
    }
    if (customerId) {
      const promotion = await tx.promotion.findUniqueOrThrow({
        where: { id: applied.promotionId },
        select: { perCustomerLimit: true },
      });
      if (promotion.perCustomerLimit !== null) {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`promo:${applied.promotionId}:${customerId}`}))`;
        const used = await tx.promotionUsage.count({
          where: { promotionId: applied.promotionId, customerId },
        });
        if (used >= promotion.perCustomerLimit) throw exhausted();
      }
    }
  }
}

/**
 * Writes the order from a freshly recomputed quote: the order as a draft, its frozen line and
 * promotion snapshots, the usage claims, then the move to PENDING_PAYMENT (the database refuses a
 * change to the snapshot after that). Runs inside the caller's transaction, so a failure anywhere
 * leaves nothing behind.
 */
export async function writeOrder(
  tx: Tx,
  quote: Quote,
  input: Omit<PlaceOrderInput, 'expectedTotalMinor'>,
  facts: OrderFacts,
): Promise<{ id: string; number: string; placedAt: Date }> {
  await claimUsage(tx, quote, facts.customerId);
  const number = await nextNumber(tx, facts.brandId, facts.brandSlug);
  const { totals } = quote;

  const order = await tx.customerOrder.create({
    data: {
      brandId: facts.brandId,
      marketId: facts.marketId,
      number,
      customerId: facts.customerId,
      ...(facts.customerId
        ? {}
        : { guestEmail: input.contact.email, guestPhone: input.contact.phone }),
      currencyCode: totals.currency,
      subtotalMinor: totals.subtotalMinor,
      discountMinor: totals.discountMinor,
      deliveryFeeMinor: totals.deliveryFeeMinor,
      taxMinor: totals.taxMinor,
      totalMinor: totals.totalMinor,
      taxInclusive: totals.taxInclusive,
      contactName: input.contact.name,
      contactEmail: input.contact.email,
      contactPhone: input.contact.phone,
      recipientName: input.recipient.name,
      recipientPhone: input.recipient.phone,
      deliveryAddress: input.address,
      ...(input.billingAddress ? { billingAddress: input.billingAddress } : {}),
      deliveryAreaId: input.address.areaId,
      zoneId: facts.zoneId,
      deliveryMethodId: facts.methodId,
      deliveryMethodKind: facts.methodKind,
      deliveryDate: new Date(`${input.delivery.date}T00:00:00.000Z`),
      slotId: input.delivery.slotId,
      slotStart: facts.slotStart,
      slotEnd: facts.slotEnd,
      branchId: facts.branchId,
      giftMessage: input.giftMessage ?? null,
      anonymousGift: input.anonymousGift,
      instructions: input.instructions ?? null,
      idempotencyKey: input.idempotencyKey,
      couponCode: facts.couponCode,
      source: facts.source ?? 'WEBSITE',
      ...(facts.attribution
        ? {
            originChannel: facts.attribution.channel,
            attribution: facts.attribution as unknown as Prisma.InputJsonValue,
          }
        : {}),
      createdByStaffId: facts.createdByStaffId ?? null,
    },
    select: { id: true, number: true, placedAt: true },
  });

  await tx.orderLine.createMany({
    data: quote.lines.map((l, i) => ({
      brandId: facts.brandId,
      orderId: order.id,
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

  const coupon = quote.promotions.coupon;
  const couponCode = coupon && coupon.status === 'APPLIED' ? coupon.code : null;
  for (const a of quote.promotions.applied) {
    await tx.orderPromotion.create({
      data: {
        brandId: facts.brandId,
        orderId: order.id,
        promotionId: a.promotionId,
        couponCode: a.couponId ? couponCode : null,
        name: a.name,
        kind: a.kind,
        amountMinor: a.discountMinor,
      },
    });
    await tx.promotionUsage.create({
      data: {
        brandId: facts.brandId,
        promotionId: a.promotionId,
        couponId: a.couponId,
        orderId: order.id,
        customerId: facts.customerId,
        amountMinor: a.discountMinor,
      },
    });
  }

  // The order is complete: it leaves DRAFT, and from here its snapshot is frozen by the database.
  await tx.customerOrder.update({ where: { id: order.id }, data: { status: 'PENDING_PAYMENT' } });
  await tx.cart.update({
    where: { id: facts.cartId },
    data: { status: 'CONVERTED', convertedOrderId: order.id },
  });
  return order;
}
