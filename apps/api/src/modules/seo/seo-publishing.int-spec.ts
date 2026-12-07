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
import { MEDIA_STORAGE, type MediaStorage } from '../catalog/media/storage';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { hashToken } from '../../common/security/tokens';
import { loadEnv } from '../../config/env';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import { TenantResolver } from '../tenancy/tenant-resolver.service';
import { FeedsService } from './feeds/feeds.service';
import { SitemapService } from './sitemaps/sitemap.service';

/**
 * Sitemaps, robots rules and the product feed (Phase 7 step 7.8).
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

describe('Sitemaps, robots and feeds (HTTP + database)', () => {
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
  const S = (rest: string) => `${id.brandA}/seo/${rest}`;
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
      'seo.publish',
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

  const F = (rest = '') => `${id.brandA}/feeds${rest}`;
  const get = (url: string, host = 'alpha.test') => {
    app.get(SitemapService)['cache'].clear();
    return request(app.getHttpServer()).get(`/api/v1/seo/${url}`).set('Host', host);
  };
  const xmlOf = async (url: string, host = 'alpha.test') => {
    const res = await get(url, host).buffer(true);
    expect({ url, status: res.status }).toEqual({ url, status: 200 });
    return res.text as string;
  };
  const locations = (xml: string) => [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!);

  it('lists the addresses a visitor can open, per market and language', async () => {
    const rose = await product('Rose');
    await ok('put', catalog(`products/${rose}/translations/ar`), { name: 'ورد', slug: 'ورد' });
    await product('Hidden draft', {}, false);
    const quiet = await product('Quiet');
    await ok('put', S(`overrides/PRODUCT/${quiet}/en`), { noIndex: true });
    await category('cakes', 'PUBLISHED');
    await category('secret', 'DRAFT');
    await published(page('about'));
    await published(page('only-ksa', 'x', { marketId: id.ksa }));
    await published(page('news', 'x', { kind: 'BLOG_POST' }));

    const index = locations(await xmlOf('sitemap.xml'));
    expect(index).toEqual(
      expect.arrayContaining([
        'https://alpha.test/sitemaps/ae-en-products-1.xml',
        'https://alpha.test/sitemaps/ae-ar-products-1.xml',
        'https://alpha.test/sitemaps/ae-en-categories-1.xml',
        'https://alpha.test/sitemaps/ae-en-pages-1.xml',
        'https://alpha.test/sitemaps/ae-en-posts-1.xml',
      ]),
    );
    expect(index.some((url) => url.includes('/sa-') || url.includes('collections'))).toBe(false);

    expect(locations(await xmlOf('sitemaps/ae-en-products-1.xml'))).toEqual([
      'https://alpha.test/ae/en/products/rose',
    ]);
    expect(locations(await xmlOf('sitemaps/ae-ar-products-1.xml'))).toEqual([
      `https://alpha.test/ae/ar/products/${encodeURIComponent('ورد')}`,
    ]);
    expect(locations(await xmlOf('sitemaps/ae-en-categories-1.xml'))).toEqual([
      'https://alpha.test/ae/en/categories/cakes',
    ]);
    expect(locations(await xmlOf('sitemaps/ae-en-pages-1.xml'))).toEqual([
      'https://alpha.test/ae/en/blog',
      'https://alpha.test/ae/en/pages/about',
    ]);
    const ksa = await xmlOf('sitemaps/sa-en-pages-1.xml', 'alpha-ksa.test');
    expect(locations(ksa)).toContain('https://alpha-ksa.test/sa/en/pages/only-ksa');
    expect(ksa).toContain('<lastmod>');

    for (const name of ['sa-en-pages-1.xml', 'ae-en-products-2.xml', 'ae-en-users-1.xml', 'x']) {
      expect((await get(`sitemaps/${name}`)).status).toBe(404);
    }
    expect(locations(await xmlOf('sitemap.xml', 'beta.test'))).toEqual([]);
  });

  it('serves robots rules that only publishers may change', async () => {
    const R = (query = '') => S(`robots${query}`);
    expect((await get('robots.txt')).text).toBe(
      'User-agent: *\nAllow: /\n\nSitemap: https://alpha.test/sitemap.xml\n',
    );
    await ok('put', R(), { rules: [{ userAgent: '*', disallow: ['/cart'] }] });
    expect((await get('robots.txt')).text).toContain('Disallow: /cart');
    await ok('put', R(`?marketId=${id.ae}`), { rules: [{ userAgent: 'Bot', disallow: ['/'] }] });
    expect((await get('robots.txt')).text).toContain('User-agent: Bot');
    expect((await get('robots.txt', 'alpha-ksa.test')).text).toContain('Disallow: /cart');
    expect((await get('robots.txt', 'beta.test')).text).not.toContain('Disallow: /cart');
    const injected = { rules: [{ userAgent: '*', disallow: ['/a\nDisallow: /'] }] };
    expect((await admin('put', R(), injected)).status).toBe(400);

    const editor = await staffFor(['seo.view', 'seo.edit']);
    expect((await editor('get', R())).status).toBe(200);
    expect((await editor('put', R(), { rules: [] })).status).toBe(403);
    const local = await staffFor(['seo.view', 'seo.publish'], id.ae);
    expect((await local('put', R(), { rules: [] })).status).toBe(403);
    expect((await local('put', R(`?marketId=${id.ae}`), { rules: [] })).status).toBe(200);
  });

  it('builds the product feed, reports incomplete items and serves it only when on', async () => {
    const picture = await upload();
    const rose = await product('Rose', { shortDescription: 'Fresh & red' });
    await ok('put', catalog(`products/${rose}/media`), {
      items: [{ mediaAssetId: picture, isPrimary: true }],
    });
    const bare = await product('Bare');
    expect((await get('feed.xml')).status).toBe(404);

    const config = await ok('put', F(`/${id.ae}/en`), { enabled: true });
    expect(config).toMatchObject({ enabled: true, includeOutOfStock: true });
    const run = await admin('post', F(`/${config.id}/run`), {});
    expect(run.body).toMatchObject({ status: 'SUCCEEDED', itemCount: 1, skippedCount: 1 });
    expect(run.body.problems).toEqual([
      { productId: bare, variationId: null, name: 'Bare', missing: ['description', 'image_link'] },
    ]);
    const xml = await xmlOf('feed.xml?language=en');
    expect(xml).toContain(`<g:id>${rose}</g:id>`);
    expect(xml).toContain('<g:description>Fresh &amp; red</g:description>');
    expect(xml).toContain('<g:link>https://alpha.test/ae/en/products/rose</g:link>');
    expect(xml).toContain('<g:price>150.00 AED</g:price>');
    // Nothing is stocked anywhere.
    expect(xml).toContain('<g:availability>out_of_stock</g:availability>');
    expect((await get('feed.xml?language=ar')).status).toBe(404);
    expect((await get('feed.xml', 'beta.test')).status).toBe(404);

    // Without the sold out items, and rebuilt by the job.
    await ok('put', F(`/${id.ae}/en`), { enabled: true, includeOutOfStock: false });
    expect(await app.get(FeedsService).generateAll()).toBe(1);
    expect(await xmlOf('feed.xml')).not.toContain('<item>');
    expect((await admin('get', F(`/${config.id}/runs`))).body.items).toHaveLength(2);
    expect((await admin('get', F())).body.items[0].lastRun).toMatchObject({ itemCount: 0 });

    await ok('put', F(`/${id.ae}/en`), { enabled: false });
    expect((await get('feed.xml')).status).toBe(404);

    const editor = await staffFor(['seo.view', 'seo.edit']);
    expect((await editor('put', F(`/${id.ae}/en`), { enabled: true })).status).toBe(403);
    const elsewhere = await staffFor(['seo.view', 'seo.edit'], id.ksa);
    expect((await elsewhere('post', F(`/${config.id}/run`), {})).status).toBe(403);
    expect((await elsewhere('get', F())).body.items).toEqual([]);
    const other = await admin('post', `${id.brandB}/feeds/${config.id}/run`, {});
    expect([403, 404]).toContain(other.status);
  });

  it('keeps a new feed when an old file cannot be removed, and goes on to the next', async () => {
    await product('Rose');
    await ok('put', F(`/${id.ae}/en`), { enabled: true });
    await ok('put', F(`/${id.ae}/ar`), { enabled: true });
    const feeds = app.get(FeedsService);
    await feeds.generateAll();
    const stuck = jest
      .spyOn(app.get<MediaStorage>(MEDIA_STORAGE), 'delete')
      .mockRejectedValue(new Error('the store is away'));
    await expect(feeds.generateAll()).resolves.toBe(2);
    stuck.mockRestore();
    const rows = await admin('get', F());
    expect(rows.body.items.map((f: { lastRun: { status: string } }) => f.lastRun.status)).toEqual([
      'SUCCEEDED',
      'SUCCEEDED',
    ]);
  });
});
