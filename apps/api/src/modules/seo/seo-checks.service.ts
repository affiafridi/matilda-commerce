import { Injectable } from '@nestjs/common';
import {
  type ContentLink,
  type MenuItem,
  type SeoIssueCode,
  languageCodeSchema,
  paginationQuerySchema,
  seoIssueCodeSchema,
  seoPageTypeSchema,
  pageSectionsSchema,
  z,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import type { AdminActor } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { REQUIRED_LANGUAGE } from '../catalog/catalog-common';
import type { PageSnapshot } from '../content/content-pages.service';
import {
  type Reference,
  linkReferences,
  menuReferences,
  sectionReferences,
} from '../content/content-references';
import { can } from '../iam/authorization/scope';
import { type CheckedPage, type CheckedType, type SeoIssue, pageIssues } from './seo-checks';
import { SeoAccess, seoInvalid } from './seo-common';
import { mergeSettings, settingRows, shorten, titleFor } from './seo-text';

export const seoIssueQuery = paginationQuerySchema.extend({
  language: languageCodeSchema.default(REQUIRED_LANGUAGE),
  marketId: z.uuid().optional(),
  code: seoIssueCodeSchema.optional(),
  type: z.enum([...seoPageTypeSchema.options, 'MENU', 'BANNER']).optional(),
});
export type SeoIssueQuery = z.infer<typeof seoIssueQuery>;

/** The most items of one kind read for a report; more is reported as incomplete. */
const LIMIT = 5000;

/** Something published that names other things. */
interface Source {
  type: CheckedType;
  id: string;
  name: string;
  references: Reference[];
}

interface Picture {
  type: CheckedType;
  id: string;
  name: string;
  assetId: string;
}

const pick = <T extends { language: string }>(
  rows: readonly T[],
  language: string,
): T | undefined =>
  rows.find((r) => r.language === language) ?? rows.find((r) => r.language === REQUIRED_LANGUAGE);

/**
 * The content report of one language (Phase 7 step 7.6): what is published now, checked for titles,
 * descriptions, picture texts and links that lead nowhere. With a market, the content of that
 * market; without one, which needs the permission over the whole brand, everything.
 */
@Injectable()
export class SeoChecksService {
  constructor(private readonly access: SeoAccess) {}

  issues(actor: AdminActor, brandId: string, query: SeoIssueQuery) {
    const marketId = query.marketId ?? null;
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      if (!can(actor.grants, 'seo.view', marketId ? { brandId, marketId } : { brandId })) {
        throw new ApiException(
          403,
          'FORBIDDEN',
          'You do not have permission to perform this action',
        );
      }
      if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
        throw seoInvalid([{ path: 'marketId', message: 'This market is not part of the brand.' }]);
      }
      const report = await this.collect(tx, brandId, marketId, query.language);
      const counts: Partial<Record<SeoIssueCode, number>> = {};
      for (const issue of report.issues) counts[issue.code] = (counts[issue.code] ?? 0) + 1;
      const wanted = report.issues.filter(
        (i) => (!query.code || i.code === query.code) && (!query.type || i.type === query.type),
      );
      const start = (query.page - 1) * query.pageSize;
      return {
        language: query.language,
        checked: report.checked,
        incomplete: report.incomplete,
        counts,
        items: wanted.slice(start, start + query.pageSize),
        total: wanted.length,
        page: query.page,
        pageSize: query.pageSize,
      };
    });
  }

  private async collect(tx: Tx, brandId: string, marketId: string | null, language: string) {
    const now = new Date();
    const brand = await tx.brand.findFirstOrThrow({
      where: { id: brandId },
      select: { name: true },
    });
    const market = marketId
      ? await tx.market.findFirst({
          where: { id: marketId },
          select: { country: { select: { name: true } } },
        })
      : null;
    const settings = mergeSettings(await settingRows(tx, brandId), marketId, language);
    const hidden = new Set(
      (
        await tx.seoOverride.findMany({
          where: { brandId, language, noIndex: true },
          select: { entity: true, entityId: true },
        })
      ).map((o) => `${o.entity}:${o.entityId}`),
    );
    const published = { brandId, status: 'PUBLISHED' as const, deletedAt: null };
    const live = {
      ...published,
      AND: [
        { OR: [{ publishAt: null }, { publishAt: { lte: now } }] },
        { OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }] },
      ],
    };

    const pages: CheckedPage[] = [];
    const pictures: Picture[] = [];
    const sources: Source[] = [];
    let incomplete = false;
    const capped = <T>(rows: T[]): T[] => {
      incomplete ||= rows.length > LIMIT;
      return rows.slice(0, LIMIT);
    };

    interface Text {
      language: string;
      name: string;
      seoTitle: string | null;
      seoDescription: string | null;
      summary: string | null;
    }
    const add = (
      type: CheckedPage['type'],
      entity: string,
      id: string,
      texts: Text[],
      category: string | null = null,
    ) => {
      const t = pick(texts, language);
      if (!t) return;
      pages.push({
        type,
        id,
        name: t.name,
        translated: t.language === language,
        indexed: !hidden.has(`${entity}:${id}`),
        title: titleFor(settings, type, t.seoTitle, {
          name: t.name,
          brand: brand.name,
          country: market?.country.name,
          category,
        }),
        description: t.seoDescription ?? shorten(t.summary),
        written: !!t.seoDescription,
      });
    };

    const categories = capped(
      await tx.category.findMany({
        where: published,
        include: { translations: true },
        orderBy: { id: 'asc' },
        take: LIMIT + 1,
      }),
    );
    const categoryName = new Map(
      categories.map((c) => [c.id, pick(c.translations, language)?.name ?? null]),
    );
    for (const c of categories) {
      add(
        'CATEGORY',
        'CATEGORY',
        c.id,
        c.translations.map((t) => ({ ...t, summary: t.description })),
      );
      if (c.mediaAssetId) {
        const name = categoryName.get(c.id) ?? '';
        pictures.push({ type: 'CATEGORY', id: c.id, name, assetId: c.mediaAssetId });
      }
    }

    const collections = capped(
      await tx.collection.findMany({
        where: published,
        include: { translations: true },
        orderBy: { id: 'asc' },
        take: LIMIT + 1,
      }),
    );
    for (const c of collections) {
      add(
        'COLLECTION',
        'COLLECTION',
        c.id,
        c.translations.map((t) => ({ ...t, summary: t.description })),
      );
    }

    const products = capped(
      await tx.product.findMany({
        where: { ...live, ...(marketId && { ProductMarketProductRel0: { some: { marketId } } }) },
        include: {
          translations: true,
          ProductMediaProductRel0: { select: { mediaAssetId: true } },
        },
        orderBy: { id: 'asc' },
        take: LIMIT + 1,
      }),
    );
    for (const p of products) {
      add(
        'PRODUCT',
        'PRODUCT',
        p.id,
        p.translations.map((t) => ({ ...t, summary: t.shortDescription })),
        (p.primaryCategoryId && categoryName.get(p.primaryCategoryId)) || null,
      );
      const name = pick(p.translations, language)?.name ?? '';
      for (const m of p.ProductMediaProductRel0) {
        pictures.push({ type: 'PRODUCT', id: p.id, name, assetId: m.mediaAssetId });
      }
    }

    // Pages as visitors read them: the published revision, never the working copy.
    const contentRows = capped(
      await tx.contentPage.findMany({
        where: {
          brandId,
          status: { in: ['PUBLISHED', 'SCHEDULED'] },
          publishAt: { lte: now },
          OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }],
        },
        select: { id: true, publishedRevision: true },
        orderBy: { id: 'asc' },
        take: LIMIT + 1,
      }),
    );
    const revisions = contentRows.length
      ? await tx.contentRevision.findMany({
          where: {
            OR: contentRows.map((p) => ({ pageId: p.id, revision: p.publishedRevision ?? 0 })),
          },
          orderBy: { pageId: 'asc' },
        })
      : [];
    for (const revision of revisions) {
      const snapshot = revision.snapshot as unknown as PageSnapshot;
      if (marketId && snapshot.marketId && snapshot.marketId !== marketId) continue;
      const type =
        snapshot.kind === 'HOMEPAGE'
          ? 'HOME'
          : snapshot.kind === 'BLOG_POST'
            ? 'BLOG_POST'
            : 'PAGE';
      add(
        type,
        'PAGE',
        revision.pageId,
        snapshot.translations.map((t) => ({
          language: t.language,
          name: t.title,
          seoTitle: t.seoTitle ?? null,
          seoDescription: t.seoDescription ?? null,
          summary: t.excerpt ?? null,
        })),
      );
      const name = pick(snapshot.translations, language)?.title ?? '';
      const sections = pageSectionsSchema.parse(snapshot.sections).filter((s) => s.visible);
      sources.push({ type, id: revision.pageId, name, references: sectionReferences(sections) });
      if (snapshot.coverMediaId) {
        pictures.push({ type, id: revision.pageId, name, assetId: snapshot.coverMediaId });
      }
      for (const s of sections) {
        if (s.type === 'HERO') {
          pictures.push({ type, id: revision.pageId, name, assetId: s.mediaId });
        }
      }
    }

    const inMarket = marketId ? { OR: [{ marketId: null }, { marketId }] } : {};
    const banners = capped(
      await tx.banner.findMany({
        where: {
          brandId,
          status: 'PUBLISHED',
          ...inMarket,
          AND: [{ OR: [{ endsAt: null }, { endsAt: { gt: now } }] }],
        },
        include: { translations: true },
        orderBy: { id: 'asc' },
        take: LIMIT + 1,
      }),
    );
    for (const b of banners) {
      const name = pick(b.translations, language)?.heading ?? b.placement;
      sources.push({
        type: 'BANNER',
        id: b.id,
        name,
        references: linkReferences(b.link as ContentLink | null, 'link'),
      });
      for (const assetId of [b.mediaAssetId, b.mobileMediaAssetId]) {
        if (assetId) pictures.push({ type: 'BANNER', id: b.id, name, assetId });
      }
    }

    const menus = await tx.menu.findMany({
      where: { brandId, publishedAt: { not: null }, ...inMarket },
    });
    for (const m of menus) {
      sources.push({
        type: 'MENU',
        id: m.id,
        name: m.location,
        references: menuReferences((m.publishedItems ?? []) as unknown as MenuItem[]),
      });
    }

    const issues: SeoIssue[] = [
      ...pageIssues(pages),
      ...(await this.brokenLinks(tx, sources, now)),
      ...(await this.pictureTexts(tx, pictures, language)),
    ];
    return { checked: pages.length, incomplete, issues };
  }

  /** References of published content whose target visitors cannot open. */
  private async brokenLinks(tx: Tx, sources: Source[], now: Date): Promise<SeoIssue[]> {
    const all = sources.flatMap((s) => s.references);
    const ids = (target: Reference['target']) => [
      ...new Set(all.filter((r) => r.target === target).map((r) => r.id)),
    ];
    const where = (target: Reference['target']) => ({ id: { in: ids(target) } });
    const published = { status: 'PUBLISHED' as const, deletedAt: null };
    const select = { id: true } as const;
    const open: Record<Reference['target'], () => Promise<{ id: string }[]>> = {
      PRODUCT: () => tx.product.findMany({ where: { ...where('PRODUCT'), ...published }, select }),
      CATEGORY: () =>
        tx.category.findMany({ where: { ...where('CATEGORY'), ...published }, select }),
      COLLECTION: () =>
        tx.collection.findMany({ where: { ...where('COLLECTION'), ...published }, select }),
      PAGE: () =>
        tx.contentPage.findMany({
          where: {
            ...where('PAGE'),
            status: { in: ['PUBLISHED', 'SCHEDULED'] },
            publishAt: { lte: now },
            OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }],
          },
          select,
        }),
      BANNER: () =>
        tx.banner.findMany({ where: { ...where('BANNER'), status: 'PUBLISHED' }, select }),
      MEDIA: () =>
        tx.mediaAsset.findMany({ where: { ...where('MEDIA'), status: 'READY' }, select }),
    };
    const found = new Set<string>();
    for (const target of Object.keys(open) as Reference['target'][]) {
      if (ids(target).length === 0) continue;
      for (const row of await open[target]()) found.add(`${target}:${row.id}`);
    }
    return sources.flatMap((s) =>
      s.references
        .filter((r) => !found.has(`${r.target}:${r.id}`))
        .map((r) => ({
          code: 'BROKEN_LINK' as const,
          type: s.type,
          id: s.id,
          name: s.name,
          detail: `${r.path} points to a ${r.target.toLowerCase()} visitors cannot open`,
        })),
    );
  }

  /** One issue per item and picture without alternative text in the language. */
  private async pictureTexts(tx: Tx, pictures: Picture[], language: string): Promise<SeoIssue[]> {
    if (pictures.length === 0) return [];
    const described = new Set(
      (
        await tx.mediaAsset.findMany({
          where: {
            id: { in: [...new Set(pictures.map((p) => p.assetId))] },
            translations: { some: { language, altText: { not: '' } } },
          },
          select: { id: true },
        })
      ).map((m) => m.id),
    );
    const seen = new Set<string>();
    return pictures.flatMap((p) => {
      const once = `${p.type}:${p.id}:${p.assetId}`;
      if (described.has(p.assetId) || seen.has(once)) return [];
      seen.add(once);
      return [
        {
          code: 'IMAGE_ALT_MISSING' as const,
          type: p.type,
          id: p.id,
          name: p.name,
          detail: `Picture ${p.assetId}`,
        },
      ];
    });
  }
}
