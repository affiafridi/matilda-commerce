import { featureOn } from '../../features/feature-catalog';
import { Injectable } from '@nestjs/common';
import {
  type SeoEntity,
  type SeoPageType,
  hreflangCode,
  seoPageTypeSchema,
  slugSchema,
  storefrontPath,
  z,
} from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { REQUIRED_LANGUAGE, type Tx } from '../../catalog/catalog-common';
import { PublicCatalogCache, publicCacheKey } from '../../catalog/public/public-catalog.cache';
import {
  PublicCatalogService,
  publicContextQuery,
  type StorefrontCtx as Ctx,
} from '../../catalog/public/public-catalog.service';
import { PublicContentService } from '../../content/public/public-content.service';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { SeoAccess } from '../seo-common';
import { type MarketPlace, brandPlaces } from '../seo-places';
import { type PlaceSettings, mergeSettings, settingRows, shorten, titleFor } from '../seo-text';
import {
  type JsonLd,
  blogPosting,
  breadcrumb,
  localBusiness,
  organizationData,
  productData,
  faqPage,
} from './structured-data';

export const publicSeoQuery = publicContextQuery
  .extend({ type: seoPageTypeSchema, slug: slugSchema.optional() })
  .refine((q) => q.type === 'HOME' || q.slug, { message: 'Send the slug', path: ['slug'] });
export type PublicSeoQuery = z.infer<typeof publicSeoQuery>;

const notFound = () => new ApiException(404, 'SEO_NOT_FOUND', 'There is no page at this address');

const pick = <T extends { language: string }>(
  rows: readonly T[],
  language: string,
): T | undefined =>
  rows.find((r) => r.language === language) ?? rows.find((r) => r.language === REQUIRED_LANGUAGE);

/** A page of the storefront, whatever it is made from. */
interface Subject {
  type: SeoPageType;
  override: { entity: SeoEntity; id: string } | null;
  name: string;
  seoTitle: string | null;
  seoDescription: string | null;
  summary: string | null;
  category: string | null;
  imageId: string | null;
  /** Its address in each language that has a translation of its own. */
  slugs: Map<string, string | null>;
  /** Whether visitors of that market and language find this same page. */
  availableIn: (tx: Tx, ctx: Ctx) => Promise<boolean>;
  data: (tx: Tx, page: PageFacts) => Promise<JsonLd[]>;
}

interface PageFacts {
  ctx: Ctx;
  place: MarketPlace;
  brandName: string;
  settings: PlaceSettings;
  /** The language the text is really in, which differs when a translation is missing. */
  contentLanguage: string;
  title: string;
  description: string | null;
  url: string;
  /** A path of this site as a full address. */
  absolute: (path: string) => string;
  address: (type: SeoPageType, slug?: string | null) => string;
  images: (tx: Tx, ids: string[]) => Promise<Map<string, ImageFacts>>;
}

interface ImageFacts {
  url: string;
  alt: string;
  width: number | null;
  height: number | null;
}

/**
 * Metadata of one storefront page (Phase 7 step 7.6): title and description from the item or its
 * template, canonical address, language links, social data and structured data. Brand and market
 * come from the host, and only what visitors can open is described.
 */
@Injectable()
export class PublicSeoService {
  private readonly cache = new PublicCatalogCache();

  constructor(
    private readonly access: SeoAccess,
    private readonly catalog: PublicCatalogService,
    private readonly content: PublicContentService,
  ) {}

  async meta(tenant: ResolvedTenant, query: PublicSeoQuery) {
    const ctx = await this.access.runPublic(tenant.brand.id, (tx) =>
      this.catalog.context(tx, tenant, query),
    );
    const params = { type: query.type, slug: query.slug ?? '' };
    return this.cache.get(publicCacheKey('seo', ctx, 'meta', params), () =>
      this.access.runPublic(ctx.brandId, (tx) => this.build(tx, tenant, ctx, query)),
    );
  }

