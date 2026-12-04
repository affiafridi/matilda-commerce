import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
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

/**
 * Step 7.13: every staff route of Phase 7 against strangers, other brands and other markets, and
 * what one brand's visitors can learn of another.
 */

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

describe('Phase 7 hardening (HTTP + database)', () => {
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
      'tracking.view',
      'tracking.manage',
      'marketing.view',
      'marketing.edit',
      'marketing.send',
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

  const staffFor = async (permissions: string[], marketId?: string, brandId = id.brandA) => {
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
      data: { staffUserId: user.id, roleId: role.id, brandId, marketId },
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

  const ALL = [
    'cms.view',
    'cms.edit',
    'cms.publish',
    'seo.view',
    'seo.edit',
    'seo.publish',
    'tracking.view',
    'tracking.manage',
    'marketing.view',
    'marketing.edit',
    'marketing.send',
  ];
  const text = (value: string) => ({
    type: 'TEXT',
    body: {
      en: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: value }] }],
      },
    },
  });
  const pageBody = (slug: string, marketId: string | null = null) => ({
    kind: 'PAGE',
    marketId,
    translations: [{ language: 'en', title: slug, slug }],
    sections: [text(slug)],
  });
  const campaignBody = (marketId?: string) => ({
    name: 'Note',
    kind: 'BROADCAST',
    language: 'en',
    subject: 'Hello',
    body: 'Hello',
    ...(marketId && { marketId }),
  });

  /** One of everything in the first brand. */
  async function everything() {
    const a = id.brandA;
    const page = await made(`${a}/content/pages`, pageBody('secret-page'));
    await ok('post', `${a}/content/pages/${page}/publish`);
    const category = await made(`${a}/content/blog-categories`, {
      translations: [{ language: 'en', name: 'News', slug: 'news' }],
    });
    const redirect = await made(`${a}/redirects`, { fromPath: '/old', to: '/new' });
    const campaign = await made(`${a}/campaigns`, campaignBody());
    const tracking = await made(`${a}/tracking`, { enabled: true, ids: { GA4: 'G-ALPHA123' } });
    const feed = await ok('put', `${a}/feeds/${id.ae}/en`, { enabled: true });
    await ok('put', `${a}/seo/robots`, {
      rules: [{ userAgent: '*', disallow: ['/alpha-private'] }],
    });
    return { page, category, redirect, campaign, tracking, feed: feed.id as string };
  }

  type Made = Awaited<ReturnType<typeof everything>>;
  type Route = [Method, string, object?];

  /** Every staff route of the phase, addressed at \`brand\` with the records of \`m\`. */
  const routes = (brand: string, m: Made): { lists: Route[]; items: Route[] } => {
    const at = (rest: string) => `${brand}/${rest}`;
    const page = at(`content/pages/${m.page}`);
    const campaign = at(`campaigns/${m.campaign}`);
    return {
      lists: [
        ['get', at('content/pages')],
        ['post', at('content/pages'), pageBody('intruder')],
        ['get', at('content/blog-categories')],
        [
          'post',
          at('content/blog-categories'),
          { translations: [{ language: 'en', name: 'x', slug: 'x' }] },
        ],
        ['get', at('content/banners')],
        ['get', at('content/menus')],
        ['get', at('content/menus/HEADER')],
        ['put', at('content/menus/HEADER'), { items: [], baseUpdatedAt: null }],
        ['post', at('content/menus/HEADER/publish')],
        ['get', at('seo/settings')],
        [
          'put',
          at('seo/settings/en'),
          { titleTemplates: {}, defaultDescription: null, organization: null, baseUpdatedAt: null },
        ],
        ['get', at('seo/issues')],
        ['get', at('seo/robots')],
        ['put', at('seo/robots'), { rules: [] }],
        ['get', at('redirects')],
        ['get', at('redirects/not-found')],
        ['post', at('redirects'), { fromPath: '/a', to: '/b' }],
        ['get', at('feeds')],
        ['put', at(`feeds/${id.ae}/en`), { enabled: false }],
        ['get', at('tracking')],
        ['post', at('tracking'), { enabled: true, ids: {} }],
        ['get', at('campaigns')],
        ['post', at('campaigns'), campaignBody()],
      ],
      items: [
        ['get', page],
        ['patch', page, { draftVersion: 1 }],
        ['get', `${page}/preview`],
        ['get', `${page}/revisions`],
        ['get', `${page}/revisions/1`],
        ['post', `${page}/revisions/1/restore`],
        ['post', `${page}/publish`],
        ['post', `${page}/unpublish`],
        ['post', `${page}/archive`],
        ['patch', at(`content/blog-categories/${m.category}`), { sortOrder: 9 }],
        ['post', at(`content/blog-categories/${m.category}/archive`)],
        ['get', at(`seo/overrides/PAGE/${m.page}`)],
        ['put', at(`seo/overrides/PAGE/${m.page}/en`), { noIndex: true }],
        ['patch', at(`redirects/${m.redirect}`), { active: false }],
        ['get', at(`feeds/${m.feed}/runs`)],
        ['post', at(`feeds/${m.feed}/run`)],
        ['patch', at(`tracking/${m.tracking}`), { enabled: false }],
        ['get', campaign],
        ['get', `${campaign}/audience`],
        ['put', campaign, campaignBody()],
        ['post', `${campaign}/test`],
        ['post', `${campaign}/schedule`],
        ['post', `${campaign}/cancel`],
      ],
    };
  };

  /** Status of each route, labelled, so a failure names the route that let someone through. */
  async function answers(who: (m: Method, u: string, b?: object) => request.Test, list: Route[]) {
    const out: [string, number][] = [];
    for (const [method, url, body] of list) {
      const res = await who(method, url, body ?? (method === 'get' ? undefined : {}));
      out.push([`${method} ${url}`, res.status]);
    }
    return out;
  }
  const refused = (out: [string, number][], allowed: number[]) =>
    expect(out.filter(([, status]) => !allowed.includes(status))).toEqual([]);

  /** What the first brand holds, for proving that nothing moved. */
  const snapshot = () =>
    asPlatform(async (tx) => {
      const where = { brandId: id.brandA };
      return JSON.stringify([
        await tx.contentPage.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.blogCategory.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.redirect.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.campaign.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.trackingConfig.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.feedConfig.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.seoSetting.findMany({ where, orderBy: { id: 'asc' } }),
        await tx.seoOverride.findMany({ where }),
        await tx.menu.findMany({ where }),
      ]);
    });

  it('turns away strangers, other brands and staff without the permission', async () => {
    const m = await everything();
    const before = await snapshot();
    const all = routes(id.brandA, m);
    const every = [...all.lists, ...all.items];

    const anonymous = (method: Method, url: string, body?: object) => {
      const req = request(app.getHttpServer())[method](`${API}/${url}`).set('Origin', ORIGIN);
      return body ? req.send(body) : req;
    };
    refused(await answers(anonymous, every), [401]);

    const neighbour = await staffFor(ALL, undefined, id.brandB);
    refused(await answers(neighbour, every), [403, 404]);

    const nobody = await staffFor(['products.view']);
    refused(await answers(nobody, every), [403]);

    expect(await snapshot()).toBe(before);
  });

  it("does not find another brand's records under its own brand", async () => {
    const m = await everything();
    const before = await snapshot();
    const neighbour = await staffFor(ALL, undefined, id.brandB);
    // 403 is the step-up asked for first; 404 is the record not being there.
    refused(await answers(neighbour, routes(id.brandB, m).items), [400, 403, 404]);
    refused(await answers(admin, routes(id.brandB, m).items), [400, 404]);
    expect(await snapshot()).toBe(before);
  });

  it('keeps staff of one market out of another', async () => {
    const uae = await staffFor(ALL, id.ae);
    const ksa = `?marketId=${id.ksa}`;
    const a = id.brandA;
    refused(
      await answers(uae, [
        ['post', `${a}/content/pages`, pageBody('ksa', id.ksa)],
        ['post', `${a}/content/pages`, pageBody('everywhere')],
        ['get', `${a}/content/menus/HEADER${ksa}`],
        ['put', `${a}/content/menus/HEADER${ksa}`, { items: [], baseUpdatedAt: null }],
        [
          'put',
          `${a}/seo/settings/en${ksa}`,
          { titleTemplates: {}, defaultDescription: null, organization: null, baseUpdatedAt: null },
        ],
        ['get', `${a}/seo/robots${ksa}`],
        ['put', `${a}/seo/robots${ksa}`, { rules: [] }],
        ['put', `${a}/feeds/${id.ksa}/en`, { enabled: true }],
        ['get', `${a}/tracking${ksa}`],
        ['post', `${a}/campaigns`, campaignBody(id.ksa)],
        ['post', `${a}/campaigns`, campaignBody()],
        ['post', `${a}/redirects`, { fromPath: '/a', to: '/b' }],
      ]),
      [403],
    );
  });

  it('shows one brand nothing of another to visitors', async () => {
    await everything();
    const see = (url: string, host: string) =>
      request(app.getHttpServer()).get(`/api/v1/${url}`).set('Host', host);
    // Alpha first, so that anything cached without its brand would be served to beta.
    for (const url of ['content/pages/secret-page', 'seo/robots.txt', 'consent']) {
      expect((await see(url, 'alpha.test')).status).toBe(200);
    }
    expect((await see('seo/robots.txt', 'alpha.test')).text).toContain('/alpha-private');
    expect((await see('content/pages/secret-page', 'beta.test')).status).toBe(404);
    expect((await see('seo/robots.txt', 'beta.test')).text).not.toContain('/alpha-private');
    expect((await see('seo/redirect?path=/old', 'beta.test')).body.redirect).toBeNull();
    expect((await see('seo/feed.xml', 'beta.test')).status).toBe(404);
    const index = await see('seo/sitemap.xml', 'beta.test');
    expect(index.text).not.toContain('alpha');
    const yes = await request(app.getHttpServer())
      .post('/api/v1/consent')
      .set('Host', 'beta.test')
      .send({ analytics: true, marketing: true, policyVersion: '1' });
    expect(yes.body.tags).toEqual({});
  });

  it('refuses line breaks in anything that becomes a mail header', async () => {
    for (const field of ['subject', 'name'] as const) {
      const res = await admin('post', `${id.brandA}/campaigns`, {
        ...campaignBody(),
        [field]: 'Hello\r\nBcc: someone@example.test',
      });
      expect(res.status).toBe(400);
    }
  });

  it('refuses a forged unsubscribe token', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/unsubscribe')
      .set('Host', 'alpha.test')
      .send({ token: 'v1.' + 'A'.repeat(80) });
    expect(res.body.code).toBe('UNSUBSCRIBE_INVALID');
  });
});
