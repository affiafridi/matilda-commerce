import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { EncryptionService } from '../../common/security/encryption.service';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import type { PaymentConfig } from '../../generated/prisma/client';
import type { ProviderConfig } from './payment-provider';

/** Payment settings go through the brand scope; the market is data on the row. */
@Injectable()
export class PaymentsAccess extends BrandScopedAccess {}

const PROVIDERS = ['CCAVENUE', 'COD', 'MANUAL'] as const;

export const createPaymentConfigBody = z.object({
  marketId: z.uuid(),
  provider: z.enum(PROVIDERS),
  displayName: z.record(z.string(), z.string().trim().min(1).max(100)).refine((v) => !!v.en, {
    message: 'An English name is required.',
  }),
  enabledMethods: z.array(z.string().trim().min(1).max(40)).max(12).default([]),
  /** CCAvenue only. Encrypted before it is stored and never returned. */
  credentials: z
    .object({
      merchantId: z.string().trim().min(1).max(64),
      accessCode: z.string().trim().min(1).max(64),
      workingKey: z.string().trim().min(8).max(128),
    })
    .optional(),
  testMode: z.boolean().default(true),
  /** COD only: the delivery zones where cash on delivery is offered. Empty means nowhere. */
  codZoneIds: z.array(z.uuid()).max(200).default([]),
  codMaxOrderMinor: z.number().int().min(1).max(1_000_000_000).nullish(),
});
export type CreatePaymentConfigBody = z.infer<typeof createPaymentConfigBody>;

export const updatePaymentConfigBody = z.object({ status: z.literal('INACTIVE') });

/** The masked view: credentials never leave the server; only the last characters of the key do. */
const view = (c: PaymentConfig) => ({
  id: c.id,
  marketId: c.marketId,
  provider: c.provider,
  version: c.version,
  status: c.status,
  displayName: c.displayName,
  enabledMethods: c.enabledMethods,
  testMode: c.testMode,
  hasCredentials: c.credentialsEncrypted !== null,
  credentialsLast4: c.credentialsLast4,
  codZoneIds: c.codZoneIds,
  codMaxOrderMinor: c.codMaxOrderMinor,
  createdAt: c.createdAt.toISOString(),
});

const aadOf = (brandId: string, marketId: string, provider: string, version: number) =>
  `payment-config:${brandId}:${marketId}:${provider}:${version}`;

/**
 * Per-brand, per-market merchant configuration (Phase 5 step 5.9, D5-08). Every change is a new
 * version, so a refund can always use the configuration that processed the original payment.
 * Reading needs `payments.view`; changing needs `settings.manage_payments`, which also demands a
 * fresh step-up. Changes are audited with the masked view only.
 */
@Injectable()
export class PaymentConfigsService {
  constructor(
    private readonly access: PaymentsAccess,
    private readonly encryption: EncryptionService,
  ) {}

  list(actor: AdminActor, brandId: string, marketId?: string) {
    return this.access.run(actor, brandId, 'payments.view', async (tx) => {
      const rows = await tx.paymentConfig.findMany({
        where: { brandId, ...(marketId ? { marketId } : {}) },
        orderBy: [{ marketId: 'asc' }, { provider: 'asc' }, { version: 'desc' }],
      });
      return { items: rows.map(view) };
    });
  }

