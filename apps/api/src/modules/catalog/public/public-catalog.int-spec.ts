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
import { TenantResolver } from '../../tenancy/tenant-resolver.service';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../../test-support/test-db';

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Actor {
  call: (method: Method, path: string, body?: object) => request.Test;
}
describe('public catalog read API (host resolution, visibility, languages)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let counter = 0;
  let brandA = '';
  let brandB = '';
  let marketA = '';
  let marketB = '';
  let mediaDir = '';
  let manager: Actor;
  let managerB: Actor;

  async function actor(
    label: string,
    permissions: string[],
    scope: { brandId: string; marketId?: string } | null,
  ): Promise<Actor> {
    const staff = await db.staffUser.create({
      data: {
        email: `${label}-${++counter}@example.test`,
        fullName: label,
        status: 'ACTIVE',
        passwordHash: 'fixture-no-login',
        mfaEnrolledAt: new Date(),
      },
    });
    if (scope) {
      const role = await db.role.create({
        data: {
          name: `${label} ${++counter}`,
          kind: 'CUSTOM',
          permissions: { create: permissions.map((permissionKey) => ({ permissionKey })) },
        },
      });
      await db.staffRoleAssignment.create({
        data: { staffUserId: staff.id, roleId: role.id, ...scope },
      });
    }
    const token = randomBytes(24).toString('hex');
    const csrf = randomBytes(24).toString('hex');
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
    return {
      call: (method, path, body) => {
        const req = request(app.getHttpServer())
          [method](`${API}${path}`)
          .set('Cookie', `matilda_staff=${token}`)
          .set('Origin', ORIGIN)
          .set('X-CSRF-Token', csrf);
        return body ? req.send(body) : req;
      },
    };
  }

  const asPlatform = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, PLATFORM, fn);

  const base = (brandId: string, rest: string) => `/${brandId}/catalog/${rest}`;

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
    await owner.query('TRUNCATE staff_user, brand, branch, role, auth_attempt CASCADE');
    await resetAuditLog(owner);
    await seed(db, 'reference');
    app.get(TenantResolver).invalidateAll();
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const made = await asPlatform(async (tx) => {
      const a = await tx.brand.create({ data: { slug: 'alpha', name: 'Alpha' } });
      const b = await tx.brand.create({ data: { slug: 'beta', name: 'Beta' } });
      const mk = (brandId: string, code: string) =>
        tx.market.create({
          data: { brandId, countryId: ae.id, code, timezone: 'Asia/Dubai', status: 'ACTIVE' },
        });
      const m = await mk(a.id, 'ae');
      const mb = await mk(b.id, 'ae');
      for (const id of [m.id, mb.id]) {
        await tx.marketCurrency.create({
          data: { marketId: id, currencyCode: 'AED', isDefault: true },
        });
        await tx.marketLanguage.createMany({
          data: [
            { marketId: id, languageCode: 'en', isDefault: true, sortOrder: 0 },
            { marketId: id, languageCode: 'ar', isDefault: false, sortOrder: 1 },
          ],
        });
      }
      await tx.brandDomain.createMany({
        data: [
          { brandId: a.id, hostname: 'alpha.test', marketId: m.id, isPrimary: true },
          { brandId: a.id, hostname: 'alpha-all.test', isPrimary: false },
          { brandId: b.id, hostname: 'beta.test', marketId: mb.id, isPrimary: true },
        ],
      });
      return { a, b, m, mb };
    });
    brandA = made.a.id;
    brandB = made.b.id;
    marketA = made.m.id;
    marketB = made.mb.id;
    const MANAGE = [
      'products.view',
      'products.create',
      'products.edit',
      'products.delete',
      'products.publish',
      'taxonomy.manage',
      'pricing.edit',
      'media.manage',
    ];
    manager = await actor('manager', MANAGE, { brandId: brandA });
    managerB = await actor('managerb', MANAGE, { brandId: brandB });
  });

  const tr = (label: string) => [{ language: 'en', label }];
  const en = (name: string, extra: object = {}) => ({ language: 'en', name, ...extra });
  const aed = (regular: number, extra: object = {}, variationId?: string, marketId = marketA) => ({
    marketId,
    currency: 'AED',
    regular,
    ...(variationId && { variationId }),
    ...extra,
  });
  const P = (id: string, rest = '') => base(brandA, `products/${id}${rest}`);
  const get = (path: string, host = 'alpha.test') =>
    request(app.getHttpServer()).get(`/api/v1/catalog${path}`).set('Host', host);

  /** A product that is published, sold in the Alpha market and priced. */
  async function listed(
    name: string,
    price = 15000,
    extra: { type?: 'SIMPLE' | 'BUNDLE'; priceExtra?: object; who?: Actor; brand?: string } = {},
  ) {
    const who = extra.who ?? manager;
    const brand = extra.brand ?? brandA;
    const market = brand === brandA ? marketA : marketB;
    const created = await who.call('post', base(brand, 'products'), {
      type: extra.type ?? 'SIMPLE',
      translations: [en(name)],
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;
    const p = (rest = '') => base(brand, `products/${id}${rest}`);
    await who.call('put', p('/availability'), { marketIds: [market], branchIds: [] });
    const priced = await who.call('put', p('/prices'), {
      prices: [aed(price, extra.priceExtra, undefined, market)],
    });
    expect(priced.status).toBe(200);
    return { id, publish: () => who.call('post', p('/publish')) };
  }
  async function live(name: string, price = 15000, extra: Parameters<typeof listed>[2] = {}) {
    const l = await listed(name, price, extra);
    const res = await l.publish();
    expect(res.status).toBe(200);
    return l.id;
  }
  async function upload(r: number, alt = 'A cake') {
    const file = await sharp({
      create: { width: 400, height: 300, channels: 3, background: { r, g: 90, b: 120 } },
    })
      .jpeg()
      .toBuffer();
    const res = await manager
      .call('post', base(brandA, 'media'))
      .attach('file', file, 'x.jpg')
      .field('altText', alt);
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  it('lists only published products of the market resolved from the host', async () => {
    await live('Rose Cake', 15000);
    await listed('Draft Cake', 9000); // never published
    const archived = await live('Old Cake', 8000);
    await manager.call('post', P(archived, '/archive'));
    const scheduled = await live('Later Cake', 8000);
    const expired = await live('Gone Cake', 8000);
    await asPlatform(async (tx) => {
      await tx.product.update({
        where: { id: scheduled },
        data: { publishAt: new Date(Date.now() + 86_400_000) },
      });
      await tx.product.update({
        where: { id: expired },
        data: { unpublishAt: new Date(Date.now() - 1000) },
      });
    });
    const elsewhere = await live('Other Market Cake', 7000);
    await asPlatform((tx) => tx.productMarket.deleteMany({ where: { productId: elsewhere } }));
    const res = await get('/products');
    expect(res.status).toBe(200);
    expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Rose Cake']);
    expect(res.body.items[0]).toMatchObject({
      type: 'SIMPLE',
      slug: 'rose-cake',
      price: { currency: 'AED', amount: 15000, display: '150.00', onSale: false, from: false },
    });
    expect(res.headers['cache-control']).toContain('max-age=30');
    expect(res.headers['content-language']).toBe('en');
  });

  it('answers 404 for unknown hosts and never mixes brands', async () => {
    await live('Alpha Cake');
    await live('Beta Cake', 9000, { who: managerB, brand: brandB });
    expect((await get('/products', 'nobody.test')).status).toBe(404);
    const beta = await get('/products', 'beta.test');
    expect(beta.body.items.map((i: { name: string }) => i.name)).toEqual(['Beta Cake']);
    const alpha = await get('/products', 'alpha.test');
    expect(alpha.body.items.map((i: { name: string }) => i.name)).toEqual(['Alpha Cake']);
    // A client-sent brand or market identifier has no effect.
    const spoof = await get(`/products?brandId=${brandB}&marketId=${marketB}`);
    expect(spoof.body.items.map((i: { name: string }) => i.name)).toEqual(['Alpha Cake']);
    expect((await get('/products/beta-cake')).status).toBe(404);
    expect((await get('/products/beta-cake', 'beta.test')).status).toBe(200);
  });

  it('needs a market on brand-wide domains and checks it belongs to the brand', async () => {
    await live('Alpha Cake');
    const none = await get('/products', 'alpha-all.test');
    expect(none.status).toBe(404);
    expect(none.body.code).toBe('MARKET_REQUIRED');
    const ok = await get('/products?market=ae', 'alpha-all.test');
    expect(ok.body.items).toHaveLength(1);
    expect((await get('/products?market=zz', 'alpha-all.test')).body.code).toBe('MARKET_NOT_FOUND');
    await asPlatform((tx) =>
      tx.market.update({ where: { id: marketA }, data: { status: 'SUSPENDED' } }),
    );
    app.get(TenantResolver).invalidateAll();
    expect((await get('/products?market=ae', 'alpha-all.test')).status).toBe(404);
  });

  it('answers in the requested language with fallback to English', async () => {
    const id = await live('Rose Cake');
    await manager.call('put', P(id, '/translations/ar'), {
      name: 'كعكة الورد',
      slug: 'kaka-alward',
    });
    await live('English Only');
    const ar = await get('/products?language=ar');
    expect(ar.headers['content-language']).toBe('ar');
    expect(ar.body.items.map((i: { name: string }) => i.name).sort()).toEqual(
      ['English Only', 'كعكة الورد'].sort(),
    );
    const detail = await get('/products/kaka-alward?language=ar');
    expect(detail.status).toBe(200);
    expect(detail.body.alternates).toEqual(
      expect.arrayContaining([
        { language: 'en', slug: 'rose-cake' },
        { language: 'ar', slug: 'kaka-alward' },
      ]),
    );
    expect((await get('/products/kaka-alward')).status).toBe(404); // slug belongs to Arabic
    const bad = await get('/products?language=fr');
    expect(bad.status).toBe(400);
    expect(bad.body.code).toBe('UNSUPPORTED_LANGUAGE');
  });

  it('answers at every address it lists in a language without its own translation', async () => {
    const make = async (kind: string, name: string) => {
      const res = await manager.call('post', base(brandA, kind), {
        translations: [en(name)],
        status: 'PUBLISHED',
      });
      expect(res.status).toBe(201);
      return res.body.id as string;
    };
    const category = await make('categories', 'Cakes');
    const collection = await make('collections', 'Summer');
    const tag = await make('tags', 'Vegan');
    const plain = await live('English Only');
    const translated = await live('Rose Cake');
    await manager.call('put', P(translated, '/translations/ar'), {
      name: 'كعكة الورد',
      slug: 'kaka-alward',
    });
    await manager.call('put', P(plain, '/taxonomy'), {
      primaryCategoryId: null,
      categoryIds: [category],
      collectionIds: [collection],
      tagIds: [tag],
    });

    const listed = await get('/products?language=ar');
    for (const item of listed.body.items as { slug: string }[]) {
      expect((await get(`/products/${item.slug}?language=ar`)).status).toBe(200);
    }
    const detail = await get('/products/english-only?language=ar');
    expect(detail.body).toMatchObject({ slug: 'english-only', name: 'English Only' });
    for (const filter of ['category=cakes', 'collection=summer', 'tag=vegan']) {
      const res = await get(`/products?language=ar&${filter}`);
      expect(res.status).toBe(200);
      expect(res.body.items).toMatchObject([{ slug: 'english-only' }]);
    }
    // A translated product has its own address; the English one does not stand in for it.
    expect((await get('/products/rose-cake?language=ar')).status).toBe(404);

    // Once translated, the category answers at its Arabic address only.
    await asPlatform((tx) =>
      tx.categoryTranslation.create({
        data: { brandId: brandA, categoryId: category, language: 'ar', name: 'كعك', slug: 'kaak' },
      }),
    );
    // (A different page size keeps these requests out of the 30 second cache filled above.)
    const fresh = (slug: string) => get(`/products?language=ar&limit=23&category=${slug}`);
    expect((await fresh('kaak')).status).toBe(200);
    expect((await fresh('cakes')).body.code).toBe('CATEGORY_NOT_FOUND');
  });

  it('shows the sale price only while the sale runs', async () => {
    await live('Sale Cake', 20000, {
      priceExtra: {
        sale: 15000,
        saleStartsAt: new Date(Date.now() - 3_600_000).toISOString(),
        saleEndsAt: new Date(Date.now() + 3_600_000).toISOString(),
      },
    });
    await live('Future Sale', 20000, {
      priceExtra: {
        sale: 10000,
        saleStartsAt: new Date(Date.now() + 3_600_000).toISOString(),
        saleEndsAt: new Date(Date.now() + 7_200_000).toISOString(),
      },
    });
    const res = await get('/products');
    const byName = Object.fromEntries(
      res.body.items.map((i: { name: string; price: object }) => [i.name, i.price]),
    );
    expect(byName['Sale Cake']).toMatchObject({ amount: 15000, regular: 20000, onSale: true });
    expect(byName['Future Sale']).toMatchObject({ amount: 20000, onSale: false });
  });

  it('filters by category (with sub-categories), collection, tag and search, sorts and pages', async () => {
    const cat = await manager.call('post', base(brandA, 'categories'), {
      translations: [en('Cakes')],
      status: 'PUBLISHED',
    });
    const sub = await manager.call('post', base(brandA, 'categories'), {
      translations: [en('Birthday Cakes')],
      parentId: cat.body.id,
      status: 'PUBLISHED',
    });
    const col = await manager.call('post', base(brandA, 'collections'), {
      translations: [en('Summer')],
      status: 'PUBLISHED',
    });
    const tag = await manager.call('post', base(brandA, 'tags'), {
      translations: [en('Vegan')],
      status: 'PUBLISHED',
    });
    const a = await live('Alpha Rose', 30000);
    const b = await live('Beta Lily', 10000);
    const c = await live('Gamma Tulip', 20000);
    await manager.call('put', P(a, '/taxonomy'), {
      primaryCategoryId: null,
      categoryIds: [sub.body.id],
      collectionIds: [col.body.id],
      tagIds: [tag.body.id],
    });
    await manager.call('put', P(b, '/taxonomy'), {
      primaryCategoryId: null,
      categoryIds: [cat.body.id],
      collectionIds: [],
      tagIds: [],
    });
    const names = (r: { body: { items: { name: string }[] } }) => r.body.items.map((i) => i.name);
    expect(names(await get('/products?category=cakes'))).toEqual(['Alpha Rose', 'Beta Lily']);
    expect(names(await get('/products?category=birthday-cakes'))).toEqual(['Alpha Rose']);
    expect(names(await get('/products?collection=summer'))).toEqual(['Alpha Rose']);
    expect(names(await get('/products?tag=vegan'))).toEqual(['Alpha Rose']);
    expect(names(await get('/products?q=tulip'))).toEqual(['Gamma Tulip']);
    expect(names(await get('/products?sort=price_asc'))).toEqual([
      'Beta Lily',
      'Gamma Tulip',
      'Alpha Rose',
    ]);
    expect(names(await get('/products?sort=price_desc&limit=2&page=2'))).toEqual(['Beta Lily']);
    expect((await get('/products?sort=price_desc&limit=2')).body.total).toBe(3);
    expect((await get('/products?category=nope')).body.code).toBe('CATEGORY_NOT_FOUND');
    expect(c).toBeTruthy();
    const tree = await get('/categories');
    expect(tree.body.categories).toMatchObject([
      { slug: 'cakes', children: [{ slug: 'birthday-cakes', children: [] }] },
    ]);
    expect((await get('/collections')).body.collections).toMatchObject([{ slug: 'summer' }]);
  });

  it('describes a product with gallery, options, add-ons and no internal fields', async () => {
    const id = await live('Rose Cake', 15000);
    const asset = await upload(5);
    await manager.call('put', P(id, '/media'), { items: [{ mediaAssetId: asset.id }] });
    await manager.call('put', P(id, '/options'), {
      groups: [
        {
          key: 'message-colour',
          type: 'SELECT',
          required: true,
          translations: tr('Message colour'),
          choices: [
            { key: 'white', translations: tr('White') },
            {
              key: 'gold',
              sortOrder: 1,
              translations: tr('Gold'),
              prices: [{ marketId: marketA, currency: 'AED', delta: 1500 }],
            },
          ],
        },
      ],
    });
    const box = await live('Gift Box', 2500);
    await manager.call('put', P(id, '/addons'), {
      groups: [
        {
          key: 'extras',
          required: false,
          minSelect: 0,
          maxSelect: 2,
          translations: tr('Extras'),
          items: [
            {
              kind: 'INLINE',
              key: 'balloons',
              translations: tr('Balloons'),
              prices: [{ marketId: marketA, currency: 'AED', delta: 3500 }],
            },
            { kind: 'INLINE', key: 'unpriced-here', translations: tr('Unpriced'), prices: [] },
            { kind: 'PRODUCT', productId: box, translations: tr('Gift Box') },
          ],
        },
      ],
    });
    const res = await get('/products/rose-cake');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id,
      name: 'Rose Cake',
      images: [{ alt: 'A cake', isPrimary: true }],
      options: [
        {
          key: 'message-colour',
          required: true,
          choices: [
            { key: 'white', price: null },
            { key: 'gold', price: { amount: 1500, display: '15.00' } },
          ],
        },
      ],
    });
    const urls = res.body.images[0].urls as Record<string, string>;
    expect(Object.keys(urls).sort()).toEqual(['large', 'medium', 'thumbnail']);
    const items = res.body.addons[0].items as { label: string; price: { amount: number } }[];
    expect(items.map((i) => [i.label, i.price.amount])).toEqual([
      ['Balloons', 3500],
      ['Gift Box', 2500],
    ]);
    const text = JSON.stringify(res.body);
    for (const secret of [
      '"sku"',
      '"status"',
      '"brandId"',
      '"deletedAt"',
      '"createdAt"',
      '"publishAt"',
    ]) {
      expect(text).not.toContain(secret);
    }
    const image = await request(app.getHttpServer()).get(urls.medium ?? '');
    expect(image.status).toBe(200);
  });

  it('prices variable products per variation and hides unpriced ones', async () => {
    const attr = await manager.call('post', base(brandA, 'attributes'), {
      key: 'size',
      translations: tr('Size'),
      values: ['1kg', '2kg', '3kg'].map((k) => ({ key: k, translations: tr(k) })),
    });
    const created = await manager.call('post', base(brandA, 'products'), {
      type: 'VARIABLE',
      translations: [en('Cake')],
    });
    const id = created.body.id as string;
    await manager.call('put', P(id, '/attributes'), {
      attributes: [
        {
          attributeId: attr.body.id,
          drivesVariations: true,
          valueIds: attr.body.values.map((v: { id: string }) => v.id),
        },
      ],
    });
    const gen = await manager.call('post', P(id, '/variations/generate'), { skuPrefix: 'CK' });
    const ids = gen.body.map((v: { id: string }) => v.id) as string[];
    await manager.call('put', P(id, '/availability'), { marketIds: [marketA], branchIds: [] });
    await manager.call('put', P(id, '/prices'), {
      prices: ids.map((v, i) => aed(10000 + i * 5000, {}, v)),
    });
    expect((await manager.call('post', P(id, '/publish'))).status).toBe(200);
    const list = await get('/products');
    expect(list.body.items[0].price).toMatchObject({ amount: 10000, from: true });
    const detail = await get('/products/cake');
    expect(detail.body.variations).toHaveLength(3);
    expect(detail.body.variations[0].choices[0]).toMatchObject({
      attribute: 'size',
      attributeLabel: 'Size',
    });
    expect(
      detail.body.variations.map((v: { price: { amount: number } }) => v.price.amount).sort(),
    ).toEqual([10000, 15000, 20000]);
    expect(JSON.stringify(detail.body)).not.toContain('CK');
  });

  describe('colour, size and price filters', () => {
    async function attribute(
      key: string,
      values: { key: string; colorHex?: string }[],
      kind = 'TEXT',
    ) {
      const res = await manager.call('post', base(brandA, 'attributes'), {
        key,
        kind,
        translations: tr(key),
        values: values.map((v, i) => ({ ...v, sortOrder: i, translations: tr(v.key) })),
      });
      expect(res.status).toBe(201);
      return res.body as { id: string; values: { id: string; key: string }[] };
    }
    const use = (
      a: Awaited<ReturnType<typeof attribute>>,
      keys: string[],
      drivesVariations = false,
      visible = true,
    ) => ({
      attributeId: a.id,
      drivesVariations,
      visible,
      valueIds: a.values.filter((v) => keys.includes(v.key)).map((v) => v.id),
    });

    /** Two bouquets sold by stem count and one simple box, each with colours. */
    async function shop() {
      const colour = await attribute(
        'colour',
        [
          { key: 'red', colorHex: '#B3122A' },
          { key: 'pink', colorHex: '#EF9FB4' },
          { key: 'white', colorHex: '#FBF8F2' },
        ],
        'COLOR',
      );
      const stems = await attribute(
        'stems',
        [{ key: '18' }, { key: '31' }, { key: '51' }],
        'NUMBER',
      );
      const bouquet = async (name: string, colours: string[], prices: Record<string, number>) => {
        const created = await manager.call('post', base(brandA, 'products'), {
          type: 'VARIABLE',
          translations: [en(name)],
        });
        const id = created.body.id as string;
        const set = await manager.call('put', P(id, '/attributes'), {
          attributes: [use(colour, colours), use(stems, Object.keys(prices), true)],
        });
        expect(set.status).toBe(200);
        const gen = await manager.call('post', P(id, '/variations/generate'), {
          skuPrefix: name.toUpperCase().replace(/ /g, '-'),
        });
        expect(gen.status).toBe(200);
        await manager.call('put', P(id, '/availability'), { marketIds: [marketA], branchIds: [] });
        const chosen = await asPlatform((tx) =>
          tx.variationValue.findMany({ where: { productId: id } }),
        );
        const byStem = chosen.flatMap((c) => {
          const key = stems.values.find((x) => x.id === c.attributeValueId)?.key;
          return key ? [aed(prices[key] ?? 0, {}, c.variationId)] : [];
        });
        expect((await manager.call('put', P(id, '/prices'), { prices: byStem })).status).toBe(200);
        expect((await manager.call('post', P(id, '/publish'))).status).toBe(200);
        return id;
      };
      await bouquet('Rose Reverie', ['red', 'pink'], { '18': 29900, '51': 84800 });
      await bouquet('White Charm', ['white'], { '18': 26500, '31': 46500 });
      const box = await listed('Grace Box', 18000);
      await manager.call('put', P(box.id, '/attributes'), { attributes: [use(colour, ['pink'])] });
      expect((await box.publish()).status).toBe(200);
      return { colour, stems, box: box.id };
    }
    type Item = { name: string; price: { amount: number; from: boolean } };
    const names = async (query: string) => {
      const res = await get(`/products?${query}`);
      expect(res.status).toBe(200);
      expect(res.body.total).toBe(res.body.items.length);
      return (res.body.items as Item[]).map((i) => i.name).sort();
    };

    it('filters by colour: any of the chosen values', async () => {
      await shop();
      expect(await names('attr=colour:white')).toEqual(['White Charm']);
      expect(await names('attr=colour:pink')).toEqual(['Grace Box', 'Rose Reverie']);
      expect(await names('attr=colour:red,white')).toEqual(['Rose Reverie', 'White Charm']);
      expect(await names('attr=colour:blue')).toEqual([]);
      expect(await names('attr=nothing:red')).toEqual([]);
    });

    it('needs every chosen attribute, and prices the card from the matching sizes', async () => {
      await shop();
      expect(await names('attr=stems:51')).toEqual(['Rose Reverie']);
      expect(await names('attr=stems:18&attr=colour:white')).toEqual(['White Charm']);
      expect(await names('attr=stems:51&attr=colour:white')).toEqual([]);
      const res = await get('/products?attr=stems:31,51&sort=price_desc');
      expect((res.body.items as Item[]).map((i) => [i.name, i.price.amount, i.price.from])).toEqual(
        [
          ['Rose Reverie', 84800, false],
          ['White Charm', 46500, false],
        ],
      );
    });

    it('filters by price range on the price paid now, for the chosen size', async () => {
      await shop();
      expect(await names('maxPrice=20000')).toEqual(['Grace Box']);
      expect(await names('minPrice=40000')).toEqual(['Rose Reverie', 'White Charm']);
      expect(await names('minPrice=26500&maxPrice=29900')).toEqual(['Rose Reverie', 'White Charm']);
      // The 51 stem size costs 848: a cheaper size of the same bouquet does not count.
      expect(await names('attr=stems:51&maxPrice=30000')).toEqual([]);
      await live('Sale Box', 50000, {
        priceExtra: {
          sale: 19000,
          saleStartsAt: new Date(Date.now() - 3_600_000).toISOString(),
          saleEndsAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      });
      expect(await names('maxPrice=19000&limit=47')).toEqual(['Grace Box', 'Sale Box']);
    });

    it('does not offer a size that is switched off, or an attribute hidden from shoppers', async () => {
      const { colour, box } = await shop();
      await asPlatform(async (tx) => {
        const big = await tx.marketPrice.findFirstOrThrow({
          where: { regularMinor: 84800 },
          select: { variationId: true },
        });
        await tx.variation.update({ where: { id: big.variationId! }, data: { active: false } });
      });
      await manager.call('put', P(box, '/attributes'), {
        attributes: [use(colour, ['pink'], false, false)],
      });
      expect(await names('attr=stems:51')).toEqual([]);
      expect(await names('attr=colour:pink')).toEqual(['Rose Reverie']);
    });

    it('refuses filters it cannot read', async () => {
      for (const query of [
        'attr=colour',
        'attr=colour:',
        'attr=:red',
        'attr=Colour:RED',
        'minPrice=-1',
        'maxPrice=1.5',
        'minPrice=500&maxPrice=100',
      ]) {
        expect([query, (await get(`/products?${query}`)).status]).toEqual([query, 400]);
      }
    });

    it('lists the filters that have something to show, for the whole shop or one category', async () => {
      const { box } = await shop();
      const res = await get('/filters');
      expect(res.status).toBe(200);
      expect(res.headers['cache-control']).toContain('max-age=30');
      expect(res.body.price).toEqual({ currency: 'AED', min: 18000, max: 84800 });
      expect(res.body.attributes).toEqual([
        {
          key: 'colour',
          label: 'colour',
          kind: 'COLOR',
          values: [
            { key: 'red', label: 'red', colorHex: '#B3122A', count: 1 },
            { key: 'pink', label: 'pink', colorHex: '#EF9FB4', count: 2 },
            { key: 'white', label: 'white', colorHex: '#FBF8F2', count: 1 },
          ],
        },
        {
          key: 'stems',
          label: 'stems',
          kind: 'NUMBER',
          values: [
            { key: '18', label: '18', colorHex: null, count: 2 },
            { key: '31', label: '31', colorHex: null, count: 1 },
            { key: '51', label: '51', colorHex: null, count: 1 },
          ],
        },
      ]);
      const cat = await manager.call('post', base(brandA, 'categories'), {
        translations: [en('Boxes')],
        status: 'PUBLISHED',
      });
      await manager.call('put', P(box, '/taxonomy'), {
        primaryCategoryId: null,
        categoryIds: [cat.body.id],
        collectionIds: [],
        tagIds: [],
      });
      const inBoxes = await get('/filters?category=boxes');
      expect(inBoxes.body.price).toEqual({ currency: 'AED', min: 18000, max: 18000 });
      expect(inBoxes.body.attributes.map((a: { key: string }) => a.key)).toEqual(['colour']);
      const beta = await get('/filters', 'beta.test');
      expect(beta.body).toMatchObject({ price: null, attributes: [] });
    });
  });

  it('shows bundle components', async () => {
    const rose = await live('Rose', 5000);
    const gift = await listed('Gift Set', 12000, { type: 'BUNDLE' });
    await manager.call('put', P(gift.id, '/bundle'), { items: [{ productId: rose, quantity: 2 }] });
    expect((await gift.publish()).status).toBe(200);
    const detail = await get('/products/gift-set');
    expect(detail.body.bundle).toEqual([{ name: 'Rose', quantity: 2 }]);
  });
});
