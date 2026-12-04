import { Injectable } from '@nestjs/common';
import {
  type RobotsRule,
  type SeoEntity,
  type SeoPageType,
  type SitemapKind,
  SITEMAP_KINDS,
  robotsRuleSchema,
  storefrontPath,
  z,
} from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { REQUIRED_LANGUAGE, type Tx } from '../../catalog/catalog-common';
import { PublicCatalogCache, publicCacheKey } from '../../catalog/public/public-catalog.cache';
import {
  PublicCatalogService,
  type StorefrontCtx as Ctx,
} from '../../catalog/public/public-catalog.service';
import { PublicContentService } from '../../content/public/public-content.service';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { SeoAccess } from '../seo-common';
import { type MarketPlace, brandPlaces } from '../seo-places';
import { robotsTxt } from './robots-txt';
import { SITEMAP_URL_LIMIT, type SitemapUrl, sitemapIndex, urlSet } from './sitemap-xml';

const FILE = new RegExp(
  `^([a-z]{2})-([a-z]{2,3})-(${SITEMAP_KINDS.join('|')})-([1-9]\\d{0,2})\\.xml$`,
);

type Address = (type: SeoPageType, slug?: string) => string;
interface Item {
  id: string;
  slug: string;
}

const notFound = () => new ApiException(404, 'SITEMAP_NOT_FOUND', 'There is no such sitemap');

/** Published and inside its window, judged by the clock. */
const livePage = (now: Date) => ({
  status: { in: ['PUBLISHED' as const, 'SCHEDULED' as const] },
  publishAt: { lte: now },
  OR: [{ unpublishAt: null }, { unpublishAt: { gt: now } }],
});

/**
 * Sitemaps and robots rules of one host (Phase 7 step 7.8), built on request and cached. A sitemap
 * lists only addresses a visitor can open that are their own canonical and may be indexed: pages
 * in languages they are translated into.
 */
@Injectable()
export class SitemapService {
  private readonly cache = new PublicCatalogCache();

  constructor(
    private readonly access: SeoAccess,
    private readonly catalog: PublicCatalogService,
    private readonly content: PublicContentService,
  ) {}

  /** The index: one entry per market, language, kind and file. */
  index(tenant: ResolvedTenant): Promise<string> {
    return this.access.runPublic(tenant.brand.id, async (tx) => {
      const places = await brandPlaces(tx, tenant.brand.id);
      const hostMarket = tenant.market?.id ?? null;
      const origin = places.originOf(hostMarket);
      const files: string[] = [];
      for (const market of places.hostedBy(hostMarket)) {
        for (const { code } of market.languages) {
          const ctx = await this.contextFor(tx, tenant, market, code);
          for (const kind of SITEMAP_KINDS) {
            const urls = await this.urls(tx, ctx, market, origin, kind);
            const count = Math.ceil(urls.length / SITEMAP_URL_LIMIT);
            for (let n = 1; n <= count; n += 1) {
              files.push(
                `${origin}/sitemaps/${market.iso2.toLowerCase()}-${code}-${kind}-${n}.xml`,
              );
            }
          }
        }
      }
      return sitemapIndex(files);
    });
  }

  file(tenant: ResolvedTenant, name: string): Promise<string> {
    return this.access.runPublic(tenant.brand.id, async (tx) => {
      const [, iso2, language, kind, number] = FILE.exec(name) ?? [];
      const places = await brandPlaces(tx, tenant.brand.id);
      const hostMarket = tenant.market?.id ?? null;
      const market = places.hostedBy(hostMarket).find((m) => m.iso2.toLowerCase() === iso2);
      if (!market || !market.languages.some((l) => l.code === language)) throw notFound();
      const ctx = await this.contextFor(tx, tenant, market, language!);
      const origin = places.originOf(hostMarket);
      const urls = await this.urls(tx, ctx, market, origin, kind as SitemapKind);
      const start = (Number(number) - 1) * SITEMAP_URL_LIMIT;
      const slice = urls.slice(start, start + SITEMAP_URL_LIMIT);
      if (slice.length === 0) throw notFound();
      return urlSet(slice);
    });
  }

