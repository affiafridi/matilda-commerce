import { Injectable } from '@nestjs/common';
import {
  type CampaignAudience,
  type CampaignSave,
  type CampaignSchedule,
  MAX_CAMPAIGN_RECIPIENTS,
  campaignAudienceSchema,
  campaignMachine,
  campaignStatusSchema,
  z,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { MailPort } from '../../common/mail/mail.port';
import type { Campaign, Prisma } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { MarketingAccess, recipients } from './marketing-common';

export const campaignListQuery = z.strictObject({
  status: campaignStatusSchema.optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
});
const PAGE_SIZE = 25;

type MarketingPermission = 'marketing.view' | 'marketing.edit' | 'marketing.send';

const invalid = (path: string, message: string) =>
  new ApiException(422, 'CAMPAIGN_INVALID', 'Check the highlighted fields', [{ path, message }]);
const wrongState = (message: string) => new ApiException(409, 'CAMPAIGN_STATE', message);

const audienceOf = (c: { audience: unknown }): CampaignAudience =>
  campaignAudienceSchema.parse(c.audience);

const view = (c: Campaign) => ({
  id: c.id,
  marketId: c.marketId,
  kind: c.kind,
  status: c.status,
  name: c.name,
  language: c.language,
  subject: c.subject,
  body: c.body,
  audience: audienceOf(c),
  delayHours: c.delayHours,
  scheduledAt: c.scheduledAt?.toISOString() ?? null,
  startedAt: c.startedAt?.toISOString() ?? null,
  finishedAt: c.finishedAt?.toISOString() ?? null,
  updatedAt: c.updatedAt.toISOString(),
});

/**
 * Staff side of campaigns (Phase 7 step 7.10, D7-10, D7-12): drafts, audience counts, a test to
 * oneself, scheduling and cancelling. Sending needs `marketing.send`, a sensitive permission.
 */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly access: MarketingAccess,
    private readonly mail: MailPort,
  ) {}

  list(actor: AdminActor, brandId: string, query: z.infer<typeof campaignListQuery>) {
    return this.access.runReaching(actor, brandId, ['marketing.view'], async (tx) => {
      const markets = await tx.market.findMany({ where: { brandId }, select: { id: true } });
      const wide = can(actor.grants, 'marketing.view', { brandId });
      const own = markets
        .map((m) => m.id)
        .filter((marketId) => can(actor.grants, 'marketing.view', { brandId, marketId }));
      const where: Prisma.CampaignWhereInput = {
        brandId,
        ...(query.status && { status: query.status }),
        ...(!wide && { marketId: { in: own } }),
      };
      const total = await tx.campaign.count({ where });
      const rows = await tx.campaign.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: (query.page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      });
      return { total, page: query.page, pageSize: PAGE_SIZE, items: rows.map(view) };
    });
  }

  get(actor: AdminActor, brandId: string, id: string) {
    return this.with(actor, brandId, id, 'marketing.view', async (tx, row) => {
      const counts = await tx.campaignSend.groupBy({
        by: ['status'],
        where: { campaignId: id },
        _count: { _all: true },
      });
      const results = { PENDING: 0, SENT: 0, SKIPPED: 0, FAILED: 0 };
      for (const c of counts) results[c.status] = c._count._all;
      return { ...view(row), results };
    });
  }

  create(actor: AdminActor, brandId: string, input: CampaignSave) {
    const marketId = input.marketId ?? null;
    return this.access.runReaching(actor, brandId, ['marketing.edit'], async (tx) => {
      this.assertScope(actor, brandId, marketId, 'marketing.edit');
      await this.assertPlace(tx, brandId, marketId, input.language);
      const row = await tx.campaign.create({
        data: {
          id: uuidv7(),
          brandId,
          ...this.data(input),
          kind: input.kind,
          createdByStaffId: actor.staffId,
        },
      });
      await this.note(tx, actor, row, 'marketing.campaign.create');
      return view(row);
    });
  }

  update(actor: AdminActor, brandId: string, id: string, input: CampaignSave) {
    return this.with(actor, brandId, id, 'marketing.edit', async (tx, before) => {
      if (before.status !== 'DRAFT') {
        throw wrongState('Only a draft can be edited. Return it to draft first.');
      }
      if (before.kind !== input.kind) throw invalid('kind', 'A campaign keeps its kind.');
      const marketId = input.marketId ?? null;
      this.assertScope(actor, brandId, marketId, 'marketing.edit');
      await this.assertPlace(tx, brandId, marketId, input.language);
      const row = await tx.campaign.update({ where: { id }, data: this.data(input) });
      await this.note(tx, actor, row, 'marketing.campaign.update', before);
      return view(row);
    });
  }

  audience(actor: AdminActor, brandId: string, id: string) {
    return this.with(actor, brandId, id, 'marketing.view', async (tx, row) => {
      const found = await recipients(tx, row, audienceOf(row), new Date());
      return { count: found.length, limit: MAX_CAMPAIGN_RECIPIENTS };
    });
  }

  /** The message as it will read, sent only to the person asking. */
  async test(actor: AdminActor, brandId: string, id: string) {
    const message = await this.with(actor, brandId, id, 'marketing.edit', async (tx, row) => {
      const staff = await tx.staffUser.findUniqueOrThrow({
        where: { id: actor.staffId },
        select: { email: true },
      });
      await this.note(tx, actor, row, 'marketing.campaign.test');
      return {
        to: staff.email,
        subject: `[Test] ${row.subject}`,
        text: `${row.body}\n\nUnsubscribe: (each recipient gets their own link here)`,
        template: 'marketing.test',
      };
    });
    await this.mail.send(message);
    return { sentTo: message.to };
  }

  /** A broadcast goes out at the chosen time; a cart reminder is switched on. */
  async schedule(actor: AdminActor, brandId: string, id: string, input: CampaignSchedule) {
    try {
      return await this.with(actor, brandId, id, 'marketing.send', async (tx, before) => {
        this.assertMove(before, 'SCHEDULED');
        const now = new Date();
        const at = input.at ? new Date(input.at) : now;
        if (input.at && at < now) throw invalid('at', 'Choose a time that has not passed.');
        if (before.kind === 'BROADCAST') {
          const count = (await recipients(tx, before, audienceOf(before), now)).length;
          if (count === 0) throw invalid('audience', 'Nobody matches this audience.');
          if (count > MAX_CAMPAIGN_RECIPIENTS) {
            throw invalid(
              'audience',
              `This reaches ${count} people; the limit is ${MAX_CAMPAIGN_RECIPIENTS}.`,
            );
          }
        }
        const row = await tx.campaign.update({
          where: { id },
          data: { status: 'SCHEDULED', scheduledAt: at, sentByStaffId: actor.staffId },
        });
        await this.note(tx, actor, row, 'marketing.campaign.schedule', before);
        return view(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) {
        throw new ApiException(
          409,
          'REMINDER_EXISTS',
          'A cart reminder is already switched on for this market and language.',
        );
      }
      throw err;
    }
  }

  unschedule(actor: AdminActor, brandId: string, id: string) {
    return this.move(
      actor,
      brandId,
      id,
      'marketing.send',
      'DRAFT',
      'marketing.campaign.unschedule',
    );
  }

  /** Stops what has not gone out yet. What was sent stays sent. */
  cancel(actor: AdminActor, brandId: string, id: string) {
    return this.move(
      actor,
      brandId,
      id,
      'marketing.send',
      'CANCELLED',
      'marketing.campaign.cancel',
    );
  }

  private move(
    actor: AdminActor,
    brandId: string,
    id: string,
    permission: MarketingPermission,
    status: 'DRAFT' | 'CANCELLED',
    action: string,
  ) {
    return this.with(actor, brandId, id, permission, async (tx, before) => {
      this.assertMove(before, status);
      const row = await tx.campaign.update({
        where: { id },
        data: { status, ...(status === 'DRAFT' && { scheduledAt: null, sentByStaffId: null }) },
      });
      if (status === 'CANCELLED') {
        await tx.campaignSend.updateMany({
          where: { campaignId: id, status: 'PENDING' },
          data: { status: 'SKIPPED', skipReason: 'Campaign cancelled' },
        });
      }
      await this.note(tx, actor, row, action, before);
      return view(row);
    });
  }

  private assertMove(row: Campaign, to: Campaign['status']): void {
    if (!campaignMachine.can(row.status, to)) {
      throw wrongState(`A campaign that is ${row.status.toLowerCase()} cannot do this.`);
    }
  }

  /** Loads the campaign under a row lock and checks the permission over its market. */
  private with<T>(
    actor: AdminActor,
    brandId: string,
    id: string,
    permission: MarketingPermission,
    fn: (tx: Tx, row: Campaign) => Promise<T>,
  ) {
    return this.access.runReaching(actor, brandId, [permission], async (tx) => {
      await tx.$queryRaw`SELECT id FROM campaign WHERE id = ${id}::uuid FOR UPDATE`;
      const row = await tx.campaign.findFirst({ where: { id, brandId } });
      if (!row) throw notFound('Campaign');
      this.assertScope(actor, brandId, row.marketId, permission);
      return fn(tx, row);
    });
  }

  private data(input: CampaignSave) {
    return {
      marketId: input.marketId ?? null,
      name: input.name,
      language: input.language,
      subject: input.subject,
      body: input.body,
      audience: input.audience as Prisma.InputJsonValue,
      delayHours: input.kind === 'ABANDONED_CART' ? input.delayHours : null,
    };
  }

  private assertScope(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: MarketingPermission,
  ): void {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }

  private async assertPlace(
    tx: Tx,
    brandId: string,
    marketId: string | null,
    language: string,
  ): Promise<void> {
    if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
      throw invalid('marketId', 'This market is not part of the brand.');
    }
    if (!(await tx.language.findFirst({ where: { code: language } }))) {
      throw invalid('language', 'This language is not set up.');
    }
  }

  private note(tx: Tx, actor: AdminActor, row: Campaign, action: string, before?: Campaign) {
    return this.access.recordFor(tx, actor, {
      brandId: row.brandId,
      marketId: row.marketId,
      action,
      targetType: 'campaign',
      targetId: row.id,
      before: before && view(before),
      after: view(row),
    });
  }
}
