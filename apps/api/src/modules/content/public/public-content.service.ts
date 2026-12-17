import { Injectable } from '@nestjs/common';
import {
  type ContentKind,
  type ContentLink,
  type MenuItem,
  type PageSection,
  MENU_LOCATIONS,
  bannerPlacementSchema,
  pageSectionsSchema,
  z,
} from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { Prisma } from '../../../generated/prisma/client';
import { REQUIRED_LANGUAGE, type Tx } from '../../catalog/catalog-common';
import { PublicCatalogCache, publicCacheKey } from '../../catalog/public/public-catalog.cache';
import {
  PublicCatalogService,
  publicContextQuery,
  type StorefrontCtx as Ctx,
} from '../../catalog/public/public-catalog.service';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { ContentAccess } from '../content-common';
import type { PageSnapshot } from '../content-pages.service';
import { linkReferences, menuReferences, sectionReferences } from '../content-references';
import { renderRichText } from '../rich-text';

export { publicContextQuery };

export const publicBlogQuery = publicContextQuery.extend({
  category: z.string().trim().min(1).max(160).optional(),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(48).default(12),
});
export const publicBannerQuery = publicContextQuery.extend({ placement: bannerPlacementSchema });

type ContextQuery = z.infer<typeof publicContextQuery>;
type BlogQuery = z.infer<typeof publicBlogQuery>;

/**
 * Where a link leads. The storefront builds the address from the kind and the slug (the URL scheme
 * is its concern, D7-07). A target that visitors cannot open is never returned.
 */
export type PublicLink =
  | { kind: 'PAGE' | 'BLOG_POST' | 'CATEGORY' | 'COLLECTION' | 'PRODUCT'; slug: string }
  | { kind: 'PATH'; path: string }
  | { kind: 'EXTERNAL'; url: string };
type LinkOf = (link: ContentLink | null | undefined) => PublicLink | null;

/** The most products read for one rail, so a rail still fills when some are not priced here. */
const RAIL_CANDIDATES = 48;

const notFound = (code: string, what: string) => new ApiException(404, code, `${what} not found`);

const pick = <T extends { language: string }>(
  rows: readonly T[],
  language: string,
): T | undefined =>
  rows.find((r) => r.language === language) ?? rows.find((r) => r.language === REQUIRED_LANGUAGE);

/** Localized text of a section or menu; an empty translation falls back to English. */
const textIn = (ctx: Ctx, text: { en: string; ar?: string }): string =>
  (ctx.language === 'ar' && text.ar) || text.en;

/** Published and inside its window. Judged by the clock, so a late job never delays or extends. */
const livePage = (now: Date) =>
  ({
    status: { in: ['PUBLISHED', 'SCHEDULED'] },
    publishAt: { lte: now },
    OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }],
  }) satisfies Prisma.ContentPageWhereInput;

const inMarket = (ctx: Ctx) => [{ marketId: null }, { marketId: ctx.marketId }];

interface LivePage {
  id: string;
  publishedRevision: number | null;
  publishAt: Date | null;
}

/**
 * Read-only content for the storefront (Phase 7 step 7.5). Pages and posts are read from the
 * published revision only, never from the working copy; menus from their published copy; every
 * reference is resolved again for the market, so nothing unpublished or foreign is shown.
 */
@Injectable()
export class PublicContentService {
  private readonly cache = new PublicCatalogCache();

  constructor(
    private readonly access: ContentAccess,
    private readonly catalog: PublicCatalogService,
  ) {}

  // ------------------------------------------------------------------ pages

  homepage(tenant: ResolvedTenant, query: ContextQuery) {
    return this.cached(tenant, query, 'homepage', {}, async (tx, ctx) => {
      const found = await this.liveHomepage(tx, ctx);
      if (!found) throw notFound('HOMEPAGE_NOT_FOUND', 'Homepage');
      return this.pageView(tx, ctx, found.snapshot, null);
    });
  }

