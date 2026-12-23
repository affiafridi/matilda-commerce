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
import { withScope } from '../../database/scope';
import { PrismaClient } from '../../generated/prisma/client';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';
import type { AdminActor } from '../admin/admin-common';
import type { Grant, Scope } from '../iam/authorization/scope';
import { RefundsService } from '../refunds/refunds.service';
import { renderDocumentHtml, type DocumentSnapshot } from './document-render';
import { DocumentsService } from './documents.service';

/**
 * Documents (Phase 6 step 6.9) against a real database: numbering, frozen snapshots, idempotent
 * issue, the automatic credit note, scope, and the printable page.
 */

const platform = { brandIds: [], platform: true } as const;
const addr = JSON.stringify({ line1: '1 Test <Street>', city: 'Dubai' });

describe('documents (database)', () => {
  let app: INestApplication;
  let owner: Pool;
  let db: PrismaClient;
  let documents: DocumentsService;
  let refunds: RefundsService;
  const ids = {
    brand: uuidv7(),
    otherBrand: uuidv7(),
    market: uuidv7(),
    otherMarket: uuidv7(),
    branchA: uuidv7(),
    branchB: uuidv7(),
  };
  let seq = 0;
  let version = 0;

  const scoped = <T>(fn: (tx: Parameters<Parameters<typeof withScope>[2]>[0]) => Promise<T>) =>
    withScope(db, platform, fn);

  const grant = (permissions: string[], scope: Scope = { brandId: ids.brand }): Grant => ({
    assignmentId: uuidv7(),
    roleId: uuidv7(),
    permissions: new Set(permissions),
    scope,
  });
  const staff = (permissions: string[], scope?: Scope): AdminActor => ({
    staffId: uuidv7(),
    sessionId: uuidv7(),
    grants: [grant(permissions, scope)],
  });
  const code = (p: Promise<unknown>) =>
    p.then(
      () => 'OK',
      (e: { code?: string }) => e.code ?? 'ERROR',
    );

  /** A confirmed order of 1000 with a paid payment and one succeeded attempt. */
  async function paidOrder(over: { branchId?: string; contactName?: string } = {}) {
    const id = uuidv7();
    seq += 1;
    const n = seq;
    const client = await owner.connect();
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.platform', 'on', true)`);
      await client.query(
        `INSERT INTO customer_order (id, brand_id, market_id, number, currency_code, subtotal_minor, discount_minor,
           delivery_fee_minor, tax_minor, total_minor, tax_inclusive, guest_email, guest_phone, contact_name,
           contact_email, contact_phone, recipient_name, recipient_phone, delivery_address, idempotency_key, updated_at)
         VALUES ($1,$2,$3,$4,'AED',1000,0,0,48,1000,true,'g@example.test','+971500000000',$7,
           'g@example.test','+971500000000','Test Recipient','+971500000001',$5,$6, now())`,
        [
          id,
          ids.brand,
          ids.market,
          `DC-${String(n).padStart(6, '0')}`,
          addr,
          `idem-${id}`,
          over.contactName ?? 'Test Buyer',
        ],
      );
      await client.query(
        `INSERT INTO order_line (id, brand_id, order_id, position, kind, name, quantity, unit_minor, discount_minor, tax_minor, total_minor)
         VALUES ($1,$2,$3,1,'PRODUCT','{"en":"Rose bouquet"}',2,500,0,48,1000)`,
        [uuidv7(), ids.brand, id],
      );
      await client.query(
        `UPDATE customer_order SET status = 'PENDING_PAYMENT', branch_id = $2 WHERE id = $1`,
        [id, over.branchId ?? ids.branchA],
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
    version += 1;
    const configVersion = version;
    const attemptId = uuidv7();
    await scoped(async (tx) => {
      const config = await tx.paymentConfig.create({
        data: {
          brandId: ids.brand,
          marketId: ids.market,
          provider: 'MANUAL',
          version: configVersion,
          status: 'INACTIVE',
          displayName: { en: 'MANUAL' },
          enabledMethods: [],
        },
      });
      const payment = await tx.payment.create({
        data: {
          brandId: ids.brand,
          orderId: id,
          provider: 'MANUAL',
          configId: config.id,
          configVersion: config.version,
          currencyCode: 'AED',
          amountMinor: 1000,
        },
      });
      await tx.payment.update({
        where: { id: payment.id },
        data: { status: 'PAID', paidMinor: 1000 },
      });
      await tx.customerOrder.update({ where: { id }, data: { paymentStatus: 'PAID' } });
      await tx.paymentAttempt.create({
        data: {
          id: attemptId,
          brandId: ids.brand,
          paymentId: payment.id,
          reference: `ATT-${id}`,
          status: 'SUCCEEDED',
          amountMinor: 1000,
          currencyCode: 'AED',
          providerReference: 'PROV-1',
          idempotencyKey: `att-${id}`,
          expiresAt: new Date(Date.now() + 3_600_000),
          verifiedAt: new Date(),
        },
      });
    });
    return { id, attemptId };
  }

  const issue = scoped;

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
        `INSERT INTO brand (id, slug, name, legal_entity_name, status, updated_at) VALUES
          ($1,'dc-a','Docs A','Docs A Trading LLC','ACTIVE', now()), ($2,'dc-b','Docs B',NULL,'ACTIVE', now())`,
        [ids.brand, ids.otherBrand],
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
      for (const branch of [ids.branchA, ids.branchB]) {
        await c.query(
          `INSERT INTO branch (id, code, name, country_id, timezone, updated_at) VALUES ($1,$2,$2,$3,'Asia/Dubai', now())`,
          [branch, `dc-${branch}`, ae],
        );
        await c.query(
          `INSERT INTO branch_market (branch_id, market_id, country_id) VALUES ($1,$2,$3)`,
          [branch, ids.market, ae],
        );
      }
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
    documents = app.get(DocumentsService);
    refunds = app.get(RefundsService);
  });

  afterAll(async () => {
    await app.close();
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await db.$disconnect();
    await owner.end();
  });

  describe('issuing', () => {
    it('issues one invoice per order with a number, the seller and a frozen snapshot', async () => {
      const { id } = await paidOrder({ contactName: 'Amira Test' });
      const first = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      const again = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      expect(again.id).toBe(first.id);
      expect(first.number).toMatch(/^INV-[A-Z0-9]{2,8}-\d{4}-\d{6,}$/);
      expect(first.seller).toMatchObject({
        legalName: 'Docs A Trading LLC',
        brandName: 'Docs A',
        taxRegistrationNumber: null,
      });
      expect(first.buyer).toMatchObject({ name: 'Amira Test' });
      expect(first.totals).toMatchObject({ totalMinor: 1000, currency: 'AED' });
      expect(first.contentHash).toMatch(/^[0-9a-f]{64}$/);
      // The snapshot is stored with the document, not read from the order afterwards.
      const stored = await scoped((tx) =>
        tx.orderDocument.findUniqueOrThrow({ where: { id: first.id } }),
      );
      expect(stored.buyer).toMatchObject({ name: 'Amira Test' });
    });

    it('numbers documents without gaps, even when issued at the same moment', async () => {
      const orders = await Promise.all([paidOrder(), paidOrder(), paidOrder(), paidOrder()]);
      const issued = await Promise.all(
        orders.map((o) => issue((tx) => documents.issueInvoice(tx, ids.brand, o.id))),
      );
      const counters = issued.map((d) => Number(d.number.split('-').pop())).sort((a, b) => a - b);
      expect(new Set(counters).size).toBe(4);
      expect(counters[3]! - counters[0]!).toBe(3);
    });

    it('leaves no gap when the issuing transaction is rolled back', async () => {
      const a = await paidOrder();
      const b = await paidOrder();
      const before = await issue((tx) => documents.issueInvoice(tx, ids.brand, a.id));
      await code(
        scoped(async (tx) => {
          await documents.issueInvoice(tx, ids.brand, b.id);
          throw new Error('rollback');
        }),
      );
      const after = await issue((tx) => documents.issueInvoice(tx, ids.brand, b.id));
      expect(Number(after.number.split('-').pop())).toBe(
        Number(before.number.split('-').pop()) + 1,
      );
    });

    it('refuses an invoice for an order that does not exist in the brand', async () => {
      expect(await code(issue((tx) => documents.issueInvoice(tx, ids.brand, uuidv7())))).toBe(
        'ORDER_NOT_FOUND',
      );
    });

    it('issues one receipt per received payment and refuses an unknown payment', async () => {
      const { id, attemptId } = await paidOrder();
      const first = await issue((tx) => documents.issueReceipt(tx, ids.brand, id, attemptId));
      const again = await issue((tx) => documents.issueReceipt(tx, ids.brand, id, attemptId));
      expect(again.id).toBe(first.id);
      expect(first.number).toMatch(/^RCT-/);
      expect(first.totals).toMatchObject({ totalMinor: 1000, attemptId });
      expect(await code(issue((tx) => documents.issueReceipt(tx, ids.brand, id, uuidv7())))).toBe(
        'ORDER_STATE_CONFLICT',
      );
    });

    it('issues a credit note automatically when a refund completes, linked to the invoice', async () => {
      const { id } = await paidOrder();
      const invoice = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      const clerk = staff(['refunds.create', 'orders.view']);
      const approver = staff(['refunds.approve']);
      const made = await refunds.request(clerk, ids.brand, id, {
        amountMinor: 400,
        reason: 'Item arrived damaged',
        idempotencyKey: `r-${uuidv7()}`,
      });
      await refunds.approve(approver, ids.brand, made.id);
      await refunds.process(approver, ids.brand, made.id, { reference: 'TRF-9001' });
      const notes = await scoped((tx) =>
        tx.orderDocument.findMany({ where: { orderId: id, kind: 'CREDIT_NOTE' } }),
      );
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({ refundId: made.id });
      expect(notes[0]!.number).toMatch(/^CRN-/);
      expect(notes[0]!.totals).toMatchObject({
        totalMinor: 400,
        relatedInvoice: invoice.number,
      });
    });

    it('refuses a credit note for a refund that is not completed', async () => {
      const { id } = await paidOrder();
      const made = await refunds.request(staff(['refunds.create', 'orders.view']), ids.brand, id, {
        amountMinor: 100,
        reason: 'Item arrived damaged',
        idempotencyKey: `r-${uuidv7()}`,
      });
      expect(await code(issue((tx) => documents.issueCreditNote(tx, ids.brand, id, made.id)))).toBe(
        'ORDER_STATE_CONFLICT',
      );
    });

    it('keeps issued documents frozen in the database', async () => {
      const { id } = await paidOrder();
      const doc = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      await expect(
        scoped((tx) =>
          tx.orderDocument.update({ where: { id: doc.id }, data: { totals: { totalMinor: 1 } } }),
        ),
      ).rejects.toBeDefined();
      await expect(
        scoped((tx) => tx.orderDocument.delete({ where: { id: doc.id } })),
      ).rejects.toBeDefined();
    });
  });

  describe('staff access', () => {
    it('issues on request, lists, reads and prints within scope', async () => {
      const { id, attemptId } = await paidOrder({ branchId: ids.branchA });
      const clerk = staff(['documents.issue', 'documents.view', 'orders.view']);
      const invoice = await documents.issue(clerk, ids.brand, id, { kind: 'INVOICE' });
      const receipt = await documents.issue(clerk, ids.brand, id, {
        kind: 'RECEIPT',
        paymentAttemptId: attemptId,
      });
      expect(invoice.number).toMatch(/^INV-/);
      expect(receipt.number).toMatch(/^RCT-/);
      const listed = await documents.list(clerk, ids.brand, { orderId: id });
      expect(listed.items.map((d) => d.kind).sort()).toEqual(['INVOICE', 'RECEIPT']);
      const full = await documents.get(clerk, ids.brand, invoice.id);
      expect(full).toMatchObject({ number: invoice.number, orderNumber: expect.any(String) });
      const html = await documents.print(clerk, ids.brand, invoice.id);
      expect(html).toContain('Docs A Trading LLC');
      expect(html).toContain('Rose bouquet');
      expect(html).not.toContain('<Street>');
      expect(html).toContain('&lt;Street&gt;');
    });

    it('needs the receipt payment and refund to be named', async () => {
      const { id } = await paidOrder();
      const clerk = staff(['documents.issue', 'documents.view', 'orders.view']);
      expect(await code(documents.issue(clerk, ids.brand, id, { kind: 'RECEIPT' }))).toBe(
        'VALIDATION_FAILED',
      );
      expect(await code(documents.issue(clerk, ids.brand, id, { kind: 'CREDIT_NOTE' }))).toBe(
        'VALIDATION_FAILED',
      );
    });

    it('checks permission and data scope', async () => {
      const { id } = await paidOrder({ branchId: ids.branchA });
      const invoice = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      // Can see the order but not issue.
      const viewer = staff(['documents.view', 'orders.view']);
      expect(await code(documents.issue(viewer, ids.brand, id, { kind: 'INVOICE' }))).toBe(
        'FORBIDDEN',
      );
      // No document permission at all.
      expect(await code(documents.list(staff(['orders.view']), ids.brand, {}))).toBe('FORBIDDEN');
      // A grant at the other branch cannot reach this order's documents.
      const atB = staff(['documents.view', 'documents.issue', 'orders.view'], {
        brandId: ids.brand,
        branchId: ids.branchB,
      });
      expect(await code(documents.get(atB, ids.brand, invoice.id))).toBe('DOCUMENT_NOT_FOUND');
      expect(await code(documents.print(atB, ids.brand, invoice.id))).toBe('DOCUMENT_NOT_FOUND');
      expect(await code(documents.issue(atB, ids.brand, id, { kind: 'INVOICE' }))).toBe(
        'ORDER_NOT_FOUND',
      );
      expect((await documents.list(atB, ids.brand, { orderId: id })).items).toHaveLength(0);
      // Another brand's grant reaches nothing here.
      const foreign = staff(['documents.view'], { brandId: ids.otherBrand });
      expect(await code(documents.get(foreign, ids.brand, invoice.id))).not.toBe('OK');
    });
  });

  describe('customer access', () => {
    it("shows and prints only the customer's own order documents", async () => {
      const { id } = await paidOrder();
      const mine = uuidv7();
      const theirs = uuidv7();
      await scoped(async (tx) => {
        for (const [cid, email] of [
          [mine, 'mine@example.test'],
          [theirs, 'theirs@example.test'],
        ] as const) {
          await tx.customer.create({
            data: {
              id: cid,
              brandId: ids.brand,
              email,
              passwordHash: 'secret-hash',
              fullName: 'Test Customer',
            },
          });
        }
        await tx.customerOrder.update({ where: { id }, data: { customerId: mine } });
      });
      const doc = await issue((tx) => documents.issueInvoice(tx, ids.brand, id));
      expect((await documents.forCustomer(ids.brand, mine, id)).items).toHaveLength(1);
      expect((await documents.forCustomer(ids.brand, theirs, id)).items).toHaveLength(0);
      expect(await documents.printForCustomer(ids.brand, mine, id, doc.id)).toContain(doc.number);
      expect(await code(documents.printForCustomer(ids.brand, theirs, id, doc.id))).toBe(
        'DOCUMENT_NOT_FOUND',
      );
      expect((await documents.forCustomer(ids.otherBrand, mine, id)).items).toHaveLength(0);
    });
  });

  describe('printable page', () => {
    const snapshot = (over: Partial<DocumentSnapshot['seller']> = {}): DocumentSnapshot => ({
      kind: 'INVOICE',
      number: 'INV-ORD-2031-000001',
      issuedAt: '2031-12-02T06:00:00.000Z',
      currency: 'AED',
      seller: {
        legalName: 'Docs <b>A</b>',
        brandName: 'Docs A',
        country: 'AE',
        taxRegistrationNumber: null,
        ...over,
      },
      buyer: { name: '<script>alert(1)</script>', email: 'a@b.test', phone: '1', address: null },
      orderNumber: 'ORD-1',
      lines: [
        { name: 'Item', sku: null, options: null, quantity: 1, unitMinor: 1000, totalMinor: 1000 },
      ],
      totals: {
        subtotalMinor: 1000,
        deliveryFeeMinor: 0,
        taxMinor: 48,
        taxInclusive: true,
        totalMinor: 1000,
      },
    });

    it('escapes every stored value', () => {
      const html = renderDocumentHtml(snapshot());
      expect(html).not.toContain('<script>');
      expect(html).not.toContain('<b>A</b>');
      expect(html).toContain('&lt;script&gt;');
    });

    it('is titled a tax invoice only when a tax registration number exists', () => {
      expect(renderDocumentHtml(snapshot())).toContain('<h1>Invoice</h1>');
      const withTrn = renderDocumentHtml(snapshot({ taxRegistrationNumber: '100000000000003' }));
      expect(withTrn).toContain('<h1>Tax invoice</h1>');
      expect(withTrn).toContain('100000000000003');
    });
  });
});
