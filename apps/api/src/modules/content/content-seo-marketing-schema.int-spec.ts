import type { Pool, PoolClient } from 'pg';
import {
  BANNER_PLACEMENTS,
  CAMPAIGN_KINDS,
  CAMPAIGN_SEND_STATUSES,
  CAMPAIGN_STATUSES,
  CONTENT_KINDS,
  CONTENT_STATUSES,
  FEED_CHANNELS,
  FEED_RUN_STATUSES,
  MENU_LOCATIONS,
  REDIRECT_SOURCES,
  SEO_ENTITIES,
  SERVER_EVENT_STATUSES,
  SERVER_EVENT_TARGETS,
  SUPPRESSION_REASONS,
  campaignMachine,
  campaignSendMachine,
  contentMachine,
  feedRunMachine,
  serverEventMachine,
} from '@matilda/validation';
import { uuidv7 } from '../../common/ids/uuid7';
import { createPool, testAppUrl, testOwnerUrl } from '../../test-support/test-db';

/**
 * Content, SEO and marketing schema (Phase 7 step 7.2, docs/PHASE-7-SCHEMA-DRAFT.md): brand
 * isolation on every new table, publishing rules, redirect safety, immutable history, consent
 * gating and the state machines. Database-backed.
 */

const NEW_TABLES = [
  'content_page',
  'content_page_translation',
  'content_revision',
  'content_route',
  'blog_category',
  'blog_category_translation',
  'banner',
  'banner_translation',
  'menu',
  'seo_setting',
  'seo_override',
  'redirect',
  'not_found_hit',
  'feed_config',
  'feed_run',
  'tracking_config',
  'consent_record',
  'order_consent',
  'server_event',
  'campaign',
  'campaign_send',
  'marketing_suppression',
];