  /** A market's own rules, else the brand's, else "everything may be read". */
  robots(tenant: ResolvedTenant): Promise<string> {
    return this.access.runPublic(tenant.brand.id, async (tx) => {
      const brandId = tenant.brand.id;
      const hostMarket = tenant.market?.id ?? null;
      const rows = await tx.seoSetting.findMany({
        where: {
          brandId,
          language: REQUIRED_LANGUAGE,
          OR: [{ marketId: null }, ...(hostMarket ? [{ marketId: hostMarket }] : [])],
        },
        select: { marketId: true, robotsRules: true },
      });
      const rulesOf = (marketId: string | null): RobotsRule[] =>
        z
          .array(robotsRuleSchema)
          .parse(rows.find((r) => r.marketId === marketId)?.robotsRules ?? []);
      const own = hostMarket ? rulesOf(hostMarket) : [];
      const origin = (await brandPlaces(tx, brandId)).originOf(hostMarket);
      return robotsTxt(own.length ? own : rulesOf(null), origin ? `${origin}/sitemap.xml` : null);
    });
  }

  private contextFor(tx: Tx, tenant: ResolvedTenant, market: MarketPlace, language: string) {
    return this.catalog.context(
      tx,
      { ...tenant, market: { id: market.id, code: market.code }, language: null },
      { language },
    );
  }

  private urls(
    tx: Tx,
    ctx: Ctx,
    market: MarketPlace,
    origin: string,
    kind: SitemapKind,
  ): Promise<SitemapUrl[]> {
    return this.cache.get(publicCacheKey('seo', ctx, 'sitemap', { kind, origin }), async () => {
      const address: Address = (type, slug) =>
        `${origin}${storefrontPath(market.iso2, ctx.language, type, slug)}`;
      switch (kind) {
        case 'pages':
          return this.pages(tx, ctx, address);
        case 'posts':
          return this.routes(tx, ctx, ['BLOG_POST'], (slug) => address('BLOG_POST', slug));
        case 'products':
          return this.items(tx, ctx, 'PRODUCT', await this.products(tx, ctx), (slug) =>
            address('PRODUCT', slug),
          );
        case 'categories':
          return this.items(tx, ctx, 'CATEGORY', await this.categories(tx, ctx), (slug) =>
            address('CATEGORY', slug),
          );
        case 'collections':
          return this.items(tx, ctx, 'COLLECTION', await this.collections(tx, ctx), (slug) =>
            address('COLLECTION', slug),
          );
      }
    });
  }

  private async categories(tx: Tx, ctx: Ctx): Promise<Item[]> {
    const rows = await tx.categoryTranslation.findMany({
      where: {
        brandId: ctx.brandId,
        language: ctx.language,
        category: { status: 'PUBLISHED', deletedAt: null },
      },
      orderBy: { slug: 'asc' },
      select: { categoryId: true, slug: true },
    });
    return rows.map((r) => ({ id: r.categoryId, slug: r.slug }));
  }

  private async collections(tx: Tx, ctx: Ctx): Promise<Item[]> {
    const rows = await tx.collectionTranslation.findMany({
      where: {
        brandId: ctx.brandId,
        language: ctx.language,
        collection: { status: 'PUBLISHED', deletedAt: null },
      },
      orderBy: { slug: 'asc' },
      select: { collectionId: true, slug: true },
    });
    return rows.map((r) => ({ id: r.collectionId, slug: r.slug }));
  }

