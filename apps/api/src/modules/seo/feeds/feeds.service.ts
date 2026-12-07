import { Inject, Injectable, Logger } from '@nestjs/common';
import type { FeedSave } from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { uuidv7 } from '../../../common/ids/uuid7';
import { PrismaService } from '../../../database/prisma.service';
import { withScope } from '../../../database/scope';
import type { Prisma } from '../../../generated/prisma/client';
import { type AdminActor, notFound } from '../../admin/admin-common';
import type { Tx } from '../../admin/brand-access';
import { MEDIA_STORAGE, type MediaStorage } from '../../catalog/media/storage';
import { PublicCatalogService } from '../../catalog/public/public-catalog.service';
import { can } from '../../iam/authorization/scope';
import type { ResolvedTenant } from '../../tenancy/tenant-resolver.service';
import { SeoAccess, seoInvalid } from '../seo-common';
import { brandPlaces } from '../seo-places';
import { FeedBuilder } from './feed-builder';
import { googleFeed } from './google-feed';

/** The most left-out items kept with a run; the counts are always complete. */
const MAX_PROBLEMS = 200;
const BUILD_TIMEOUT_MS = 300_000;

interface ConfigRow {
  id: string;
  brandId: string;
  marketId: string;
  language: string;
  enabled: boolean;
  options: unknown;
}

const includesOutOfStock = (options: unknown) =>
  (options as { includeOutOfStock?: boolean }).includeOutOfStock !== false;

const configView = (c: ConfigRow) => ({
  id: c.id,
  marketId: c.marketId,
  language: c.language,
  enabled: c.enabled,
  includeOutOfStock: includesOutOfStock(c.options),
});

const runView = (r: {
  id: string;
  status: string;
  itemCount: number;
  skippedCount: number;
  problems: unknown;
  startedAt: Date;
  finishedAt: Date | null;
}) => ({
  id: r.id,
  status: r.status,
  itemCount: r.itemCount,
  skippedCount: r.skippedCount,
  problems: r.problems,
  startedAt: r.startedAt.toISOString(),
  finishedAt: r.finishedAt?.toISOString() ?? null,
});

const noFeed = () => new ApiException(404, 'FEED_NOT_FOUND', 'There is no product feed here');

/**
 * Google Merchant Center feeds (Phase 7 step 7.8): one per market and language, switched on by staff
 * with `seo.publish`, rebuilt by a job or on request, and served from the last good run.
 */
@Injectable()
export class FeedsService {
  private readonly logger = new Logger(FeedsService.name);

  constructor(
    private readonly access: SeoAccess,
    private readonly prisma: PrismaService,
    private readonly catalog: PublicCatalogService,
    private readonly builder: FeedBuilder,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
  ) {}

  // ------------------------------------------------------------------ staff

