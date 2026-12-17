import { Injectable, Logger } from '@nestjs/common';
import {
  type NotificationChannel,
  type NotificationEvent,
  type NotificationPreviewInput,
  type NotificationTemplateInput,
  notificationJobMachine,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import { ChannelAdapter, EmailChannelAdapter, InAppChannelAdapter } from './channel-adapters';
import { EmailComposer } from './email-composer.service';
import {
  DEFAULT_TEMPLATES,
  DEFAULT_TEMPLATES_AR,
  PREVIEW_VALUES,
  defaultText,
  type TemplateValues,
  formatMoney,
  render,
  unknownVariables,
} from './notification-content';

@Injectable()
export class NotificationsAccess extends BrandScopedAccess {}

/** Which staff alert an order event triggers, if any. */
const STAFF_ALERT_FOR: Partial<Record<NotificationEvent, NotificationEvent>> = {
  ORDER_CONFIRMED: 'STAFF_NEW_ORDER',
  ORDER_CANCELLED: 'STAFF_ORDER_CANCELLED',
  PAYMENT_FAILED: 'STAFF_PAYMENT_FAILED',
  REFUND_REQUESTED: 'STAFF_REFUND_REQUESTED',
};

/** A message is tried this many times, then given up on (DEAD) for staff to look at. */
export const MAX_ATTEMPTS = 5;
const BACKOFF_SECONDS = [60, 300, 1800, 7200];
const platform = { brandIds: [], platform: true } as const;

export interface PublishInput {
  brandId: string;
  orderId: string;
  event: NotificationEvent;
  /** Identifies this occurrence (a refund id, an assignment id), so repeating the call sends nothing twice. */
  key: string;
  values?: TemplateValues;
}

export interface LogQuery {
  orderId?: string;
  event?: NotificationEvent;
  status?: NotificationJobStatusName;
  channel?: NotificationChannel;
}
type NotificationJobStatusName = 'PENDING' | 'SENDING' | 'SENT' | 'FAILED' | 'DEAD';

/** `a***@example.com`: enough for support to recognise the address, not enough to copy it. */
export const maskRecipient = (recipient: string | null): string | null => {
  if (!recipient) return null;
  const at = recipient.indexOf('@');
  return at > 0 ? `${recipient[0]}***${recipient.slice(at)}` : `***${recipient.slice(-3)}`;
};

/**
 * Notifications (Phase 6 step 6.10, D6-12). Domain code calls `publish` inside its own transaction, so
 * a message exists exactly when the change it announces was committed (the outbox). `dispatch` sends
 * what is due through the channel adapters, with retries, backoff and a dead state, and every
 * attempt is visible in the log. Customers' channel preferences are honoured; all events here are
 * transactional, and marketing is Phase 7.
 */
@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly adapters: Map<NotificationChannel, ChannelAdapter>;

  constructor(
    private readonly access: NotificationsAccess,
    private readonly prisma: PrismaService,
    private readonly composer: EmailComposer,
    email: EmailChannelAdapter,
    inApp: InAppChannelAdapter,
  ) {
    this.adapters = new Map<NotificationChannel, ChannelAdapter>(
      [email, inApp].map((a) => [a.channel, a]),
    );
  }

  // ------------------------------------------------------------------ outbox

  /** Writes the messages for an order event into the caller's transaction. Returns how many were queued. */
  async publish(tx: Tx, input: PublishInput): Promise<number> {
    const order = await tx.customerOrder.findFirst({
      where: { id: input.orderId, brandId: input.brandId },
      select: {
        id: true,
        marketId: true,
        number: true,
        customerId: true,
        contactName: true,
        contactEmail: true,
        totalMinor: true,
        currencyCode: true,
        deliveryDate: true,
        customer: { select: { preferredLanguage: true } },
      },
    });
    if (!order) return 0;
    const language = order.customer?.preferredLanguage ?? 'en';
    const values: TemplateValues = {
      customerName: order.contactName,
      orderNumber: order.number,
      total: formatMoney(order.totalMinor, order.currencyCode),
      deliveryDate: order.deliveryDate?.toISOString().slice(0, 10) ?? '',
      ...input.values,
    };
    const variables: Record<string, string> = {};
    for (const [name, value] of Object.entries(values))
      if (value !== undefined) variables[name] = value;

    const wanted: { channel: NotificationChannel; recipient: string | null }[] = [];
    if (order.contactEmail) wanted.push({ channel: 'EMAIL', recipient: order.contactEmail });
    if (order.customerId) wanted.push({ channel: 'IN_APP', recipient: null });
    const off = new Set(
      order.customerId
        ? (
            await tx.customerNotificationPreference.findMany({
              where: { customerId: order.customerId, enabled: false },
              select: { channel: true },
            })
          ).map((p) => p.channel)
        : [],
    );

    let queued = 0;
    for (const { channel, recipient } of wanted) {
      if (off.has(channel) || !this.adapters.has(channel)) continue;
      const template = await this.template(
        tx,
        input.brandId,
        order.marketId,
        input.event,
        channel,
        language,
      );
      const made = await tx.notificationJob.createMany({
        data: [
          {
            brandId: input.brandId,
            event: input.event,
            channel,
            orderId: order.id,
            customerId: order.customerId,
            recipient,
            templateId: template?.id ?? null,
            templateVersion: template?.version ?? null,
            language: template?.language ?? 'en',
            variables,
            idempotencyKey: `${input.event}:${order.id}:${input.key}:${channel}`,
          },
        ],
        skipDuplicates: true,
      });
      queued += made.count;
    }
    return queued + (await this.queueStaffAlerts(tx, input, order, variables));
  }

  /** The addresses chosen in Admin to hear about this kind of event get their own copy. */
  private async queueStaffAlerts(
    tx: Tx,
    input: PublishInput,
    order: { id: string },
    variables: Record<string, string>,
  ): Promise<number> {
    const alert = STAFF_ALERT_FOR[input.event];
    if (!alert) return 0;
    const recipients = await tx.staffAlertRecipient.findMany({
      where: { brandId: input.brandId, event: alert },
      select: { email: true },
    });
    if (recipients.length === 0) return 0;
    const made = await tx.notificationJob.createMany({
      data: recipients.map(({ email }) => ({
        brandId: input.brandId,
        event: alert,
        channel: 'EMAIL' as const,
        orderId: order.id,
        recipient: email,
        language: 'en',
        variables,
        idempotencyKey: `${alert}:${order.id}:${input.key}:${email.toLowerCase()}`,
      })),
      skipDuplicates: true,
    });
    return made.count;
  }

  /** The template to use: the customer's language before the market, the market before the brand. */
  private async template(
    tx: Tx,
    brandId: string,
    marketId: string,
    event: string,
    channel: NotificationChannel,
    language: string,
  ) {
    const found = await tx.notificationTemplate.findMany({
      where: {
        brandId,
        event,
        channel,
        status: 'ACTIVE',
        language: { in: [language, 'en'] },
        OR: [{ marketId }, { marketId: null }],
      },
      select: { id: true, version: true, language: true, marketId: true },
    });
    const score = (t: (typeof found)[number]) =>
      (t.language === language ? 2 : 0) + (t.marketId === marketId ? 1 : 0);
    return found.sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  // ------------------------------------------------------------------ dispatch

  /** Sends what is due. Called by the sweep; safe to run twice at once because each job is claimed. */
  async dispatch(now = new Date(), limit = 50): Promise<{ sent: number; failed: number }> {
    const due = await withScope(this.prisma.client, platform, (tx) =>
      tx.notificationJob.findMany({
        where: { status: { in: ['PENDING', 'FAILED'] }, nextAttemptAt: { lte: now } },
        orderBy: { nextAttemptAt: 'asc' },
        take: limit,
        select: { id: true },
      }),
    );
    const result = { sent: 0, failed: 0 };
    for (const { id } of due) {
      const outcome = await this.deliver(id, now);
      if (outcome === 'SENT') result.sent += 1;
      if (outcome === 'FAILED') result.failed += 1;
    }
    return result;
  }

  private async deliver(jobId: string, now: Date): Promise<'SENT' | 'FAILED' | 'SKIPPED'> {
    const claimed = await withScope(this.prisma.client, platform, async (tx) => {
      const taken = await tx.notificationJob.updateMany({
        where: { id: jobId, status: { in: ['PENDING', 'FAILED'] }, nextAttemptAt: { lte: now } },
        data: { status: 'SENDING', attempts: { increment: 1 } },
      });
      if (taken.count !== 1) return null;
      return tx.notificationJob.findFirstOrThrow({
        where: { id: jobId },
        include: { template: { select: { subject: true, body: true } } },
      });
    });
    if (!claimed) return 'SKIPPED';

    let error: string | null = null;
    let reference: string | null = null;
    try {
      const adapter = this.adapters.get(claimed.channel);
      if (!adapter) throw new Error(`No adapter for ${claimed.channel}`);
      const event = this.eventOf(claimed.event);
      const language = claimed.language ?? 'en';
      const text = claimed.template ?? defaultText(event, language);
      const values = this.valuesOf(claimed.variables);
      if (claimed.channel === 'EMAIL') {
        const mail = await this.composer.build({
          brandId: claimed.brandId,
          language,
          text: { subject: text.subject ?? '', body: text.body },
          values,
        });
        reference = await adapter.send({
          event: claimed.event,
          recipient: claimed.recipient,
          subject: mail.subject,
          body: mail.text,
          html: mail.html,
          brandId: claimed.brandId,
        });
      } else {
        reference = await adapter.send({
          event: claimed.event,
          recipient: claimed.recipient,
          subject: render(text.subject ?? '', values),
          body: render(text.body, values),
        });
      }
    } catch (e) {
      error = (e instanceof Error ? e.message : 'Delivery failed').slice(0, 300);
    }

    await withScope(this.prisma.client, platform, async (tx) => {
      if (error === null) {
        await tx.notificationJob.update({
          where: { id: jobId },
          data: {
            status: 'SENT',
            sentAt: new Date(),
            providerReference: reference,
            lastError: null,
          },
        });
        return;
      }
      const retryIn =
        BACKOFF_SECONDS[Math.min(claimed.attempts, BACKOFF_SECONDS.length) - 1] ?? 7200;
      await tx.notificationJob.update({
        where: { id: jobId },
        data: {
          status: 'FAILED',
          lastError: error,
          nextAttemptAt: new Date(now.getTime() + retryIn * 1000),
        },
      });
      if (claimed.attempts >= MAX_ATTEMPTS && notificationJobMachine.can('FAILED', 'DEAD')) {
        await tx.notificationJob.update({ where: { id: jobId }, data: { status: 'DEAD' } });
      }
    });
    if (error !== null) this.logger.warn(`Notification ${jobId} failed: ${error}`);
    return error === null ? 'SENT' : 'FAILED';
  }

  /** Old finished messages lose their address and values; the log line itself stays. */
  async clearFinished(now = new Date(), olderThanDays = 30): Promise<number> {
    const before = new Date(now.getTime() - olderThanDays * 86_400_000);
    return withScope(this.prisma.client, platform, async (tx) => {
      const done = await tx.notificationJob.updateMany({
        where: {
          status: { in: ['SENT', 'DEAD'] },
          channel: { not: 'IN_APP' },
          createdAt: { lt: before },
          recipient: { not: null },
        },
        data: { recipient: null, variables: {} },
      });
      return done.count;
    });
  }

  private eventOf(event: string): NotificationEvent {
    if (event in DEFAULT_TEMPLATES) return event as NotificationEvent;
    throw new Error(`Unknown event ${event}`);
  }

  private valuesOf(json: Prisma.JsonValue): TemplateValues {
    const values: Record<string, string> = {};
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      for (const [name, value] of Object.entries(json))
        if (typeof value === 'string') values[name] = value;
    }
    return values;
  }

  // ------------------------------------------------------------------ the customer's own inbox

  /** The customer's in-app messages, newest first, worded from the template each was queued with. */
  async inbox(brandId: string, customerId: string, limit = 30) {
    return withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const rows = await tx.notificationJob.findMany({
        where: { brandId, customerId, channel: 'IN_APP', status: 'SENT' },
        orderBy: { createdAt: 'desc' },
        take: limit,
        include: { template: { select: { subject: true, body: true } } },
      });
      return {
        items: rows.map((j) => {
          const text = j.template ?? defaultText(this.eventOf(j.event), j.language ?? 'en');
          const values = this.valuesOf(j.variables);
          return {
            id: j.id,
            event: j.event,
            orderId: j.orderId,
            subject: render(text.subject ?? '', values),
            body: render(text.body, values),
            createdAt: j.createdAt.toISOString(),
            readAt: j.readAt?.toISOString() ?? null,
          };
        }),
        unread: rows.filter((j) => j.readAt === null).length,
      };
    });
  }

  async markRead(brandId: string, customerId: string, messageId: string): Promise<void> {
    await withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const own = await tx.notificationJob.findFirst({
        where: { id: messageId, brandId, customerId, channel: 'IN_APP' },
        select: { id: true },
      });
      if (!own) throw notFound('Message');
      await tx.notificationJob.updateMany({
        where: { id: messageId, readAt: null },
        data: { readAt: new Date() },
      });
    });
  }

  /** Each channel the customer can switch; everything is on until they say otherwise. */
  async preferences(brandId: string, customerId: string) {
    return withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const saved = await tx.customerNotificationPreference.findMany({
        where: { brandId, customerId },
        select: { channel: true, enabled: true },
      });
      return {
        channels: [...this.adapters.keys()].map((channel) => ({
          channel,
          enabled: saved.find((p) => p.channel === channel)?.enabled ?? true,
        })),
      };
    });
  }

  async setPreference(
    brandId: string,
    customerId: string,
    channel: NotificationChannel,
    enabled: boolean,
  ) {
    await withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      await tx.customerNotificationPreference.upsert({
        where: { customerId_channel: { customerId, channel } },
        create: { brandId, customerId, channel, enabled },
        update: { enabled },
      });
    });
    return this.preferences(brandId, customerId);
  }

  // ------------------------------------------------------------------ staff reads and templates

  /** The delivery log: what was sent, to whom (masked), when, and why it failed. */
  log(actor: AdminActor, brandId: string, query: LogQuery) {
    return this.access.run(actor, brandId, 'notifications.view', async (tx) => {
      const rows = await tx.notificationJob.findMany({
        where: {
          brandId,
          ...(query.orderId ? { orderId: query.orderId } : {}),
          ...(query.event ? { event: query.event } : {}),
          ...(query.status ? { status: query.status } : {}),
          ...(query.channel ? { channel: query.channel } : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 200,
        select: {
          id: true,
          event: true,
          channel: true,
          status: true,
          attempts: true,
          lastError: true,
          orderId: true,
          recipient: true,
          templateId: true,
          templateVersion: true,
          language: true,
          providerReference: true,
          nextAttemptAt: true,
          createdAt: true,
          sentAt: true,
        },
      });
      return {
        items: rows.map((r) => ({
          ...r,
          recipient: maskRecipient(r.recipient),
          nextAttemptAt: r.nextAttemptAt.toISOString(),
          createdAt: r.createdAt.toISOString(),
          sentAt: r.sentAt?.toISOString() ?? null,
        })),
      };
    });
  }

  listTemplates(actor: AdminActor, brandId: string, event?: NotificationEvent) {
    return this.access.run(actor, brandId, 'notifications.view', async (tx) => {
      const rows = await tx.notificationTemplate.findMany({
        where: { brandId, ...(event ? { event } : {}) },
        orderBy: [{ event: 'asc' }, { channel: 'asc' }, { language: 'asc' }, { version: 'desc' }],
        take: 500,
      });
      return {
        items: rows.map((t) => ({ ...t, createdAt: t.createdAt.toISOString() })),
        defaults: DEFAULT_TEMPLATES,
        defaultsAr: DEFAULT_TEMPLATES_AR,
      };
    });
  }

  /** A new version replaces the live one; earlier versions stay, so every sent message can be traced. */
  createTemplate(actor: AdminActor, brandId: string, input: NotificationTemplateInput) {
    return this.access.run(actor, brandId, 'notifications.manage', async (tx) => {
      this.assertTemplate(input);
      if (input.marketId) {
        const market = await tx.market.findFirst({
          where: { id: input.marketId, brandId },
          select: { id: true },
        });
        if (!market) throw notFound('Market');
      }
      const lock = `notification-template:${brandId}:${input.marketId ?? '-'}:${input.event}:${input.channel}:${input.language}`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lock}))`;
      const same = {
        brandId,
        marketId: input.marketId ?? null,
        event: input.event,
        channel: input.channel,
        language: input.language,
      };
      const latest = await tx.notificationTemplate.aggregate({
        where: same,
        _max: { version: true },
      });
      await tx.notificationTemplate.updateMany({
        where: { ...same, status: 'ACTIVE' },
        data: { status: 'INACTIVE' },
      });
      const created = await tx.notificationTemplate.create({
        data: {
          ...same,
          version: (latest._max.version ?? 0) + 1,
          subject: input.subject ?? null,
          body: input.body,
          createdByStaffId: actor.staffId,
        },
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'notification_template.create',
        'notification_template',
        created.id,
        undefined,
        {
          event: input.event,
          channel: input.channel,
          language: input.language,
          marketId: input.marketId ?? null,
          version: created.version,
        },
      );
      return { ...created, createdAt: created.createdAt.toISOString() };
    });
  }

  /** What a message would look like, with sample values; nothing is saved or sent. */
  preview(actor: AdminActor, brandId: string, input: NotificationPreviewInput) {
    return this.access.run(actor, brandId, 'notifications.manage', () => {
      this.assertTemplate({ subject: input.subject, body: input.body });
      return Promise.resolve({
        subject: input.subject ? render(input.subject, PREVIEW_VALUES) : null,
        body: render(input.body, PREVIEW_VALUES),
      });
    });
  }

  private assertTemplate(input: {
    channel?: NotificationChannel;
    subject?: string | null;
    body: string;
  }): void {
    const problems: { path: string; message: string }[] = [];
    if (input.channel === 'EMAIL' && !input.subject) {
      problems.push({ path: 'subject', message: 'An email needs a subject' });
    }
    for (const [path, text] of [
      ['subject', input.subject ?? ''],
      ['body', input.body],
    ] as const) {
      const unknown = unknownVariables(text);
      if (unknown.length > 0) {
        problems.push({
          path,
          message: `Unknown values: ${unknown.map((n) => `{{${n}}}`).join(', ')}`,
        });
      }
    }
    if (problems.length > 0) {
      throw new ApiException(422, 'VALIDATION_FAILED', 'The template is not valid', problems);
    }
  }
}