  private async build(tx: Tx, tenant: ResolvedTenant, ctx: Ctx, query: PublicSeoQuery) {
    const brand = await tx.brand.findFirstOrThrow({
      where: { id: ctx.brandId },
      select: { name: true },
    });
    const { markets, originOf } = await brandPlaces(tx, ctx.brandId);
    const place = markets.find((m) => m.id === ctx.marketId);
    if (!place) throw notFound();
    const origin = (market: MarketPlace) => originOf(market.id);
    const at = (market: MarketPlace, language: string, type: SeoPageType, slug?: string | null) =>
      `${origin(market)}${storefrontPath(language, type, slug)}`;

    const subject = await this.subject(tx, ctx, query);
    const translated = subject.slugs.has(ctx.language);
    // Without a translation the page repeats the English one, and says so with its canonical.
    const contentLanguage = translated ? ctx.language : REQUIRED_LANGUAGE;
    const settings = mergeSettings(await settingRows(tx, ctx.brandId), ctx.marketId, ctx.language);
    const override = subject.override
      ? await tx.seoOverride.findFirst({
          where: {
            brandId: ctx.brandId,
            entity: subject.override.entity,
            entityId: subject.override.id,
            language: ctx.language,
          },
        })
      : null;

    const title = titleFor(settings, subject.type, subject.seoTitle, {
      name: subject.name,
      brand: brand.name,
      country: place.country,
      category: subject.category,
    });
    const description =
      subject.seoDescription ?? shorten(subject.summary) ?? settings.defaultDescription;
    const canonical = override?.canonicalPath
      ? `${origin(place)}${override.canonicalPath}`
      : at(place, contentLanguage, subject.type, subject.slugs.get(contentLanguage));
    const index = !override?.noIndex;
    // Language links only belong to a page that is its own canonical and may be indexed.
    const alternates =
      translated && index && !override?.canonicalPath
        ? await this.alternates(tx, tenant, subject, markets, at)
        : [];

    const images = async (inner: Tx, ids: string[]) => {
      const found = await this.catalog.images(inner, ctx, ids);
      return new Map(
        [...found].flatMap(([id, image]) => {
          const path = image.urls.large ?? image.urls.medium ?? image.urls.thumbnail;
          return path
            ? [
                [
                  id,
                  {
                    url: `${origin(place)}${path}`,
                    alt: image.alt,
                    width: image.width,
                    height: image.height,
                  },
                ] as const,
              ]
            : [];
        }),
      );
    };
    const imageId = override?.imageMediaId ?? subject.imageId ?? settings.organization.logoMediaId;
    const image = imageId ? ((await images(tx, [imageId])).get(imageId) ?? null) : null;
    const structuredData = await subject.data(tx, {
      ctx,
      place,
      brandName: brand.name,
      settings,
      contentLanguage,
      title,
      description,
      url: canonical,
      absolute: (path) => `${origin(place)}${path}`,
      address: (type, slug) => at(place, contentLanguage, type, slug),
      images,
    });

    return {
      language: ctx.language,
      type: subject.type,
      title,
      description,
      canonical,
      robots: { index, follow: !override?.noFollow },
      alternates,
      openGraph: {
        type: subject.type === 'BLOG_POST' ? 'article' : 'website',
        siteName: settings.organization.name ?? brand.name,
        locale: hreflangCode(ctx.language, place.iso2).replace('-', '_'),
        title,
        description,
        url: canonical,
        image,
      },
      structuredData,
    };
  }

  // ------------------------------------------------------------------ language links

  private async alternates(
    tx: Tx,
    tenant: ResolvedTenant,
    subject: Subject,
    markets: readonly MarketPlace[],
    at: (m: MarketPlace, language: string, type: SeoPageType, slug?: string | null) => string,
  ) {
    const links: { hreflang: string; url: string; isDefault: boolean }[] = [];
    for (const market of markets) {
      const wanted = market.languages.filter((l) => subject.slugs.has(l.code));
      if (wanted.length === 0) continue;
      const base = await this.catalog.context(
        tx,
        { ...tenant, market: { id: market.id, code: market.code }, language: null },
        {},
      );
      for (const language of wanted) {
        if (!(await subject.availableIn(tx, { ...base, language: language.code }))) continue;
        links.push({
          hreflang: hreflangCode(language.code, market.iso2),
          url: at(market, language.code, subject.type, subject.slugs.get(language.code)),
          isDefault: language.isDefault,
        });
      }
    }
    // The oldest market in its own language answers visitors no link was made for.
    const fallback = links.find((l) => l.isDefault) ?? links[0];
    const out = links.map(({ hreflang, url }) => ({ hreflang, url }));
    return fallback ? [...out, { hreflang: 'x-default', url: fallback.url }] : out;
  }

  // ------------------------------------------------------------------ subjects

  private subject(tx: Tx, ctx: Ctx, query: PublicSeoQuery): Promise<Subject> {
    const slug = query.slug ?? '';
    switch (query.type) {
      case 'HOME':
        return this.home(tx, ctx);
      case 'PRODUCT':
        return this.product(tx, ctx, slug);
      case 'CATEGORY':
        return this.category(tx, ctx, slug);
      case 'COLLECTION':
        return this.collection(tx, ctx, slug);
      case 'PAGE':
      case 'BLOG_POST':
        return this.page(tx, ctx, slug, query.type);
    }
  }