  /** The homepage visitors of this market get: its own, else the one for every market. */
  async liveHomepage(tx: Tx, ctx: Ctx) {
    const pages = await tx.contentPage.findMany({
      where: { brandId: ctx.brandId, kind: 'HOMEPAGE', ...livePage(ctx.now) },
      select: { id: true, publishedRevision: true },
    });
    if (pages.length === 0) return null;
    // A homepage claims no address, so its market is read from what was published.
    const revisions = await tx.contentRevision.findMany({
      where: { OR: pages.map((p) => ({ pageId: p.id, revision: p.publishedRevision ?? 0 })) },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    for (const marketId of [ctx.marketId, null]) {
      for (const r of revisions) {
        const snapshot = r.snapshot as unknown as PageSnapshot;
        if (snapshot.marketId === marketId) return { pageId: r.pageId, snapshot };
      }
    }
    return null;
  }

  page(tenant: ResolvedTenant, slug: string, query: ContextQuery) {
    return this.cached(tenant, query, 'page', { slug }, async (tx, ctx) => {
      const found = await this.bySlug(tx, ctx, slug, ['PAGE', 'LANDING']);
      if (!found) throw notFound('PAGE_NOT_FOUND', 'Page');
      return this.pageView(tx, ctx, found.snapshot, found.page);
    });
  }

  post(tenant: ResolvedTenant, slug: string, query: ContextQuery) {
    return this.cached(tenant, query, 'post', { slug }, async (tx, ctx) => {
      const found = await this.bySlug(tx, ctx, slug, ['BLOG_POST']);
      if (!found) throw notFound('POST_NOT_FOUND', 'Post');
      return this.pageView(tx, ctx, found.snapshot, found.page);
    });
  }

  posts(tenant: ResolvedTenant, query: BlogQuery) {
    const { category, page, limit } = query;
    return this.cached(tenant, query, 'posts', { category, page, limit }, async (tx, ctx) => {
      const categoryId = category ? await this.blogCategoryId(tx, ctx, category) : null;
      // The category and market of a post are those of its published revision, not of the draft.
      const from = Prisma.sql`
        FROM content_page p
        JOIN content_revision r ON r.page_id = p.id AND r.revision = p.published_revision
        WHERE p.brand_id = ${ctx.brandId}::uuid AND p.kind = 'BLOG_POST'
          AND p.status IN ('PUBLISHED', 'SCHEDULED') AND p.publish_at <= ${ctx.now}
          AND (p.unpublish_at IS NULL OR p.unpublish_at > ${ctx.now})
          AND (r.snapshot->>'marketId' IS NULL OR r.snapshot->>'marketId' = ${ctx.marketId})
          ${categoryId ? Prisma.sql`AND r.snapshot->>'blogCategoryId' = ${categoryId}` : Prisma.empty}
          -- A post for every market gives way to a post of this market at the same address.
          AND NOT EXISTS (
            SELECT 1 FROM content_route shared
            JOIN content_route own ON own.brand_id = shared.brand_id AND own.kind = shared.kind
              AND own.language = shared.language AND own.slug = shared.slug
              AND own.market_id = ${ctx.marketId}::uuid
            JOIN content_page o ON o.id = own.page_id
              AND o.status IN ('PUBLISHED', 'SCHEDULED') AND o.publish_at <= ${ctx.now}
              AND (o.unpublish_at IS NULL OR o.unpublish_at > ${ctx.now})
            WHERE shared.page_id = p.id AND shared.market_id IS NULL
              AND shared.language = ${REQUIRED_LANGUAGE})`;
      const counted = await tx.$queryRaw<
        { total: number }[]
      >`SELECT count(*)::int AS total ${from}`;
      const rows = await tx.$queryRaw<{ snapshot: PageSnapshot; publishAt: Date }[]>`
          SELECT r.snapshot, p.publish_at AS "publishAt" ${from}
          ORDER BY p.publish_at DESC, p.id DESC
          LIMIT ${limit} OFFSET ${(page - 1) * limit}`;
      const images = await this.catalog.images(
        tx,
        ctx,
        rows.flatMap((r) => (r.snapshot.coverMediaId ? [r.snapshot.coverMediaId] : [])),
      );
      const categories = await this.categoriesById(
        tx,
        ctx,
        rows.flatMap((r) => (r.snapshot.blogCategoryId ? [r.snapshot.blogCategoryId] : [])),
      );
      return {
        language: ctx.language,
        total: counted[0]?.total ?? 0,
        page,
        limit,
        items: rows.flatMap(({ snapshot, publishAt }) => {
          const t = pick(snapshot.translations, ctx.language);
          if (!t?.slug) return [];
          return [
            {
              slug: t.slug,
              title: t.title,
              excerpt: t.excerpt ?? null,
              publishedAt: publishAt.toISOString(),
              authorName: snapshot.authorName,
              cover: (snapshot.coverMediaId && images.get(snapshot.coverMediaId)) || null,
              category:
                (snapshot.blogCategoryId && categories.get(snapshot.blogCategoryId)) || null,
            },
          ];
        }),
      };
    });
  }

  blogCategories(tenant: ResolvedTenant, query: ContextQuery) {
    return this.cached(tenant, query, 'blog-categories', {}, async (tx, ctx) => ({
      language: ctx.language,
      categories: [...(await this.categoriesById(tx, ctx)).values()],
    }));
  }

  // ------------------------------------------------------------------ menus and banners

  /** The published menus; a market without its own menu in a place uses the brand's. */
  menus(tenant: ResolvedTenant, query: ContextQuery) {
    return this.cached(tenant, query, 'menus', {}, async (tx, ctx) => {
      const rows = await tx.menu.findMany({
        where: { brandId: ctx.brandId, publishedAt: { not: null }, OR: inMarket(ctx) },
      });
      const chosen = MENU_LOCATIONS.map((location) => {
        const here = rows.filter((r) => r.location === location);
        const row = here.find((r) => r.marketId === ctx.marketId) ?? here[0];
        return [location, (row?.publishedItems ?? []) as unknown as MenuItem[]] as const;
      });
      const linkOf = await this.links(
        tx,
        ctx,
        chosen.flatMap(([, items]) => menuReferences(items)),
      );
      type Entry = { label: { en: string; ar?: string }; link?: ContentLink; children?: Entry[] };
      type Shown = { label: string; link: PublicLink | null; children: Shown[] };
      const show = (entries: readonly Entry[]): Shown[] =>
        entries.flatMap((entry) => {
          const link = linkOf(entry.link);
          const children = show(entry.children ?? []);
          // An entry that leads nowhere and holds nothing is left out.
          return link || children.length
            ? [{ label: textIn(ctx, entry.label), link, children }]
            : [];
        });
      return {
        language: ctx.language,
        menus: Object.fromEntries(chosen.map(([location, items]) => [location, show(items)])),
      };
    });
  }

  banners(tenant: ResolvedTenant, query: z.infer<typeof publicBannerQuery>) {
    const { placement } = query;
    return this.cached(tenant, query, 'banners', { placement }, async (tx, ctx) => ({
      language: ctx.language,
      banners: await this.bannerViews(tx, ctx, { placement }),
    }));
  }

  // ------------------------------------------------------------------ views

  private async pageView(tx: Tx, ctx: Ctx, snapshot: PageSnapshot, page: LivePage | null) {
    const t = pick(snapshot.translations, ctx.language);
    if (!t) throw notFound('PAGE_NOT_FOUND', 'Page');
    const isPost = snapshot.kind === 'BLOG_POST';
    const cover = snapshot.coverMediaId
      ? ((await this.catalog.images(tx, ctx, [snapshot.coverMediaId])).get(snapshot.coverMediaId) ??
        null)
      : null;
    const category = snapshot.blogCategoryId
      ? ((await this.categoriesById(tx, ctx, [snapshot.blogCategoryId])).get(
          snapshot.blogCategoryId,
        ) ?? null)
      : null;
    return {
      language: ctx.language,
      kind: snapshot.kind,
      title: t.title,
      slug: t.slug ?? null,
      excerpt: t.excerpt ?? null,
      seoTitle: t.seoTitle ?? null,
      seoDescription: t.seoDescription ?? null,
      publishedAt: page?.publishAt?.toISOString() ?? null,
      // Addresses of the other languages of this market, for hreflang and the language switcher.
      alternates: snapshot.translations.flatMap((x) =>
        x.slug && ctx.languages.includes(x.language)
          ? [{ language: x.language, slug: x.slug }]
          : [],
      ),
      ...(isPost && { authorName: snapshot.authorName, cover, category }),
      sections: await this.sections(tx, ctx, pageSectionsSchema.parse(snapshot.sections)),
    };
  }

  /** Visible sections with their content; one with nothing left to show is omitted. */
  private async sections(tx: Tx, ctx: Ctx, all: PageSection[]) {
    const visible = all.filter((s) => s.visible);
    const linkOf = await this.links(tx, ctx, sectionReferences(visible));
    const images = await this.catalog.images(
      tx,
      ctx,
      visible.flatMap((s) => (s.type === 'HERO' ? [s.mediaId] : [])),
    );
    const bannerIds = visible.flatMap((s) => (s.type === 'BANNER_ROW' ? s.bannerIds : []));
    const banners = bannerIds.length
      ? await this.bannerViews(tx, ctx, { id: { in: bannerIds } })
      : [];
    const out: object[] = [];
    // One after the other: a transaction has a single connection.
    for (const s of visible) {
      switch (s.type) {
        case 'HERO': {
          const image = images.get(s.mediaId);
          if (!image) break;
          out.push({
            type: s.type,
            heading: textIn(ctx, s.heading),
            subheading: s.subheading ? textIn(ctx, s.subheading) : null,
            image,
            link: linkOf(s.link),
          });
          break;
        }
        case 'BANNER_ROW': {
          const row = s.bannerIds.flatMap((id) => banners.filter((b) => b.id === id));
          if (row.length) out.push({ type: s.type, banners: row });
          break;
        }
        case 'PRODUCT_RAIL': {
          const products = await this.rail(tx, ctx, s.source, s.limit);
          if (products.length) {
            out.push({ type: s.type, heading: textIn(ctx, s.heading), products });
          }
          break;
        }
        case 'CATEGORY_TILES': {
          const categories = await this.tiles(tx, ctx, s.categoryIds);
          if (categories.length) {
            out.push({
              type: s.type,
              heading: s.heading ? textIn(ctx, s.heading) : null,
              categories,
            });
          }
          break;
        }
        case 'TEXT':
          out.push({
            type: s.type,
            html: renderRichText((ctx.language === 'ar' && s.body.ar) || s.body.en),
          });
          break;
        case 'DELIVERY_AREAS':
          // The storefront reads the places themselves from the delivery API, as checkout does.
          out.push({ type: s.type, heading: s.heading ? textIn(ctx, s.heading) : null });
          break;
        case 'FAQ':
          out.push({
            type: s.type,
            heading: s.heading ? textIn(ctx, s.heading) : null,
            items: s.items.map((i) => ({
              question: textIn(ctx, i.question),
              answer: textIn(ctx, i.answer),
            })),
          });
          break;
      }
    }
    return out;
  }

  private async rail(
    tx: Tx,
    ctx: Ctx,
    source: Extract<PageSection, { type: 'PRODUCT_RAIL' }>['source'],
    limit: number,
  ) {
    let filter: Prisma.ProductWhereInput;
    if (source.kind === 'PRODUCTS') {
      filter = { id: { in: source.productIds } };
    } else if (source.kind === 'CATEGORY') {
      const category = await tx.category.findFirst({
        where: { id: source.categoryId, status: 'PUBLISHED', deletedAt: null },
        select: { id: true },
      });
      if (!category) return [];
      const ids = await this.catalog.withDescendants(tx, ctx, category.id);
      filter = { categoryLinks: { some: { categoryId: { in: ids } } } };
    } else {
      const collection = await tx.collection.findFirst({
        where: { id: source.collectionId, status: 'PUBLISHED', deletedAt: null },
        select: { id: true },
      });
      if (!collection) return [];
      filter = { collectionLinks: { some: { collectionId: collection.id } } };
    }
    const rows = await tx.product.findMany({
      where: this.catalog.liveWhere(ctx, [filter]),
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      take: RAIL_CANDIDATES,
      include: { translations: true },
    });
    // Chosen products keep the editor's order.
    if (source.kind === 'PRODUCTS') {
      rows.sort((a, b) => source.productIds.indexOf(a.id) - source.productIds.indexOf(b.id));
    }
    return (await this.catalog.cards(tx, ctx, rows)).slice(0, limit);
  }

  private async tiles(tx: Tx, ctx: Ctx, categoryIds: string[]) {
    const rows = await tx.category.findMany({
      where: { id: { in: categoryIds }, status: 'PUBLISHED', deletedAt: null },
      include: { translations: true },
    });
    const images = await this.catalog.images(
      tx,
      ctx,
      rows.flatMap((r) => (r.mediaAssetId ? [r.mediaAssetId] : [])),
    );
    return categoryIds.flatMap((id) => {
      const row = rows.find((r) => r.id === id);
      const t = row && pick(row.translations, ctx.language);
      if (!row || !t) return [];
      return [
        {
          slug: t.slug,
          name: t.name,
          image: (row.mediaAssetId && images.get(row.mediaAssetId)) || null,
        },
      ];
    });
  }

  /** Live banners of this market, highest priority first. */
  private async bannerViews(tx: Tx, ctx: Ctx, filter: Prisma.BannerWhereInput) {
    const rows = await tx.banner.findMany({
      where: {
        ...filter,
        brandId: ctx.brandId,
        status: 'PUBLISHED',
        AND: [
          { OR: inMarket(ctx) },
          { OR: [{ startsAt: null }, { startsAt: { lte: ctx.now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gt: ctx.now } }] },
        ],
      },
      include: { translations: true },
      orderBy: [{ priority: 'desc' }, { id: 'desc' }],
      // Room for every banner a page of sections can name.
      take: 200,
    });
    const linkOf = await this.links(
      tx,
      ctx,
      rows.flatMap((b) => linkReferences(b.link as ContentLink | null, 'link')),
    );
    const images = await this.catalog.images(
      tx,
      ctx,
      rows.flatMap((b) => [
        b.mediaAssetId,
        ...(b.mobileMediaAssetId ? [b.mobileMediaAssetId] : []),
      ]),
    );
    return rows.flatMap((b) => {
      const image = images.get(b.mediaAssetId);
      if (!image) return [];
      const t = pick(b.translations, ctx.language);
      return [
        {
          id: b.id,
          placement: b.placement,
          heading: t?.heading ?? null,
          subheading: t?.subheading ?? null,
          linkLabel: t?.linkLabel ?? null,
          image,
          mobileImage: (b.mobileMediaAssetId && images.get(b.mobileMediaAssetId)) || null,
          link: linkOf(b.link as ContentLink | null),
        },
      ];
    });
  }

  // ------------------------------------------------------------------ lookups

  /**
   * The live page at an address: this language's address, or the English one of a page that has no
   * translation in this language. A page made for the market wins over one for every market.
   */
  async bySlug(tx: Tx, ctx: Ctx, slug: string, kinds: ContentKind[]) {
    const routes = await tx.contentRoute.findMany({
      where: {
        brandId: ctx.brandId,
        slug,
        kind: { in: kinds },
        language: { in: [ctx.language, REQUIRED_LANGUAGE] },
        OR: inMarket(ctx),
        page: livePage(ctx.now),
      },
      include: {
        page: { select: { id: true, publishedRevision: true, publishAt: true } },
        publishedRevision: { select: { snapshot: true } },
      },
    });
    routes.sort(
      (a, b) =>
        Number(b.language === ctx.language) - Number(a.language === ctx.language) ||
        Number(b.marketId !== null) - Number(a.marketId !== null),
    );
    for (const route of routes) {
      const snapshot = route.publishedRevision.snapshot as unknown as PageSnapshot;
      const translated = snapshot.translations.some((t) => t.language === ctx.language);
      if (route.language === ctx.language || !translated) return { page: route.page, snapshot };
    }
    return null;
  }

  /** Published blog categories, in their order, by id. */
  private async categoriesById(tx: Tx, ctx: Ctx, ids?: string[]) {
    const out = new Map<string, { slug: string; name: string }>();
    if (ids && ids.length === 0) return out;
    const rows = await tx.blogCategory.findMany({
      where: { brandId: ctx.brandId, status: 'PUBLISHED', ...(ids && { id: { in: ids } }) },
      include: { translations: true },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      take: 500,
    });
    for (const row of rows) {
      const t = pick(row.translations, ctx.language);
      if (t) out.set(row.id, { slug: t.slug, name: t.name });
    }
    return out;
  }

  private async blogCategoryId(tx: Tx, ctx: Ctx, slug: string): Promise<string> {
    const all = await this.categoriesById(tx, ctx);
    const found = [...all].find(([, c]) => c.slug === slug);
    if (!found) throw notFound('CATEGORY_NOT_FOUND', 'Category');
    return found[0];
  }

  /** Resolves many links at once; targets that visitors cannot open resolve to null. */
  private async links(
    tx: Tx,
    ctx: Ctx,
    references: readonly { target: string; id: string }[],
  ): Promise<LinkOf> {
    const ids = (target: string) => [
      ...new Set(references.filter((r) => r.target === target).map((r) => r.id)),
    ];
    const slugs = new Map<string, PublicLink>();
    const add = (
      kind: 'CATEGORY' | 'COLLECTION' | 'PRODUCT',
      rows: { id: string; translations: { language: string; slug: string }[] }[],
    ) => {
      for (const row of rows) {
        const t = pick(row.translations, ctx.language);
        if (t) slugs.set(`${kind}:${row.id}`, { kind, slug: t.slug });
      }
    };
    const live = { status: 'PUBLISHED' as const, deletedAt: null };
    const translations = { select: { language: true, slug: true } };
    if (ids('CATEGORY').length) {
      add(
        'CATEGORY',
        await tx.category.findMany({
          where: { id: { in: ids('CATEGORY') }, ...live },
          select: { id: true, translations },
        }),
      );
    }
    if (ids('COLLECTION').length) {
      add(
        'COLLECTION',
        await tx.collection.findMany({
          where: { id: { in: ids('COLLECTION') }, ...live },
          select: { id: true, translations },
        }),
      );
    }
    if (ids('PRODUCT').length) {
      const rows = await tx.product.findMany({
        where: this.catalog.liveWhere(ctx, [{ id: { in: ids('PRODUCT') } }]),
        include: { translations: true },
      });
      for (const card of await this.catalog.cards(tx, ctx, rows)) {
        slugs.set(`PRODUCT:${card.id}`, { kind: 'PRODUCT', slug: card.slug });
      }
    }
    if (ids('PAGE').length) {
      const routes = await tx.contentRoute.findMany({
        where: {
          brandId: ctx.brandId,
          pageId: { in: ids('PAGE') },
          language: { in: [ctx.language, REQUIRED_LANGUAGE] },
          OR: inMarket(ctx),
          page: livePage(ctx.now),
        },
      });
      // English first, so that the response language overwrites it where there is one.
      routes.sort(
        (a, b) => Number(a.language === ctx.language) - Number(b.language === ctx.language),
      );
      for (const r of routes) {
        slugs.set(`PAGE:${r.pageId}`, {
          kind: r.kind === 'BLOG_POST' ? 'BLOG_POST' : 'PAGE',
          slug: r.slug,
        });
      }
    }
    return (link) => {
      if (!link) return null;
      if (link.kind === 'PATH') return { kind: 'PATH', path: link.path };
      if (link.kind === 'EXTERNAL') return { kind: 'EXTERNAL', url: link.url };
      return slugs.get(`${link.kind}:${link.targetId}`) ?? null;
    };
  }

  /** Context from the host, then the cache (keyed by brand, market and language), then the read. */
  private async cached<T>(
    tenant: ResolvedTenant,
    query: ContextQuery,
    resource: string,
    params: Record<string, unknown>,
    load: (tx: Tx, ctx: Ctx) => Promise<T>,
  ): Promise<T> {
    const ctx = await this.access.runPublic(tenant.brand.id, (tx) =>
      this.catalog.context(tx, tenant, query),
    );
    return this.cache.get(publicCacheKey('content', ctx, resource, params), () =>
      this.access.runPublic(ctx.brandId, (tx) => load(tx, ctx)),
    );
  }
}
