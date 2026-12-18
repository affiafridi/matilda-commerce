import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { idempotencyKeySchema, z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { PaymentProvider } from '../../generated/prisma/client';
import { notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { type CartIdentity, CartService } from '../carts/carts.service';
import { ReservationsService } from '../inventory/reservations.service';
import { DocumentsService } from '../documents/documents.service';
import { LedgerService } from '../finance/ledger.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ProductionService } from '../production/production.service';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { PaymentConfigsService } from './payment-configs.service';
import { PaymentProviders } from './payment-provider';
import { PaymentsService } from './payments.service';

export const startOnlinePaymentBody = z.object({ idempotencyKey: idempotencyKeySchema });
export type StartOnlinePaymentBody = z.infer<typeof startOnlinePaymentBody>;

/** A payment attempt stays open this long at most (and never longer than the order's hold). */
const ATTEMPT_MINUTES = 30;
const MINUTE = 60_000;
const ONLINE: PaymentProvider = 'CCAVENUE';

const blocked = (): ApiException =>
  new ApiException(409, 'ORDER_NOT_PAYABLE', 'This order cannot be paid now');

/** What happened to a callback, for the provider-facing route to answer with. */
export type CallbackOutcome =
  | { outcome: 'PAID' | 'FAILED' | 'PENDING' | 'DUPLICATE' }
  | { outcome: 'NEEDS_REVIEW'; reason: string };

/**
 * Online payment (Phase 5 step 5.11, D5-07, D5-09): the shopper starts an attempt, the provider
 * takes them away to pay, and the order is confirmed only after the server has verified the result
 * with the provider (never from the browser's return). Each callback is recorded once, in the same
 * transaction that confirms the order, so a repeated callback changes nothing. A failed or expired
 * attempt leaves the order waiting, and the shopper can start another.
 */
@Injectable()
export class OnlinePaymentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly carts: CartService,
    private readonly configs: PaymentConfigsService,
    private readonly providers: PaymentProviders,
    private readonly reservations: ReservationsService,
    private readonly payments: PaymentsService,
    private readonly production: ProductionService,
    private readonly notifications: NotificationsService,
    private readonly documents: DocumentsService,
    private readonly ledger: LedgerService,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  /** Starts a payment attempt for the order and returns where to send the shopper. */
  async start(
    tenant: ResolvedTenant,
    identity: CartIdentity,
    orderId: string,
    input: StartOnlinePaymentBody,
    returnUrl: string,
    now = new Date(),
  ) {
    const brandId = tenant.brand.id;
    const cartId = await this.carts.convertedCartId(brandId, identity, orderId);
    if (!cartId) throw notFound('Order');
    const checkoutRef = `cart:${cartId}`;

    // Payment may take a while: ask for more time on the hold, when the brand allows another window.
    await this.reservations.extend(brandId, checkoutRef, now).catch((error: unknown) => {
      // No hold left is reported below, with the order's own state taking precedence.
      const code = (error as { code?: string }).code;
      if (code !== 'EXTENSION_LIMIT' && code !== 'RESERVATION_NOT_FOUND') throw error;
    });

    const attempt = await this.scoped(brandId, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
      const earlier = await tx.paymentAttempt.findUnique({
        where: { brandId_idempotencyKey: { brandId, idempotencyKey: input.idempotencyKey } },
        include: { payment: true },
      });
      if (earlier) {
        if (earlier.payment.orderId !== orderId) {
          throw new ApiException(409, 'IDEMPOTENCY_CONFLICT', 'This key was already used');
        }
        return { replayed: true as const, attempt: earlier };
      }
      const order = await tx.customerOrder.findFirst({
        where: { id: orderId, brandId },
        include: { payment: { include: { attempts: true } } },
      });
      if (!order) throw notFound('Order');
      if (
        order.status !== 'PENDING_PAYMENT' ||
        !['UNPAID', 'PENDING', 'FAILED'].includes(order.paymentStatus) ||
        (order.payment && order.payment.provider !== ONLINE)
      ) {
        throw blocked();
      }
      if (
        order.payment?.attempts.some(
          (a) => ['INITIATED', 'REDIRECTED'].includes(a.status) && a.expiresAt > now,
        )
      ) {
        throw new ApiException(409, 'PAYMENT_IN_PROGRESS', 'A payment is already in progress');
      }
      const holdEnds = await this.holdEnd(tx, checkoutRef, now);
      if (!holdEnds) {
        throw new ApiException(409, 'HOLD_EXPIRED', 'Your reservation has expired');
      }
      // A payment keeps the configuration it began with, even if settings change later.
      const config = order.payment
        ? await tx.paymentConfig.findFirstOrThrow({ where: { id: order.payment.configId } })
        : await this.configs.active(tx, brandId, order.marketId, ONLINE);
      if (!config) {
        throw new ApiException(409, 'PAYMENT_METHOD_DISABLED', 'Card payment is not set up');
      }
      const payment =
        order.payment ??
        (await tx.payment.create({
          data: {
            brandId,
            orderId,
            provider: ONLINE,
            configId: config.id,
            configVersion: config.version,
            currencyCode: order.currencyCode,
            amountMinor: order.totalMinor,
            status: 'UNPAID',
          },
        }));
      if (payment.status !== 'PENDING') {
        await tx.payment.update({ where: { id: payment.id }, data: { status: 'PENDING' } });
      }
      if (order.paymentStatus !== 'PENDING') {
        await tx.customerOrder.update({
          where: { id: orderId },
          data: { paymentStatus: 'PENDING' },
        });
      }
      const created = await tx.paymentAttempt.create({
        data: {
          brandId,
          paymentId: payment.id,
          reference: `PAY-${order.number}-${randomUUID().slice(0, 8).toUpperCase()}`,
          amountMinor: order.totalMinor,
          currencyCode: order.currencyCode,
          idempotencyKey: input.idempotencyKey,
          expiresAt: new Date(
            Math.min(now.getTime() + ATTEMPT_MINUTES * MINUTE, holdEnds.getTime()),
          ),
        },
        include: { payment: true },
      });
      return { replayed: false as const, attempt: created, order, config };
    });

    if (attempt.replayed) {
      const a = attempt.attempt;
      return {
        replayed: true,
        reference: a.reference,
        status: a.status,
        expiresAt: a.expiresAt,
        redirect: null,
      };
    }

    // The provider is asked outside the transaction. If it fails, the attempt is closed so the
    // shopper can try again.
    const { order, config } = attempt;
    try {
      const redirect = await this.providers.get(ONLINE).initiate(
        {
          brandId,
          marketId: order.marketId,
          orderId,
          orderNumber: order.number,
          amountMinor: order.totalMinor,
          currency: order.currencyCode,
          reference: attempt.attempt.reference,
          returnUrl,
        },
        this.configs.open(config),
      );
      await this.scoped(brandId, (tx) =>
        tx.paymentAttempt.update({
          where: { id: attempt.attempt.id },
          data: {
            status: 'REDIRECTED',
            requestSummary: { provider: ONLINE, testMode: config.testMode },
          },
        }),
      );
      return {
        replayed: false,
        reference: attempt.attempt.reference,
        status: 'REDIRECTED' as const,
        expiresAt: attempt.attempt.expiresAt,
        redirect,
      };
    } catch (error) {
      await this.settle(brandId, attempt.attempt.id, 'FAILED');
      throw error;
    }
  }

  /**
   * Handles the provider's return or callback. The result is read from the provider by the server
   * (`verify`), never from the payload as received; the amount and currency must equal what the
   * attempt asked for. Safe to repeat: the same event is applied once.
   */
  async complete(
    brandId: string,
    providerCode: PaymentProvider,
    payload: Record<string, string>,
    now = new Date(),
  ): Promise<CallbackOutcome> {
    const provider = this.providers.get(providerCode);
    const reference = provider.reference(payload);
    if (!reference)
      throw new ApiException(400, 'INVALID_CALLBACK', 'Unrecognised payment callback');
    const attempt = await this.scoped(brandId, (tx) =>
      tx.paymentAttempt.findUnique({
        where: { brandId_reference: { brandId, reference } },
        include: { payment: { include: { config: true, order: true } } },
      }),
    );
    // Do not say whether a reference exists.
    if (!attempt || attempt.payment.provider !== providerCode) {
      throw new ApiException(400, 'INVALID_CALLBACK', 'Unrecognised payment callback');
    }

    const verified = await provider.verify(payload, this.configs.open(attempt.payment.config));
    if (verified.reference !== attempt.reference) {
      throw new ApiException(400, 'INVALID_CALLBACK', 'Unrecognised payment callback');
    }
    const eventKey = `${attempt.reference}:${verified.providerReference ?? ''}:${verified.status}`;
    // The same event seen before (a repeated callback) changes nothing.
    const seen = await this.scoped(brandId, (tx) =>
      tx.paymentEvent.findUnique({
        where: { brandId_provider_eventKey: { brandId, provider: providerCode, eventKey } },
        select: { id: true },
      }),
    );
    if (seen) return { outcome: 'DUPLICATE' };
    const paymentId = attempt.paymentId;
    const orderId = attempt.payment.orderId;
    const summary = { ...verified.summary, amountMinor: verified.amountMinor };

    const review = async (reason: string): Promise<CallbackOutcome> => {
      await this.recordEvent(brandId, providerCode, paymentId, eventKey, 'NEEDS_REVIEW', false, {
        ...summary,
        reason,
      });
      return { outcome: 'NEEDS_REVIEW', reason };
    };

    if (verified.status === 'SUCCEEDED') {
      if (
        verified.amountMinor !== attempt.amountMinor ||
        verified.currency !== attempt.currencyCode
      ) {
        return review('AMOUNT_MISMATCH');
      }
      if (!['INITIATED', 'REDIRECTED'].includes(attempt.status)) {
        // Money arrived for an attempt we had already closed.
        return review('LATE_PAYMENT');
      }
      if (attempt.payment.order.status === 'PENDING_PAYMENT') {
        try {
          await this.payments.confirmHold(brandId, orderId, now);
        } catch (error) {
          const code = (error as { code?: string }).code;
          if (code !== 'RESERVATION_EXPIRED' && code !== 'RESERVATION_NOT_FOUND') throw error;
          // The stock went back on sale before the money arrived; staff must decide.
          await this.markPaidOnly(brandId, attempt.id, verified.providerReference, summary, now);
          return review('PAID_AFTER_HOLD_EXPIRED');
        }
      }
    }

    try {
      const done = await this.scoped(brandId, async (tx) => {
        // The event row comes first: a repeated callback hits its unique key and changes nothing.
        await tx.paymentEvent.create({
          data: {
            brandId,
            paymentId,
            provider: providerCode,
            eventKey,
            kind: verified.status,
            accepted: true,
            summary,
          },
        });
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${orderId}`}))`;
        const fresh = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attempt.id } });
        if (verified.status === 'PENDING') return { outcome: 'PENDING' as const };
        if (!['INITIATED', 'REDIRECTED'].includes(fresh.status)) {
          return { outcome: 'DUPLICATE' as const };
        }
        await tx.paymentAttempt.update({
          where: { id: attempt.id },
          data: {
            status: verified.status,
            providerReference: verified.providerReference,
            verifiedSummary: summary,
            verifiedAt: now,
          },
        });
        if (verified.status === 'FAILED') {
          await tx.payment.update({ where: { id: paymentId }, data: { status: 'FAILED' } });
          await tx.customerOrder.update({
            where: { id: orderId },
            data: { paymentStatus: 'FAILED' },
          });
          await this.notifications.publish(tx, {
            brandId,
            orderId,
            event: 'PAYMENT_FAILED',
            key: `attempt:${attempt.id}`,
          });
          return { outcome: 'FAILED' as const };
        }
        const order = await tx.customerOrder.findUniqueOrThrow({ where: { id: orderId } });
        await tx.payment.update({
          where: { id: paymentId },
          data: { status: 'PAID', paidMinor: attempt.amountMinor },
        });
        await tx.customerOrder.update({
          where: { id: orderId },
          data: {
            paymentStatus: 'PAID',
            paymentProvider: providerCode,
            paymentConfigVersion: attempt.payment.configVersion,
            paymentMethod: String(verified.summary.method ?? providerCode),
            ...(order.status === 'PENDING_PAYMENT'
              ? { status: 'CONFIRMED', confirmedAt: now }
              : {}),
          },
        });
        await this.documents.issueInvoice(tx, brandId, orderId);
        await this.ledger.recordReceipt(tx, brandId, attempt.id);
        await this.documents.issueReceipt(tx, brandId, orderId, attempt.id);
        await this.notifications.publish(tx, {
          brandId,
          orderId,
          event: 'PAYMENT_RECEIVED',
          key: `attempt:${attempt.id}`,
        });
        if (order.status === 'PENDING_PAYMENT') {
          await this.notifications.publish(tx, {
            brandId,
            orderId,
            event: 'ORDER_CONFIRMED',
            key: 'confirmed',
          });
        }
        return { outcome: 'PAID' as const };
      });
      if (done.outcome === 'PAID') await this.production.planAfterConfirmation(brandId, orderId);
      return done;
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') return { outcome: 'DUPLICATE' };
      throw error;
    }
  }

  /** The end time of the order's live hold, or null when nothing is held any more. */
  private async holdEnd(tx: Tx, checkoutRef: string, now: Date): Promise<Date | null> {
    const slot = await tx.slotReservation.findFirst({
      where: { checkoutRef, status: 'ACTIVE', expiresAt: { gt: now } },
      orderBy: { expiresAt: 'asc' },
      select: { expiresAt: true },
    });
    return slot?.expiresAt ?? null;
  }

  /** Records money that arrived when the order could not be confirmed, so it is not lost. */
  private async markPaidOnly(
    brandId: string,
    attemptId: string,
    providerReference: string | null,
    summary: Record<string, unknown>,
    now: Date,
  ): Promise<void> {
    await this.scoped(brandId, async (tx) => {
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        include: { payment: true },
      });
      if (!['INITIATED', 'REDIRECTED'].includes(attempt.status)) return;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${attempt.payment.orderId}`}))`;
      await tx.paymentAttempt.update({
        where: { id: attemptId },
        data: {
          status: 'SUCCEEDED',
          providerReference,
          verifiedSummary: summary as object,
          verifiedAt: now,
        },
      });
      await tx.payment.update({
        where: { id: attempt.paymentId },
        data: { status: 'PAID', paidMinor: attempt.amountMinor },
      });
      await tx.customerOrder.update({
        where: { id: attempt.payment.orderId },
        data: { paymentStatus: 'PAID', paymentProvider: attempt.payment.provider },
      });
      // The money did arrive, so it is in the money record even while staff decide.
      await this.ledger.recordReceipt(tx, brandId, attemptId);
    });
  }

  private async recordEvent(
    brandId: string,
    provider: PaymentProvider,
    paymentId: string,
    eventKey: string,
    kind: string,
    accepted: boolean,
    summary: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.scoped(brandId, (tx) =>
        tx.paymentEvent.create({
          data: {
            brandId,
            paymentId,
            provider,
            eventKey,
            kind,
            accepted,
            summary: summary as object,
          },
        }),
      );
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error;
    }
  }

  /** Closes an attempt that did not complete, so the shopper can start another. */
  async settle(brandId: string, attemptId: string, to: 'FAILED' | 'EXPIRED'): Promise<boolean> {
    return this.scoped(brandId, async (tx) => {
      const attempt = await tx.paymentAttempt.findUniqueOrThrow({
        where: { id: attemptId },
        include: { payment: { include: { order: true } } },
      });
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`order:${attempt.payment.orderId}`}))`;
      const fresh = await tx.paymentAttempt.findUniqueOrThrow({ where: { id: attemptId } });
      if (!['INITIATED', 'REDIRECTED'].includes(fresh.status)) return false;
      await tx.paymentAttempt.update({ where: { id: attemptId }, data: { status: to } });
      if (attempt.payment.status === 'PENDING') {
        await tx.payment.update({ where: { id: attempt.paymentId }, data: { status: 'FAILED' } });
      }
      if (attempt.payment.order.paymentStatus === 'PENDING') {
        await tx.customerOrder.update({
          where: { id: attempt.payment.orderId },
          data: { paymentStatus: 'FAILED' },
        });
      }
      return true;
    });
  }
}