  private async home(tx: Tx, ctx: Ctx): Promise<Subject> {
    const found = await this.content.liveHomepage(tx, ctx);
    const t = found && pick(found.snapshot.translations, ctx.language);
    // The home page is always there: without one written in the content editor it is the brand's
    // designed home, in every language of the market, described by the SEO settings.
    const brand = t
      ? null
      : await tx.brand.findFirstOrThrow({ where: { id: ctx.brandId }, select: { name: true } });
    return {
      type: 'HOME',
      override: found && t ? { entity: 'PAGE', id: found.pageId } : null,
      name: t?.title ?? brand!.name,
      seoTitle: t?.seoTitle ?? null,
      seoDescription: t?.seoDescription ?? null,
      summary: t?.excerpt ?? null,
      category: null,
      imageId: null,
      slugs: new Map(
        found && t
          ? found.snapshot.translations.map((x) => [x.language, null])
          : ctx.languages.map((language) => [language, null]),
      ),
      availableIn: async (inner, other) => {
        const there = await this.content.liveHomepage(inner, other);
        if (!there) return true;
        return there.snapshot.translations.some((x) => x.language === other.language);
      },
      data: async (inner, page) => {
        const { organization } = page.settings;
        const logoId = organization.logoMediaId;
        const logo = logoId
          ? ((await page.images(inner, [logoId])).get(logoId)?.url ?? null)
          : null;
        const branches = organization.localBusinessBranchIds?.length
          ? await inner.branch.findMany({
              where: {
                id: { in: organization.localBusinessBranchIds },
                status: 'ACTIVE',
                markets: { some: { marketId: ctx.marketId, status: 'ACTIVE' } },
              },
              orderBy: { code: 'asc' },
            })
          : [];
        return [
          organizationData(organization, page.brandName, page.url, logo),
          ...branches.map((b) =>
            localBusiness(
              {
                ...b,
                countryIso2: page.place.iso2,
                latitude: b.latitude === null ? null : Number(b.latitude),
                longitude: b.longitude === null ? null : Number(b.longitude),
              },
              page.url,
            ),
          ),
        ];
      },
    };
  }

  private async product(tx: Tx, ctx: Ctx, slug: string): Promise<Subject> {
    const rows = await tx.productTranslation.findMany({
      where: { brandId: ctx.brandId, slug, language: { in: [ctx.language, REQUIRED_LANGUAGE] } },
      select: { productId: true, language: true },
    });
    const productId = await this.owner(
      rows.map((r) => ({ id: r.productId, language: r.language })),
      ctx.language,
      async (id) =>
        !!(await tx.productTranslation.findFirst({
          where: { productId: id, language: ctx.language },
        })),
    );
    const product = productId
      ? await tx.product.findFirst({
          where: { ...this.catalog.liveWhere(ctx), id: productId },
          include: {
            translations: true,
            primaryCategory: { select: { id: true } },
          },
        })
      : null;
    const [card] = product ? await this.catalog.cards(tx, ctx, [product]) : [];
    const t = product && pick(product.translations, ctx.language);
    if (!product || !card || !t) throw notFound();
    const main = await tx.productMedia.findMany({
      where: { productId: product.id },
      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
      select: { mediaAssetId: true },
      take: 8,
    });
    const trail = await this.categoryTrail(tx, ctx, product.primaryCategoryId);
    return {
      type: 'PRODUCT',
      override: { entity: 'PRODUCT', id: product.id },
      name: t.name,
      seoTitle: t.seoTitle,
      seoDescription: t.seoDescription,
      summary: t.shortDescription,
      category: trail.at(-1)?.name ?? null,
      imageId: main[0]?.mediaAssetId ?? null,
      slugs: new Map(product.translations.map((x) => [x.language, x.slug])),
      availableIn: async (inner, other) => {
        const there = await inner.product.findFirst({
          where: { ...this.catalog.liveWhere(other), id: product.id },
          include: { translations: true },
        });
        return !!there && (await this.catalog.cards(inner, other, [there])).length > 0;
      },
      data: async (inner, page) => {
        const found = await page.images(
          inner,
          main.map((m) => m.mediaAssetId),
        );
        const variations =
          product.type === 'VARIABLE' ? await this.catalog.variations(inner, ctx, product.id) : [];
        const variesBy = [
          ...new Set(variations.flatMap((v) => v.choices.map((c) => c.attributeLabel))),
        ];
        const reviewsOn = await featureOn(inner, ctx.brandId, 'reviews');
        const stars = reviewsOn
          ? await inner.productReview.aggregate({
              where: { brandId: ctx.brandId, productId: product.id, status: 'APPROVED' },
              _avg: { rating: true },
              _count: { _all: true },
            })
          : null;
        return [
          productData({
            id: product.id,
            rating:
              stars?._avg.rating && stars._count._all
                ? { average: Math.round(stars._avg.rating * 10) / 10, count: stars._count._all }
                : null,
            name: t.name,
            description: page.description,
            url: page.url,
            brandName: page.brandName,
            images: main.flatMap((m) => found.get(m.mediaAssetId)?.url ?? []),
            price: card.price,
            variesBy,
            variants: variations.map((v) => ({
              name: [t.name, v.choices.map((c) => c.valueLabel).join(', ')]
                .filter(Boolean)
                .join(' - '),
              images: v.image?.urls.large ? [page.absolute(v.image.urls.large)] : [],
              price: v.price,
            })),
          }),
          this.trailData(page, [
            ...trail.map((c) => ({ name: c.name, type: 'CATEGORY' as const, slug: c.slug })),
            { name: t.name, type: 'PRODUCT' as const, slug: null },
          ]),
        ];
      },
    };
  }

