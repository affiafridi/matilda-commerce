import { Injectable } from '@nestjs/common';
import type { Organization, SeoEntity, SeoOverrideSave, SeoSettingSave } from '@matilda/validation';
import type { ApiFieldError } from '@matilda/types';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { Prisma, type SeoOverride, type SeoSetting } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { SeoAccess, seoInvalid } from './seo-common';

const settingView = (s: SeoSetting) => ({
  language: s.language,
  marketId: s.marketId,
  titleTemplates: s.titleTemplates,
  defaultDescription: s.defaultDescription,
  organization: s.organization as Organization | null,
  /** What a save must name as its starting point. */
  updatedAt: s.updatedAt.toISOString(),
});

const overrideView = (o: SeoOverride) => ({
  language: o.language,
  canonicalPath: o.canonicalPath,
  noIndex: o.noIndex,
  noFollow: o.noFollow,
  imageMediaId: o.imageMediaId,
});

const changed = () =>
  new ApiException(
    409,
    'DRAFT_CHANGED',
    'Someone else saved these settings. Load them again before saving your change.',
  );

/**
 * Title templates, brand facts and per item overrides (Phase 7 step 7.6). They take effect as soon
 * as they are saved. Settings of one market need the permission over it; the brand's settings and
 * every override need it over the whole brand.
 */
@Injectable()
export class SeoSettingsService {
  constructor(private readonly access: SeoAccess) {}

  settings(actor: AdminActor, brandId: string, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['seo.view'], async (tx) => {
      await this.assertMarket(tx, brandId, marketId);
      if (marketId) this.assertScope(actor, brandId, marketId, 'seo.view');
      const rows = await tx.seoSetting.findMany({
        where: { brandId, marketId },
        orderBy: { language: 'asc' },
      });
      return { marketId, items: rows.map(settingView) };
    });
  }

  async saveSettings(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    language: string,
    input: SeoSettingSave,
  ) {
    try {
      return await this.access.runReaching(actor, brandId, ['seo.edit'], async (tx) => {
        this.assertScope(actor, brandId, marketId, 'seo.edit');
        await this.assertMarket(tx, brandId, marketId);
        await this.assertLanguage(tx, language);
        await this.assertOrganization(tx, brandId, marketId, input.organization);
        const where = { brandId, marketId, language };
        const found = await tx.seoSetting.findFirst({ where });
        if (found) {
          await tx.$queryRaw`SELECT id FROM seo_setting WHERE id = ${found.id}::uuid FOR UPDATE`;
        }
        const before = await tx.seoSetting.findFirst({ where });
        const base = input.baseUpdatedAt ? Date.parse(input.baseUpdatedAt) : null;
        if ((before?.updatedAt.getTime() ?? null) !== base) throw changed();
        const data = {
          titleTemplates: input.titleTemplates as Prisma.InputJsonValue,
          defaultDescription: input.defaultDescription,
          organization: (input.organization as Prisma.InputJsonValue | null) ?? Prisma.DbNull,
          updatedByStaffId: actor.staffId,
        };
        const row = before
          ? await tx.seoSetting.update({ where: { id: before.id }, data })
          : await tx.seoSetting.create({ data: { id: uuidv7(), ...where, ...data } });
        await this.access.recordFor(tx, actor, {
          brandId,
          marketId,
          action: 'seo.setting.save',
          targetType: 'seo_setting',
          targetId: row.id,
          before: before && settingView(before),
          after: settingView(row),
        });
        return settingView(row);
      });
    } catch (err) {
      // Two people creating the same settings at once.
      if (isUniqueViolation(err)) throw changed();
      throw err;
    }
  }

  overrides(actor: AdminActor, brandId: string, entity: SeoEntity, entityId: string) {
    return this.access.run(actor, brandId, 'seo.view', async (tx) => {
      await this.assertEntity(tx, brandId, entity, entityId);
      const rows = await tx.seoOverride.findMany({
        where: { brandId, entity, entityId },
        orderBy: { language: 'asc' },
      });
      return { items: rows.map(overrideView) };
    });
  }

  saveOverride(
    actor: AdminActor,
    brandId: string,
    entity: SeoEntity,
    entityId: string,
    language: string,
    input: SeoOverrideSave,
  ) {
    return this.access.run(actor, brandId, 'seo.edit', async (tx) => {
      await this.assertEntity(tx, brandId, entity, entityId);
      await this.assertLanguage(tx, language);
      if (
        input.imageMediaId &&
        !(await tx.mediaAsset.findFirst({ where: { id: input.imageMediaId, brandId } }))
      ) {
        throw seoInvalid([{ path: 'imageMediaId', message: 'Choose an image of this brand.' }]);
      }
      const key = { brandId_entity_entityId_language: { brandId, entity, entityId, language } };
      const before = await tx.seoOverride.findUnique({ where: key });
      const row = await tx.seoOverride.upsert({
        where: key,
        create: { id: uuidv7(), brandId, entity, entityId, language, ...input },
        update: input,
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'seo.override.save',
        'seo_override',
        row.id,
        before ? overrideView(before) : undefined,
        { entity, entityId, ...overrideView(row) },
      );
      return overrideView(row);
    });
  }

  // ------------------------------------------------------------------ checks

  private assertScope(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'seo.view' | 'seo.edit',
  ): void {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }

  private async assertMarket(tx: Tx, brandId: string, marketId: string | null): Promise<void> {
    if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
      throw seoInvalid([{ path: 'marketId', message: 'This market is not part of the brand.' }]);
    }
  }

  private async assertLanguage(tx: Tx, code: string): Promise<void> {
    if (!(await tx.language.findFirst({ where: { code } }))) {
      throw seoInvalid([{ path: 'language', message: 'This language is not set up.' }]);
    }
  }

  private async assertOrganization(
    tx: Tx,
    brandId: string,
    marketId: string | null,
    organization: Organization | null,
  ): Promise<void> {
    const errors: ApiFieldError[] = [];
    const logo = organization?.logoMediaId;
    if (logo && !(await tx.mediaAsset.findFirst({ where: { id: logo, brandId } }))) {
      errors.push({ path: 'organization.logoMediaId', message: 'Choose an image of this brand.' });
    }
    const branches = organization?.localBusinessBranchIds ?? [];
    if (branches.length > 0) {
      const serving = await tx.branchMarket.findMany({
        where: {
          branchId: { in: branches },
          market: { brandId, ...(marketId && { id: marketId }) },
        },
        select: { branchId: true },
      });
      branches.forEach((id, i) => {
        if (!serving.some((s) => s.branchId === id)) {
          errors.push({
            path: `organization.localBusinessBranchIds.${i}`,
            message: 'Choose a branch that serves this brand.',
          });
        }
      });
    }
    if (errors.length > 0) throw seoInvalid(errors);
  }

  private async assertEntity(
    tx: Tx,
    brandId: string,
    entity: SeoEntity,
    id: string,
  ): Promise<void> {
    const where = { id, brandId };
    const select = { id: true } as const;
    const find: Record<SeoEntity, () => Promise<unknown>> = {
      PRODUCT: () => tx.product.findFirst({ where, select }),
      CATEGORY: () => tx.category.findFirst({ where, select }),
      COLLECTION: () => tx.collection.findFirst({ where, select }),
      PAGE: () => tx.contentPage.findFirst({ where, select }),
    };
    if (!(await find[entity]())) throw notFound('Item');
  }
}
