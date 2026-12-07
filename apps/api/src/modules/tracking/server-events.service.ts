import { createHash } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  type ServerEventTarget,
  SERVER_EVENT_TARGETS,
  SERVER_TARGET_CONSENT,
  formatMinorUnits,
} from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { TrackingConfig } from '../../generated/prisma/client';
import { ServerEventSender } from './event-sender';
import { TrackingConfigService } from './tracking-config.service';

const EVENT = 'purchase';
const BATCH = 100;
const MAX_ATTEMPTS = 5;
/** Providers refuse old events, so a purchase is only reported while it is fresh. */
const WINDOW_MS = 3 * 86_400_000;
const STUCK_MS = 10 * 60_000;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');
/** The kind of a fault only: its text may quote stored values. */
const reason = (err: unknown) => (err instanceof Error ? err.name : 'error');

const PROVIDER: Record<ServerEventTarget, 'GA4' | 'META_PIXEL'> = {
  GA4: 'GA4',
  META_CAPI: 'META_PIXEL',
};

interface Due {
  id: string;
  brandId: string;
  orderId: string;
  target: ServerEventTarget;
  attempts: number;
}

/**
 * Purchase events sent from the server (D7-09), as an outbox: confirmed orders whose visitor agreed
 * are queued, then sent with a few retries. The database checks the consent again when an event is
 * queued and when it is sent, so a withdrawal in between stops it.
 */
@Injectable()
export class ServerEventsService {
  private readonly logger = new Logger(ServerEventsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly configs: TrackingConfigService,
    private readonly sender: ServerEventSender,
  ) {}

  private get platform() {
    return { brandIds: [], platform: true };
  }