  private async category(tx: Tx, ctx: Ctx, slug: string): Promise<Subject> {
    const rows = await tx.categoryTranslation.findMany({
      where: { brandId: ctx.brandId, slug, language: { in: [ctx.language, REQUIRED_LANGUAGE] } },
      select: { categoryId: true, language: true },
    });
    const categoryId = await this.owner(
      rows.map((r) => ({ id: r.categoryId, language: r.language })),
      ctx.language,
      async (id) =>
        !!(await tx.categoryTranslation.findFirst({
          where: { categoryId: id, language: ctx.language },
        })),
    );
    const row = categoryId
      ? await tx.category.findFirst({
          where: { id: categoryId, status: 'PUBLISHED', deletedAt: null },
          include: { translations: true },
        })
      : null;
    const t = row && pick(row.translations, ctx.language);
    if (!row || !t) throw notFound();
    const trail = await this.categoryTrail(tx, ctx, row.id);
    return {
      type: 'CATEGORY',
      override: { entity: 'CATEGORY', id: row.id },
      name: t.name,
      seoTitle: t.seoTitle,
      seoDescription: t.seoDescription,
      summary: t.description,
      category: null,
      imageId: row.mediaAssetId,
      slugs: new Map(row.translations.map((x) => [x.language, x.slug])),
      availableIn: () => Promise.resolve(true),
      data: (_inner, page) =>
        Promise.resolve([
          this.trailData(
            page,
            trail.map((c) => ({ name: c.name, type: 'CATEGORY' as const, slug: c.slug })),
          ),
        ]),
    };
  }

  private async collection(tx: Tx, ctx: Ctx, slug: string): Promise<Subject> {
    const rows = await tx.collectionTranslation.findMany({
      where: { brandId: ctx.brandId, slug, language: { in: [ctx.language, REQUIRED_LANGUAGE] } },
      select: { collectionId: true, language: true },
    });
    const collectionId = await this.owner(
      rows.map((r) => ({ id: r.collectionId, language: r.language })),
      ctx.language,
      async (id) =>
        !!(await tx.collectionTranslation.findFirst({
          where: { collectionId: id, language: ctx.language },
        })),
    );
    const row = collectionId
      ? await tx.collection.findFirst({
          where: { id: collectionId, status: 'PUBLISHED', deletedAt: null },
          include: { translations: true },
        })
      : null;
    const t = row && pick(row.translations, ctx.language);
    if (!row || !t) throw notFound();
    return {
      type: 'COLLECTION',
      override: { entity: 'COLLECTION', id: row.id },
      name: t.name,
      seoTitle: t.seoTitle,
      seoDescription: t.seoDescription,
      summary: t.description,
      category: null,
      imageId: null,
      slugs: new Map(row.translations.map((x) => [x.language, x.slug])),
      availableIn: () => Promise.resolve(true),
      data: (_inner, page) =>
        Promise.resolve([
          this.trailData(page, [{ name: t.name, type: 'COLLECTION' as const, slug: t.slug }]),
        ]),
    };
  }

