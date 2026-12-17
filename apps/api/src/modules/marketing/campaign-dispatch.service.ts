import { Injectable, Logger } from '@nestjs/common';
import { MAX_CAMPAIGN_RECIPIENTS, campaignAudienceSchema } from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import { MailPort } from '../../common/mail/mail.port';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { Campaign } from '../../generated/prisma/client';
import type { Tx } from '../admin/brand-access';
import { brandPlaces } from '../seo/seo-places';
import { emailHash, recipients } from './marketing-common';
import { EmailComposer } from '../notifications/email-composer.service';
import { UnsubscribeService } from './unsubscribe.service';

/** Messages sent in one run, so a large campaign never holds the others up. */
const BATCH = 100;
const RECIPIENT_KEPT_MS = 30 * 86_400_000;
/** Carts left longer ago than this are not chased, so switching a reminder on is not a blast. */
const CART_LOOKBACK_MS = 7 * 86_400_000;
const HOUR_MS = 3_600_000;

/** Customers who read this language; one without a preference reads English. */
const speaks = (language: string) =>
  language === 'en'
    ? { OR: [{ preferredLanguage: 'en' }, { preferredLanguage: null }] }
    : { preferredLanguage: language };

/**
 * Sends what is due. Consent, the unsubscribe list and (for reminders) later orders are looked at
 * again at the moment of sending, and each message is locked while it goes out, so two workers
 * never send the same one.
 */
@Injectable()
export class CampaignDispatchService {
  private readonly logger = new Logger(CampaignDispatchService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailPort,
    private readonly unsubscribe: UnsubscribeService,
    private readonly composer: EmailComposer,
  ) {}

  async run(now = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
    await this.startBroadcasts(now);
    await this.queueReminders(now);
    const totals = await this.deliver(now);
    await this.finish(now);
    return totals;
  }

