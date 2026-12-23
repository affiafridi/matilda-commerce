import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { AppModule } from '../../app.module';
import { configureApp } from '../../app.setup';
import { seed } from '../../cli/seed';
import { loadEnv } from '../../config/env';
import { uuidv7 } from '../../common/ids/uuid7';
import { ConsoleMailAdapter } from '../../common/mail/console-mail.adapter';
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import type { AdminActor } from '../admin/admin-common';
import type { Grant, Scope } from '../iam/authorization/scope';
import { OrderManagementService } from '../orders/order-management.service';
import { EmailChannelAdapter } from './channel-adapters';
import { MAX_ATTEMPTS, NotificationsService, maskRecipient } from './notifications.service';

/**
 * Notifications (Phase 6 step 6.10) against a real database: the outbox written with the change,
 * recipients and preferences, template choice, dispatch with retries, the log and the templates.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test Street' });
const HOUR = 3_600_000;

describe('notifications (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let notifications: NotificationsService;
  let mail: ConsoleMailAdapter;
  const ids = { brand: uuidv7(), market: uuidv7(), otherMarket: uuidv7(), branch: uuidv7() };
  let seq = 0;

  const scoped = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, platform, fn);
  const grant = (permissions: string[], scope: Scope = { brandId: ids.brand }): Grant => ({
    assignmentId: uuidv7(),
    roleId: uuidv7(),
    permissions: new Set(permissions),
    scope,
  });
  const staff = (permissions: string[]): AdminActor => ({
    staffId: uuidv7(),
    sessionId: uuidv7(),
    grants: [grant(permissions)],
  });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

  async function customer(language: string | null = null) {
    const c = await scoped((tx) =>
      tx.customer.create({
        data: {
          brandId: ids.brand,
          email: `c${uuidv7()}@example.test`,
          passwordHash: 'x',
          fullName: 'Test Customer',
          preferredLanguage: language,
        },
      }),
    );
    return c.id;
  }

  async function order(over: { customerId?: string | null; status?: string } = {}) {
    const id = uuidv7();
    seq += 1;
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform', 'on', true)`);
      await client.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, customer_id, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key, updated_at)
         VALUES ($1,$2,$3,$4,'AED',1000,0,0,48,1000,true,$5,$6,'+971500000000','Test Buyer',
           $7,'+971500000000','Test Recipient','+971500000001',$8,$9, now())`,
        [
          id,
          ids.brand,
          ids.market,
          `NT-${String(seq).padStart(6, '0')}`,
          over.customerId ?? null,
          over.customerId ? null : 'guest@example.test',
          over.customerId ? 'member@example.test' : 'guest@example.test',
          addr,
          `idem-${id}`,
        ],
      );
      await client.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Test"}',2,500,0,48,1000)`,
        [uuidv7(), ids.brand, id],
      );
      await client.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [id, ids.branch],
      );
      await client.query(
        `UPDATE customer_order SET status = 'CONFIRMED', confirmed_at = now() WHERE id = $1`,
        [id],
      );
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    return id;
  }

  const publish = (
    orderId: string,
    event: Parameters<NotificationsService['publish']>[1]['event'] = 'ORDER_CONFIRMED',
    key = 'k1',
  ) => scoped((tx) => notifications.publish(tx, { brandId: ids.brand, orderId, event, key }));
  const jobsOf = (orderId: string) =>
    scoped((tx) =>
      tx.notificationJob.findMany({ where: { orderId }, orderBy: [{ channel: 'asc' }] }),
    );
  const addTemplate = (over: {
    marketId?: string | null;
    language?: string;
    channel?: 'EMAIL' | 'IN_APP';
    subject?: string | null;
    body: string;
    event?: string;
  }) =>
    scoped((tx) =>
      tx.notificationTemplate.create({
        data: {
          brandId: ids.brand,
          marketId: over.marketId ?? null,
          event: over.event ?? 'ORDER_CONFIRMED',
          channel: over.channel ?? 'EMAIL',
          language: over.language ?? 'en',
          version: 1,
          subject: over.subject ?? 'Subject',
          body: over.body,
        },
      }),
    );
  const deactivate = () =>
    scoped((tx) => tx.notificationTemplate.updateMany({ data: { status: 'INACTIVE' } }));

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.LOG_LEVEL = 'silent';
    process.env.DATABASE_URL = testAppUrl();
    owner = createPool(testOwnerUrl());
    db = new PrismaClient({ adapter: new PrismaPg({ connectionString: testOwnerUrl() }) });
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await seed(db, 'reference');
    const ae = (await db.country.findFirstOrThrow({ where: { iso2: 'AE' } })).id;
    const other = (
      await db.country.upsert({
        where: { iso2: 'SA' },
        update: {},
        create: { iso2: 'SA', iso3: 'SAU', name: 'Saudi Arabia' },
      })
    ).id;
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query(`SELECT set_config('app.platform', 'on', true)`);
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES ($1,'nt-a','Notify A','ACTIVE', now())`,
        [ids.brand],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES
          ($1,$3,$4,'ae','Asia/Dubai', now()), ($2,$3,$5,'xx','Asia/Dubai', now())`,
        [ids.market, ids.otherMarket, ids.brand, ae, other],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true), ($2,'AED',true)`,
        [ids.market, ids.otherMarket],
      );
      await c.query(
        `INSERT INTO branch (id, code, name, country_id, timezone, updated_at) VALUES ($1,$2,$2,$3,'Asia/Dubai', now())`,
        [ids.branch, `nt-${ids.branch}`, ae],
      );
      await c.query(
        `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
        [ids.branch, ids.market, ae],
      );
      await c.query('COMMIT');
    } finally {
      c.release();
    }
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
    notifications = app.get(NotificationsService);
    mail = app.get(ConsoleMailAdapter);
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await deactivate();
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  // ------------------------------------------------------------------ outbox

  describe('publishing', () => {
    it('queues an email for a guest, and an email and an in-app message for a customer', async () => {
      const guest = await order();
      expect(await publish(guest)).toBe(1);
      expect((await jobsOf(guest)).map((j) => j.channel)).toEqual(['EMAIL']);
      const member = await order({ customerId: await customer() });
      expect(await publish(member)).toBe(2);
      const jobs = await jobsOf(member);
      expect(jobs.map((j) => j.channel)).toEqual(['EMAIL', 'IN_APP']);
      expect(jobs.find((j) => j.channel === 'IN_APP')!.recipient).toBeNull();
      expect(jobs.every((j) => j.status === 'PENDING')).toBe(true);
    });

    it('queues the same occurrence once, however often it is published', async () => {
      const id = await order();
      await publish(id, 'ORDER_CONFIRMED', 'same');
      expect(await publish(id, 'ORDER_CONFIRMED', 'same')).toBe(0);
      expect(await publish(id, 'ORDER_CONFIRMED', 'other')).toBe(1);
      expect(await jobsOf(id)).toHaveLength(2);
    });

    it('skips a channel the customer switched off', async () => {
      const customerId = await customer();
      await scoped((tx) =>
        tx.customerNotificationPreference.create({
          data: { brandId: ids.brand, customerId, channel: 'IN_APP', enabled: false },
        }),
      );
      const id = await order({ customerId });
      await publish(id);
      expect((await jobsOf(id)).map((j) => j.channel)).toEqual(['EMAIL']);
    });

    it('rolls back with the change it announces', async () => {
      const id = await order();
      await scoped(async (tx) => {
        await notifications.publish(tx, {
          brandId: ids.brand,
          orderId: id,
          event: 'ORDER_CANCELLED',
          key: 'rollback',
        });
        throw new Error('the change failed');
      }).catch(() => undefined);
      expect(await jobsOf(id)).toHaveLength(0);
    });

    it('picks the template by language first, then market, then the brand wide one', async () => {
      const brandEn = await addTemplate({ body: 'brand en', language: 'en' });
      const marketEn = await addTemplate({ body: 'market en', marketId: ids.market });
      const brandAr = await addTemplate({ body: 'brand ar', language: 'ar' });
      const arabic = await order({ customerId: await customer('ar') });
      await publish(arabic);
      const email = (await jobsOf(arabic)).find((j) => j.channel === 'EMAIL')!;
      expect(email).toMatchObject({ templateId: brandAr.id, language: 'ar' });
      const english = await order();
      await publish(english);
      expect((await jobsOf(english))[0]!.templateId).toBe(marketEn.id);
      expect(brandEn.id).not.toBe(marketEn.id);
    });
  });

  // ------------------------------------------------------------------ dispatch

  describe('dispatching', () => {
    it('sends the built-in wording when no template exists, and marks the message sent', async () => {
      const id = await order();
      await publish(id);
      const before = mail.outbox.length;
      await notifications.dispatch(new Date(Date.now() + 1000));
      const sent = mail.outbox.slice(before).filter((m) => m.to === 'guest@example.test');
      expect(sent.at(-1)).toMatchObject({
        subject: expect.stringMatching(/^Order NT-\d+ confirmed$/),
        text: expect.stringContaining('Total: AED 10.00'),
      });
      const [job] = await jobsOf(id);
      expect(job).toMatchObject({ status: 'SENT', attempts: 1 });
      expect(job!.sentAt).not.toBeNull();
    });

    it('sends a brand template with its values filled in', async () => {
      await addTemplate({ subject: 'Hi {{customerName}}', body: 'Order {{orderNumber}} is yours' });
      const id = await order();
      await publish(id);
      const before = mail.outbox.length;
      await notifications.dispatch(new Date(Date.now() + 1000));
      const message = mail.outbox.slice(before).find((m) => m.to === 'guest@example.test');
      expect(message).toMatchObject({ subject: 'Hi Test Buyer' });
      expect(message!.text).toMatch(/^Order NT-\d+ is yours$/);
    });

    it('marks an in-app message sent without sending anything out', async () => {
      const id = await order({ customerId: await customer() });
      await publish(id);
      const before = mail.outbox.length;
      await notifications.dispatch(new Date(Date.now() + 1000));
      const inApp = (await jobsOf(id)).find((j) => j.channel === 'IN_APP')!;
      expect(inApp.status).toBe('SENT');
      expect(mail.outbox.length).toBe(before + 1);
    });

    it('retries a failure after a wait, and gives up after the last attempt', async () => {
      const send = jest
        .spyOn(app.get(EmailChannelAdapter), 'send')
        .mockRejectedValue(new Error('Mail server down'));
      const id = await order();
      await publish(id);
      let now = new Date(Date.now() + 1000);
      await notifications.dispatch(now);
      let [job] = await jobsOf(id);
      expect(job).toMatchObject({ status: 'FAILED', attempts: 1, lastError: 'Mail server down' });
      // Not yet due: nothing happens.
      await notifications.dispatch(now);
      expect(send).toHaveBeenCalledTimes(1);
      for (let attempt = 2; attempt <= MAX_ATTEMPTS; attempt += 1) {
        now = new Date(now.getTime() + 3 * HOUR);
        await notifications.dispatch(now);
      }
      [job] = await jobsOf(id);
      expect(job).toMatchObject({ status: 'DEAD', attempts: MAX_ATTEMPTS });
      now = new Date(now.getTime() + 10 * HOUR);
      await notifications.dispatch(now);
      expect(send).toHaveBeenCalledTimes(MAX_ATTEMPTS);
    });

    it('succeeds on a retry', async () => {
      jest.spyOn(app.get(EmailChannelAdapter), 'send').mockRejectedValueOnce(new Error('Blip'));
      const id = await order();
      await publish(id);
      const now = new Date(Date.now() + 1000);
      await notifications.dispatch(now);
      await notifications.dispatch(new Date(now.getTime() + 2 * HOUR));
      expect((await jobsOf(id))[0]).toMatchObject({ status: 'SENT', attempts: 2, lastError: null });
    });

    it('sends once when two dispatchers run at the same time', async () => {
      const id = await order();
      await publish(id);
      const send = jest.spyOn(app.get(EmailChannelAdapter), 'send');
      const now = new Date(Date.now() + 1000);
      await Promise.all([notifications.dispatch(now), notifications.dispatch(now)]);
      expect(send.mock.calls.filter(([m]) => m.recipient === 'guest@example.test')).toHaveLength(1);
      expect((await jobsOf(id))[0]!.attempts).toBe(1);
    });

    it('clears the address and values of old finished messages, keeping the log line', async () => {
      const id = await order();
      await publish(id);
      const now = new Date(Date.now() + 1000);
      await notifications.dispatch(now);
      expect(await notifications.clearFinished(now, 30)).toBe(0);
      const cleared = await notifications.clearFinished(
        new Date(now.getTime() + 31 * 24 * HOUR),
        30,
      );
      expect(cleared).toBeGreaterThanOrEqual(1);
      expect((await jobsOf(id))[0]).toMatchObject({
        status: 'SENT',
        recipient: null,
        variables: {},
      });
    });
  });

  // ------------------------------------------------------------------ staff reads and templates

  describe('log and templates', () => {
    it('shows the log with masked addresses, filtered, to those who may view it', async () => {
      const id = await order();
      await publish(id);
      const viewer = staff(['notifications.view']);
      const log = await notifications.log(viewer, ids.brand, { orderId: id });
      expect(log.items).toHaveLength(1);
      expect(log.items[0]).toMatchObject({ recipient: 'g***@example.test', status: 'PENDING' });
      expect(JSON.stringify(log)).not.toContain('guest@example.test');
      expect(
        (await notifications.log(viewer, ids.brand, { orderId: id, status: 'SENT' })).items,
      ).toEqual([]);
      expect(await code(notifications.log(staff(['orders.view']), ids.brand, {}))).toBe(
        'FORBIDDEN',
      );
      expect(maskRecipient(null)).toBeNull();
    });

    it('saves a new version that replaces the live one, and keeps the old', async () => {
      const manager = staff(['notifications.manage', 'notifications.view']);
      const input = {
        event: 'ORDER_READY' as const,
        channel: 'EMAIL' as const,
        language: 'en',
        subject: 'Ready',
        body: 'Order {{orderNumber}} is ready',
      };
      const first = await notifications.createTemplate(manager, ids.brand, input);
      const second = await notifications.createTemplate(manager, ids.brand, {
        ...input,
        body: 'Good news: {{orderNumber}} is ready',
      });
      expect([first.version, second.version]).toEqual([1, 2]);
      const listed = await notifications.listTemplates(manager, ids.brand, 'ORDER_READY');
      expect(listed.items.filter((t) => t.status === 'ACTIVE').map((t) => t.version)).toEqual([2]);
      expect(listed.items).toHaveLength(2);
    });

    it('refuses unknown values, an email without a subject, and a missing permission', async () => {
      const manager = staff(['notifications.manage']);
      const base = { event: 'ORDER_READY' as const, language: 'en', body: 'Hi' };
      expect(
        await code(
          notifications.createTemplate(manager, ids.brand, {
            ...base,
            channel: 'IN_APP',
            body: 'Your {{cardNumber}}',
          }),
        ),
      ).toBe('VALIDATION_FAILED');
      expect(
        await code(notifications.createTemplate(manager, ids.brand, { ...base, channel: 'EMAIL' })),
      ).toBe('VALIDATION_FAILED');
      expect(
        await code(
          notifications.createTemplate(staff(['notifications.view']), ids.brand, {
            ...base,
            channel: 'IN_APP',
          }),
        ),
      ).toBe('FORBIDDEN');
      expect(
        await code(
          notifications.createTemplate(manager, ids.brand, {
            ...base,
            channel: 'IN_APP',
            marketId: uuidv7(),
          }),
        ),
      ).toBe('MARKET_NOT_FOUND');
    });

    it('previews a template with sample values and saves nothing', async () => {
      const manager = staff(['notifications.manage']);
      const shown = await notifications.preview(manager, ids.brand, {
        subject: 'For {{customerName}}',
        body: 'Order {{orderNumber}}, total {{total}}',
      });
      expect(shown).toEqual({
        subject: 'For Sample Customer',
        body: 'Order ORD-000123, total AED 250.00',
      });
    });
  });

  // ------------------------------------------------------------------ hooks

  describe('events from the order code', () => {
    it('queues the cancellation message together with the cancellation', async () => {
      const id = await order({ customerId: await customer() });
      const actor = staff(['orders.cancel']);
      await app
        .get(OrderManagementService)
        .cancel(actor, ids.brand, id, { reason: 'Customer asked' });
      const jobs = await jobsOf(id);
      expect(jobs.map((j) => `${j.event}:${j.channel}`)).toEqual([
        'ORDER_CANCELLED:EMAIL',
        'ORDER_CANCELLED:IN_APP',
      ]);
    });
  });
});
