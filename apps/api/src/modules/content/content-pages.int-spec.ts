import { randomBytes } from 'node:crypto';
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
import { ContentScheduleService } from './content-schedule.service';

/**
 * Pages and blog (Phase 7 step 7.3) and sections, banners and menus (step 7.4): drafting,
 * publishing, scheduling and revisions through the staff API, with permissions, market scope,
 * brand isolation, reference and rich text checks.
 */

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put';
type Staff = (method: Method, path: string, body?: object) => request.Test;

const doc = (value: string, marks: unknown[] = []) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: value, marks }] }],
});
const textSection = (value = 'Hello', marks: unknown[] = []) => ({
  type: 'TEXT',
  body: { en: doc(value, marks) },
});
const page = (slug: string | null = 'delivery', over: Record<string, unknown> = {}) => ({
  kind: 'PAGE',
  translations: [{ language: 'en', title: 'Delivery', slug }],
  sections: [textSection()],
  ...over,
});

describe('pages and blog (HTTP + database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let counter = 0;
  const id = {
    brandA: '',
    brandB: '',
    market: '',
    other: '',
    marketB: '',
    mediaA: '',
    mediaB: '',
    product: '',
    category: '',
    collection: '',
    productB: '',
  };
  let editor: Staff;
  let publisher: Staff;
  let local: Staff;
  let outsider: Staff;

  async function staff(
    label: string,
    permissions: string[],
    scope: { brandId: string; marketId?: string },
  ): Promise<Staff> {
    const user = await db.staffUser.create({
      data: {
        email: `${label}-${++counter}@example.test`,
        fullName: label,
        status: 'ACTIVE',
        passwordHash: 'fixture-no-login',
        mfaEnrolledAt: new Date(),
      },
    });
    const role = await db.role.create({
      data: {
        name: `${label} ${++counter}`,
        kind: 'CUSTOM',
        permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
      },
    });
    await db.staffRoleAssignment.create({
      data: { staffUserId: user.id, roleId: role.id, ...scope },
    });
    const token = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
    await db.staffSession.create({
      data: {
        staffUserId: user.id,
        tokenHash: hashToken(token),
        csrfHash: hashToken(csrf),
        idleExpiresAt: new Date(Date.now() + 3_600_000),
        absoluteExpiresAt: new Date(Date.now() + 3_600_000),
        mfaVerifiedAt: new Date(),
      },
    });
    return (method, path, body) => {
      const req = request(app.getHttpServer())
        [method](`${API}${path}`)
        .set('Cookie', `matilda_staff=${token}`)
        .set('Origin', ORIGIN)
        .set('X-CSRF-Token', csrf);
      return body ? req.send(body) : req;
    };
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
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
  });

  beforeEach(async () => {
    await owner.query('TRUNCATE customer, staff_user, brand, branch, role, auth_attempt CASCADE');
    await resetAuditLog(owner);
    await seed(db, 'reference');
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const sa = await db.country.upsert({
      where: { iso2: 'SA' },
      update: {},
      create: { iso2: 'SA', iso3: 'SAU', name: 'Saudi Arabia' },
    });
    await withScope(db, PLATFORM, async (tx) => {
      const a = await tx.brand.create({ data: { slug: 'alpha', name: 'Alpha' } });
      const b = await tx.brand.create({ data: { slug: 'beta', name: 'Beta' } });
      const market = (brandId: string, countryId: string, code: string) =>
        tx.market.create({
          data: { brandId, countryId, code, timezone: 'Asia/Dubai', status: 'ACTIVE' },
        });
      id.brandA = a.id;
      id.brandB = b.id;
      id.market = (await market(a.id, ae.id, 'ae')).id;
      id.other = (await market(a.id, sa.id, 'ksa')).id;
      id.marketB = (await market(b.id, ae.id, 'ae')).id;
      const media = async (brandId: string, key: string, digit: string) =>
        (
          await tx.mediaAsset.create({
            data: {
              brandId,
              storageKey: key,
              originalFilename: 'cover.jpg',
              contentType: 'image/jpeg',
              byteSize: 10,
              sha256: digit.repeat(64),
            },
          })
        ).id;
      id.mediaA = await media(a.id, 'a/cover.jpg', 'c');
      id.mediaB = await media(b.id, 'b/cover.jpg', 'd');
      id.product = (await tx.product.create({ data: { brandId: a.id, type: 'SIMPLE' } })).id;
      id.productB = (await tx.product.create({ data: { brandId: b.id, type: 'SIMPLE' } })).id;
      id.category = (await tx.category.create({ data: { brandId: a.id } })).id;
      id.collection = (await tx.collection.create({ data: { brandId: a.id } })).id;
    });
    const ALL = ['cms.view', 'cms.edit', 'cms.publish'];
    editor = await staff('editor', ['cms.view', 'cms.edit'], { brandId: id.brandA });
    publisher = await staff('publisher', ALL, { brandId: id.brandA });
    local = await staff('local', ALL, { brandId: id.brandA, marketId: id.market });
    outsider = await staff('outsider', ALL, { brandId: id.brandB });
  });

  const P = (rest = '') => `/${id.brandA}/content/pages${rest}`;
  const C = (rest = '') => `/${id.brandA}/content/blog-categories${rest}`;

  async function create(body: object = page(), who: Staff = editor) {
    const res = await who('post', P(), body);
    expect(res.body).toMatchObject({ status: 'DRAFT' });
    return res.body as { id: string; draftVersion: number };
  }
  const publish = (pageId: string, body: object = {}) =>
    publisher('post', P(`/${pageId}/publish`), body);
  const routes = async () =>
    withScope(db, PLATFORM, (tx) =>
      tx.contentRoute.findMany({ orderBy: [{ slug: 'asc' }, { language: 'asc' }] }),
    );

  it('lets an editor draft but only a publisher publish', async () => {
    const draft = await create();
    const refused = await editor('post', P(`/${draft.id}/publish`), {});
    expect(refused.status).toBe(403);
    const done = await publish(draft.id);
    expect(done.status).toBe(200);
    expect(done.body).toMatchObject({ status: 'PUBLISHED', publishedRevision: 1 });
    expect(await routes()).toMatchObject([{ slug: 'delivery', language: 'en', revision: 1 }]);
    const audit = await withScope(db, PLATFORM, (tx) =>
      tx.auditLog.findMany({ where: { targetId: draft.id }, orderBy: { id: 'asc' } }),
    );
    expect(audit.map((r) => r.action)).toEqual(['content.page.create', 'content.page.publish']);
  });

  it('keeps the published revision while the draft changes, and restores an earlier one', async () => {
    const draft = await create();
    await publish(draft.id);
    const edit = await editor('patch', P(`/${draft.id}`), {
      draftVersion: 1,
      translations: [{ language: 'en', title: 'Delivery times', slug: 'delivery-times' }],
    });
    expect(edit.body).toMatchObject({ status: 'PUBLISHED', draftVersion: 2, publishedRevision: 1 });
    expect(await routes()).toMatchObject([{ slug: 'delivery' }]);
    const live = await editor('get', P(`/${draft.id}/revisions/1`));
    expect(live.body.snapshot.translations[0].title).toBe('Delivery');

    await publish(draft.id);
    expect(await routes()).toMatchObject([{ slug: 'delivery-times', revision: 2 }]);
    const list = await editor('get', P(`/${draft.id}/revisions`));
    expect(list.body.items).toMatchObject([
      { revision: 2, live: true },
      { revision: 1, live: false },
    ]);

    const restored = await editor('post', P(`/${draft.id}/revisions/1/restore`));
    expect(restored.body).toMatchObject({ draftVersion: 3, publishedRevision: 2 });
    expect(restored.body.translations[0].slug).toBe('delivery');
    expect(await routes()).toMatchObject([{ slug: 'delivery-times' }]);
  });

  it('refuses to overwrite a newer draft', async () => {
    const draft = await create();
    await editor('patch', P(`/${draft.id}`), { draftVersion: 1, sections: [textSection('One')] });
    const stale = await editor('patch', P(`/${draft.id}`), {
      draftVersion: 1,
      sections: [textSection('Two')],
    });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('DRAFT_CHANGED');
  });

  it('publishes only a complete page, and gives an address to one page', async () => {
    const incomplete = await create(page(null, { sections: [] }));
    const refused = await publish(incomplete.id);
    expect(refused.status).toBe(422);
    expect(refused.body.errors.map((e: { path: string }) => e.path).sort()).toEqual([
      'sections',
      'translations.0.slug',
    ]);

    await publish((await create()).id);
    const second = await create();
    const taken = await publish(second.id);
    expect(taken.status).toBe(409);
    expect(taken.body.code).toBe('ADDRESS_TAKEN');
    const after = await publisher('get', P(`/${second.id}`));
    expect(after.body).toMatchObject({ status: 'DRAFT', publishedRevision: null });
  });

  it('never stores a script link or a section that points nowhere', async () => {
    const bad = await editor(
      'post',
      P(),
      page('x', {
        sections: [textSection('go', [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }])],
      }),
    );
    expect(bad.status).toBe(422);
    expect(bad.body.errors[0].path).toBe('sections.0.body.en.content.0.content.0.marks.0');
    const later = await editor(
      'post',
      P(),
      page('y', { sections: [{ type: 'BANNER_ROW', bannerIds: [id.brandA] }] }),
    );
    expect(later.status).toBe(422);
  });

  it('previews the draft as sanitized HTML', async () => {
    const draft = await create(page('p', { sections: [textSection('<img src=x onerror=y>')] }));
    const preview = await editor('get', P(`/${draft.id}/preview?language=ar`));
    expect(preview.body).toMatchObject({
      language: 'en',
      sections: [{ type: 'TEXT', html: '<p>&lt;img src=x onerror=y&gt;</p>' }],
    });
  });

  it('schedules, goes live on time and comes down at the end', async () => {
    const draft = await create();
    const publishAt = new Date(Date.now() + 3_600_000).toISOString();
    const unpublishAt = new Date(Date.now() + 7_200_000).toISOString();
    const res = await publisher('post', P(`/${draft.id}/schedule`), { publishAt, unpublishAt });
    expect(res.body).toMatchObject({ status: 'SCHEDULED', publishAt, unpublishAt });
    const job = app.get(ContentScheduleService);
    expect(await job.runDue()).toEqual({ published: 0, unpublished: 0 });
    expect(await job.runDue(new Date(Date.parse(publishAt) + 1000))).toEqual({
      published: 1,
      unpublished: 0,
    });
    expect((await editor('get', P(`/${draft.id}`))).body.status).toBe('PUBLISHED');
    expect(await job.runDue(new Date(Date.parse(unpublishAt) + 1000))).toEqual({
      published: 0,
      unpublished: 1,
    });
    expect((await editor('get', P(`/${draft.id}`))).body.status).toBe('DRAFT');
    expect(await routes()).toEqual([]);
  });

  it('refuses a past schedule and scheduling a page that is already live', async () => {
    const draft = await create();
    const past = await publisher('post', P(`/${draft.id}/schedule`), {
      publishAt: new Date(Date.now() - 1000).toISOString(),
    });
    expect(past.status).toBe(400);
    await publish(draft.id);
    const live = await publisher('post', P(`/${draft.id}/schedule`), {
      publishAt: new Date(Date.now() + 3_600_000).toISOString(),
    });
    expect(live.status).toBe(409);
  });

  it('unpublishes, archives and reopens', async () => {
    const draft = await create();
    await publish(draft.id);
    expect((await publisher('post', P(`/${draft.id}/unpublish`))).body.status).toBe('DRAFT');
    expect((await publisher('post', P(`/${draft.id}/archive`))).body.status).toBe('ARCHIVED');
    const edit = await editor('patch', P(`/${draft.id}`), { draftVersion: 1, sections: [] });
    expect(edit.body.code).toBe('PAGE_ARCHIVED');
    expect((await publish(draft.id)).status).toBe(409);
    expect((await publisher('post', P(`/${draft.id}/reopen`))).body.status).toBe('DRAFT');
  });

  it('limits market staff to their market', async () => {
    const everywhere = await create();
    const elsewhere = await create(page('ksa', { marketId: id.other }));
    const own = await local('post', P(), page('uae', { marketId: id.market }));
    expect(own.status).toBe(201);
    expect((await local('post', P(`/${own.body.id}/publish`), {})).status).toBe(200);

    expect((await local('post', P(), page('all'))).status).toBe(403);
    expect((await local('post', P(`/${everywhere.id}/publish`), {})).status).toBe(403);
    expect((await local('get', P(`/${elsewhere.id}`))).status).toBe(404);
    const moved = await local('patch', P(`/${own.body.id}`), { draftVersion: 1, marketId: null });
    expect(moved.status).toBe(403);
    const seen = await local('get', P());
    expect(seen.body.items.map((p: { id: string }) => p.id).sort()).toEqual(
      [everywhere.id, own.body.id].sort(),
    );
  });

  it('keeps brands apart', async () => {
    const draft = await create();
    expect((await outsider('get', P(`/${draft.id}`))).status).toBe(403);
    expect((await outsider('get', `/${id.brandB}/content/pages/${draft.id}`)).status).toBe(404);
    for (const over of [{ marketId: id.marketB }, { kind: 'BLOG_POST', coverMediaId: id.mediaB }]) {
      const res = await editor('post', P(), page('z', over));
      expect(res.status).toBe(422);
    }
  });

  it('writes blog posts in categories with their own address space', async () => {
    const category = await editor('post', C(), {
      translations: [{ language: 'en', name: 'Guides', slug: 'guides' }],
    });
    expect(category.status).toBe(201);
    const duplicate = await editor('post', C(), {
      translations: [{ language: 'en', name: 'Other', slug: 'guides' }],
    });
    expect(duplicate.body.code).toBe('ADDRESS_TAKEN');
    expect((await editor('post', C(`/${category.body.id}/publish`))).status).toBe(403);
    expect((await publisher('post', C(`/${category.body.id}/publish`))).body.status).toBe(
      'PUBLISHED',
    );
    // A published category is public, so changing it needs publishing rights.
    expect((await editor('patch', C(`/${category.body.id}`), { sortOrder: 2 })).status).toBe(403);

    await publish((await create()).id);
    const post = await create(
      page('delivery', { kind: 'BLOG_POST', blogCategoryId: category.body.id, authorName: 'Team' }),
    );
    expect((await publish(post.id)).status).toBe(200);
    expect(await routes()).toHaveLength(2);
    const listed = await editor('get', C());
    expect(listed.body.items[0].postCount).toBe(1);

    const notBlog = await editor('post', P(), page('n', { authorName: 'Someone' }));
    expect(notBlog.status).toBe(422);
  });

  // ------------------------------------------------------------------ sections, banners and menus

  const B = (rest = '') => `/${id.brandA}/content/banners${rest}`;
  const M = (rest = '') => `/${id.brandA}/content/menus${rest}`;
  const banner = (over: Record<string, unknown> = {}) => ({
    placement: 'HOME_STRIP',
    translations: [{ language: 'en', heading: 'Test banner' }],
    mediaId: id.mediaA,
    ...over,
  });
  const homeSections = (bannerId: string) => [
    { type: 'HERO', heading: { en: 'Welcome' }, mediaId: id.mediaA },
    { type: 'BANNER_ROW', bannerIds: [bannerId] },
    {
      type: 'PRODUCT_RAIL',
      heading: { en: 'Picks' },
      source: { kind: 'PRODUCTS', productIds: [id.product] },
    },
    { type: 'CATEGORY_TILES', categoryIds: [id.category] },
  ];
  const homepage = (bannerId: string, over: Record<string, unknown> = {}) => ({
    kind: 'HOMEPAGE',
    translations: [{ language: 'en', title: 'Home', slug: 'ignored' }],
    sections: homeSections(bannerId),
    ...over,
  });
  const newBanner = async (over: Record<string, unknown> = {}) => {
    const res = await editor('post', B(), banner(over));
    expect(res.status).toBe(201);
    return res.body as { id: string };
  };

  it('publishes a homepage of sections without an address, one per market', async () => {
    const strip = await newBanner();
    const home = await create(homepage(strip.id));
    const done = await publish(home.id);
    expect(done.body).toMatchObject({ status: 'PUBLISHED', translations: [{ slug: null }] });
    expect(await routes()).toEqual([]);

    const second = await editor('post', P(), homepage(strip.id));
    expect(second.status).toBe(409);
    expect(second.body.code).toBe('HOMEPAGE_EXISTS');
    expect((await editor('post', P(), homepage(strip.id, { marketId: id.market }))).status).toBe(
      201,
    );

    await publisher('post', P(`/${home.id}/archive`));
    await create(homepage(strip.id));
    const back = await publisher('post', P(`/${home.id}/reopen`));
    expect(back.body.code).toBe('HOMEPAGE_EXISTS');
  });

  it('refuses sections that point at nothing of this brand or market', async () => {
    const elsewhere = await newBanner({ marketId: id.other });
    const res = await editor(
      'post',
      P(),
      page('landing', {
        kind: 'LANDING',
        marketId: id.market,
        sections: [
          { type: 'HERO', heading: { en: 'x' }, mediaId: id.mediaB },
          { type: 'BANNER_ROW', bannerIds: [elsewhere.id] },
          {
            type: 'PRODUCT_RAIL',
            heading: { en: 'x' },
            source: { kind: 'PRODUCTS', productIds: [id.product, id.productB] },
          },
          {
            type: 'HERO',
            heading: { en: 'x' },
            mediaId: id.mediaA,
            link: { kind: 'COLLECTION', targetId: id.category },
          },
        ],
      }),
    );
    expect(res.status).toBe(422);
    expect(res.body.errors.map((e: { path: string }) => e.path)).toEqual([
      'sections.0.mediaId',
      'sections.1.bannerIds.0',
      'sections.2.source.productIds.1',
      'sections.3.link.targetId',
    ]);
  });

  it('checks references again at publish time', async () => {
    const strip = await newBanner();
    const landing = await create(
      page('offers', {
        kind: 'LANDING',
        sections: [{ type: 'BANNER_ROW', bannerIds: [strip.id] }],
      }),
    );
    await publisher('post', B(`/${strip.id}/archive`));
    const res = await publish(landing.id);
    expect(res.status).toBe(422);
    expect(res.body.errors[0].path).toBe('sections.0.bannerIds.0');
  });

  it('publishes banners inside their window, and guards live ones', async () => {
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const draft = await newBanner({ startsAt: later });
    expect((await editor('post', B(`/${draft.id}/publish`))).status).toBe(403);
    const upcoming = await publisher('post', B(`/${draft.id}/publish`));
    expect(upcoming.body).toMatchObject({ status: 'PUBLISHED', live: false });
    expect((await editor('patch', B(`/${draft.id}`), { priority: 5 })).status).toBe(403);
    const now = await publisher('patch', B(`/${draft.id}`), { startsAt: null });
    expect(now.body.live).toBe(true);

    const backwards = await publisher('patch', B(`/${draft.id}`), {
      startsAt: later,
      endsAt: new Date().toISOString(),
    });
    expect(backwards.status).toBe(422);
    const foreign = await editor('post', B(), banner({ mediaId: id.mediaB }));
    expect(foreign.status).toBe(422);
    const script = await editor(
      'post',
      B(),
      banner({ link: { kind: 'EXTERNAL', url: 'javascript:alert(1)' } }),
    );
    expect(script.status).toBe(400);
    expect((await publisher('post', B(`/${draft.id}/reopen`))).status).toBe(409);
  });

  it('keeps banners within the staff scope and the brand', async () => {
    const everywhere = await newBanner();
    const elsewhere = await newBanner({ marketId: id.other });
    expect((await local('post', B(), banner())).status).toBe(403);
    expect((await local('post', B(), banner({ marketId: id.market }))).status).toBe(201);
    expect((await local('post', B(`/${everywhere.id}/publish`))).status).toBe(403);
    expect((await local('get', B(`/${elsewhere.id}`))).status).toBe(404);
    expect((await local('get', B())).body.items).toHaveLength(2);
    expect((await outsider('get', `/${id.brandB}/content/banners/${everywhere.id}`)).status).toBe(
      404,
    );
  });

  const footer = (label = 'Help') => [
    {
      label: { en: label },
      children: [
        {
          label: { en: 'Delivery' },
          children: [{ label: { en: 'Areas' }, link: { kind: 'PATH', path: '/areas' } }],
        },
        { label: { en: 'Cakes' }, link: { kind: 'CATEGORY', targetId: id.category } },
      ],
    },
  ];

  it('saves a menu draft and publishes it separately', async () => {
    const empty = await editor('get', M('/FOOTER'));
    expect(empty.body).toMatchObject({ items: [], publishedItems: null, updatedAt: null });
    const saved = await editor('put', M('/FOOTER'), { items: footer(), baseUpdatedAt: null });
    expect(saved.body).toMatchObject({ publishedItems: null, hasUnpublishedChanges: true });
    expect((await editor('post', M('/FOOTER/publish'))).status).toBe(403);
    const live = await publisher('post', M('/FOOTER/publish'));
    expect(live.body.hasUnpublishedChanges).toBe(false);

    const next = await editor('put', M('/FOOTER'), {
      items: footer('Support'),
      baseUpdatedAt: live.body.updatedAt,
    });
    expect(next.body.publishedItems[0].label.en).toBe('Help');
    expect(next.body.items[0].label.en).toBe('Support');
    const stale = await editor('put', M('/FOOTER'), {
      items: footer(),
      baseUpdatedAt: live.body.updatedAt,
    });
    expect(stale.body.code).toBe('DRAFT_CHANGED');
    const off = await publisher('post', M('/FOOTER/unpublish'));
    expect(off.body.publishedItems).toBeNull();
    const list = await editor('get', M());
    expect(list.body.items.map((m: { location: string }) => m.location)).toEqual([
      'HEADER',
      'FOOTER',
      'MOBILE',
    ]);
  });

  it('refuses menus that are too deep, point nowhere or cross scopes', async () => {
    const leaf = { label: { en: 'x' }, link: { kind: 'PATH', path: '/x' } };
    const deep = [
      {
        label: { en: 'a' },
        children: [{ label: { en: 'b' }, children: [{ ...leaf, children: [leaf] }] }],
      },
    ];
    expect((await editor('put', M('/HEADER'), { items: deep, baseUpdatedAt: null })).status).toBe(
      400,
    );
    const nowhere = await editor('put', M('/HEADER'), {
      items: [{ label: { en: 'x' }, link: { kind: 'PRODUCT', targetId: id.productB } }],
      baseUpdatedAt: null,
    });
    expect(nowhere.status).toBe(422);
    const body = { items: [leaf], baseUpdatedAt: null };
    expect((await local('put', M('/HEADER'), body)).status).toBe(403);
    expect((await local('put', M(`/HEADER?marketId=${id.market}`), body)).status).toBe(200);
    expect((await editor('put', M(`/HEADER?marketId=${id.marketB}`), body)).status).toBe(422);
    expect((await editor('put', M('/SIDEBAR'), body)).status).toBe(400);
    expect((await editor('post', M('/MOBILE/publish'))).status).toBe(403);
    expect((await publisher('post', M('/MOBILE/publish'))).body.code).toBe('MENU_EMPTY');
  });

  it('needs rights over the live market to replace or take down a published page', async () => {
    const draft = await create();
    await publish(draft.id);
    // The working copy moves to one market; the version visitors see is still for every market.
    await editor('patch', P(`/${draft.id}`), { draftVersion: 1, marketId: id.market });
    for (const action of ['publish', 'unpublish', 'archive']) {
      expect((await local('post', P(`/${draft.id}/${action}`), {})).status).toBe(403);
    }
    expect(await routes()).toMatchObject([{ marketId: null }]);
    expect((await publish(draft.id)).status).toBe(200);
    expect((await local('post', P(`/${draft.id}/unpublish`), {})).status).toBe(200);
  });

  it('keeps the take-down date when changes are published', async () => {
    const draft = await create();
    const unpublishAt = new Date(Date.now() + 7_200_000).toISOString();
    expect((await publish(draft.id, { unpublishAt })).body).toMatchObject({ unpublishAt });
    expect((await publish(draft.id)).body).toMatchObject({ status: 'PUBLISHED', unpublishAt });
    // Asking for no end removes it.
    expect((await publish(draft.id, { unpublishAt: null })).body.unpublishAt).toBeNull();
  });
});