  /** Live products with their own translation that have a price in this market. */
  private async products(tx: Tx, ctx: Ctx): Promise<Item[]> {
    const rows = await tx.product.findMany({
      where: this.catalog.liveWhere(ctx, [{ translations: { some: { language: ctx.language } } }]),
      orderBy: { id: 'asc' },
      select: {
        id: true,
        type: true,
        translations: { where: { language: ctx.language }, select: { slug: true } },
      },
    });
    const prices = await tx.marketPrice.findMany({
      where: { brandId: ctx.brandId, marketId: ctx.marketId, currencyCode: ctx.currency },
      select: { productId: true, variationId: true },
    });
    const variations = await tx.variation.findMany({
      where: { brandId: ctx.brandId, active: true, deletedAt: null },
      select: { id: true, productId: true },
    });
    const pricedProducts = new Set(prices.map((p) => p.productId));
    const pricedVariations = new Set(prices.map((p) => p.variationId));
    const variable = new Set(
      variations.filter((v) => pricedVariations.has(v.id)).map((v) => v.productId),
    );
    return rows
      .filter((p) => (p.type === 'VARIABLE' ? variable : pricedProducts).has(p.id))
      .map((p) => ({ id: p.id, slug: p.translations[0]!.slug }));
  }

  private async pages(tx: Tx, ctx: Ctx, address: Address): Promise<SitemapUrl[]> {
    const out: SitemapUrl[] = [];
    const home = await this.content.liveHomepage(tx, ctx);
    if (home?.snapshot.translations.some((t) => t.language === ctx.language)) {
      const item = { id: home.pageId, slug: '' };
      out.push(...(await this.items(tx, ctx, 'PAGE', [item], () => address('HOME'))));
    }
    const posts = await this.routes(tx, ctx, ['BLOG_POST'], (slug) => address('BLOG_POST', slug));
    if (posts.length) out.push({ loc: address('BLOG_POST') });
    const pages = await this.routes(tx, ctx, ['PAGE', 'LANDING'], (slug) => address('PAGE', slug));
    return [...out, ...pages];
  }

  /** Published pages by their own address in this language; the market's own page wins. */
  private async routes(
    tx: Tx,
    ctx: Ctx,
    kinds: ('PAGE' | 'LANDING' | 'BLOG_POST')[],
    url: (slug: string) => string,
  ): Promise<SitemapUrl[]> {
    const routes = await tx.contentRoute.findMany({
      where: {
        brandId: ctx.brandId,
        kind: { in: kinds },
        language: ctx.language,
        OR: [{ marketId: null }, { marketId: ctx.marketId }],
        page: livePage(ctx.now),
      },
      orderBy: { slug: 'asc' },
      select: {
        slug: true,
        marketId: true,
        pageId: true,
        publishedRevision: { select: { createdAt: true } },
      },
    });
    const bySlug = new Map<string, (typeof routes)[number]>();
    for (const r of routes) if (r.marketId || !bySlug.has(r.slug)) bySlug.set(r.slug, r);
    const chosen = [...bySlug.values()];
    const dates = new Map(chosen.map((r) => [r.pageId, r.publishedRevision.createdAt]));
    const items = chosen.map((r) => ({ id: r.pageId, slug: r.slug }));
    return this.items(tx, ctx, 'PAGE', items, url, dates);
  }

  /** Leaves out what staff keep out of search, or point at another address. */
  private async items(
    tx: Tx,
    ctx: Ctx,
    entity: SeoEntity,
    rows: Item[],
    url: (slug: string) => string,
    dates?: Map<string, Date>,
  ): Promise<SitemapUrl[]> {
    if (rows.length === 0) return [];
    const hidden = await tx.seoOverride.findMany({
      where: {
        brandId: ctx.brandId,
        entity,
        language: ctx.language,
        OR: [{ noIndex: true }, { canonicalPath: { not: null } }],
      },
      select: { entityId: true },
    });
    const skip = new Set(hidden.map((h) => h.entityId));
    return rows
      .filter((r) => !skip.has(r.id))
      .map((r) => ({ loc: url(r.slug), lastModified: dates?.get(r.id) ?? null }));
  }
}
