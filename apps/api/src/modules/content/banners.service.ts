import { Injectable } from '@nestjs/common';
import {
  type BANNER_ACTIONS,
  type BannerCreate,
  type BannerPlacement,
  type BannerUpdate,
  type ContentLink,
  type ContentStatus,
  contentMachine,
} from '@matilda/validation';
import type { ApiFieldError } from '@matilda/types';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { Prisma } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { ContentAccess, contentConflict, contentInvalid } from './content-common';
import { linkReferences, referenceErrors } from './content-references';

export type BannerAction = (typeof BANNER_ACTIONS)[number];

const TARGET: Record<BannerAction, ContentStatus> = {
  publish: 'PUBLISHED',
  unpublish: 'DRAFT',
  archive: 'ARCHIVED',
  reopen: 'DRAFT',
};
const FROM: Record<BannerAction, ContentStatus[]> = {
  publish: ['DRAFT'],
  unpublish: ['PUBLISHED'],
  archive: ['DRAFT', 'PUBLISHED'],
  reopen: ['ARCHIVED'],
};

const INCLUDE = { translations: { orderBy: { language: 'asc' } } } satisfies Prisma.BannerInclude;
type Row = Prisma.BannerGetPayload<{ include: typeof INCLUDE }>;

/** Whether visitors would be shown the banner at `now`: published and inside its window. */
export const isBannerLive = (
  b: { status: ContentStatus; startsAt: Date | null; endsAt: Date | null },
  now = new Date(),
): boolean =>
  b.status === 'PUBLISHED' && (!b.startsAt || b.startsAt <= now) && (!b.endsAt || b.endsAt > now);

const view = (b: Row) => ({
  id: b.id,
  placement: b.placement,
  status: b.status,
  live: isBannerLive(b),
  marketId: b.marketId,
  priority: b.priority,
  startsAt: b.startsAt?.toISOString() ?? null,
  endsAt: b.endsAt?.toISOString() ?? null,
  mediaId: b.mediaAssetId,
  mobileMediaId: b.mobileMediaAssetId,
  link: b.link as ContentLink | null,
  translations: b.translations.map((t) => ({
    language: t.language,
    heading: t.heading,
    subheading: t.subheading,
    linkLabel: t.linkLabel,
  })),
});

export interface BannerListQuery {
  placement?: BannerPlacement;
  status?: ContentStatus;
  marketId?: string;
}

/**
 * Banners (Phase 7 step 7.4): placed, ordered by priority and optionally limited to a time
 * window and a market. A published banner is edited directly, so that needs publishing rights.
 */
@Injectable()
export class BannersService {
  constructor(private readonly access: ContentAccess) {}

