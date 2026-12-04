import { randomBytes } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  type ConsentChoice,
  type ConsentSave,
  type TrackingProvider,
  NO_CONSENT,
  allowedProviders,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import type { Tx } from '../admin/brand-access';
import type { ResolvedTenant } from '../tenancy/tenant-resolver.service';
import { TrackingAccess } from './tracking-common';
import { TrackingConfigService } from './tracking-config.service';

const VISITOR = /^[A-Za-z0-9_-]{16,128}$/;

/**
 * The visitor's choice about analytics and marketing tags (D7-08). Every choice is a new record;
 * the storefront is told only about the tags the latest one allows. The visitor is a random value
 * made here: no address, browser details or anything else identifying is stored.
 */
@Injectable()
export class ConsentService {
  private readonly logger = new Logger(ConsentService.name);

  constructor(
    private readonly access: TrackingAccess,
    private readonly prisma: PrismaService,
    private readonly configs: TrackingConfigService,
  ) {}

  save(tenant: ResolvedTenant, input: ConsentSave, market: string | undefined) {
    const brandId = tenant.brand.id;
    return this.access.runPublic(brandId, async (tx) => {
      const marketId = await this.market(tx, tenant, market);
      // Only an identifier we made earlier is continued; anything else starts afresh.
      const known = input.visitorId ? await this.latest(tx, brandId, input.visitorId) : null;
      const visitorId = known ? input.visitorId! : randomBytes(24).toString('base64url');
      const choice = { analytics: input.analytics, marketing: input.marketing };
      await tx.consentRecord.create({
        data: {
          id: uuidv7(),
          brandId,
          visitorId,
          ...choice,
          policyVersion: input.policyVersion,
        },
      });
      return {
        visitorId,
        recorded: true,
        choice,
        policyVersion: input.policyVersion,
        tags: await this.tags(tx, brandId, marketId, choice),
      };
    });
  }

  /** The visitor's latest choice; without one, nothing is allowed. */
  read(tenant: ResolvedTenant, visitorId: string | undefined, market: string | undefined) {
    const brandId = tenant.brand.id;
    return this.access.runPublic(brandId, async (tx) => {
      const marketId = await this.market(tx, tenant, market);
      const found = visitorId ? await this.latest(tx, brandId, visitorId) : null;
      const choice: ConsentChoice = found
        ? { analytics: found.analytics, marketing: found.marketing }
        : NO_CONSENT;
      return {
        recorded: !!found,
        choice,
        policyVersion: found?.policyVersion ?? null,
        tags: await this.tags(tx, brandId, marketId, choice),
      };
    });
  }

  /**
   * Notes which choice was in force when an order was placed. It never fails the order: without a
   * link no purchase event is sent.
   */
  async linkOrder(brandId: string, orderId: string, visitorId: string | undefined): Promise<void> {
    if (!visitorId) return;
    try {
      await withScope(this.prisma.client, { brandIds: [brandId] }, async (tx) => {
        const found = await this.latest(tx, brandId, visitorId);
        if (!found) return;
        await tx.orderConsent.createMany({
          data: [{ brandId, orderId, consentRecordId: found.id }],
          skipDuplicates: true,
        });
      });
    } catch (err) {
      this.logger.error(
        'Could not note the consent of an order',
        err instanceof Error ? err.stack : err,
      );
    }
  }

  /** Removes records older than the retention period that no order refers to. */
  async purge(): Promise<number> {
    return withScope(this.prisma.client, { brandIds: [], platform: true }, async (tx) => {
      const rows = await tx.$queryRaw<{ removed: number }[]>`
        SELECT tracking_purge_consent() AS removed`;
      return rows[0]?.removed ?? 0;
    });
  }

  private async latest(tx: Tx, brandId: string, visitorId: string) {
    if (!VISITOR.test(visitorId)) return null;
    return tx.consentRecord.findFirst({
      where: { brandId, visitorId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
  }

  private async market(tx: Tx, tenant: ResolvedTenant, code: string | undefined): Promise<string> {
    const found = await tx.market.findFirst({
      where: {
        brandId: tenant.brand.id,
        status: 'ACTIVE',
        ...(tenant.market ? { id: tenant.market.id } : { code: code ?? '' }),
      },
      select: { id: true },
    });
    if (!found) {
      throw new ApiException(404, 'MARKET_NOT_FOUND', 'This market is not available');
    }
    return found.id;
  }

  private async tags(
    tx: Tx,
    brandId: string,
    marketId: string,
    choice: ConsentChoice,
  ): Promise<Partial<Record<TrackingProvider, string>>> {
    const config = await this.configs.active(tx, brandId, marketId);
    if (!config) return {};
    const ids = this.configs.ids(config);
    return Object.fromEntries(
      allowedProviders(choice).flatMap((p) => (ids[p] ? [[p, ids[p]]] : [])),
    );
  }
}
