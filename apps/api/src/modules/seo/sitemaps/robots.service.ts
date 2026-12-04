import { Injectable } from '@nestjs/common';
import type { RobotsSave } from '@matilda/validation';
import { ApiException } from '../../../common/errors/api-exception';
import { uuidv7 } from '../../../common/ids/uuid7';
import type { AdminActor } from '../../admin/admin-common';
import type { Tx } from '../../admin/brand-access';
import { REQUIRED_LANGUAGE } from '../../catalog/catalog-common';
import { can } from '../../iam/authorization/scope';
import { SeoAccess, seoInvalid } from '../seo-common';

/**
 * Staff side of the robots rules. A wrong rule can hide a whole site from search, so changing them
 * needs `seo.publish`. They are kept with the English settings of the brand or market.
 */
@Injectable()
export class RobotsService {
  constructor(private readonly access: SeoAccess) {}

  get(actor: AdminActor, brandId: string, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      await this.assertPlace(tx, actor, brandId, marketId, 'seo.view');
      const row = await tx.seoSetting.findFirst({
        where: { brandId, marketId, language: REQUIRED_LANGUAGE },
        select: { robotsRules: true },
      });
      return { marketId, rules: row?.robotsRules ?? [] };
    });
  }

  save(actor: AdminActor, brandId: string, marketId: string | null, input: RobotsSave) {
    return this.access.runReaching(actor, brandId, ['seo.publish'], async (tx) => {
      await this.assertPlace(tx, actor, brandId, marketId, 'seo.publish');
      const where = { brandId, marketId, language: REQUIRED_LANGUAGE };
      const before = await tx.seoSetting.findFirst({ where });
      const data = { robotsRules: input.rules, updatedByStaffId: actor.staffId };
      const row = before
        ? await tx.seoSetting.update({ where: { id: before.id }, data })
        : await tx.seoSetting.create({
            data: { id: uuidv7(), ...where, titleTemplates: {}, ...data },
          });
      await this.access.recordFor(tx, actor, {
        brandId,
        marketId,
        action: 'seo.robots.save',
        targetType: 'seo_setting',
        targetId: row.id,
        before: { rules: before?.robotsRules ?? [] },
        after: { rules: input.rules },
      });
      return { marketId, rules: row.robotsRules };
    });
  }

  private async assertPlace(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'seo.view' | 'seo.publish',
  ): Promise<void> {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
    if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
      throw seoInvalid([{ path: 'marketId', message: 'This market is not part of the brand.' }]);
    }
  }
}