async function inTx<T>(
  pool: Pool,
  ctx: { brandIds?: string[]; platform?: boolean },
  fn: (c: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `SELECT set_config('app.brand_ids', $1, true), set_config('app.platform', $2, true)`,
      [(ctx.brandIds ?? []).join(','), ctx.platform ? 'on' : ''],
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function ins(c: PoolClient, table: string, row: Record<string, unknown>): Promise<void> {
  const keys = Object.keys(row);
  await c.query(
    `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(', ')})`,
    keys.map((k) => row[k]),
  );
}

interface Brand {
  brand: string;
  market: string;
  tag: string;
  media: string;
  customer: string;
  order: string;
  page: string;
  product: string;
}

const brandOf = (tag: string): Brand => ({
  brand: uuidv7(),
  market: uuidv7(),
  tag,
  media: uuidv7(),
  customer: uuidv7(),
  order: uuidv7(),
  page: uuidv7(),
  product: uuidv7(),
});

const CHECK = '23514';
const UNIQUE = '23505';
const FOREIGN = '23503';
const DENIED = '42501';
let orders = 0;
const staff = uuidv7();
const now = () => new Date();

describe('content, SEO and marketing schema (step 7.2)', () => {
  let owner: Pool;
  let app: Pool;
  const ae = uuidv7();
  const a = brandOf('a');
  const b = brandOf('b');

  const asOwner = <T>(fn: (c: PoolClient) => Promise<T>) => inTx(owner, { platform: true }, fn);
  const asPlatform = <T>(fn: (c: PoolClient) => Promise<T>) => inTx(app, { platform: true }, fn);
  const asBrand = <T>(brandIds: string[], fn: (c: PoolClient) => Promise<T>) =>
    inTx(app, { brandIds }, fn);
  const inA = <T>(fn: (c: PoolClient) => Promise<T>) => asBrand([a.brand], fn);
  /** Fails with the code and, for a check or trigger, for the stated reason. */
  const rejects = (fn: (c: PoolClient) => Promise<unknown>, code: string, why = /./) =>
    expect(inA(fn)).rejects.toMatchObject({ code, message: expect.stringMatching(why) });

  const pageRow = (f: Brand, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    kind: 'PAGE',
    created_by_staff_id: staff,
    updated_by_staff_id: staff,
    updated_at: now(),
    ...over,
  });
  const revisionRow = (f: Brand, page: string, revision = 1) => ({
    id: uuidv7(),
    brand_id: f.brand,
    page_id: page,
    revision,
    snapshot: '{}',
    published_by_staff_id: staff,
  });
  const redirectRow = (from: string, to: string, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: a.brand,
    from_path: from,
    to_target: to,
    updated_at: now(),
    ...over,
  });
  const consentRow = (
    f: Brand,
    visitor: string,
    analytics: boolean,
    marketing: boolean,
    over: Record<string, unknown> = {},
  ) => ({
    id: uuidv7(),
    brand_id: f.brand,
    visitor_id: visitor,
    analytics,
    marketing,
    policy_version: 'v1',
    ...over,
  });
  const campaignRow = (f: Brand, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    kind: 'BROADCAST',
    name: 'News',
    language: 'en',
    subject: 'News',
    body: 'Hello',
    created_by_staff_id: staff,
    updated_at: now(),
    ...over,
  });
  const customerRow = (f: Brand, over: Record<string, unknown> = {}) => ({
    id: uuidv7(),
    brand_id: f.brand,
    email: `${uuidv7()}@example.test`,
    full_name: 'Test Customer',
    password_hash: 'x',
    updated_at: now(),
    ...over,
  });
  const orderRow = (f: Brand, id: string) => ({
    id,
    brand_id: f.brand,
    market_id: f.market,
    number: `P7${f.tag.toUpperCase()}-${String((orders += 1)).padStart(6, '0')}`,
    currency_code: 'AED',
    subtotal_minor: 1000,
    discount_minor: 0,
    delivery_fee_minor: 0,
    tax_minor: 0,
    total_minor: 1000,
    tax_inclusive: true,
    guest_email: 'guest@example.test',
    guest_phone: '+971500000000',
    contact_name: 'Test Buyer',
    contact_email: 'guest@example.test',
    contact_phone: '+971500000000',
    recipient_name: 'Test Recipient',
    recipient_phone: '+971500000001',
    delivery_address: JSON.stringify({ line1: '1 Test Street' }),
    idempotency_key: `idem-${uuidv7()}`,
    updated_at: now(),
  });

  /** One row in every new table for a brand. */
  async function seedBrand(c: PoolClient, f: Brand) {
    await ins(c, 'media_asset', {
      id: f.media,
      brand_id: f.brand,
      storage_key: `p7/${f.tag}.jpg`,
      original_filename: 'a.jpg',
      content_type: 'image/jpeg',
      byte_size: 10,
      sha256: (f.tag === 'a' ? 'a' : 'b').repeat(64),
    });
    await ins(c, 'product', {
      id: f.product,
      brand_id: f.brand,
      type: 'SIMPLE',
      updated_at: now(),
    });
    await ins(c, 'customer', customerRow(f, { id: f.customer, marketing_consent: true }));
    await ins(c, 'customer_order', orderRow(f, f.order));

    const category = uuidv7();
    await ins(c, 'blog_category', { id: category, brand_id: f.brand, updated_at: now() });
    await ins(c, 'blog_category_translation', {
      brand_id: f.brand,
      blog_category_id: category,
      language: 'en',
      name: 'Guides',
      slug: 'guides',
    });
    await ins(c, 'content_page', pageRow(f, { id: f.page }));
    await ins(c, 'content_page_translation', {
      brand_id: f.brand,
      page_id: f.page,
      language: 'en',
      title: 'About',
      slug: 'about',
    });
    await ins(c, 'content_revision', revisionRow(f, f.page));
    await c.query(
      `UPDATE content_page SET status = 'PUBLISHED', published_revision = 1 WHERE id = $1`,
      [f.page],
    );
    await ins(c, 'content_route', {
      id: uuidv7(),
      brand_id: f.brand,
      language: 'en',
      slug: 'about',
      kind: 'PAGE',
      page_id: f.page,
      revision: 1,
    });
    const banner = uuidv7();
    await ins(c, 'banner', {
      id: banner,
      brand_id: f.brand,
      placement: 'HOME_HERO',
      media_asset_id: f.media,
      created_by_staff_id: staff,
      updated_at: now(),
    });
    await ins(c, 'banner_translation', { brand_id: f.brand, banner_id: banner, language: 'en' });
    await ins(c, 'menu', {
      id: uuidv7(),
      brand_id: f.brand,
      location: 'HEADER',
      updated_at: now(),
    });
    await ins(c, 'seo_setting', {
      id: uuidv7(),
      brand_id: f.brand,
      language: 'en',
      updated_by_staff_id: staff,
      updated_at: now(),
    });
    await ins(c, 'seo_override', {
      id: uuidv7(),
      brand_id: f.brand,
      entity: 'PRODUCT',
      entity_id: f.product,
      language: 'en',
      updated_at: now(),
    });
    const redirect = uuidv7();
    await ins(c, 'redirect', {
      ...redirectRow('/seed-old', '/seed-new'),
      id: redirect,
      brand_id: f.brand,
    });
    await ins(c, 'not_found_hit', {
      id: uuidv7(),
      brand_id: f.brand,
      path: '/missing',
      resolved_redirect_id: redirect,
    });
    const feed = uuidv7();
    await ins(c, 'feed_config', {
      id: feed,
      brand_id: f.brand,
      market_id: f.market,
      language: 'en',
      channel: 'GOOGLE_MERCHANT',
      updated_by_staff_id: staff,
      updated_at: now(),
    });
    await ins(c, 'feed_run', { id: uuidv7(), brand_id: f.brand, feed_config_id: feed });
    await ins(c, 'tracking_config', {
      id: uuidv7(),
      brand_id: f.brand,
      version: 1,
      created_by_staff_id: staff,
    });
    const consent = uuidv7();
    await ins(c, 'consent_record', {
      ...consentRow(f, `visitor-seed-${f.tag}-0000`, true, true),
      id: consent,
    });
    await ins(c, 'order_consent', {
      brand_id: f.brand,
      order_id: f.order,
      consent_record_id: consent,
    });
    await ins(c, 'server_event', {
      id: uuidv7(),
      brand_id: f.brand,
      order_id: f.order,
      target: 'GA4',
      event: 'purchase',
    });
    const campaign = uuidv7();
    await ins(c, 'campaign', campaignRow(f, { id: campaign }));
    await ins(c, 'campaign_send', {
      id: uuidv7(),
      brand_id: f.brand,
      campaign_id: campaign,
      customer_id: f.customer,
    });
    await ins(c, 'marketing_suppression', {
      id: uuidv7(),
      brand_id: f.brand,
      email_hash: 'c'.repeat(64),
      reason: 'UNSUBSCRIBE',
    });
  }

  beforeAll(async () => {
    owner = createPool(testOwnerUrl());
    app = createPool(testAppUrl());
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await asOwner(async (c) => {
      await c.query(`INSERT INTO currency (code, name, symbol, minor_unit_digits) VALUES
        ('AED','UAE Dirham','AED',2) ON CONFLICT DO NOTHING`);
      await c.query(`DELETE FROM country WHERE iso2 = 'AE'`);
      await c.query(
        `INSERT INTO country (id, iso2, iso3, name) VALUES ($1,'AE','ARE','United Arab Emirates')`,
        [ae],
      );
      await c.query(
        `INSERT INTO brand (id, slug, name, status, updated_at) VALUES
          ($1,'p7-a','Content A','ACTIVE', now()), ($2,'p7-b','Content B','ACTIVE', now())`,
        [a.brand, b.brand],
      );
      await c.query(
        `INSERT INTO market (id, brand_id, country_id, code, timezone, updated_at) VALUES
          ($1,$2,$3,'ae','Asia/Dubai', now()), ($4,$5,$3,'ae','Asia/Dubai', now())`,
        [a.market, a.brand, ae, b.market, b.brand],
      );
      await c.query(
        `INSERT INTO market_currency (market_id, currency_code, is_default) VALUES ($1,'AED',true), ($2,'AED',true)`,
        [a.market, b.market],
      );
      await seedBrand(c, a);
      await seedBrand(c, b);
    });
  });

  afterAll(async () => {
    await owner.query('TRUNCATE brand, branch, delivery_area CASCADE');
    await owner.end();
    await app.end();
  });

  describe('brand isolation', () => {
    it('has forced row-level security on every new table', async () => {
      const { rows } = await owner.query(
        `SELECT relname FROM pg_class WHERE relname = ANY ($1) AND relrowsecurity AND relforcerowsecurity`,
        [NEW_TABLES],
      );
      expect(rows.map((r) => r.relname).sort()).toEqual([...NEW_TABLES].sort());
    });

    it.each(NEW_TABLES)('%s shows a brand only its own rows', async (table) => {
      const brands = async (ids: string[]) =>
        asBrand(ids, async (c) =>
          (await c.query(`SELECT DISTINCT brand_id FROM ${table}`)).rows.map((r) => r.brand_id),
        );
      expect(await brands([a.brand])).toEqual([a.brand]);
      expect(await brands([])).toEqual([]);
      expect((await brands([a.brand, b.brand])).sort()).toEqual([a.brand, b.brand].sort());
    });

    it('refuses writing a row for another brand', async () => {
      await rejects((c) => ins(c, 'content_page', pageRow(b)), DENIED);
    });

    it('refuses links to another brand through the composite keys', async () => {
      await rejects((c) => ins(c, 'content_page', pageRow(a, { market_id: b.market })), FOREIGN);
      await rejects(
        (c) =>
          ins(c, 'banner', {
            id: uuidv7(),
            brand_id: a.brand,
            placement: 'HOME_STRIP',
            media_asset_id: b.media,
            created_by_staff_id: staff,
            updated_at: now(),
          }),
        FOREIGN,
      );
      await rejects(
        (c) =>
          ins(c, 'seo_override', {
            id: uuidv7(),
            brand_id: a.brand,
            entity: 'PRODUCT',
            entity_id: b.product,
            language: 'ar',
            updated_at: now(),
          }),
        FOREIGN,
      );
    });
  });

  describe('publishing', () => {
    it('starts every page as a draft and needs a revision to go live', async () => {
      await rejects(
        (c) => ins(c, 'content_page', pageRow(a, { status: 'PUBLISHED', published_revision: 1 })),
        CHECK,
        /starts as a draft/,
      );
      const page = uuidv7();
      await rejects(
        async (c) => {
          await ins(c, 'content_page', pageRow(a, { id: page }));
          await c.query(
            `UPDATE content_page SET status = 'PUBLISHED', published_revision = 1 WHERE id = $1`,
            [page],
          );
        },
        CHECK,
        /needs the revision it publishes/,
      );
    });

    it('keeps revisions unchangeable and pages undeletable', async () => {
      await rejects((c) => c.query(`UPDATE content_revision SET snapshot = '{"x":1}'`), DENIED);
      await rejects((c) => c.query(`DELETE FROM content_revision`), DENIED);
      await rejects((c) => c.query(`DELETE FROM content_page`), DENIED);
      await expect(asOwner((c) => c.query(`DELETE FROM content_revision`))).rejects.toMatchObject({
        code: DENIED,
      });
    });

    it('keeps a page kind and allows blog fields only on blog posts', async () => {
      await rejects(
        (c) => c.query(`UPDATE content_page SET kind = 'LANDING' WHERE id = $1`, [a.page]),
        CHECK,
        /keeps its brand and kind/,
      );
      await rejects(
        (c) => ins(c, 'content_page', pageRow(a, { author_name: 'Someone' })),
        CHECK,
        /content_page_blog_fields/,
      );
    });

    it('allows one live homepage per brand', async () => {
      await rejects(async (c) => {
        await ins(c, 'content_page', pageRow(a, { kind: 'HOMEPAGE' }));
        await ins(c, 'content_page', pageRow(a, { kind: 'HOMEPAGE' }));
      }, UNIQUE);
    });

    it('gives an address to one page, with blog posts in their own space', async () => {
      const publish = async (c: PoolClient, kind: string) => {
        const page = uuidv7();
        await ins(c, 'content_page', pageRow(a, { id: page, kind }));
        await ins(c, 'content_revision', revisionRow(a, page));
        await c.query(
          `UPDATE content_page SET status = 'PUBLISHED', published_revision = 1 WHERE id = $1`,
          [page],
        );
        await ins(c, 'content_route', {
          id: uuidv7(),
          brand_id: a.brand,
          language: 'en',
          slug: 'about',
          kind,
          page_id: page,
          revision: 1,
        });
      };
      await rejects((c) => publish(c, 'LANDING'), UNIQUE);
      await expect(inA((c) => publish(c, 'BLOG_POST'))).resolves.toBeUndefined();
    });
  });

  describe('redirects', () => {
    const add = (c: PoolClient, from: string, to: string) =>
      ins(c, 'redirect', redirectRow(from, to));

    it('refuses a loop', async () => {
      await rejects(
        async (c) => {
          await add(c, '/loop-a', '/loop-b');
          await add(c, '/loop-b', '/loop-c');
          await add(c, '/loop-c', '/loop-a');
        },
        CHECK,
        /make a loop/,
      );
    });

    it('allows a chain of five and refuses a sixth at either end', async () => {
      const five = async (c: PoolClient) => {
        for (let i = 1; i <= 5; i += 1) await add(c, `/chain-${i}`, `/chain-${i + 1}`);
      };
      await rejects(
        async (c) => {
          await five(c);
          await add(c, '/chain-6', '/chain-7');
        },
        CHECK,
        /chain longer than 5/,
      );
      await rejects(
        async (c) => {
          await five(c);
          await add(c, '/chain-0', '/chain-1');
        },
        CHECK,
        /chain longer than 5/,
      );
    });

    it('accepts only a plain path on the site and a safe target', async () => {
      for (const [from, to] of [
        ['//evil.example', '/x'],
        ['/q?x=1', '/x'],
        ['/same', '/same'],
        ['/old', 'javascript:alert(1)'],
        ['/old', '//evil.example'],
      ]) {
        await rejects(
          (c) => add(c, from!, to!),
          CHECK,
          /redirect_(from_path|target|not_itself)|make a loop/,
        );
      }
    });
  });

  describe('consent', () => {
    /** A new order of brand A with the given consent linked to it. */
    async function consentingOrder(c: PoolClient, analytics: boolean, marketing: boolean) {
      const order = uuidv7();
      const consent = uuidv7();
      const visitor = `visitor-${uuidv7()}`;
      await ins(c, 'customer_order', orderRow(a, order));
      await ins(c, 'consent_record', {
        ...consentRow(a, visitor, analytics, marketing),
        id: consent,
      });
      await ins(c, 'order_consent', {
        brand_id: a.brand,
        order_id: order,
        consent_record_id: consent,
      });
      return { order, visitor };
    }
    const event = (order: string, target: string) => ({
      id: uuidv7(),
      brand_id: a.brand,
      order_id: order,
      target,
      event: 'purchase',
    });

    it('creates a server event only for a target the order consented to', async () => {
      await rejects(
        async (c) => {
          const { order } = await consentingOrder(c, true, false);
          await ins(c, 'server_event', event(order, 'GA4'));
          await ins(c, 'server_event', event(order, 'META_CAPI'));
        },
        CHECK,
        /no consent for this target/,
      );
      await rejects(
        async (c) => {
          const order = uuidv7();
          await ins(c, 'customer_order', orderRow(a, order));
          await ins(c, 'server_event', event(order, 'GA4'));
        },
        CHECK,
        /no consent for this target/,
      );
    });

    it('does not send once the visitor has withdrawn', async () => {
      await rejects(
        async (c) => {
          const { order, visitor } = await consentingOrder(c, true, true);
          const row = event(order, 'META_CAPI');
          await ins(c, 'server_event', row);
          await ins(c, 'consent_record', consentRow(a, visitor, true, false));
          await c.query(`UPDATE server_event SET status = 'SENDING' WHERE id = $1`, [row.id]);
        },
        CHECK,
        /withdrawn consent/,
      );
    });

    it('cannot be edited or deleted by the application', async () => {
      await rejects((c) => c.query(`UPDATE consent_record SET marketing = true`), DENIED);
      await rejects((c) => c.query(`DELETE FROM consent_record`), DENIED);
      await rejects((c) => c.query(`DELETE FROM order_consent`), DENIED);
      await expect(asOwner((c) => c.query(`DELETE FROM consent_record`))).rejects.toMatchObject({
        code: DENIED,
      });
    });

    it('is purged after 13 months by platform scope only, keeping what an order refers to', async () => {
      const old = new Date(Date.now() - 500 * 86_400_000);
      const unused = uuidv7();
      const used = uuidv7();
      await asOwner(async (c) => {
        const order = uuidv7();
        await ins(c, 'consent_record', {
          ...consentRow(a, 'visitor-old-unused-000', true, true, { created_at: old }),
          id: unused,
        });
        await ins(c, 'consent_record', {
          ...consentRow(a, 'visitor-old-used-00000', true, true, { created_at: old }),
          id: used,
        });
        await ins(c, 'customer_order', orderRow(a, order));
        await ins(c, 'order_consent', {
          brand_id: a.brand,
          order_id: order,
          consent_record_id: used,
        });
      });
      await rejects((c) => c.query('SELECT tracking_purge_consent()'), DENIED);
      const { rows } = await asPlatform((c) => c.query('SELECT tracking_purge_consent() AS n'));
      expect(rows[0].n).toBe(1);
      const remaining = await asPlatform((c) =>
        c.query('SELECT id FROM consent_record WHERE id = ANY ($1)', [[unused, used]]),
      );
      expect(remaining.rows.map((r) => r.id)).toEqual([used]);
    });

    it('keeps tracking configuration versions unchangeable apart from the switch', async () => {
      await rejects(
        (c) => c.query(`UPDATE tracking_config SET public_ids = '{"x":1}'`),
        CHECK,
        /cannot be edited/,
      );
      await expect(
        inA((c) => c.query(`UPDATE tracking_config SET enabled = true`)),
      ).resolves.toBeDefined();
    });
  });

  describe('campaigns', () => {
    const send = (campaign: string, customer: string, over: Record<string, unknown> = {}) => ({
      id: uuidv7(),
      brand_id: a.brand,
      campaign_id: campaign,
      customer_id: customer,
      ...over,
    });
    const start = (c: PoolClient, id: string) =>
      c.query(`UPDATE campaign SET status = 'SENDING', sent_by_staff_id = $2 WHERE id = $1`, [
        id,
        staff,
      ]);

    it('needs a sender to start and then freezes content and audience', async () => {
      const id = uuidv7();
      await rejects(
        async (c) => {
          await ins(c, 'campaign', campaignRow(a, { id }));
          await c.query(`UPDATE campaign SET status = 'SENDING' WHERE id = $1`, [id]);
        },
        CHECK,
        /campaign_sender/,
      );
      await rejects(
        async (c) => {
          await ins(c, 'campaign', campaignRow(a, { id }));
          await start(c, id);
          await c.query(`UPDATE campaign SET body = 'Changed' WHERE id = $1`, [id]);
        },
        CHECK,
        /cannot change its content/,
      );
    });

    it('writes only to customers who consented, once each', async () => {
      await rejects(
        async (c) => {
          const campaign = uuidv7();
          const customer = uuidv7();
          await ins(c, 'campaign', campaignRow(a, { id: campaign }));
          await ins(c, 'customer', customerRow(a, { id: customer }));
          await ins(c, 'campaign_send', send(campaign, customer));
        },
        CHECK,
        /not consented/,
      );
      await rejects(async (c) => {
        const campaign = uuidv7();
        await ins(c, 'campaign', campaignRow(a, { id: campaign }));
        await ins(c, 'campaign_send', send(campaign, a.customer));
        await ins(c, 'campaign_send', send(campaign, a.customer));
      }, UNIQUE);
    });

    it('checks consent again when the message is sent', async () => {
      await rejects(
        async (c) => {
          const campaign = uuidv7();
          const customer = uuidv7();
          const row = send(campaign, customer);
          await ins(c, 'campaign', campaignRow(a, { id: campaign }));
          await ins(c, 'customer', customerRow(a, { id: customer, marketing_consent: true }));
          await ins(c, 'campaign_send', row);
          await c.query('UPDATE customer SET marketing_consent = false WHERE id = $1', [customer]);
          await c.query(`UPDATE campaign_send SET status = 'SENT', sent_at = now() WHERE id = $1`, [
            row.id,
          ]);
        },
        CHECK,
        /not consented/,
      );
    });

    it('names a cart only on a reminder, and keeps one reminder campaign running', async () => {
      await rejects(
        async (c) => {
          const campaign = uuidv7();
          await ins(
            c,
            'campaign',
            campaignRow(a, { id: campaign, kind: 'ABANDONED_CART', delay_hours: 24 }),
          );
          await ins(c, 'campaign_send', send(campaign, a.customer));
        },
        CHECK,
        /names a cart/,
      );
      await rejects(async (c) => {
        for (let i = 0; i < 2; i += 1) {
          const id = uuidv7();
          await ins(c, 'campaign', campaignRow(a, { id, kind: 'ABANDONED_CART', delay_hours: 24 }));
          await start(c, id);
        }
      }, UNIQUE);
    });

    it('keeps the unsubscribe list unchangeable', async () => {
      await rejects((c) => c.query(`DELETE FROM marketing_suppression`), DENIED);
      await rejects((c) => c.query(`UPDATE marketing_suppression SET reason = 'BOUNCE'`), DENIED);
    });
  });

  describe('agreement with the shared contracts', () => {
    it.each([
      ['content', CONTENT_STATUSES, contentMachine],
      ['campaign', CAMPAIGN_STATUSES, campaignMachine],
      ['campaign_send', CAMPAIGN_SEND_STATUSES, campaignSendMachine],
      ['server_event', SERVER_EVENT_STATUSES, serverEventMachine],
      ['feed_run', FEED_RUN_STATUSES, feedRunMachine],
    ] as const)(
      'the database %s machine allows exactly the transitions of the shared contract',
      async (name, states, machine) => {
        for (const from of states) {
          for (const to of states) {
            const { rows } = await owner.query('SELECT phase7_transition_ok($1, $2, $3) AS ok', [
              name,
              from,
              to,
            ]);
            expect({ from, to, ok: rows[0].ok }).toEqual({
              from,
              to,
              ok: (machine.can as (x: string, y: string) => boolean)(from, to),
            });
          }
        }
      },
    );

    it('has the same enum values as the shared contracts', async () => {
      const values = async (type: string) =>
        (
          await owner.query(
            `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid
              WHERE t.typname = $1 ORDER BY e.enumsortorder`,
            [type],
          )
        ).rows.map((r) => r.enumlabel);
      expect(await values('ContentKind')).toEqual([...CONTENT_KINDS]);
      expect(await values('ContentStatus')).toEqual([...CONTENT_STATUSES]);
      expect(await values('BannerPlacement')).toEqual([...BANNER_PLACEMENTS]);
      expect(await values('MenuLocation')).toEqual([...MENU_LOCATIONS]);
      expect(await values('SeoEntity')).toEqual([...SEO_ENTITIES]);
      expect(await values('RedirectSource')).toEqual([...REDIRECT_SOURCES]);
      expect(await values('FeedChannel')).toEqual([...FEED_CHANNELS]);
      expect(await values('FeedRunStatus')).toEqual([...FEED_RUN_STATUSES]);
      expect(await values('ServerEventTarget')).toEqual([...SERVER_EVENT_TARGETS]);
      expect(await values('ServerEventStatus')).toEqual([...SERVER_EVENT_STATUSES]);
      expect(await values('CampaignKind')).toEqual([...CAMPAIGN_KINDS]);
      expect(await values('CampaignStatus')).toEqual([...CAMPAIGN_STATUSES]);
      expect(await values('CampaignSendStatus')).toEqual([...CAMPAIGN_SEND_STATUSES]);
      expect(await values('SuppressionReason')).toEqual([...SUPPRESSION_REASONS]);
    });
  });
});
