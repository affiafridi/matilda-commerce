import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import request from 'supertest';
import { UnsubscribeService } from './unsubscribe.service';
import { MailPort, type MailMessage } from '../../common/mail/mail.port';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { hashToken } from '../../common/security/tokens';
import { loadEnv } from '../../config/env';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import { TenantResolver } from '../tenancy/tenant-resolver.service';
import { ConsentService } from '../tracking/consent.service';
import { ServerEventSender } from '../tracking/event-sender';
import { ServerEventsService } from '../tracking/server-events.service';
import { CampaignDispatchService } from './campaign-dispatch.service';

/**
 * Tracking, consent, server events (Phase 7 step 7.9) and campaigns, cart reminders and
 * unsubscribe (step 7.10).
 */

const ORIGIN = 'http://localhost:3001';
const API = '/api/v1/admin/brands';
const PLATFORM = { brandIds: [], platform: true } as const;

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

describe('Tracking and marketing (HTTP + database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let mediaDir = '';
  let token = '';
  let csrf = '';
  let counter = 0;
  const events: { target: string; value: string; emailHash: string }[] = [];
  let providerDown = false;
  const mails: MailMessage[] = [];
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
      .overrideProvider(ServerEventSender)
      .useValue({
        send: (target: string, event: { value: string; emailHash: string }) => {
          if (providerDown) return Promise.reject(new Error('The provider answered HTTP 500'));
          events.push({ target, value: event.value, emailHash: event.emailHash });
          return Promise.resolve();
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    configureApp(app, loadEnv());
    await app.init();
    jest.spyOn(app.get(MailPort), 'send').mockImplementation((message) => {
      mails.push(message);
      return Promise.resolve();
    });
  });

  afterAll(async () => {
    await app.close();
    await db.$disconnect();
    await owner.end();
    rmSync(mediaDir, { recursive: true, force: true });
  });

  beforeEach(async () => {
    events.length = 0;
    mails.length = 0;
    providerDown = false;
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

  const T = (rest = '') => `${id.brandA}/tracking${rest}`;
  const C = (rest = '') => `${id.brandA}/campaigns${rest}`;
  const consent = (body: object, host = 'alpha.test') =>
    request(app.getHttpServer()).post('/api/v1/consent').set('Host', host).send(body);
  const choose = async (analytics: boolean, marketing: boolean, visitorId?: string) => {
    const res = await consent({ analytics, marketing, visitorId, policyVersion: '1' });
    expect(res.status).toBe(200);
    return res.body as { visitorId: string; tags: Record<string, string> };
  };
  const tracking = {
    enabled: true,
    ids: { GA4: 'G-ABC12345', META_PIXEL: '123456789012' },
    secrets: { gaApiSecret: 'ga-secret-value', metaAccessToken: 'meta-token-'.repeat(3) },
  };

  const order = (visitorId: string, customerId?: string) =>
    asPlatform(async (tx) => {
      const n = ++counter;
      const row = await tx.customerOrder.create({
        data: {
          brandId: id.brandA,
          marketId: id.ae,
          customerId,
          number: `TM-${String(n).padStart(6, '0')}`,
          currencyCode: 'AED',
          subtotalMinor: 12550,
          discountMinor: 0,
          deliveryFeeMinor: 0,
          taxMinor: 0,
          totalMinor: 12550,
          taxInclusive: true,
          guestEmail: 'Buyer@Example.test',
          guestPhone: '+971500000000',
          contactName: 'Buyer',
          contactEmail: 'Buyer@Example.test',
          contactPhone: '+971 50 000 0000',
          recipientName: 'Friend',
          recipientPhone: '+971500000001',
          deliveryAddress: { line1: '1 Test Street' },
          idempotencyKey: `tracking-${n}-${Date.now()}`,
        },
      });
      // An order starts as a draft, gets its lines and then moves through the statuses.
      await tx.orderLine.create({
        data: {
          brandId: id.brandA,
          orderId: row.id,
          position: 1,
          kind: 'PRODUCT',
          name: { en: 'Roses' },
          quantity: 1,
          unitMinor: 12550,
          discountMinor: 0,
          taxMinor: 0,
          totalMinor: 12550,
        },
      });
      await tx.customerOrder.update({ where: { id: row.id }, data: { status: 'PENDING_PAYMENT' } });
      await tx.customerOrder.update({
        where: { id: row.id },
        data: { status: 'CONFIRMED', confirmedAt: new Date() },
      });
      return row.id;
    });
  const linked = async (visitorId: string) => {
    const orderId = await order(visitorId);
    await app.get(ConsentService).linkOrder(id.brandA, orderId, visitorId);
    return orderId;
  };

  it('keeps provider keys secret and versions the settings', async () => {
    const first = await ok('post', T(), tracking);
    expect(first).toMatchObject({ version: 1, hasGaApiSecret: true, hasMetaAccessToken: true });
    const second = await ok('post', T(), {
      enabled: true,
      ids: { GA4: 'G-NEW12345' },
      secrets: { metaAccessToken: null },
    });
    expect(second).toMatchObject({ version: 2, hasGaApiSecret: true, hasMetaAccessToken: false });
    const list = await admin('get', T());
    expect(list.body.items.map((i: { enabled: boolean }) => i.enabled)).toEqual([true, false]);
    expect(JSON.stringify(list.body)).not.toMatch(/ga-secret|meta-token|Ciphertext/i);
    const stored = await asPlatform((tx) => tx.trackingConfig.findMany());
    expect(JSON.stringify(stored)).not.toMatch(/ga-secret|meta-token/);
    const viewer = await staffFor(['tracking.view']);
    expect((await viewer('post', T(), tracking)).status).toBe(403);
    expect((await admin('post', T(), { enabled: true, ids: { GA4: 'x' } })).status).toBe(400);
  });

  it('tells a visitor only about the tags their latest choice allows', async () => {
    await ok('post', T(), tracking);
    const none = await request(app.getHttpServer())
      .get('/api/v1/consent')
      .set('Host', 'alpha.test');
    expect(none.body).toMatchObject({ recorded: false, tags: {} });
    const partial = await choose(true, false);
    expect(partial.tags).toEqual({ GA4: 'G-ABC12345' });
    const all = await choose(true, true, partial.visitorId);
    expect(all.visitorId).toBe(partial.visitorId);
    expect(Object.keys(all.tags).sort()).toEqual(['GA4', 'META_PIXEL']);
    // A value we never issued is not taken over.
    const invented = await choose(false, false, 'invented-by-the-client-000');
    expect(invented.visitorId).not.toBe('invented-by-the-client-000');
    const other = await consent(
      { analytics: true, marketing: true, policyVersion: '1' },
      'beta.test',
    );
    expect(other.body.tags).toEqual({});
  });

  it('sends purchase events only with consent, and retries a failing provider', async () => {
    await ok('post', T(), tracking);
    const agreed = await choose(true, false);
    await linked(agreed.visitorId);
    const service = app.get(ServerEventsService);
    expect(await service.plan()).toBe(1);
    expect(await service.plan()).toBe(0);
    providerDown = true;
    expect(await service.dispatch()).toMatchObject({ failed: 1, sent: 0 });
    providerDown = false;
    expect(await service.dispatch()).toMatchObject({ sent: 0 });
    expect(await service.dispatch(new Date(Date.now() + 3_600_000))).toMatchObject({ sent: 1 });
    expect(events).toEqual([
      {
        target: 'GA4',
        value: '125.50',
        emailHash: createHash('sha256').update('buyer@example.test').digest('hex'),
      },
    ]);

    const later = await choose(true, true);
    await linked(later.visitorId);
    expect(await service.plan()).toBe(2);
    await choose(false, false, later.visitorId);
    expect(await service.dispatch()).toMatchObject({ sent: 0, skipped: 2 });
    expect(events).toHaveLength(1);
  });

  const customer = (name: string, over: object = {}) =>
    asPlatform((tx) =>
      tx.customer.create({
        data: {
          brandId: id.brandA,
          email: `${name}@example.test`,
          fullName: name,
          passwordHash: 'fixture-no-login',
          emailVerifiedAt: new Date(),
          marketingConsent: true,
          ...over,
        },
      }),
    );
  const draft = (over: object = {}) => ({
    name: 'Spring',
    kind: 'BROADCAST',
    language: 'en',
    subject: 'Spring flowers',
    body: 'Come and see.',
    ...over,
  });
  const dispatch = () => app.get(CampaignDispatchService).run(new Date(Date.now() + 1000));

  it('writes only to consenting customers, and stops when they unsubscribe', async () => {
    await customer('yes');
    await customer('no', { marketingConsent: false });
    await customer('unverified', { emailVerifiedAt: null });
    const campaignId = await made(C(), draft());
    expect((await admin('get', C(`/${campaignId}/audience`))).body.count).toBe(1);
    expect((await ok('post', C(`/${campaignId}/test`))).sentTo).toMatch(/content-/);
    expect(mails).toHaveLength(1);
    mails.length = 0;

    const writer = await staffFor(['marketing.view', 'marketing.edit']);
    expect((await writer('post', C(`/${campaignId}/schedule`), {})).status).toBe(403);
    await ok('post', C(`/${campaignId}/schedule`));
    expect(await dispatch()).toMatchObject({ sent: 1 });
    expect(await dispatch()).toMatchObject({ sent: 0 });
    expect(mails.map((m) => m.to)).toEqual(['yes@example.test']);
    const done = await admin('get', C(`/${campaignId}`));
    expect(done.body).toMatchObject({ status: 'SENT', results: { SENT: 1, FAILED: 0 } });
    expect((await admin('put', C(`/${campaignId}`), draft())).status).toBe(409);

    const link = /unsubscribe\?token=(\S+)/.exec(mails[0]!.text)!;
    const token = decodeURIComponent(link[1]!);
    const stop = (value: string, host = 'alpha.test') =>
      request(app.getHttpServer())
        .post('/api/v1/unsubscribe')
        .set('Host', host)
        .send({ token: value });
    expect((await stop(`${token.slice(0, -4)}AAAA`)).status).toBe(422);
    expect((await stop(token, 'beta.test')).status).toBe(422);
    expect((await stop(token)).status).toBe(200);
    expect((await stop(token)).status).toBe(200);
    const after = await asPlatform((tx) =>
      tx.customer.findFirstOrThrow({ where: { email: 'yes@example.test' } }),
    );
    expect(after.marketingConsent).toBe(false);
    // Ticking the box again does not take the address off the unsubscribe list.
    await asPlatform((tx) =>
      tx.customer.update({ where: { id: after.id }, data: { marketingConsent: true } }),
    );
    const next = await made(C(), draft());
    expect((await admin('post', C(`/${next}/schedule`), {})).status).toBe(422);

    const forgotten = await app
      .get(CampaignDispatchService)
      .forgetRecipients(new Date(Date.now() + 31 * 86_400_000));
    expect(forgotten).toBe(1);
  });

  it('reminds an abandoned cart once, and not after an order', async () => {
    const flower = await product('Rose');
    const left = async (name: string) => {
      const who = await customer(name);
      await asPlatform(async (tx) => {
        const cart = await tx.cart.create({
          data: {
            brandId: id.brandA,
            marketId: id.ae,
            currencyCode: 'AED',
            customerId: who.id,
            status: 'ABANDONED',
            abandonedAt: new Date(Date.now() - 3 * 3_600_000),
            lastActivityAt: new Date(Date.now() - 5 * 3_600_000),
          },
        });
        await tx.cartLine.create({
          data: { brandId: id.brandA, cartId: cart.id, productId: flower, quantity: 1 },
        });
      });
      return who;
    };
    await left('forgot');
    const bought = await left('bought');
    await order('no-visitor-at-all-000000', bought.id);

    const reminder = draft({ kind: 'ABANDONED_CART', delayHours: 2, subject: 'Still there' });
    const first = await made(C(), reminder);
    const second = await made(C(), reminder);
    expect(await dispatch()).toMatchObject({ sent: 0 });
    await ok('post', C(`/${first}/schedule`));
    expect((await admin('post', C(`/${second}/schedule`), {})).body.code).toBe('REMINDER_EXISTS');
    expect(await dispatch()).toMatchObject({ sent: 1 });
    expect(await dispatch()).toMatchObject({ sent: 0 });
    expect(mails.map((m) => m.to)).toEqual(['forgot@example.test']);
    expect((await ok('post', C(`/${first}/cancel`))).status).toBe('CANCELLED');
  });

  /** Many customers who each left a cart at the same moment, written in one go. */
  const leftCarts = async (prefix: string, count: number, hoursAgo: number, over: object = {}) => {
    const flower = await product(`Rose ${prefix}`);
    return asPlatform(async (tx) => {
      const who = await tx.customer.createManyAndReturn({
        data: Array.from({ length: count }, (_, i) => ({
          brandId: id.brandA,
          email: `${prefix}-${i}@example.test`,
          fullName: prefix,
          passwordHash: 'fixture-no-login',
          emailVerifiedAt: new Date(),
          marketingConsent: true,
          ...over,
        })),
      });
      const carts = await tx.cart.createManyAndReturn({
        data: who.map((c) => ({
          brandId: id.brandA,
          marketId: id.ae,
          currencyCode: 'AED',
          customerId: c.id,
          status: 'ABANDONED' as const,
          abandonedAt: new Date(Date.now() - hoursAgo * 3_600_000),
          lastActivityAt: new Date(Date.now() - (hoursAgo + 1) * 3_600_000),
        })),
      });
      await tx.cartLine.createMany({
        data: carts.map((c) => ({
          brandId: id.brandA,
          cartId: c.id,
          productId: flower,
          quantity: 1,
        })),
      });
      return who.map((c) => c.id);
    });
  };
  const reminderOn = async (language: string) => {
    const campaignId = await made(
      C(),
      draft({ kind: 'ABANDONED_CART', delayHours: 2, language, subject: 'Still there' }),
    );
    await ok('post', C(`/${campaignId}/schedule`));
  };

  it('does not let carts in another language hold up a reminder', async () => {
    await leftCarts('english', 100, 20);
    await leftCarts('arabic', 1, 3, { preferredLanguage: 'ar' });
    await reminderOn('ar');
    expect(await dispatch()).toMatchObject({ sent: 1 });
    expect(mails.map((m) => m.to)).toEqual(['arabic-0@example.test']);
  }, 60_000);

  it('does not let carts followed by an order hold up a reminder', async () => {
    const bought = await leftCarts('bought', 100, 20);
    for (const customerId of bought) await order('no-visitor-at-all-000000', customerId);
    await leftCarts('forgot', 1, 3);
    await reminderOn('en');
    expect(await dispatch()).toMatchObject({ sent: 1 });
    expect(mails.map((m) => m.to)).toEqual(['forgot-0@example.test']);
  }, 120_000);

  it('sends the other messages when one cannot be prepared', async () => {
    await customer('first');
    await customer('second');
    const campaignId = await made(C(), draft());
    await ok('post', C(`/${campaignId}/schedule`));
    const broken = jest.spyOn(app.get(UnsubscribeService), 'token').mockImplementationOnce(() => {
      throw new Error('cannot seal');
    });
    expect(await dispatch()).toMatchObject({ sent: 1 });
    broken.mockRestore();
    expect(await dispatch()).toMatchObject({ sent: 1 });
    expect(mails).toHaveLength(2);
  });

  it('keeps reporting purchases when the stored keys of one setting cannot be read', async () => {
    await ok('post', T(), tracking);
    const agreed = await choose(true, false);
    await linked(agreed.visitorId);
    const service = app.get(ServerEventsService);
    expect(await service.plan()).toBe(1);
    await asPlatform(async (tx) => {
      await tx.$executeRaw`ALTER TABLE tracking_config DISABLE TRIGGER USER`;
      const spoiled = await tx.$executeRaw`
        UPDATE tracking_config SET secrets_ciphertext = 'unreadable'`;
      expect(spoiled).toBe(1);
      await tx.$executeRaw`ALTER TABLE tracking_config ENABLE TRIGGER USER`;
    });
    await linked(agreed.visitorId);
    await expect(service.plan()).resolves.toBe(0);
    await expect(service.dispatch()).resolves.toMatchObject({ failed: 1, sent: 0 });
    const [event] = await asPlatform((tx) => tx.serverEvent.findMany());
    expect(event).toMatchObject({ status: 'FAILED', attempts: 1 });
  });
});