  async create(actor: AdminActor, brandId: string, input: CreatePaymentConfigBody) {
    this.assertShape(input);
    return this.access.run(actor, brandId, 'settings.manage_payments', async (tx) => {
      const market = await tx.market.findFirst({
        where: { id: input.marketId },
        select: { id: true },
      });
      if (!market) throw notFound('Market');
      if (input.codZoneIds.length > 0) {
        const zones = await tx.deliveryZone.count({
          where: { id: { in: input.codZoneIds }, marketId: input.marketId },
        });
        if (zones !== new Set(input.codZoneIds).size) {
          throw new ApiException(
            422,
            'VALIDATION_FAILED',
            'Some delivery zones are not in this market',
            [{ path: 'codZoneIds', message: 'Use zones of this market' }],
          );
        }
      }
      const latest = await tx.paymentConfig.findFirst({
        where: { brandId, marketId: input.marketId, provider: input.provider },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      const version = (latest?.version ?? 0) + 1;
      // One live configuration per provider and market: the older versions stay for refunds.
      await tx.paymentConfig.updateMany({
        where: { brandId, marketId: input.marketId, provider: input.provider, status: 'ACTIVE' },
        data: { status: 'INACTIVE' },
      });
      const credentials = input.credentials
        ? this.encryption.encrypt(
            JSON.stringify(input.credentials),
            aadOf(brandId, input.marketId, input.provider, version),
          )
        : null;
      const created = await tx.paymentConfig.create({
        data: {
          brandId,
          marketId: input.marketId,
          provider: input.provider,
          version,
          displayName: input.displayName,
          enabledMethods: input.enabledMethods,
          credentialsEncrypted: credentials,
          credentialsLast4: input.credentials ? input.credentials.workingKey.slice(-4) : null,
          testMode: input.testMode,
          codZoneIds: input.codZoneIds,
          codMaxOrderMinor: input.codMaxOrderMinor ?? null,
          createdById: actor.staffId,
        },
      });
      const masked = view(created);
      await this.access.record(
        tx,
        actor,
        brandId,
        'payment_config.create',
        'payment_config',
        created.id,
        undefined,
        masked,
      );
      return masked;
    });
  }

  deactivate(actor: AdminActor, brandId: string, id: string) {
    return this.access.run(actor, brandId, 'settings.manage_payments', async (tx) => {
      const before = await tx.paymentConfig.findFirst({ where: { id, brandId } });
      if (!before) throw notFound('Payment configuration');
      const after = await tx.paymentConfig.update({ where: { id }, data: { status: 'INACTIVE' } });
      await this.access.record(
        tx,
        actor,
        brandId,
        'payment_config.deactivate',
        'payment_config',
        id,
        view(before),
        view(after),
      );
      return view(after);
    });
  }

  /** The live configuration for a provider in a market, or null when it is not set up. */
  async active(tx: Tx, brandId: string, marketId: string, provider: (typeof PROVIDERS)[number]) {
    return tx.paymentConfig.findFirst({
      where: { brandId, marketId, provider, status: 'ACTIVE' },
      orderBy: { version: 'desc' },
    });
  }

  /** A specific stored version with its credentials decrypted, only for server-side provider calls. */
  open(row: PaymentConfig): ProviderConfig {
    const credentials = row.credentialsEncrypted
      ? z
          .record(z.string(), z.string())
          .parse(
            JSON.parse(
              this.encryption.decrypt(
                row.credentialsEncrypted,
                aadOf(row.brandId, row.marketId, row.provider, row.version),
              ),
            ),
          )
      : null;
    return { id: row.id, version: row.version, testMode: row.testMode, credentials };
  }

  private assertShape(input: CreatePaymentConfigBody): void {
    const problems: { path: string; message: string }[] = [];
    if (input.provider === 'CCAVENUE' && !input.credentials) {
      problems.push({ path: 'credentials', message: 'CCAvenue needs its merchant credentials' });
    }
    if (input.provider !== 'CCAVENUE' && input.credentials) {
      problems.push({ path: 'credentials', message: 'This payment method has no credentials' });
    }
    if (input.provider !== 'COD' && (input.codZoneIds.length > 0 || input.codMaxOrderMinor)) {
      problems.push({ path: 'codZoneIds', message: 'Only cash on delivery has zone limits' });
    }
    if (problems.length > 0) {
      throw new ApiException(422, 'VALIDATION_FAILED', 'The configuration is not valid', problems);
    }
  }
}