  private async page(tx: Tx, ctx: Ctx, slug: string, type: 'PAGE' | 'BLOG_POST'): Promise<Subject> {
    const kinds = type === 'PAGE' ? (['PAGE', 'LANDING'] as const) : (['BLOG_POST'] as const);
    const found = await this.content.bySlug(tx, ctx, slug, [...kinds]);
    const t = found && pick(found.snapshot.translations, ctx.language);
    if (!found || !t) throw notFound();
    const { snapshot, page: live } = found;
    const hero = snapshot.sections.find((s) => s.type === 'HERO' && s.visible);
    const category =
      type === 'BLOG_POST' && snapshot.blogCategoryId
        ? await tx.blogCategory.findFirst({
            where: { id: snapshot.blogCategoryId, status: 'PUBLISHED' },
            include: { translations: true },
          })
        : null;
    const imageId = snapshot.coverMediaId ?? (hero?.type === 'HERO' ? hero.mediaId : null);
    return {
      type,
      override: { entity: 'PAGE', id: live.id },
      name: t.title,
      seoTitle: t.seoTitle ?? null,
      seoDescription: t.seoDescription ?? null,
      summary: t.excerpt ?? null,
      category: (category && pick(category.translations, ctx.language)?.name) ?? null,
      imageId,
      slugs: new Map(snapshot.translations.map((x) => [x.language, x.slug ?? null])),
      availableIn: async (inner, other) => {
        const there = snapshot.translations.find((x) => x.language === other.language)?.slug;
        if (!there) return false;
        return (await this.content.bySlug(inner, other, there, [...kinds]))?.page.id === live.id;
      },
      data: async (inner, page) => {
        const trail = this.trailData(page, [
          ...(type === 'BLOG_POST' ? [{ name: 'Blog', type, slug: null }] : []),
          { name: t.title, type, slug: null },
        ]);
        // Only questions shown on the page are described.
        const say = (text: { en: string; ar?: string }) =>
          (ctx.language === 'ar' && text.ar) || text.en;
        const questions = snapshot.sections.flatMap((s) =>
          s.type === 'FAQ' && s.visible
            ? s.items.map((i) => ({ question: say(i.question), answer: say(i.answer) }))
            : [],
        );
        const faq = questions.length ? [faqPage(questions)] : [];
        if (type !== 'BLOG_POST') return [trail, ...faq];
        const image = imageId ? (await page.images(inner, [imageId])).get(imageId) : undefined;
        return [
          blogPosting({
            headline: t.title,
            description: page.description,
            url: page.url,
            publishedAt: live.publishAt?.toISOString() ?? null,
            author: snapshot.authorName,
            publisher: page.settings.organization.name ?? page.brandName,
            image: image?.url ?? null,
          }),
          trail,
          ...faq,
        ];
      },
    };
  }

  // ------------------------------------------------------------------ helpers

  /**
   * Which item an address belongs to: the one named so in this language, else the one named so in
   * English that has no translation of its own.
   */
  private async owner(
    rows: { id: string; language: string }[],
    language: string,
    isTranslated: (id: string) => Promise<boolean>,
  ): Promise<string | null> {
    const own = rows.find((r) => r.language === language);
    if (own) return own.id;
    const english = rows.find((r) => r.language === REQUIRED_LANGUAGE);
    return english && !(await isTranslated(english.id)) ? english.id : null;
  }

  /** The published categories from the top down to `categoryId`. */
  private async categoryTrail(tx: Tx, ctx: Ctx, categoryId: string | null) {
    if (!categoryId) return [];
    const all = await tx.category.findMany({
      where: { brandId: ctx.brandId, status: 'PUBLISHED', deletedAt: null },
      include: { translations: true },
    });
    const trail: { name: string; slug: string }[] = [];
    let current = all.find((c) => c.id === categoryId);
    for (let depth = 0; current && depth < 20; depth += 1) {
      const t = pick(current.translations, ctx.language);
      if (t) trail.unshift({ name: t.name, slug: t.slug });
      const parentId: string | null = current.parentId;
      current = all.find((c) => c.id === parentId);
    }
    return trail;
  }

  /** The home page, then the steps; the last step is the page itself. */
  private trailData(
    page: PageFacts,
    steps: { name: string; type: SeoPageType; slug: string | null }[],
  ): JsonLd {
    return breadcrumb([
      { name: page.brandName, url: page.address('HOME') },
      ...steps.map((s, i) => ({
        name: s.name,
        url: i === steps.length - 1 ? page.url : page.address(s.type, s.slug),
      })),
    ]);
  }
}
