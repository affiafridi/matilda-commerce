import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import sharp from 'sharp';
import request from 'supertest';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { hashToken } from '../../common/security/tokens';
import { loadEnv } from '../../config/env';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import { TenantResolver } from '../tenancy/tenant-resolver.service';
import { PublicSeoService } from './public/public-seo.service';
import { VisitorPathsService } from './redirects/visitor-paths.service';

/**
 * SEO (Phase 7 step 7.6): title templates and brand facts, overrides, public metadata with
 * canonical addresses, language links and structured data, and the content checks. Step 7.7:
 * redirects, slug changes and the log of missing addresses.
 */

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

const doc = (value: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
});
const text = (value: string) => ({ type: 'TEXT', body: { en: doc(value) } });
const page = (slug: string, body = 'Hello', over: Record<string, unknown> = {}) => ({
  kind: 'PAGE',
  translations: [{ language: 'en', title: slug, slug }],
  sections: [text(body)],
  ...over,
});

describe('SEO (HTTP + database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let mediaDir = '';
  let token = '';
  let csrf = '';
  let counter = 0;
  const id = { brandA: '', brandB: '', ae: '', ksa: '', marketB: '' };

  const admin = (method: Method, url: string, body?: object) => {
    const req = request(app.getHttpServer())
      [method](`${API}/${url}`)
      .set('Cookie', `matilda_staff=${token}`)
      .set('Origin', ORIGIN)
      .set('X-CSRF-Token', csrf);
    return body ? req.send(body) : req;
  };
  const A = (rest: string) => `${id.brandA}/content/${rest}`;
  const S = (rest: string) => `${id.brandA}/seo/${rest}`;

  /** What a visitor of `host` sees now; the 30 second cache is emptied first. */
  const visit = (url: string, host = 'alpha.test') => {
    app.get(PublicSeoService)['cache'].clear();
    return read(url, host);
  };
  const read = (url: string, host = 'alpha.test') =>
    request(app.getHttpServer()).get(`/api/v1/seo/meta?${url}`).set('Host', host);

  const asPlatform = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, PLATFORM, fn);

  async function made(url: string, body: object): Promise<string> {
    const res = await admin('post', url, body);
    expect(res.body).toHaveProperty('id');
    return res.body.id as string;
  }
  async function ok(method: Method, url: string, body: object = {}) {
    const res = await admin(method, url, body);
    expect({ url, failed: res.status >= 300 && res.body }).toEqual({ url, failed: false });
    return res.body;
  }
  async function published(body: object, brandId = id.brandA): Promise<string> {
    const pageId = await made(`${brandId}/content/pages`, body);
    await ok('post', `${brandId}/content/pages/${pageId}/publish`);
    return pageId;
  }

  async function upload(): Promise<string> {
    const file = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r: 10, g: 90, b: 120 } },
    })
      .jpeg()
      .toBuffer();
    const res = await admin('post', `${id.brandA}/catalog/media`)
      .attach('file', file, 'x.jpg')
      .field('altText', 'A picture');
    expect(res.status).toBe(201);
    return res.body.id as string;
  }

  const catalog = (rest: string) => `${id.brandA}/catalog/${rest}`;
  const price = (marketId: string, regular = 15000, variationId?: string) => ({
    marketId,
    currency: 'AED',
    regular,
    ...(variationId && { variationId }),
  });

  async function product(name: string, over: object = {}, publish = true): Promise<string> {
    const productId = await made(catalog('products'), {
      type: 'SIMPLE',
      translations: [{ language: 'en', name, ...over }],
    });
    await ok('put', catalog(`products/${productId}/availability`), {
      marketIds: [id.ae, id.ksa],
      branchIds: [],
    });
    await ok('put', catalog(`products/${productId}/prices`), {
      prices: [price(id.ae), price(id.ksa)],
    });
    if (publish) await ok('post', catalog(`products/${productId}/publish`));
    return productId;
  }

  const category = (slug: string, status: 'PUBLISHED' | 'DRAFT') =>
    asPlatform(async (tx) => {
      const row = await tx.category.create({ data: { brandId: id.brandA, status } });
      await tx.categoryTranslation.create({
        data: { brandId: id.brandA, categoryId: row.id, language: 'en', name: slug, slug },
      });
      return row.id;
    });

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
    mediaDir = mkdtempSync(path.join(tmpdir(), 'matilda-media-'));
    process.env.MEDIA_LOCAL_DIR = mediaDir;
    process.env.DATABASE_URL = testAppUrl();
    owner = createPool(testOwnerUrl());
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testOwnerUrl() }) });
    await seed(db, 'reference');
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () =>
          Promise.resolve({
            totalHits: 1,
            timeToExpire: 0,
            isBlocked: false,
            timeToBlockExpire: 0,
          }),
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, loadEnv());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await owner.end();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    await owner.query('TRUNCATE customer, staff_user, brand, branch, role, auth_attempt CASCADE');
    await resetAuditLog(owner);
    await seed(db, 'reference');
    app.get(TenantResolver).invalidateAll();
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const sa = await db.country.upsert({
      where: { iso2: 'SA' },
      update: {},
      create: { iso2: 'SA', iso3: 'SAU', name: 'Saudi Arabia' },
    });
    await asPlatform(async (tx) => {
      const a = await tx.brand.create({ data: { slug: 'alpha', name: 'Alpha' } });
      const b = await tx.brand.create({ data: { slug: 'beta', name: 'Beta' } });
      const market = async (brandId: string, countryId: string, code: string) => {
        const m = await tx.market.create({
          data: { brandId, countryId, code, timezone: 'Asia/Dubai', status: 'ACTIVE' },
        });
        await tx.marketCurrency.create({
          data: { marketId: m.id, currencyCode: 'AED', isDefault: true },
        });
        await tx.marketLanguage.createMany({
          data: [
            { marketId: m.id, languageCode: 'en', isDefault: true, sortOrder: 0 },
            { marketId: m.id, languageCode: 'ar', isDefault: false, sortOrder: 1 },
          ],
        });
        return m.id;
      };
      id.brandA = a.id;
      id.brandB = b.id;
      id.ae = await market(a.id, ae.id, 'ae');
      id.ksa = await market(a.id, sa.id, 'ksa');
      id.marketB = await market(b.id, ae.id, 'ae');
      await tx.brandDomain.createMany({
        data: [
          { brandId: a.id, hostname: 'alpha.test', marketId: id.ae, isPrimary: true },
          { brandId: a.id, hostname: 'alpha-ksa.test', marketId: id.ksa, isPrimary: false },
          { brandId: a.id, hostname: 'alpha-all.test', isPrimary: false },
          { brandId: b.id, hostname: 'beta.test', marketId: id.marketB, isPrimary: true },
        ],
      });
    });
    const staff = await db.staffUser.create({
      data: {
        email: `content-${++counter}@example.test`,
        fullName: 'content',
        status: 'ACTIVE',
        passwordHash: 'fixture-no-login',
        mfaEnrolledAt: new Date(),
      },
    });
    const permissions = [
      'cms.view',
      'cms.edit',
      'cms.publish',
      'products.view',
      'products.create',
      'products.edit',
      'products.publish',
      'pricing.edit',
      'media.manage',
      'taxonomy.manage',
      'seo.view',
      'seo.edit',
    ];
    const role = await db.role.create({
      data: {
        name: `content ${++counter}`,
        kind: 'CUSTOM',
        permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
      },
    });
    for (const brandId of [id.brandA, id.brandB]) {
      await db.staffRoleAssignment.create({
        data: { staffUserId: staff.id, roleId: role.id, brandId },
      });
    }
    token = randomBytes(24).toString('hex');
    csrf = randomBytes(24).toString('hex');
    await db.staffSession.create({
      data: {
        staffUserId: staff.id,
        tokenHash: hashToken(token),
        csrfHash: hashToken(csrf),
        idleExpiresAt: new Date(Date.now() + 3_600_000),
        absoluteExpiresAt: new Date(Date.now() + 3_600_000),
        mfaVerifiedAt: new Date(),
        stepUpUntil: new Date(Date.now() + 3_600_000),
      },
    });
  });

  const meta = async (query: string, host = 'alpha.test') => {
    const res = await visit(query, host);
    expect({ query, status: res.status, code: res.body.code }).toEqual({
      query,
      status: 200,
      code: undefined,
    });
    return res.body;
  };
  const settings = (over: object = {}) => ({
    titleTemplates: {},
    defaultDescription: null,
    organization: null,
    baseUpdatedAt: null,
    ...over,
  });
  const staffFor = async (permissions: string[], marketId?: string) => {
    const user = await db.staffUser.create({
      data: {
        email: `other-${++counter}@example.test`,
        fullName: 'other',
        status: 'ACTIVE',
        passwordHash: 'fixture-no-login',
        mfaEnrolledAt: new Date(),
      },
    });
    const role = await db.role.create({
      data: {
        name: `other ${++counter}`,
        kind: 'CUSTOM',
        permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
      },
    });
    await db.staffRoleAssignment.create({
      data: { staffUserId: user.id, roleId: role.id, brandId: id.brandA, marketId },
    });
    const session = randomBytes(24).toString('hex');
    const forgery = randomBytes(24).toString('hex');
    await db.staffSession.create({
      data: {
        staffUserId: user.id,
        tokenHash: hashToken(session),
        csrfHash: hashToken(forgery),
        idleExpiresAt: new Date(Date.now() + 3_600_000),
        absoluteExpiresAt: new Date(Date.now() + 3_600_000),
        mfaVerifiedAt: new Date(),
      },
    });
    return (method: Method, url: string, payload?: object) => {
      const req = request(app.getHttpServer())
        [method](`${API}/${url}`)
        .set('Cookie', `matilda_staff=${session}`)
        .set('Origin', ORIGIN)
        .set('X-CSRF-Token', forgery);
      return payload ? req.send(payload) : req;
    };
  };

  it('titles a product from the templates, unless one was typed for it', async () => {
    const cakes = await category('cakes', 'PUBLISHED');
    const rose = await product('Rose Cake', { shortDescription: 'A cake with roses.' });
    await asPlatform((tx) =>
      tx.product.update({ where: { id: rose }, data: { primaryCategoryId: cakes } }),
    );
    expect((await meta('type=PRODUCT&slug=rose-cake')).title).toBe('Rose Cake | Alpha');
    await ok(
      'put',
      S('settings/en'),
      settings({ titleTemplates: { PRODUCT: '{name} - {brand}' } }),
    );
    await ok(
      'put',
      S(`settings/en?marketId=${id.ksa}`),
      settings({ titleTemplates: { PRODUCT: '{name} in {country}' } }),
    );
    const uae = await meta('type=PRODUCT&slug=rose-cake');
    expect(uae).toMatchObject({
      title: 'Rose Cake - Alpha',
      description: 'A cake with roses.',
      canonical: 'https://alpha.test/ae/en/products/rose-cake',
      robots: { index: true, follow: true },
      openGraph: { siteName: 'Alpha', locale: 'en_AE' },
    });
    expect((await meta('type=PRODUCT&slug=rose-cake', 'alpha-ksa.test')).title).toBe(
      'Rose Cake in Saudi Arabia',
    );
    expect(uae.structuredData).toMatchObject([
      { '@type': 'Product', offers: { priceCurrency: 'AED', price: '150.00' } },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { name: 'Alpha', item: 'https://alpha.test/ae/en' },
          { name: 'cakes', item: 'https://alpha.test/ae/en/categories/cakes' },
          { name: 'Rose Cake', item: 'https://alpha.test/ae/en/products/rose-cake' },
        ],
      },
    ]);
    const listing = await meta('type=CATEGORY&slug=cakes');
    expect(listing).toMatchObject({
      title: 'cakes | Alpha',
      canonical: 'https://alpha.test/ae/en/categories/cakes',
    });
  });

  it('links the languages and markets that really have the page', async () => {
    const rose = await product('Rose Cake');
    const lone = await meta('type=PRODUCT&slug=rose-cake&language=ar');
    expect(lone).toMatchObject({
      language: 'ar',
      canonical: 'https://alpha.test/ae/en/products/rose-cake',
      alternates: [],
    });
    await ok('put', catalog(`products/${rose}/translations/ar`), {
      name: 'كعكة الورد',
      slug: 'kaka',
    });
    const arabic = await meta('type=PRODUCT&slug=kaka&language=ar');
    expect(arabic.canonical).toBe('https://alpha.test/ae/ar/products/kaka');
    expect(arabic.alternates.map((a: { hreflang: string }) => a.hreflang)).toEqual([
      'en-AE',
      'ar-AE',
      'en-SA',
      'ar-SA',
      'x-default',
    ]);
    expect(arabic.alternates[2].url).toBe('https://alpha-ksa.test/sa/en/products/rose-cake');
    expect(arabic.alternates.at(-1).url).toBe('https://alpha.test/ae/en/products/rose-cake');
    // No longer sold in the other market: the link to it goes.
    await ok('put', catalog(`products/${rose}/availability`), {
      marketIds: [id.ae],
      branchIds: [],
    });
    const after = await meta('type=PRODUCT&slug=rose-cake');
    expect(after.alternates.map((a: { hreflang: string }) => a.hreflang)).toEqual([
      'en-AE',
      'ar-AE',
      'x-default',
    ]);
    expect((await visit('type=PRODUCT&slug=rose-cake', 'alpha-ksa.test')).status).toBe(404);
    expect((await visit('type=PRODUCT&slug=rose-cake', 'beta.test')).status).toBe(404);
  });

  it('describes a product with variations as a group', async () => {
    const label = (text: string) => ({ language: 'en', label: text });
    const attribute = (await ok('post', catalog('attributes'), {
      key: 'size',
      translations: [label('Size')],
      values: ['small', 'large'].map((key, sortOrder) => ({
        key,
        sortOrder,
        translations: [label(key)],
      })),
    })) as { id: string; values: { id: string }[] };
    const cake = await made(catalog('products'), {
      type: 'VARIABLE',
      translations: [{ language: 'en', name: 'Tall Cake' }],
    });
    await ok('put', catalog(`products/${cake}/attributes`), {
      attributes: [
        {
          attributeId: attribute.id,
          drivesVariations: true,
          valueIds: attribute.values.map((v) => v.id),
        },
      ],
    });
    const variations = (await ok('post', catalog(`products/${cake}/variations/generate`), {
      skuPrefix: 'TALL',
    })) as { id: string }[];
    await ok('put', catalog(`products/${cake}/availability`), {
      marketIds: [id.ae],
      branchIds: [],
    });
    await ok('put', catalog(`products/${cake}/prices`), {
      prices: variations.map((v, i) => price(id.ae, 10000 * (i + 1), v.id)),
    });
    await ok('post', catalog(`products/${cake}/publish`));
    const seen = await meta('type=PRODUCT&slug=tall-cake');
    expect(seen.structuredData[0]).toMatchObject({
      '@type': 'ProductGroup',
      productGroupID: cake,
      variesBy: ['Size'],
      hasVariant: [
        { name: 'Tall Cake - small', offers: { price: '100.00' } },
        { name: 'Tall Cake - large', offers: { price: '200.00' } },
      ],
    });
  });

  it('lets an override move the canonical address or hide a page', async () => {
    const rose = await product('Rose Cake');
    const media = await upload();
    await ok('put', S(`overrides/PRODUCT/${rose}/en`), {
      canonicalPath: '/ae/en/products/other',
      noFollow: true,
      imageMediaId: media,
    });
    const moved = await meta('type=PRODUCT&slug=rose-cake');
    expect(moved).toMatchObject({
      canonical: 'https://alpha.test/ae/en/products/other',
      robots: { index: true, follow: false },
      alternates: [],
    });
    expect(moved.openGraph.image.url).toContain(`https://alpha.test/api/v1/media/${id.brandA}/`);
    await ok('put', S(`overrides/PRODUCT/${rose}/en`), { noIndex: true });
    expect(await meta('type=PRODUCT&slug=rose-cake')).toMatchObject({
      canonical: 'https://alpha.test/ae/en/products/rose-cake',
      robots: { index: false, follow: true },
      alternates: [],
    });
    expect((await admin('get', S(`overrides/PRODUCT/${rose}`))).body.items).toHaveLength(1);

    const local = await staffFor(['seo.view', 'seo.edit'], id.ae);
    expect((await local('put', S(`overrides/PRODUCT/${rose}/en`), {})).status).toBe(403);
    expect((await admin('put', S(`overrides/PRODUCT/${id.brandB}/en`), {})).status).toBe(404);
    expect(
      (await admin('put', S(`overrides/PRODUCT/${rose}/en`), { canonicalPath: '//evil.test' }))
        .status,
    ).toBe(400);
  });

  it('keeps settings within the staff scope and refuses clashes and strangers', async () => {
    const first = await ok('put', S('settings/en'), settings());
    const stale = await admin('put', S('settings/en'), settings());
    expect(stale.body.code).toBe('DRAFT_CHANGED');
    await ok('put', S('settings/en'), settings({ baseUpdatedAt: first.updatedAt }));
    const local = await staffFor(['seo.view', 'seo.edit'], id.ae);
    expect((await local('put', S('settings/en'), settings())).status).toBe(403);
    expect((await local('put', S(`settings/en?marketId=${id.ae}`), settings())).status).toBe(200);
    expect((await local('get', S(`settings?marketId=${id.ksa}`))).status).toBe(403);
    expect((await local('get', S('issues'))).status).toBe(403);
    expect((await local('get', S(`issues?marketId=${id.ae}`))).status).toBe(200);
    const editorOnly = await staffFor(['seo.view']);
    expect((await editorOnly('put', S('settings/ar'), settings())).status).toBe(403);
    const bad = await admin('put', S(`settings/ar?marketId=${id.marketB}`), settings());
    expect(bad.status).toBe(422);
    const stranger = await admin(
      'put',
      S('settings/ar'),
      settings({ organization: { localBusinessBranchIds: [id.brandB] } }),
    );
    expect(stranger.body.errors[0].path).toBe('organization.localBusinessBranchIds.0');
    const template = await admin(
      'put',
      S('settings/ar'),
      settings({ titleTemplates: { HOME: '{name}' } }),
    );
    expect(template.status).toBe(400);
  });

  it('describes the homepage, pages and posts as published', async () => {
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const branch = (code: string) =>
      asPlatform(async (tx) => {
        const row = await tx.branch.create({
          data: { code, name: code, countryId: ae.id, timezone: 'Asia/Dubai', city: 'Dubai' },
        });
        await tx.branchMarket.create({
          data: { branchId: row.id, marketId: id.ae, countryId: ae.id },
        });
        return row.id;
      });
    const shop = await branch(`shop-${counter}`);
    await branch(`kitchen-${counter}`);
    await ok(
      'put',
      S('settings/en'),
      settings({
        defaultDescription: 'Flowers in Dubai.',
        organization: { phone: '+971 4 000 0000', localBusinessBranchIds: [shop] },
      }),
    );
    await published({
      kind: 'HOMEPAGE',
      translations: [{ language: 'en', title: 'Home' }],
      sections: [text('Hi')],
    });
    const home = await meta('type=HOME');
    expect(home).toMatchObject({
      title: 'Alpha',
      description: 'Flowers in Dubai.',
      canonical: 'https://alpha.test/ae/en',
    });
    expect(home.structuredData).toMatchObject([
      { '@type': 'Organization', contactPoint: { telephone: '+971 4 000 0000' } },
      { '@type': 'LocalBusiness', name: `shop-${counter}` },
    ]);
    expect(home.structuredData).toHaveLength(2);

    const about = await published(page('about'));
    await ok('patch', A(`pages/${about}`), {
      draftVersion: 1,
      translations: [{ language: 'en', title: 'Unapproved', slug: 'about', seoTitle: 'Secret' }],
    });
    expect((await meta('type=PAGE&slug=about')).title).toBe('about | Alpha');
    await published(page('news', 'x', { kind: 'BLOG_POST', authorName: 'Editor' }));
    const post = await meta('type=BLOG_POST&slug=news');
    expect(post.canonical).toBe('https://alpha.test/ae/en/blog/news');
    expect(post.openGraph.type).toBe('article');
    expect(post.structuredData).toMatchObject([
      { '@type': 'BlogPosting', author: { name: 'Editor' } },
      { itemListElement: [{ name: 'Alpha' }, { item: 'https://alpha.test/ae/en/blog' }, {}] },
    ]);
    expect((await visit('type=PAGE&slug=news')).status).toBe(404);
    expect((await visit('type=PAGE')).status).toBe(400);
  });

  it('reports what the published site lacks', async () => {
    const long = 'A very long product name that will not fit in the result of a search engine';
    const rose = await product(long);
    await product('Twin', { seoTitle: 'Same', seoDescription: 'Same text' });
    await product('Twin two', { seoTitle: 'Same', seoDescription: 'Same text' });
    await product('Unpublished', {}, false);
    const draft = await made(A('pages'), page('help'));
    await ok('put', A('menus/HEADER'), {
      items: [{ label: { en: 'Help' }, link: { kind: 'PAGE', targetId: draft } }],
      baseUpdatedAt: null,
    });
    await ok('post', A('menus/HEADER/publish'));
    const report = (await admin('get', S('issues?pageSize=100'))).body;
    expect(report.checked).toBe(3);
    expect(report.counts).toEqual({
      TITLE_TOO_LONG: 1,
      DESCRIPTION_MISSING: 1,
      TITLE_DUPLICATE: 2,
      DESCRIPTION_DUPLICATE: 2,
      BROKEN_LINK: 1,
    });
    const broken = await admin('get', S('issues?code=BROKEN_LINK'));
    expect(broken.body).toMatchObject({ total: 1, items: [{ type: 'MENU', name: 'HEADER' }] });
    const arabic = (await admin('get', S('issues?language=ar'))).body;
    expect(arabic.counts.TRANSLATION_MISSING).toBe(3);
    await ok('put', S(`overrides/PRODUCT/${rose}/en`), { noIndex: true });
    expect((await admin('get', S('issues'))).body.counts.TITLE_TOO_LONG).toBeUndefined();
  });

  it('reports pictures without alternative text', async () => {
    const media = await upload();
    const banner = await made(A('banners'), {
      placement: 'ANNOUNCEMENT',
      translations: [{ language: 'en', heading: 'News' }],
      mediaId: media,
    });
    await ok('post', A(`banners/${banner}/publish`));
    expect((await admin('get', S('issues'))).body.counts.IMAGE_ALT_MISSING).toBeUndefined();
    expect((await admin('get', S('issues?language=ar'))).body.counts).toEqual({
      IMAGE_ALT_MISSING: 1,
    });
  });

  // ------------------------------------------------------------------ redirects and 404s (7.7)

  const R = (rest = '') => `${id.brandA}/redirects${rest}`;
  const lookup = async (path: string, host = 'alpha.test') => {
    const res = await request(app.getHttpServer())
      .get(`/api/v1/seo/redirect?path=${encodeURIComponent(path)}`)
      .set('Host', host);
    expect(res.status).toBe(200);
    return res.body.redirect as { to: string; status: number } | null;
  };
  const report = (body: object, host = 'alpha.test') =>
    request(app.getHttpServer()).post('/api/v1/seo/not-found').set('Host', host).send(body);
  const activeRedirects = async () =>
    (await admin('get', R('?active=true&pageSize=100'))).body.items as {
      fromPath: string;
      to: string;
      source: string;
    }[];
  const rename = (productId: string, slug: string, language = 'en') =>
    ok('put', catalog(`products/${productId}/translations/${language}`), { name: slug, slug });

  it('redirects every old address of a renamed product, without chains or loops', async () => {
    const rose = await product('Rose');
    await rename(rose, 'red-rose');
    const to = { to: '/ae/en/products/red-rose', status: 301 };
    expect(await lookup('/ae/en/products/rose')).toEqual(to);
    expect(await lookup('/ae/en/products/rose/?utm=1')).toEqual(to);
    // Languages without a translation of their own, and the other market, move as well.
    expect((await lookup('/ae/ar/products/rose'))?.to).toBe('/ae/ar/products/red-rose');
    expect((await lookup('/sa/en/products/rose'))?.to).toBe('/sa/en/products/red-rose');
    expect(await lookup('/ae/en/products/rose', 'beta.test')).toBeNull();

    await rename(rose, 'scarlet');
    expect((await lookup('/ae/en/products/rose'))?.to).toBe('/ae/en/products/scarlet');
    expect((await lookup('/ae/en/products/red-rose'))?.to).toBe('/ae/en/products/scarlet');
    // Back to the first name: that address is in use again and leads nowhere else.
    await rename(rose, 'rose');
    expect(await lookup('/ae/en/products/rose')).toBeNull();
    expect((await lookup('/ae/en/products/scarlet'))?.to).toBe('/ae/en/products/rose');
    expect((await lookup('/ae/en/products/red-rose'))?.to).toBe('/ae/en/products/rose');
    expect((await activeRedirects()).every((r) => r.source === 'SLUG_CHANGE')).toBe(true);
  });

  it('follows translations being added and removed', async () => {
    const rose = await product('Rose');
    await rename(rose, 'ورد', 'ar');
    const moved = await lookup('/ae/ar/products/rose');
    expect(moved?.to).toBe(`/ae/ar/products/${encodeURIComponent('ورد')}`);
    expect(await lookup('/ae/en/products/rose')).toBeNull();
    const removed = await admin('delete', catalog(`products/${rose}/translations/ar`));
    expect(removed.status).toBeLessThan(300);
    expect((await lookup('/ae/ar/products/ورد'))?.to).toBe('/ae/ar/products/rose');
    expect(await lookup('/ae/ar/products/rose')).toBeNull();
  });

  it('redirects renamed categories, pages and posts', async () => {
    const cakes = await made(catalog('categories'), {
      translations: [{ language: 'en', name: 'Cakes' }],
    });
    await ok('put', catalog(`categories/${cakes}/translations/en`), {
      name: 'Bakes',
      slug: 'bakes',
    });
    expect((await lookup('/ae/en/categories/cakes'))?.to).toBe('/ae/en/categories/bakes');

    const draft = await made(A('pages'), page('help', 'x', { marketId: id.ae }));
    await ok('post', A(`pages/${draft}/publish`));
    await ok('patch', A(`pages/${draft}`), {
      draftVersion: 1,
      translations: [{ language: 'en', title: 'Support', slug: 'support' }],
    });
    // Nothing moves until the new address is published.
    expect(await lookup('/ae/en/pages/help')).toBeNull();
    await ok('post', A(`pages/${draft}/unpublish`));
    await ok('post', A(`pages/${draft}/publish`));
    expect((await lookup('/ae/en/pages/help'))?.to).toBe('/ae/en/pages/support');
    expect(await lookup('/sa/en/pages/help')).toBeNull();

    const post = await made(A('pages'), page('news', 'x', { kind: 'BLOG_POST' }));
    await ok('post', A(`pages/${post}/publish`));
    await ok('patch', A(`pages/${post}`), {
      draftVersion: 1,
      translations: [{ language: 'en', title: 'Story', slug: 'story' }],
    });
    await ok('post', A(`pages/${post}/publish`));
    expect((await lookup('/sa/ar/blog/news'))?.to).toBe('/sa/ar/blog/story');
  });

  it('keeps hand made redirects sound and within the staff scope', async () => {
    const add = (fromPath: string, to: string, status = 301) =>
      admin('post', R(), { fromPath, to, status });
    const old = await add('/product/old-rose/', '/ae/en/products/rose?ref=old');
    expect(old.status).toBe(201);
    expect(old.body).toMatchObject({ fromPath: '/product/old-rose', source: 'MANUAL', hits: 0 });
    expect((await add('/product/old-rose', '/x')).body.code).toBe('REDIRECT_EXISTS');
    expect((await add('/a/', '/a')).body.code).toBe('REDIRECT_LOOP');
    expect((await add('/', '/x')).status).toBe(422);
    expect((await add('//evil.test', '/x')).status).toBe(400);
    expect((await add('/bad', 'javascript:alert(1)')).status).toBe(400);

    await add('/b', '/c', 302);
    expect((await add('/c', '/b')).body.code).toBe('REDIRECT_LOOP');
    await add('/a', '/b');
    // Followed to the end; temporary if any step is.
    expect(await lookup('/a')).toEqual({ to: '/c', status: 302 });
    for (const [from, to] of [
      ['/c', '/d'],
      ['/d', '/e'],
      ['/e', '/f'],
    ]) {
      expect((await add(from!, to!)).status).toBe(201);
    }
    expect((await add('/f', '/g')).body.code).toBe('REDIRECT_CHAIN');

    expect(await lookup('/product/old-rose')).toMatchObject({ status: 301 });
    const counted = await admin('get', R('?q=old-rose'));
    expect(counted.body.items[0]).toMatchObject({ hits: 1, updatedAt: old.body.updatedAt });
    const off = await admin('patch', R(`/${old.body.id}`), { active: false });
    expect(off.body.active).toBe(false);
    expect(await lookup('/product/old-rose')).toBeNull();
    expect((await add('/product/old-rose', 'https://example.com/x')).status).toBe(201);

    const local = await staffFor(['seo.view', 'seo.edit'], id.ae);
    expect((await local('get', R())).status).toBe(200);
    expect((await local('post', R(), { fromPath: '/z', to: '/y' })).status).toBe(403);
    const viewer = await staffFor(['seo.view']);
    expect((await viewer('patch', R(`/${old.body.id}`), { active: false })).status).toBe(403);
    const elsewhere = await admin('patch', `${id.brandB}/redirects/${old.body.id}`, {
      active: false,
    });
    expect([403, 404]).toContain(elsewhere.status);
  });

  it('notes missing addresses without anything personal, and forgets rare ones', async () => {
    expect((await report({ path: '/product/gone/?email=a@b.test' })).status).toBe(204);
    await report({ path: '/product/gone', referrer: 'https://search.example/results?q=private' });
    await report({ path: '/account/someone@example.test' });
    await report({ path: `/reset/${'a1'.repeat(20)}` });
    await report({ path: '/beta-only' }, 'beta.test');
    expect((await report({ path: 'no-slash' })).status).toBe(400);
    expect((await report({ path: '/x', email: 'a@b.test' })).status).toBe(400);
    const list = await admin('get', R('/not-found'));
    expect(list.body.items).toMatchObject([
      { path: '/product/gone', hits: 2, referrerHost: 'search.example' },
    ]);
    expect(list.body.total).toBe(1);

    const fix = await ok('post', R(), { fromPath: '/product/gone', to: '/ae/en' });
    expect((await admin('get', R('/not-found?resolved=true'))).body.items[0]).toMatchObject({
      resolvedRedirectId: fix.id,
    });
    expect((await admin('get', R('/not-found?resolved=false'))).body.total).toBe(0);
    await report({ path: '/product/gone' });
    expect((await admin('get', R('/not-found'))).body.items[0].hits).toBe(2);

    const paths = app.get(VisitorPathsService);
    expect(await paths.forgetOld()).toBe(0);
    expect(await paths.forgetOld(new Date(Date.now() + 91 * 86_400_000))).toBe(2);
  });
});