  /** Forgets recipient addresses a month after the message is finished. */
  async forgetRecipients(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - RECIPIENT_KEPT_MS);
    return withScope(this.prisma.client, this.platform, async (tx) => {
      const old = { createdAt: { lt: before }, recipient: { not: null } };
      await tx.campaignSend.updateMany({
        where: { ...old, status: 'FAILED' },
        data: { status: 'SKIPPED', skipReason: 'Delivery failed' },
      });
      const cleared = await tx.campaignSend.updateMany({
        where: { ...old, status: { in: ['SENT', 'SKIPPED'] } },
        data: { recipient: null },
      });
      return cleared.count;
    });
  }

  private get platform() {
    return { brandIds: [], platform: true };
  }

  private async startBroadcasts(now: Date): Promise<void> {
    const due = await withScope(this.prisma.client, this.platform, (tx) =>
      tx.campaign.findMany({
        where: { kind: 'BROADCAST', status: 'SCHEDULED', scheduledAt: { lte: now } },
        select: { id: true, brandId: true },
      }),
    );
    for (const { id, brandId } of due) {
      await this.apart(`Campaign ${id} could not be started`, () =>
        withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
          const taken = await tx.campaign.updateMany({
            where: { id, status: 'SCHEDULED' },
            data: { status: 'SENDING', startedAt: now },
          });
          if (taken.count !== 1) return;
          const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
          const audience = campaignAudienceSchema.parse(campaign.audience);
          const found = await recipients(tx, campaign, audience, now);
          await tx.campaignSend.createMany({
            data: found.slice(0, MAX_CAMPAIGN_RECIPIENTS).map((c) => ({
              id: uuidv7(),
              brandId,
              campaignId: id,
              customerId: c.id,
              recipient: c.email,
            })),
            skipDuplicates: true,
          });
        }),
      );
    }
  }

  private async queueReminders(now: Date): Promise<void> {
    const active = await withScope(this.prisma.client, this.platform, (tx) =>
      tx.campaign.findMany({
        where: { kind: 'ABANDONED_CART', status: 'SCHEDULED', scheduledAt: { lte: now } },
      }),
    );
    for (const campaign of active) {
      await this.apart(`Reminders of campaign ${campaign.id} could not be queued`, () =>
        withScope(this.prisma.client, { brandIds: [campaign.brandId] }, (tx) =>
          this.queueFor(tx, campaign, now),
        ),
      );
    }
  }

  /** Runs one piece of work by itself: if it fails it is tried next time, and the rest go on. */
  private async apart<T>(failure: string, work: () => Promise<T>): Promise<T | null> {
    try {
      return await work();
    } catch (err) {
      this.logger.error(`${failure}: ${err instanceof Error ? err.name : 'error'}`);
      return null;
    }
  }

  private async queueFor(tx: Tx, campaign: Campaign, now: Date): Promise<void> {
    const due = new Date(now.getTime() - campaign.delayHours! * HOUR_MS);
    const audience = campaignAudienceSchema.parse(campaign.audience);
    const eligible = new Map(
      (await recipients(tx, campaign, audience, now)).map((c) => [c.id, c.email]),
    );
    if (eligible.size === 0) return;
    // Everything that could rule a cart out is looked at before the batch is cut, so carts that
    // will never be written to cannot keep the others waiting.
    const carts = await tx.cart.findMany({
      where: {
        brandId: campaign.brandId,
        ...(campaign.marketId && { marketId: campaign.marketId }),
        status: 'ABANDONED',
        abandonedAt: { lte: due, gte: new Date(due.getTime() - CART_LOOKBACK_MS) },
        customerId: { in: [...eligible.keys()] },
        customer: speaks(campaign.language),
        lines: { some: {} },
        campaignSends: { none: {} },
      },
      select: { id: true, customerId: true, lastActivityAt: true },
      orderBy: { abandonedAt: 'asc' },
    });
    if (carts.length === 0) return;
    const orders = await tx.customerOrder.groupBy({
      by: ['customerId'],
      where: {
        customerId: { in: carts.map((c) => c.customerId!) },
        status: { notIn: ['DRAFT', 'CANCELLED'] },
      },
      _max: { createdAt: true },
    });
    const lastOrder = new Map(orders.map((o) => [o.customerId, o._max.createdAt!]));
    const waiting = carts
      .filter((c) => !((lastOrder.get(c.customerId) ?? 0) >= c.lastActivityAt))
      .slice(0, BATCH);
    await tx.campaignSend.createMany({
      data: waiting.map((cart) => ({
        id: uuidv7(),
        brandId: campaign.brandId,
        campaignId: campaign.id,
        customerId: cart.customerId!,
        cartId: cart.id,
        recipient: eligible.get(cart.customerId!)!,
      })),
      skipDuplicates: true,
    });
  }

  private async orderedSince(tx: Tx, customerId: string, since: Date): Promise<boolean> {
    return !!(await tx.customerOrder.findFirst({
      where: { customerId, createdAt: { gte: since }, status: { notIn: ['DRAFT', 'CANCELLED'] } },
      select: { id: true },
    }));
  }

  private async deliver(now: Date) {
    const pending = await withScope(this.prisma.client, this.platform, (tx) =>
      tx.campaignSend.findMany({
        where: { status: 'PENDING', campaign: { status: { in: ['SENDING', 'SCHEDULED'] } } },
        orderBy: { createdAt: 'asc' },
        take: BATCH,
        select: { id: true, brandId: true },
      }),
    );
    const totals = { sent: 0, skipped: 0, failed: 0 };
    for (const { id, brandId } of pending) {
      const outcome = await this.apart(`Campaign message ${id} could not be handled`, () =>
        withScope(this.prisma.client, { brandIds: [brandId] }, (tx) => this.one(tx, id, now)),
      );
      if (outcome) totals[outcome] += 1;
    }
    return totals;
  }

  private async one(tx: Tx, id: string, now: Date) {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM campaign_send WHERE id = ${id}::uuid AND status = 'PENDING'
      FOR UPDATE SKIP LOCKED`;
    if (locked.length === 0) return null;
    const send = await tx.campaignSend.findUniqueOrThrow({
      where: { id },
      include: { campaign: true, customer: true, cart: true },
    });
    const { campaign, customer, cart } = send;
    const skip = async (skipReason: string) => {
      await tx.campaignSend.update({ where: { id }, data: { status: 'SKIPPED', skipReason } });
      return 'skipped' as const;
    };
    if (!customer.marketingConsent || customer.status !== 'ACTIVE') {
      return skip('No marketing consent');
    }
    const suppressed = await tx.marketingSuppression.findFirst({
      where: { brandId: send.brandId, emailHash: emailHash(customer.email) },
    });
    if (suppressed) return skip('Unsubscribed');
    if (
      cart &&
      (cart.status !== 'ABANDONED' ||
        (await this.orderedSince(tx, customer.id, cart.lastActivityAt)))
    ) {
      return skip('The cart was taken up again');
    }
    const origin = (await brandPlaces(tx, send.brandId)).originOf(campaign.marketId);
    // A message nobody can unsubscribe from is never sent.
    if (!origin) return skip('The brand has no web address for the unsubscribe link');
    const token = this.unsubscribe.token(send.brandId, customer.id, campaign.id);
    try {
      const arabic = customer.preferredLanguage === 'ar';
      const mail = await this.composer.build({
        brandId: send.brandId,
        language: arabic ? 'ar' : 'en',
        text: { subject: campaign.subject, body: campaign.body },
        values: {},
        unsubscribeUrl: `${origin}/unsubscribe?token=${encodeURIComponent(token)}`,
        unsubscribeLabel: arabic ? 'إلغاء الاشتراك' : 'Unsubscribe',
      });
      await this.mail.send({
        to: customer.email,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        brandId: send.brandId,
        template: 'marketing.campaign',
      });
    } catch (err) {
      this.logger.warn(
        `Campaign message ${id} failed: ${err instanceof Error ? err.name : 'error'}`,
      );
      await tx.campaignSend.update({
        where: { id },
        data: { status: 'FAILED', error: 'The mail provider refused the message' },
      });
      return 'failed' as const;
    }
    await tx.campaignSend.update({ where: { id }, data: { status: 'SENT', sentAt: now } });
    return 'sent' as const;
  }

  private async finish(now: Date): Promise<void> {
    await withScope(this.prisma.client, this.platform, (tx) =>
      tx.campaign.updateMany({
        where: { status: 'SENDING', sends: { none: { status: 'PENDING' } } },
        data: { status: 'SENT', finishedAt: now },
      }),
    );
  }
}
