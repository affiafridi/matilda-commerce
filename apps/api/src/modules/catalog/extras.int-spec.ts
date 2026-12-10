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

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';
interface Actor {
  call: (method: Method, path: string, body?: object) => request.Test;
}
describe('extras library (sets, places, dates, hiding)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let counter = 0;
  let brandA = '';
  let brandB = '';
  let marketA = '';
  let manager: Actor;
  let managerB: Actor;
  let viewer: Actor;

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

  async function auditCount(action: string): Promise<number> {
    const client = await owner.connect();
    try {
      await client.query(`SELECT set_config('app.platform','on',false)`);
      const res = await client.query('SELECT 1 FROM audit_log WHERE action = $1', [action]);
      return res.rowCount ?? 0;
    } finally {
      client.release();
    }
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
    await owner.query('TRUNCATE staff_user, brand, branch, role, auth_attempt CASCADE');
    await resetAuditLog(owner);
    await seed(db, 'reference');
    const ae = await db.country.findUniqueOrThrow({ where: { iso2: 'AE' } });
    const { a, b, m } = await asPlatform(async (tx) => {
      const a = await tx.brand.create({ data: { slug: 'alpha', name: 'Alpha' } });
      const b = await tx.brand.create({ data: { slug: 'beta', name: 'Beta' } });
      const m = await tx.market.create({
        data: { brandId: a.id, countryId: ae.id, code: 'ae', timezone: 'Asia/Dubai' },
      });
      return { a, b, m };
    });
    brandA = a.id;
    brandB = b.id;
    marketA = m.id;
    await asPlatform((tx) =>
      tx.marketCurrency.create({
        data: { marketId: m.id, currencyCode: 'AED', isDefault: true },
      }),
    );
    const MANAGE = [
      'products.view',
      'products.create',
      'products.edit',
      'products.delete',
      'taxonomy.manage',
      'pricing.edit',
    ];
    manager = await actor('manager', MANAGE, { brandId: brandA });
    managerB = await actor('managerb', MANAGE, { brandId: brandB });
    viewer = await actor('viewer', ['products.view'], { brandId: brandA });
  });

  const P = (id: string, rest = '') => base(brandA, `products/${id}${rest}`);
  const tr = (label: string) => [{ language: 'en', label }];
  const price = (delta: number) => ({ marketId: marketA, currency: 'AED', delta });

  async function newProduct(
    name: string,
    type: 'SIMPLE' | 'VARIABLE' | 'BUNDLE' = 'SIMPLE',
    sku?: string,
  ) {
    const res = await manager.call('post', base(brandA, 'products'), {
      type,
      sku,
      translations: [{ language: 'en', name }],
    });
    expect(res.status).toBe(201);
    return res.body as { id: string };
  }

  const group = (key: string, label: string, over: Record<string, unknown> = {}) => ({
    key,
    translations: tr(label),
    items: [
      {
        kind: 'INLINE',
        key: `${key}-one`,
        translations: tr(`${label} one`),
        prices: [price(1500)],
      },
      {
        kind: 'INLINE',
        key: `${key}-two`,
        translations: tr(`${label} two`),
        prices: [price(2500)],
      },
    ],
    ...over,
  });
  const X = (rest = '') => base(brandA, `extras${rest}`);
  const assign = (id: string, assignments: object[]) =>
    manager.call('put', X(`/${id}/assignments`), { assignments });
  async function placed(productId: string) {
    const res = await manager.call('get', X(`/product/${productId}`));
    expect(res.status).toBe(200);
    return res.body as {
      offered: Array<{ id: string; level: string; matched: boolean }>;
      hiddenHere: string[];
    };
  }

  it('creates a shared group with items and prices, and lists it', async () => {
    const res = await manager.call('post', X(), group('balloons', 'Balloons'));
    expect(res.status).toBe(201);
    expect(res.body.items).toHaveLength(2);
    const list = await manager.call('get', X());
    expect(list.body.groups.map((g: { key: string }) => g.key)).toEqual(['balloons']);
    expect(await auditCount('extras.group.create')).toBe(1);
  });

  it('shows a brand-wide group on every product and a category group only inside it', async () => {
    const everywhere = (await manager.call('post', X(), group('cards', 'Cards'))).body;
    const eid = (await manager.call('post', X(), group('eid', 'Eid'))).body;
    const cat = await manager.call('post', base(brandA, 'categories'), {
      translations: [{ language: 'en', name: 'Eid gifts', slug: 'eid-gifts' }],
    });
    await assign(everywhere.id, [{ scope: 'BRAND' }]);
    await assign(eid.id, [{ scope: 'CATEGORY', targetId: cat.body.id }]);
    const inside = await newProduct('Inside');
    const outside = await newProduct('Outside');
    await manager.call('put', P(inside.id, '/taxonomy'), {
      primaryCategoryId: cat.body.id,
      categoryIds: [cat.body.id],
      collectionIds: [],
      tagIds: [],
    });
    const one = await placed(inside.id);
    expect(one.offered.map((o) => [o.id === eid.id ? 'eid' : 'cards', o.level])).toEqual([
      ['eid', 'CATEGORY'],
      ['cards', 'BRAND'],
    ]);
    const two = await placed(outside.id);
    expect(two.offered.map((o) => o.id)).toEqual([everywhere.id]);
  });

  it('lets one product hide a brand-wide group and show it again', async () => {
    const g = (await manager.call('post', X(), group('cards', 'Cards'))).body;
    await assign(g.id, [{ scope: 'BRAND' }]);
    const p = await newProduct('Posy');
    const hidden = await manager.call('put', X(`/product/${p.id}`), { hide: [g.id] });
    expect(hidden.status).toBe(200);
    expect(hidden.body.offered).toEqual([]);
    expect(hidden.body.hiddenHere).toEqual([g.id]);
    const back = await manager.call('put', X(`/product/${p.id}`), { hide: [] });
    expect(back.body.offered.map((o: { id: string }) => o.id)).toEqual([g.id]);
  });

  it('only offers an assignment while its dates are in effect', async () => {
    const g = (await manager.call('post', X(), group('eid', 'Eid'))).body;
    const p = await newProduct('Box');
    const future = new Date(Date.now() + 7 * 86_400_000).toISOString();
    await assign(g.id, [{ scope: 'BRAND', startsAt: future }]);
    expect((await placed(p.id)).offered).toEqual([]);
    const past = new Date(Date.now() - 86_400_000).toISOString();
    await assign(g.id, [{ scope: 'BRAND', startsAt: past }]);
    expect((await placed(p.id)).offered).toHaveLength(1);
  });

  it('offers a browsable group on any product, never as required', async () => {
    const g = (
      await manager.call(
        'post',
        X(),
        group('treats', 'Treats', { browsable: true, required: true, minSelect: 1 }),
      )
    ).body;
    const p = await newProduct('Anything');
    const seen = await placed(p.id);
    expect(seen.offered).toEqual([
      expect.objectContaining({ id: g.id, level: 'BROWSE', matched: false }),
    ]);
  });

  it('refuses a malformed assignment, an unknown target and another brand', async () => {
    const g = (await manager.call('post', X(), group('cards', 'Cards'))).body;
    expect((await assign(g.id, [{ scope: 'BRAND', targetId: g.id }])).status).toBe(422);
    expect((await assign(g.id, [{ scope: 'CATEGORY' }])).status).toBe(422);
    expect(
      (
        await assign(g.id, [
          { scope: 'CATEGORY', targetId: '01a24f2b-7a56-7305-89c2-de7758b2d3ea' },
        ])
      ).status,
    ).toBe(422);
    expect((await managerB.call('get', X(`/${g.id}`))).status).toBe(403);
  });

  it('needs the pricing permission to change a price, and edit rights to write at all', async () => {
    const g = (await manager.call('post', X(), group('cards', 'Cards'))).body;
    const noPricing = await actor('nopricing', ['products.view', 'products.edit'], {
      brandId: brandA,
    });
    const repriced = group('cards', 'Cards');
    repriced.items[0]!.prices = [price(9900)];
    expect((await noPricing.call('put', X(`/${g.id}`), repriced)).status).toBe(403);
    expect((await manager.call('put', X(`/${g.id}`), repriced)).status).toBe(200);
    expect((await viewer.call('post', X(), group('more', 'More'))).status).toBe(403);
    expect((await viewer.call('get', X())).status).toBe(200);
  });

  it('keeps a group key fixed and deletes a group nothing uses', async () => {
    const g = (await manager.call('post', X(), group('cards', 'Cards'))).body;
    expect((await manager.call('put', X(`/${g.id}`), group('renamed', 'Cards'))).status).toBe(422);
    expect((await manager.call('delete', X(`/${g.id}`))).status).toBe(200);
    expect((await manager.call('get', X())).body.groups).toEqual([]);
  });

  it('describes products used as extras by name, for the admin cards', async () => {
    const p = await newProduct('Glass vase');
    const res = await manager.call('get', X(`/product-cards?ids=${p.id}`));
    expect(res.status).toBe(200);
    expect(res.body.products).toEqual([
      expect.objectContaining({ id: p.id, name: 'Glass vase', imageId: null, variations: [] }),
    ]);
    expect((await manager.call('get', X('/product-cards?ids=nope'))).status).toBe(400);
  });
});
