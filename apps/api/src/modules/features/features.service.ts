import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { type AdminActor } from '../admin/admin-common';
import { BrandScopedAccess } from '../admin/brand-access';
import { FEATURES, featureSwitches, isFeatureKey } from './feature-catalog';

export const featureBody = z.object({
  features: z
    .array(
      z.object({ key: z.string().refine(isFeatureKey, 'Unknown feature'), enabled: z.boolean() }),
    )
    .max(50),
});
export type FeatureBody = z.infer<typeof featureBody>;

@Injectable()
export class FeaturesAccess extends BrandScopedAccess {}

/** Super Admin's on/off switches for storefront features, per brand. */
@Injectable()
export class FeaturesService {
  constructor(private readonly access: FeaturesAccess) {}

  list(actor: AdminActor, brandId: string) {
    return this.access.run(actor, brandId, 'features.manage', async (tx) => {
      const on = await featureSwitches(tx, brandId);
      return {
        items: FEATURES.map((f) => ({
          key: f.key,
          label: f.label,
          description: f.description,
          enabled: on[f.key],
        })),
      };
    });
  }

  save(actor: AdminActor, brandId: string, input: FeatureBody) {
    return this.access.run(actor, brandId, 'features.manage', async (tx) => {
      const before = await featureSwitches(tx, brandId);
      for (const f of input.features) {
        await tx.brandFeature.upsert({
          where: { brandId_key: { brandId, key: f.key } },
          create: { brandId, key: f.key, enabled: f.enabled, updatedByStaffId: actor.staffId },
          update: { enabled: f.enabled, updatedByStaffId: actor.staffId },
        });
      }
      const after = await featureSwitches(tx, brandId);
      await this.access.record(
        tx,
        actor,
        brandId,
        'features.update',
        'brand_feature',
        brandId,
        before,
        after,
      );
      return {
        items: FEATURES.map((f) => ({
          key: f.key,
          label: f.label,
          description: f.description,
          enabled: after[f.key],
        })),
      };
    });
  }
}
