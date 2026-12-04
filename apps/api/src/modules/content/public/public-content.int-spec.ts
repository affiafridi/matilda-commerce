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
import { AppModule } from '../../../app.module';
import { configureApp } from '../../../app.setup';
import { seed } from '../../../cli/seed';
import { hashToken } from '../../../common/security/tokens';
import { loadEnv } from '../../../config/env';
import { withScope } from '../../../database/scope';
import { PrismaClient } from '../../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../../test-support/test-db';
import { TenantResolver } from '../../tenancy/tenant-resolver.service';
import { PublicContentService } from './public-content.service';

/**
 * Public content API (Phase 7 step 7.5): brand and market from the host, published revisions only,
 * schedules judged by the clock, languages, references resolved again for the visitor, and a cache
 * that never crosses brand, market or language.
 */

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put';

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

describe('public content API (HTTP + database)', () => {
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

  /** What a visitor of `host` sees now; the 30 second cache is emptied first. */
  const visit = (url: string, host = 'alpha.test') => {
    app.get(PublicContentService)['cache'].clear();
    return read(url, host);
  };
  const read = (url: string, host = 'alpha.test') =>
    request(app.getHttpServer()).get(`/api/v1/content/${url}`).set('Host', host);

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

  async function product(name: string, publish = true): Promise<string> {
    const base = `${id.brandA}/catalog/products`;
    const productId = await made(base, {
      type: 'SIMPLE',
      translations: [{ language: 'en', name }],
    });
    await ok('put', `${base}/${productId}/availability`, { marketIds: [id.ae], branchIds: [] });
    await ok('put', `${base}/${productId}/prices`, {
      prices: [{ marketId: id.ae, currency: 'AED', regular: 15000 }],
    });
    if (publish) await ok('post', `${base}/${productId}/publish`);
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

  it('shows only what was published, never the working copy', async () => {
    const draft = await made(A('pages'), page('delivery', 'First'));
    expect((await visit('pages/delivery')).status).toBe(404);
    await ok('post', A(`pages/${draft}/publish`));
    await ok('patch', A(`pages/${draft}`), {
      draftVersion: 1,
      translations: [{ language: 'en', title: 'Secret', slug: 'secret' }],
      sections: [text('Unapproved')],
    });
    const seen = await visit('pages/delivery');
    expect(seen.status).toBe(200);
    expect(seen.body).toMatchObject({
      language: 'en',
      kind: 'PAGE',
      title: 'delivery',
      sections: [{ type: 'TEXT', html: '<p>First</p>' }],
    });
    expect(JSON.stringify(seen.body)).not.toMatch(/Unapproved|Staff|draftVersion|brandId/);
    expect(seen.headers['cache-control']).toContain('max-age=30');
    expect(seen.headers['content-language']).toBe('en');
    expect((await visit('pages/secret')).status).toBe(404);
    await ok('post', A(`pages/${draft}/unpublish`));
    expect((await visit('pages/delivery')).status).toBe(404);
  });

  it('takes the brand from the host and keeps brands apart, cache included', async () => {
    await published(page('about', 'Alpha story'));
    await published(page('about', 'Beta story'), id.brandB);
    const alpha = await visit('pages/about');
    const beta = await read('pages/about', 'beta.test');
    expect(alpha.body.sections[0].html).toBe('<p>Alpha story</p>');
    expect(beta.body.sections[0].html).toBe('<p>Beta story</p>');
    const spoof = await read(`pages/about?brandId=${id.brandB}`);
    expect(spoof.body.sections[0].html).toBe('<p>Alpha story</p>');
    expect((await visit('pages/about', 'nobody.test')).status).toBe(404);
    expect((await visit('pages/about', 'alpha-all.test')).body.code).toBe('MARKET_REQUIRED');
    expect((await visit('pages/about?market=ae', 'alpha-all.test')).status).toBe(200);
    expect((await visit(`pages/${'x'.repeat(200)}`)).status).toBe(404);
  });

  it('gives each market its own version, from a cache keyed by market', async () => {
    await published(page('offers', 'Everywhere'));
    await published(page('offers', 'Only UAE', { marketId: id.ae }));
    await published(page('ksa-only', 'Only KSA', { marketId: id.ksa }));
    const uae = await visit('pages/offers');
    const ksa = await read('pages/offers', 'alpha-ksa.test');
    expect(uae.body.sections[0].html).toBe('<p>Only UAE</p>');
    expect(ksa.body.sections[0].html).toBe('<p>Everywhere</p>');
    expect((await visit('pages/ksa-only')).status).toBe(404);
    expect((await visit('pages/ksa-only', 'alpha-ksa.test')).status).toBe(200);
  });

  it('follows schedules by the clock, whether or not the job has run', async () => {
    await published(page('sale', 'Standing'));
    const later = await made(A('pages'), page('sale', 'Campaign', { marketId: id.ae }));
    const start = new Date(Date.now() + 3_600_000).toISOString();
    await ok('post', A(`pages/${later}/schedule`), { publishAt: start });
    expect((await visit('pages/sale')).body.sections[0].html).toBe('<p>Standing</p>');

    const shift = (publishAt: number, unpublishAt: number | null) =>
      asPlatform((tx) =>
        tx.contentPage.update({
          where: { id: later },
          data: {
            publishAt: new Date(Date.now() + publishAt),
            unpublishAt: unpublishAt === null ? null : new Date(Date.now() + unpublishAt),
          },
        }),
      );
    await shift(-60_000, null);
    expect((await visit('pages/sale')).body.sections[0].html).toBe('<p>Campaign</p>');
    await shift(-60_000, -1_000);
    expect((await visit('pages/sale')).body.sections[0].html).toBe('<p>Standing</p>');
  });

  it('answers in the language of the market, with English as the fallback', async () => {
    await published(
      page('about', 'Hello', {
        translations: [
          { language: 'en', title: 'About', slug: 'about' },
          { language: 'ar', title: 'من نحن', slug: 'man-nahnu' },
        ],
        sections: [{ type: 'TEXT', body: { en: doc('Hello'), ar: doc('مرحبا') } }],
      }),
    );
    await published(page('terms', 'English only'));
    const arabic = await visit('pages/man-nahnu?language=ar');
    expect(arabic.headers['content-language']).toBe('ar');
    expect(arabic.body).toMatchObject({ title: 'من نحن', sections: [{ html: '<p>مرحبا</p>' }] });
    expect(arabic.body.alternates).toEqual([
      { language: 'ar', slug: 'man-nahnu' },
      { language: 'en', slug: 'about' },
    ]);
    const fallback = await visit('pages/terms?language=ar');
    expect(fallback.body).toMatchObject({ language: 'ar', title: 'terms' });
    // A translated page has one address per language.
    expect((await visit('pages/about?language=ar')).status).toBe(404);
    expect((await visit('pages/man-nahnu')).status).toBe(404);
    expect((await visit('pages/terms?language=fr')).body.code).toBe('UNSUPPORTED_LANGUAGE');
  });

  it('builds the homepage from what visitors may see', async () => {
    expect((await visit('homepage')).body.code).toBe('HOMEPAGE_NOT_FOUND');
    const media = await upload();
    const shown = await product('Rose Cake');
    const hidden = await product('Draft Cake', false);
    const cakes = await category('cakes', 'PUBLISHED');
    const secret = await category('secret', 'DRAFT');
    const about = await published(page('about'));
    const banner = await made(A('banners'), {
      placement: 'HOME_STRIP',
      translations: [{ language: 'en', heading: 'Strip' }],
      mediaId: media,
      link: { kind: 'CATEGORY', targetId: secret },
    });
    await ok('post', A(`banners/${banner}/publish`));
    const home = await published({
      kind: 'HOMEPAGE',
      translations: [{ language: 'en', title: 'Home' }],
      sections: [
        {
          type: 'HERO',
          heading: { en: 'Welcome' },
          mediaId: media,
          link: { kind: 'PAGE', targetId: about },
        },
        { type: 'BANNER_ROW', bannerIds: [banner] },
        {
          type: 'PRODUCT_RAIL',
          heading: { en: 'Picks' },
          source: { kind: 'PRODUCTS', productIds: [hidden, shown] },
        },
        { type: 'CATEGORY_TILES', categoryIds: [secret, cakes] },
        {
          type: 'PRODUCT_RAIL',
          heading: { en: 'Empty' },
          source: { kind: 'CATEGORY', categoryId: secret },
        },
        { ...text('Hidden'), visible: false },
        {
          type: 'FAQ',
          items: [{ question: { en: 'When?', ar: '' }, answer: { en: 'Today.' } }],
        },
      ],
    });
    const seen = await visit('homepage');
    expect(seen.status).toBe(200);
    expect(seen.body.sections).toMatchObject([
      { type: 'HERO', heading: 'Welcome', link: { kind: 'PAGE', slug: 'about' } },
      { type: 'BANNER_ROW', banners: [{ heading: 'Strip', link: null }] },
      { type: 'PRODUCT_RAIL', products: [{ name: 'Rose Cake', price: { amount: 15000 } }] },
      { type: 'CATEGORY_TILES', categories: [{ slug: 'cakes' }] },
      { type: 'FAQ', items: [{ question: 'When?', answer: 'Today.' }] },
    ]);
    expect(seen.body.sections).toHaveLength(5);
    expect(seen.body.sections[0].image.urls).toHaveProperty('large');
    expect(JSON.stringify(seen.body)).not.toMatch(/Draft Cake|secret|Hidden/);

    // The product is not sold in the other market: its rail disappears there.
    const ksa = await visit('homepage', 'alpha-ksa.test');
    expect(ksa.body.sections.map((s: { type: string }) => s.type)).not.toContain('PRODUCT_RAIL');

    // A market's own homepage wins there; moving the draft does not move the published one.
    await published({
      kind: 'HOMEPAGE',
      marketId: id.ksa,
      translations: [{ language: 'en', title: 'KSA home' }],
      sections: [text('Riyadh')],
    });
    expect((await visit('homepage', 'alpha-ksa.test')).body.title).toBe('KSA home');
    expect((await visit('homepage')).body.title).toBe('Home');
    await ok('patch', A(`pages/${home}`), { draftVersion: 1, marketId: id.ae, sections: [] });
    expect((await visit('homepage')).body.title).toBe('Home');
  });

  it('lists blog posts by what was published, newest first', async () => {
    const category = await made(A('blog-categories'), {
      translations: [{ language: 'en', name: 'News', slug: 'news' }],
    });
    await ok('post', A(`blog-categories/${category}/publish`));
    const post = (slug: string, over: Record<string, unknown> = {}) =>
      page(slug, slug, { kind: 'BLOG_POST', authorName: 'Editor', ...over });
    const first = await published(post('first', { blogCategoryId: category }));
    await published(post('second'));
    await published(post('riyadh', { marketId: id.ksa }));
    await made(A('pages'), post('unfinished'));
    await published(page('not-a-post'));

    const all = await visit('blog');
    expect(all.body.total).toBe(2);
    expect(all.body.items.map((i: { slug: string }) => i.slug)).toEqual(['second', 'first']);
    expect(all.body.items[1]).toMatchObject({ authorName: 'Editor', category: { slug: 'news' } });
    expect((await visit('blog', 'alpha-ksa.test')).body.total).toBe(3);
    expect((await visit('blog?limit=1&page=2')).body.items[0].slug).toBe('first');

    // Moving the draft out of the category changes nothing until it is published.
    await ok('patch', A(`pages/${first}`), { draftVersion: 1, blogCategoryId: null });
    const news = await visit('blog?category=news');
    expect(news.body.items.map((i: { slug: string }) => i.slug)).toEqual(['first']);
    expect((await visit('blog?category=nothing')).body.code).toBe('CATEGORY_NOT_FOUND');
    expect((await visit('blog-categories')).body.categories).toEqual([
      { slug: 'news', name: 'News' },
    ]);
    expect((await visit('blog/first')).body).toMatchObject({
      kind: 'BLOG_POST',
      category: { slug: 'news' },
    });
    expect((await visit('pages/first')).status).toBe(404);
    expect((await visit('blog/not-a-post')).status).toBe(404);
  });

  it('serves published menus, with the brand menu where a market has none', async () => {
    const draft = await made(A('pages'), page('help'));
    const items = [
      { label: { en: 'Help' }, link: { kind: 'PAGE', targetId: draft } },
      {
        label: { en: 'Shop', ar: 'تسوق' },
        children: [{ label: { en: 'All' }, link: { kind: 'PATH', path: '/all' } }],
      },
    ];
    await ok('put', A('menus/HEADER'), { items, baseUpdatedAt: null });
    expect((await visit('menus')).body.menus).toEqual({ HEADER: [], FOOTER: [], MOBILE: [] });
    await ok('post', A('menus/HEADER/publish'));
    // The page it names is still a draft, so that entry is left out.
    expect((await visit('menus?language=ar')).body.menus.HEADER).toEqual([
      {
        label: 'تسوق',
        link: null,
        children: [{ label: 'All', link: { kind: 'PATH', path: '/all' }, children: [] }],
      },
    ]);
    await ok('post', A(`pages/${draft}/publish`));
    expect((await visit('menus')).body.menus.HEADER[0].link).toEqual({
      kind: 'PAGE',
      slug: 'help',
    });

    await ok('put', A(`menus/HEADER?marketId=${id.ksa}`), {
      items: [{ label: { en: 'Riyadh' }, link: { kind: 'PATH', path: '/riyadh' } }],
      baseUpdatedAt: null,
    });
    await ok('post', A(`menus/HEADER/publish?marketId=${id.ksa}`));
    expect((await visit('menus', 'alpha-ksa.test')).body.menus.HEADER[0].label).toBe('Riyadh');
    expect((await visit('menus')).body.menus.HEADER[0].label).toBe('Help');
    expect((await visit('menus', 'beta.test')).body.menus.HEADER).toEqual([]);
  });

  it('shows the live banners of a placement, highest priority first', async () => {
    const media = await upload();
    const banner = async (heading: string, over: Record<string, unknown> = {}, publish = true) => {
      const bannerId = await made(A('banners'), {
        placement: 'ANNOUNCEMENT',
        translations: [{ language: 'en', heading }],
        mediaId: media,
        ...over,
      });
      if (publish) await ok('post', A(`banners/${bannerId}/publish`));
    };
    const hour = 3_600_000;
    await banner('Low', { priority: 1 });
    await banner('High', { priority: 9 });
    await banner('Draft', {}, false);
    await banner('Later', { startsAt: new Date(Date.now() + hour).toISOString() });
    await banner('KSA', { marketId: id.ksa });
    await banner('Elsewhere', { placement: 'HOME_STRIP' });
    const seen = await visit('banners?placement=ANNOUNCEMENT');
    expect(seen.body.banners.map((b: { heading: string }) => b.heading)).toEqual(['High', 'Low']);
    const ksa = await visit('banners?placement=ANNOUNCEMENT', 'alpha-ksa.test');
    expect(ksa.body.banners).toHaveLength(3);
    expect((await visit('banners')).status).toBe(400);
  });

  it('answers repeated reads from the cache for a short while', async () => {
    const pageId = await published(page('cached', 'Old'));
    await visit('pages/cached');
    await ok('post', A(`pages/${pageId}/unpublish`));
    expect((await read('pages/cached')).status).toBe(200);
    expect((await visit('pages/cached')).status).toBe(404);
  });
});
