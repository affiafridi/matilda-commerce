import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { Tx } from '../admin/brand-access';
import { CartService } from '../carts/carts.service';
import { ReservationsService } from '../inventory/reservations.service';
import { OnlinePaymentsService } from './online-payments.service';

const MINUTE = 60_000;
const platform = { brandIds: [], platform: true } as const;

/** An order is only cancelled for lack of payment this long after it was placed. */
export const UNPAID_GRACE_MINUTES = 5;
/** A cart with items is marked abandoned after this long without activity (D5-13). */
export const ABANDONED_AFTER_HOURS = 24;

/**
 * Clean-up that keeps stock and counters honest (Phase 5 step 5.11, D5-13, D5-15). Each pass is
 * safe to repeat and to run from several API instances: every change is made once, under a lock
 * on the order, after looking again.
 */
@Injectable()
export class PaymentSweepsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly online: OnlinePaymentsService,
    private readonly reservations: ReservationsService,
    private readonly carts: CartService,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  /** Payment attempts whose time ran out: closed, so the shopper can start another. */
  async expireAttempts(now = new Date(), batch = 200): Promise<number> {
    const due = await withScope(this.prisma.client, platform, (tx) =>
      tx.paymentAttempt.findMany({
        where: { status: { in: ['INITIATED', 'REDIRECTED'] }, expiresAt: { lte: now } },
        select: { id: true, brandId: true },
        take: batch,
      }),
    );
    let closed = 0;
    for (const a of due) {
      if (await this.online.settle(a.brandId, a.id, 'EXPIRED')) closed += 1;
    }
    return closed;
  }

  /**
   * Cancels orders that were never paid once their hold has lapsed: the stock and slot go back on
   * sale and the coupon and promotion uses they claimed are given back. Orders with money received
   * or a payment in progress are left alone.
   */
  async cancelUnpaid(now = new Date(), batch = 200): Promise<number> {
    const cutoff = new Date(now.getTime() - UNPAID_GRACE_MINUTES * MINUTE);
    const due = await withScope(this.prisma.client, platform, (tx) =>
      tx.customerOrder.findMany({
        where: {
          status: 'PENDING_PAYMENT',
          paymentStatus: { in: ['UNPAID', 'FAILED'] },
          placedAt: { lte: cutoff },
        },
        select: { id: true, brandId: true },
        take: batch,
      }),
    );
    let cancelled = 0;
    for (const { id, brandId } of due) {
      const ref = await this.scoped(brandId, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${id}`}))`;
        const order = await tx.customerOrder.findUnique({ where: { id } });
        if (!order || order.status !== 'PENDING_PAYMENT') return null;
        if (!['UNPAID', 'FAILED'].includes(order.paymentStatus)) return null;
        const cart = await tx.cart.findFirst({
          where: { brandId, convertedOrderId: id },
          select: { id: true },
        });
        const checkoutRef = cart ? `cart:${cart.id}` : null;
        // A hold that is still running means the shopper may yet pay.
        if (checkoutRef) {
          const live =
            (await tx.slotReservation.count({
              where: { checkoutRef, status: 'ACTIVE', expiresAt: { gt: now } },
            })) +
            (await tx.stockReservation.count({
              where: { checkoutRef, status: 'ACTIVE', expiresAt: { gt: now } },
            }));
          if (live > 0) return null;
        }
        await tx.$executeRaw`SELECT set_config('app.status_reason', 'Payment not received in time', true)`;
        await tx.customerOrder.update({
          where: { id },
          data: { status: 'CANCELLED', cancelledAt: now },
        });
        await this.giveBackUsage(tx, id);
        return checkoutRef ?? '';
      });
      if (ref === null) continue;
      cancelled += 1;
      // Frees stock the expiry job has not reached yet (repeating is harmless).
      if (ref) await this.reservations.release(brandId, ref, now);
    }
    return cancelled;
  }

  /** The cancelled order no longer uses its promotions and coupon. */
  private async giveBackUsage(tx: Tx, orderId: string): Promise<void> {
    const usages = await tx.promotionUsage.findMany({ where: { orderId } });
    for (const u of usages) {
      await tx.$executeRaw`UPDATE "promotion" SET "used_count" = GREATEST("used_count" - 1, 0) WHERE "id" = ${u.promotionId}::uuid`;
      if (u.couponId) {
        await tx.$executeRaw`UPDATE "coupon" SET "used_count" = GREATEST("used_count" - 1, 0) WHERE "id" = ${u.couponId}::uuid`;
      }
    }
    await tx.promotionUsage.deleteMany({ where: { orderId } });
  }

  /** All the passes together, for the background job. */
  async sweep(now = new Date()) {
    return {
      attempts: await this.expireAttempts(now),
      orders: await this.cancelUnpaid(now),
      carts: await this.carts.markAbandoned(
        new Date(now.getTime() - ABANDONED_AFTER_HOURS * 60 * MINUTE),
        now,
      ),
    };
  }
}