  list(actor: AdminActor, brandId: string, query: BannerListQuery) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      const rows = await tx.banner.findMany({
        where: {
          brandId,
          ...(query.placement && { placement: query.placement }),
          ...(query.status && { status: query.status }),
          ...(query.marketId && { marketId: query.marketId }),
        },
        include: INCLUDE,
        orderBy: [{ placement: 'asc' }, { priority: 'desc' }, { id: 'desc' }],
        take: 500,
      });
      return {
        items: rows
          .filter(
            (b) => !b.marketId || can(actor.grants, 'cms.view', { brandId, marketId: b.marketId }),
          )
          .map(view),
      };
    });
  }

  get(actor: AdminActor, brandId: string, id: string) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      const row = await this.load(tx, brandId, id);
      if (row.marketId && !can(actor.grants, 'cms.view', { brandId, marketId: row.marketId })) {
        throw notFound('Banner');
      }
      return view(row);
    });
  }

  create(actor: AdminActor, brandId: string, input: BannerCreate) {
    return this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
      this.assertScope(actor, brandId, input.marketId, 'cms.edit');
      await this.assertValid(tx, brandId, {
        marketId: input.marketId,
        mediaId: input.mediaId,
        mobileMediaId: input.mobileMediaId,
        link: input.link,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
      });
      const id = uuidv7();
      await tx.banner.create({
        data: {
          id,
          brandId,
          marketId: input.marketId,
          placement: input.placement,
          priority: input.priority,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          mediaAssetId: input.mediaId,
          mobileMediaAssetId: input.mobileMediaId,
          link: input.link ?? Prisma.DbNull,
          createdByStaffId: actor.staffId,
        },
      });
      await this.writeTranslations(tx, brandId, id, input.translations);
      const row = await this.load(tx, brandId, id);
      await this.record(tx, actor, row, 'content.banner.create');
      return view(row);
    });
  }

  update(actor: AdminActor, brandId: string, id: string, input: BannerUpdate) {
    return this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
      const before = await this.lock(tx, actor, brandId, id, 'cms.edit');
      if (before.status === 'ARCHIVED') {
        throw contentConflict('BANNER_ARCHIVED', 'Reopen the banner before editing it.');
      }
      const merged = {
        marketId: input.marketId !== undefined ? input.marketId : before.marketId,
        mediaId: input.mediaId ?? before.mediaAssetId,
        mobileMediaId:
          input.mobileMediaId !== undefined ? input.mobileMediaId : before.mobileMediaAssetId,
        link: input.link !== undefined ? input.link : (before.link as ContentLink | null),
        startsAt:
          input.startsAt !== undefined ? input.startsAt : (before.startsAt?.toISOString() ?? null),
        endsAt: input.endsAt !== undefined ? input.endsAt : (before.endsAt?.toISOString() ?? null),
      };
      this.assertScope(actor, brandId, merged.marketId, 'cms.edit');
      // Visitors see a published banner at once.
      if (before.status === 'PUBLISHED') {
        this.assertScope(actor, brandId, before.marketId, 'cms.publish');
        this.assertScope(actor, brandId, merged.marketId, 'cms.publish');
      }
      await this.assertValid(tx, brandId, merged);
      await tx.banner.update({
        where: { id },
        data: {
          marketId: merged.marketId,
          mediaAssetId: merged.mediaId,
          mobileMediaAssetId: merged.mobileMediaId,
          link: merged.link ?? Prisma.DbNull,
          startsAt: merged.startsAt,
          endsAt: merged.endsAt,
          ...(input.placement && { placement: input.placement }),
          ...(input.priority !== undefined && { priority: input.priority }),
        },
      });
      if (input.translations) await this.writeTranslations(tx, brandId, id, input.translations);
      const row = await this.load(tx, brandId, id);
      await this.record(tx, actor, row, 'content.banner.update', before);
      return view(row);
    });
  }

  act(actor: AdminActor, brandId: string, id: string, action: BannerAction) {
    return this.access.runReaching(actor, brandId, ['cms.publish'], async (tx) => {
      const before = await this.lock(tx, actor, brandId, id, 'cms.publish');
      const to = TARGET[action];
      if (!FROM[action].includes(before.status) || !contentMachine.can(before.status, to)) {
        throw contentConflict('INVALID_STATUS', 'This action does not fit the banner status.');
      }
      if (action === 'publish' && before.endsAt && before.endsAt <= new Date()) {
        throw contentInvalid([{ path: 'endsAt', message: 'The end of this banner has passed.' }]);
      }
      await tx.banner.update({ where: { id }, data: { status: to } });
      const row = await this.load(tx, brandId, id);
      await this.record(tx, actor, row, `content.banner.${action}`, before);
      return view(row);
    });
  }

  // ------------------------------------------------------------------ helpers

  private async load(tx: Tx, brandId: string, id: string): Promise<Row> {
    const row = await tx.banner.findFirst({ where: { id, brandId }, include: INCLUDE });
    if (!row) throw notFound('Banner');
    return row;
  }

  private async lock(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    id: string,
    permission: 'cms.edit' | 'cms.publish',
  ): Promise<Row> {
    await tx.$queryRaw`SELECT id FROM banner WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await this.load(tx, brandId, id);
    this.assertScope(actor, brandId, row.marketId, permission);
    return row;
  }

  private assertScope(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'cms.edit' | 'cms.publish',
  ): void {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }

  private async assertValid(
    tx: Tx,
    brandId: string,
    banner: {
      marketId: string | null;
      mediaId: string;
      mobileMediaId: string | null;
      link: ContentLink | null;
      startsAt: string | null;
      endsAt: string | null;
    },
  ): Promise<void> {
    const errors: ApiFieldError[] = await referenceErrors(
      tx,
      brandId,
      [
        { target: 'MEDIA', id: banner.mediaId, path: 'mediaId' },
        ...(banner.mobileMediaId
          ? [{ target: 'MEDIA' as const, id: banner.mobileMediaId, path: 'mobileMediaId' }]
          : []),
        ...linkReferences(banner.link, 'link'),
      ],
      banner.marketId,
    );
    if (
      banner.marketId &&
      !(await tx.market.findFirst({ where: { id: banner.marketId, brandId } }))
    ) {
      errors.push({ path: 'marketId', message: 'This market is not part of the brand.' });
    }
    if (
      banner.startsAt &&
      banner.endsAt &&
      Date.parse(banner.endsAt) <= Date.parse(banner.startsAt)
    ) {
      errors.push({ path: 'endsAt', message: 'The end must be after the start.' });
    }
    if (errors.length > 0) throw contentInvalid(errors);
  }

  private async writeTranslations(
    tx: Tx,
    brandId: string,
    bannerId: string,
    translations: BannerCreate['translations'],
  ): Promise<void> {
    await tx.bannerTranslation.deleteMany({ where: { bannerId } });
    await tx.bannerTranslation.createMany({
      data: translations.map((t) => ({
        brandId,
        bannerId,
        language: t.language,
        heading: t.heading || null,
        subheading: t.subheading || null,
        linkLabel: t.linkLabel || null,
      })),
    });
  }

  private record(tx: Tx, actor: AdminActor, row: Row, action: string, before?: Row): Promise<void> {
    return this.access.recordFor(tx, actor, {
      brandId: row.brandId,
      marketId: row.marketId,
      action,
      targetType: 'banner',
      targetId: row.id,
      before: before && view(before),
      after: view(row),
    });
  }
}
