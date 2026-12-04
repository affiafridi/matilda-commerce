import { Injectable } from '@nestjs/common';
import {
  MENU_LOCATIONS,
  type MenuItem,
  type MenuLocation,
  type MenuSave,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { uuidv7 } from '../../common/ids/uuid7';
import { Prisma, type Menu } from '../../generated/prisma/client';
import { type AdminActor, isUniqueViolation } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { can } from '../iam/authorization/scope';
import { ContentAccess, contentConflict, contentInvalid } from './content-common';
import { menuReferences, referenceErrors } from './content-references';

const view = (location: MenuLocation, marketId: string | null, row: Menu | null) => ({
  location,
  marketId,
  items: (row?.draftItems ?? []) as unknown as MenuItem[],
  publishedItems: (row?.publishedItems ?? null) as unknown as MenuItem[] | null,
  publishedAt: row?.publishedAt?.toISOString() ?? null,
  /** What a save must name as its starting point. */
  updatedAt: row?.updatedAt.toISOString() ?? null,
  hasUnpublishedChanges:
    !!row && JSON.stringify(row.draftItems) !== JSON.stringify(row.publishedItems),
});

const changed = () =>
  contentConflict(
    'DRAFT_CHANGED',
    'Someone else saved this menu. Load it again before saving your change.',
  );

/**
 * Menus and the footer (Phase 7 step 7.4): one per place and market, with a draft that editors
 * change and a published copy that visitors see. A market without its own menu uses the brand's.
 */
@Injectable()
export class MenusService {
  constructor(private readonly access: ContentAccess) {}

  list(actor: AdminActor, brandId: string, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      await this.assertReadable(tx, actor, brandId, marketId);
      const rows = await tx.menu.findMany({ where: { brandId, marketId } });
      return {
        items: MENU_LOCATIONS.map((location) =>
          view(location, marketId, rows.find((r) => r.location === location) ?? null),
        ),
      };
    });
  }

  get(actor: AdminActor, brandId: string, location: MenuLocation, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['cms.view'], async (tx) => {
      await this.assertReadable(tx, actor, brandId, marketId);
      return view(location, marketId, await this.find(tx, brandId, location, marketId));
    });
  }

  async save(
    actor: AdminActor,
    brandId: string,
    location: MenuLocation,
    marketId: string | null,
    input: MenuSave,
  ) {
    try {
      return await this.access.runReaching(actor, brandId, ['cms.edit'], async (tx) => {
        this.assertScope(actor, brandId, marketId, 'cms.edit');
        await this.assertMarket(tx, brandId, marketId);
        await this.assertLinks(tx, brandId, input.items, marketId);
        const before = await this.lock(tx, brandId, location, marketId);
        const base = input.baseUpdatedAt ? Date.parse(input.baseUpdatedAt) : null;
        if ((before?.updatedAt.getTime() ?? null) !== base) throw changed();
        const draftItems = input.items as unknown as Prisma.InputJsonValue;
        const row = before
          ? await tx.menu.update({ where: { id: before.id }, data: { draftItems } })
          : await tx.menu.create({
              data: { id: uuidv7(), brandId, marketId, location, draftItems },
            });
        await this.record(tx, actor, row, 'content.menu.save');
        return view(location, marketId, row);
      });
    } catch (err) {
      // Two people creating the same menu at once.
      if (isUniqueViolation(err)) throw changed();
      throw err;
    }
  }

  publish(actor: AdminActor, brandId: string, location: MenuLocation, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['cms.publish'], async (tx) => {
      this.assertScope(actor, brandId, marketId, 'cms.publish');
      const before = await this.lock(tx, brandId, location, marketId);
      if (!before) throw contentConflict('MENU_EMPTY', 'Save the menu before publishing it.');
      const items = before.draftItems as unknown as MenuItem[];
      await this.assertLinks(tx, brandId, items, marketId);
      const row = await tx.menu.update({
        where: { id: before.id },
        data: {
          publishedItems: items as unknown as Prisma.InputJsonValue,
          publishedAt: new Date(),
          publishedByStaffId: actor.staffId,
        },
      });
      await this.record(tx, actor, row, 'content.menu.publish');
      return view(location, marketId, row);
    });
  }

  unpublish(actor: AdminActor, brandId: string, location: MenuLocation, marketId: string | null) {
    return this.access.runReaching(actor, brandId, ['cms.publish'], async (tx) => {
      this.assertScope(actor, brandId, marketId, 'cms.publish');
      const before = await this.lock(tx, brandId, location, marketId);
      if (!before?.publishedItems) {
        throw contentConflict('INVALID_STATUS', 'This menu is not published.');
      }
      const row = await tx.menu.update({
        where: { id: before.id },
        data: { publishedItems: Prisma.DbNull, publishedAt: null, publishedByStaffId: null },
      });
      await this.record(tx, actor, row, 'content.menu.unpublish');
      return view(location, marketId, row);
    });
  }

  // ------------------------------------------------------------------ helpers

  private find(tx: Tx, brandId: string, location: MenuLocation, marketId: string | null) {
    return tx.menu.findFirst({ where: { brandId, location, marketId } });
  }

  private async lock(tx: Tx, brandId: string, location: MenuLocation, marketId: string | null) {
    const row = await this.find(tx, brandId, location, marketId);
    if (!row) return null;
    await tx.$queryRaw`SELECT id FROM menu WHERE id = ${row.id}::uuid FOR UPDATE`;
    return this.find(tx, brandId, location, marketId);
  }

  private async assertMarket(tx: Tx, brandId: string, marketId: string | null): Promise<void> {
    if (marketId && !(await tx.market.findFirst({ where: { id: marketId, brandId } }))) {
      throw contentInvalid([
        { path: 'marketId', message: 'This market is not part of the brand.' },
      ]);
    }
  }

  private async assertReadable(
    tx: Tx,
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
  ): Promise<void> {
    await this.assertMarket(tx, brandId, marketId);
    if (marketId) this.assertScope(actor, brandId, marketId, 'cms.view');
  }

  private assertScope(
    actor: AdminActor,
    brandId: string,
    marketId: string | null,
    permission: 'cms.view' | 'cms.edit' | 'cms.publish',
  ): void {
    if (!can(actor.grants, permission, marketId ? { brandId, marketId } : { brandId })) {
      throw new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
    }
  }

  private async assertLinks(
    tx: Tx,
    brandId: string,
    items: readonly MenuItem[],
    marketId: string | null,
  ): Promise<void> {
    const errors = await referenceErrors(tx, brandId, menuReferences(items), marketId);
    if (errors.length > 0) throw contentInvalid(errors.slice(0, 20));
  }

  private record(tx: Tx, actor: AdminActor, row: Menu, action: string): Promise<void> {
    return this.access.recordFor(tx, actor, {
      brandId: row.brandId,
      marketId: row.marketId,
      action,
      targetType: 'menu',
      targetId: row.id,
      after: {
        location: row.location,
        entries: (row.draftItems as unknown[]).length,
        published: !!row.publishedItems,
      },
    });
  }
}