  /** Queues the events of recently confirmed orders. Safe to run any number of times. */
  async plan(now = new Date()): Promise<number> {
    const links = await withScope(this.prisma.client, this.platform, (tx) =>
      tx.orderConsent.findMany({
        where: {
          order: {
            confirmedAt: { gte: new Date(now.getTime() - WINDOW_MS) },
            status: { notIn: ['CANCELLED'] },
          },
        },
        select: {
          brandId: true,
          orderId: true,
          order: { select: { marketId: true } },
          consentRecord: { select: { analytics: true, marketing: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 2000,
      }),
    );
    let queued = 0;
    const queue = (link: (typeof links)[number]) =>
      withScope(this.prisma.client, { brandIds: [link.brandId] }, async (tx) => {
        const config = await this.configs.active(tx, link.brandId, link.order.marketId);
        if (!config) return 0;
        const targets = SERVER_EVENT_TARGETS.filter(
          (t) =>
            (SERVER_TARGET_CONSENT[t] === 'ANALYTICS'
              ? link.consentRecord.analytics
              : link.consentRecord.marketing) && this.keys(config, t),
        );
        if (targets.length === 0) return 0;
        const made = await tx.serverEvent.createMany({
          data: targets.map((target) => ({
            id: uuidv7(),
            brandId: link.brandId,
            orderId: link.orderId,
            target,
            event: EVENT,
          })),
          skipDuplicates: true,
        });
        return made.count;
      });
    for (const link of links) {
      try {
        queued += await queue(link);
      } catch (err) {
        this.logger.warn(`Order ${link.orderId} could not be queued: ${reason(err)}`);
      }
    }
    return queued;
  }

  async dispatch(now = new Date()): Promise<{ sent: number; failed: number; skipped: number }> {
    await this.releaseStuck(now);
    const due = await withScope(this.prisma.client, this.platform, (tx) =>
      tx.serverEvent.findMany({
        where: { status: { in: ['PENDING', 'FAILED'] }, nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        take: BATCH,
        select: { id: true, brandId: true, orderId: true, target: true, attempts: true },
      }),
    );
    const totals = { sent: 0, failed: 0, skipped: 0 };
    for (const event of due) totals[await this.one(event, now)] += 1;
    return totals;
  }

  private async one(event: Due, now: Date): Promise<'sent' | 'failed' | 'skipped'> {
    const scope = { brandIds: [event.brandId] };
    let claimed: boolean;
    try {
      claimed = await withScope(this.prisma.client, scope, async (tx) => {
        const taken = await tx.serverEvent.updateMany({
          where: { id: event.id, status: { in: ['PENDING', 'FAILED'] } },
          data: { status: 'SENDING', nextAttemptAt: now },
        });
        return taken.count === 1;
      });
    } catch (err) {
      // The database refuses when consent has been withdrawn since; anything else is a fault.
      if (!String(err).includes('consent')) throw err;
      return this.skip(event, 'Consent was withdrawn');
    }
    if (!claimed) return 'skipped';

    const prepare = () =>
      withScope(this.prisma.client, scope, async (tx) => {
        const link = await tx.orderConsent.findUniqueOrThrow({
          where: { orderId: event.orderId },
          include: { order: true, consentRecord: { select: { visitorId: true } } },
        });
        const config = await this.configs.active(tx, event.brandId, link.order.marketId);
        const keys = config && this.keys(config, event.target);
        if (!keys || link.order.status === 'CANCELLED') return null;
        const currency = await tx.currency.findUniqueOrThrow({
          where: { code: link.order.currencyCode },
        });
        const phone = link.order.contactPhone.replace(/\D/g, '');
        return {
          keys,
          purchase: {
            eventId: event.orderId,
            orderNumber: link.order.number,
            value: formatMinorUnits(link.order.totalMinor, currency.minorUnitDigits),
            currency: currency.code,
            occurredAt: link.order.confirmedAt ?? link.order.createdAt,
            visitorId: link.consentRecord.visitorId,
            emailHash: sha256(link.order.contactEmail.trim().toLowerCase()),
            phoneHash: phone ? sha256(phone) : null,
          },
        };
      });

    let error = 'Nothing to send it with';
    // Undefined means it could not be prepared this time; null means there is nothing to send with.
    let prepared: Awaited<ReturnType<typeof prepare>> | undefined;
    try {
      prepared = await prepare();
    } catch (err) {
      error = 'The event could not be prepared';
      this.logger.warn(`Purchase event ${event.id} (${event.target}): ${reason(err)}`);
    }
    if (prepared) {
      try {
        await this.sender.send(event.target, prepared.purchase, prepared.keys);
        await withScope(this.prisma.client, scope, (tx) =>
          tx.serverEvent.update({
            where: { id: event.id },
            data: {
              status: 'SENT',
              sentAt: new Date(),
              attempts: { increment: 1 },
              lastError: null,
            },
          }),
        );
        return 'sent';
      } catch (err) {
        error = (err instanceof Error ? err.message : 'Sending failed').slice(0, 300);
        this.logger.warn(`Purchase event ${event.id} (${event.target}) failed: ${error}`);
      }
    }
    const attempts = event.attempts + 1;
    const retryAt = new Date(now.getTime() + 2 ** attempts * 60_000);
    await withScope(this.prisma.client, scope, async (tx) => {
      await tx.serverEvent.update({
        where: { id: event.id },
        data: { status: 'FAILED', attempts, lastError: error, nextAttemptAt: retryAt },
      });
      if (attempts >= MAX_ATTEMPTS || prepared === null) {
        await tx.serverEvent.update({ where: { id: event.id }, data: { status: 'DEAD' } });
      }
    });
    return 'failed';
  }

  private async skip(event: Due, reason: string): Promise<'skipped'> {
    await withScope(this.prisma.client, { brandIds: [event.brandId] }, (tx) =>
      tx.serverEvent.update({
        where: { id: event.id },
        data: { status: 'SKIPPED', lastError: reason },
      }),
    );
    return 'skipped';
  }

  /** A run that stopped half way leaves events marked as being sent; they are tried again. */
  private async releaseStuck(now: Date): Promise<void> {
    await withScope(this.prisma.client, this.platform, (tx) =>
      tx.serverEvent.updateMany({
        where: { status: 'SENDING', nextAttemptAt: { lt: new Date(now.getTime() - STUCK_MS) } },
        data: { status: 'FAILED', lastError: 'Interrupted' },
      }),
    );
  }

  private keys(config: TrackingConfig, target: ServerEventTarget) {
    const publicId = this.configs.ids(config)[PROVIDER[target]];
    const secrets = this.configs.open(config);
    const secret = target === 'GA4' ? secrets.gaApiSecret : secrets.metaAccessToken;
    return publicId && secret ? { publicId, secret } : null;
  }
}
