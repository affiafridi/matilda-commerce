import { Injectable } from '@nestjs/common';
import type { TrackingConfigSave, TrackingIds } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { EncryptionService } from '../../common/security/encryption.service';
import type { Prisma, TrackingConfig } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { TrackingAccess } from './tracking-common';

/** Keys for the server-side purchase events. Encrypted at rest and never returned. */
export interface TrackingSecrets {
  gaApiSecret?: string;
  metaAccessToken?: string;
}

const aadOf = (brandId: string, id: string) => `tracking_config:${brandId}:${id}`;

const changed = () =>
  new ApiException(
    409,
    'TRACKING_CHANGED',
    'Someone else changed these settings. Load them again.',
  );

/**
 * Analytics and pixel settings of a brand or one market (Phase 7 step 7.9). Every change is a new
 * version; an old one can only be switched on or off. Managing them is a sensitive permission.
 */
@Injectable()
export class TrackingConfigService {
  constructor(
    private readonly access: TrackingAccess,
    private readonly encryption: EncryptionService,
  ) {}

  list(actor: AdminActor, brandId: string, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['tracking.view'], async (tx) => {
      await this.assertPlace(tx, actor, brandId, marketId, 'tracking.view');
      const rows = await tx.trackingConfig.findMany({
        where: { brandId, marketId },
        orderBy: { version: 'desc' },
        take: 50,
      });
      return { marketId, items: rows.map((r) => this.view(r)) };
    });
  }

  async create(actor: AdminActor, brandId: string, input: TrackingConfigSave) {
    const marketId = input.marketId ?? null;
    try {
      return await this.access.runReaching(actor, brandId, ['tracking.manage'], async (tx) => {
        await this.assertPlace(tx, actor, brandId, marketId, 'tracking.manage');
        const latest = await tx.trackingConfig.findFirst({
          where: { brandId, marketId },
          orderBy: { version: 'desc' },
        });
        // A key left out is carried over; null removes it.
        const secrets: TrackingSecrets = latest ? this.open(latest) : {};
        for (const key of ['gaApiSecret', 'metaAccessToken'] as const) {
          const value = input.secrets[key];
          if (value === null) delete secrets[key];
          else if (value !== undefined) secrets[key] = value;
        }
        if (input.enabled) await this.switchOff(tx, brandId, marketId);
        const id = uuidv7();
        const row = await tx.trackingConfig.create({
          data: {
            id,
            brandId,
            marketId,
            version: (latest?.version ?? 0) + 1,
            enabled: input.enabled,
            publicIds: input.ids as Prisma.InputJsonValue,
            secretsCiphertext: Object.keys(secrets).length
              ? this.encryption.encrypt(JSON.stringify(secrets), aadOf(brandId, id))
              : null,
            createdByStaffId: actor.staffId,
          },
        });
        await this.access.recordFor(tx, actor, {
          brandId,
          marketId,
          action: 'tracking.config.create',
          targetType: 'tracking_config',
          targetId: id,
          after: this.view(row),
        });
        return this.view(row);
      });
    } catch (err) {
      if (isUniqueViolation(err)) throw changed();
      throw err;
    }
  }

  setEnabled(actor: AdminActor, brandId: string, id: string, enabled: boolean) {
    return this.access.runReaching(actor, brandId, ['tracking.manage'], async (tx) => {
      const before = await tx.trackingConfig.findFirst({ where: { id, brandId } });
      if (!before) throw notFound('Tracking configuration');
      await this.assertPlace(tx, actor, brandId, before.marketId, 'tracking.manage');
      if (enabled) await this.switchOff(tx, brandId, before.marketId);
      const row = await tx.trackingConfig.update({ where: { id }, data: { enabled } });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId: before.marketId,
        action: 'tracking.config.enable',
        targetType: 'tracking_config',
        targetId: id,
        before: { enabled: before.enabled },
        after: { enabled },
      });
      return this.view(row);
    });
  }

  /** The settings in force for a market: its own, else the brand's. */
  async active(tx: Tx, brandId: string, marketId: string): Promise<TrackingConfig | null> {
    const rows = await tx.trackingConfig.findMany({
      where: { brandId, enabled: true, OR: [{ marketId }, { marketId: null }] },
    });
    return rows.find((r) => r.marketId === marketId) ?? rows[0] ?? null;
  }

  ids(row: TrackingConfig): TrackingIds {
    return row.publicIds as TrackingIds;
  }

  /** Only for server-side calls to the providers. */
  open(row: TrackingConfig): TrackingSecrets {
    if (!row.secretsCiphertext) return {};
    return JSON.parse(
      this.encryption.decrypt(row.secretsCiphertext, aadOf(row.brandId, row.id)),
    ) as TrackingSecrets;
  }

  private view(row: TrackingConfig) {
    const secrets = this.open(row);
    return {
      id: row.id,
      marketId: row.marketId,
      version: row.version,
      enabled: row.enabled,
      ids: this.ids(row),
      hasGaApiSecret: !!secrets.gaApiSecret,
      hasMetaAccessToken: !!secrets.metaAccessToken,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private async switchOff(tx: Tx, brandId: string, marketId: string | null): Promise<void> {
    await tx.trackingConfig.updateMany({
      where: { brandId, marketId, enabled: true },
      data: { enabled: false },
    });
  }

  private async assertPlace(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'tracking.view' | 'tracking.manage',
  ): Promise<void> {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
    if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
      throw notFound('Market');
    }
  }
}