  list(actor: AdminActor, brandId: string) {
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      const rows = await tx.feedConfig.findMany({
        where: { brandId },
        orderBy: [{ marketId: 'asc' }, { language: 'asc' }],
        include: { runs: { orderBy: { startedAt: 'desc' }, take: 1 } },
      });
      return {
        items: rows
          .filter((r) => can(actor.grants, 'seo.view', { brandId, marketId: r.marketId }))
          .map((r) => ({ ...configView(r), lastRun: r.runs[0] ? runView(r.runs[0]) : null })),
      };
    });
  }

  save(actor: AdminActor, brandId: string, marketId: string, language: string, input: FeedSave) {
    return this.access.runReaching(actor, brandId, ['seo.publish'], async (tx) => {
      this.assertScope(actor, brandId, marketId, 'seo.publish');
      const offered = await tx.marketLanguage.findFirst({
        where: { marketId, languageCode: language, market: { brandId } },
      });
      if (!offered) {
        throw seoInvalid([{ path: 'language', message: 'This market does not offer it.' }]);
      }
      const place = { brandId, marketId, language, channel: 'GOOGLE_MERCHANT' as const };
      const key = { brandId_marketId_language_channel: place };
      const before = await tx.feedConfig.findUnique({ where: key });
      const data = {
        enabled: input.enabled,
        options: { includeOutOfStock: input.includeOutOfStock },
        updatedByStaffId: actor.staffId,
      };
      const row = await tx.feedConfig.upsert({
        where: key,
        create: { id: uuidv7(), ...place, ...data },
        update: data,
      });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId,
        action: 'seo.feed.save',
        targetType: 'feed_config',
        targetId: row.id,
        before: before ? configView(before) : undefined,
        after: configView(row),
      });
      return configView(row);
    });
  }

  async runs(actor: AdminActor, brandId: string, id: string) {
    await this.owned(actor, brandId, id, 'seo.view');
    return withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
      const rows = await tx.feedRun.findMany({
        where: { feedConfigId: id },
        orderBy: { startedAt: 'desc' },
        take: 20,
      });
      return { items: rows.map(runView) };
    });
  }

  async runNow(actor: AdminActor, brandId: string, id: string) {
    return this.generate(await this.owned(actor, brandId, id, 'seo.edit'));
  }

  // ------------------------------------------------------------------ building

  /** Every feed that is switched on; one that fails does not stop the others. */
  async generateAll(): Promise<number> {
    const configs = await withScope(this.prisma.client, { brandIds: [], platform: true }, (tx) =>
      tx.feedConfig.findMany({ where: { enabled: true }, orderBy: { id: 'asc' } }),
    );
    for (const config of configs) await this.generate(config);
    return configs.length;
  }

  async generate(config: ConfigRow) {
    const { brandId } = config;
    const scope = { brandIds: [brandId] };
    const runId = uuidv7();
    await withScope(this.prisma.client, scope, (tx) =>
      tx.feedRun.create({ data: { id: runId, brandId, feedConfigId: config.id } }),
    );
    try {
      // Larger catalogs take longer than an ordinary request's transaction may.
      const built = await this.prisma.client.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.brand_ids', ${brandId}, true), set_config('app.platform', '', true)`;
          return this.document(tx, config);
        },
        { timeout: BUILD_TIMEOUT_MS },
      );
      const storageKey = `feeds/${brandId}/${config.id}/${runId}.xml`;
      await this.storage.put(storageKey, Buffer.from(built.xml, 'utf8'));
      const { run, old } = await withScope(this.prisma.client, scope, async (tx) => {
        const old = await tx.feedRun.findMany({
          where: { feedConfigId: config.id, storageKey: { not: null } },
          select: { id: true, storageKey: true },
        });
        await tx.feedRun.updateMany({
          where: { id: { in: old.map((o) => o.id) } },
          data: { storageKey: null },
        });
        const run = await tx.feedRun.update({
          where: { id: runId },
          data: {
            status: 'SUCCEEDED',
            finishedAt: new Date(),
            itemCount: built.itemCount,
            skippedCount: built.skipped.length,
            problems: built.skipped.slice(0, MAX_PROBLEMS) as unknown as Prisma.InputJsonValue,
            storageKey,
          },
        });
        return { run, old };
      });
      // The new feed is in place; a file left behind is only untidy.
      for (const o of old) {
        await this.storage
          .delete(o.storageKey!)
          .catch(() => this.logger.warn(`Old feed file of run ${o.id} could not be removed`));
      }
      return runView(run);
    } catch (err) {
      this.logger.error(`Product feed ${config.id} failed`, err instanceof Error ? err.stack : err);
      const run = await withScope(this.prisma.client, scope, (tx) =>
        tx.feedRun.update({
          where: { id: runId },
          data: { status: 'FAILED', finishedAt: new Date() },
        }),
      );
      return runView(run);
    }
  }

  private async document(tx: Tx, config: ConfigRow) {
    const { brandId, marketId, language } = config;
    const brand = await tx.brand.findFirstOrThrow({
      where: { id: brandId },
      select: { name: true, slug: true },
    });
    const places = await brandPlaces(tx, brandId);
    const market = places.markets.find((m) => m.id === marketId);
    if (!market) throw new Error('The market of this feed is not active');
    const origin = places.originOf(marketId);
    // The feed is read as a visitor of this market would; no domain is involved.
    const tenant: ResolvedTenant = {
      hostname: '',
      brand: { id: brandId, slug: brand.slug },
      market: { id: marketId, code: market.code },
      language: null,
      isPrimary: true,
      redirectToPrimary: false,
    };
    const ctx = await this.catalog.context(tx, tenant, { language });
    const { items, skipped } = await this.builder.build(
      tx,
      ctx,
      { market, origin, brandName: brand.name },
      includesOutOfStock(config.options),
    );
    const channel = { title: brand.name, link: origin, description: `${brand.name} products` };
    return { xml: googleFeed(channel, items), itemCount: items.length, skipped };
  }

  // ------------------------------------------------------------------ public

  /** The last good run of a switched-on feed for the market and language of the request. */
  async read(tenant: ResolvedTenant, query: { market?: string; language?: string }) {
    const key = await this.access.runPublic(tenant.brand.id, async (tx) => {
      const ctx = await this.catalog.context(tx, tenant, query);
      const run = await tx.feedRun.findFirst({
        where: {
          brandId: ctx.brandId,
          storageKey: { not: null },
          feedConfig: { marketId: ctx.marketId, language: ctx.language, enabled: true },
        },
        orderBy: { startedAt: 'desc' },
        select: { storageKey: true },
      });
      return run?.storageKey;
    });
    const data = key ? await this.storage.get(key) : null;
    if (!data) throw noFeed();
    return data.toString('utf8');
  }

  // ------------------------------------------------------------------ checks

  private owned(
    actor: AdminActor,
    brandId: string,
    id: string,
    permission: 'seo.view' | 'seo.edit',
  ) {
    return this.access.runReaching(actor, brandId, [permission], async (tx) => {
      const row = await tx.feedConfig.findFirst({ where: { id, brandId } });
      if (!row) throw notFound('Feed');
      this.assertScope(actor, brandId, row.marketId, permission);
      return row;
    });
  }

  private assertScope(actor: AdminActor, brandId: string, marketId: string, permission: string) {
    if (!can(actor.grants, permission, { brandId, marketId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }
}
