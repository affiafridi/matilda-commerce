import { type SeoPageType, storefrontPath } from '@matilda/validation';
import { uuidv7 } from '../../../common/ids/uuid7';
import type { Tx } from '../../admin/brand-access';

/**
 * Redirects made by the platform itself (D7-06): when an item's address changes, every storefront
 * address it had gets a permanent redirect to the new one. Called inside the transaction of the
 * change, so the two can never disagree. Redirects apply only where nothing is published, so an
 * old address that something else takes over is served by that item.
 */

export interface Address {
  language: string;
  slug?: string | null;
}

export interface AddressChange {
  brandId: string;
  staffId: string;
  type: Exclude<SeoPageType, 'HOME'>;
  before: readonly Address[];
  after: readonly Address[];
  /** The market the item is limited to, before and after; null or left out means every market. */
  beforeMarketId?: string | null;
  afterMarketId?: string | null;
}

/** A language without its own translation uses the English address. */
const slugFor = (list: readonly Address[], language: string): string | null =>
  list.find((a) => a.language === language)?.slug ??
  list.find((a) => a.language === 'en')?.slug ??
  null;

export async function redirectMovedAddresses(tx: Tx, change: AddressChange): Promise<void> {
  if (change.before.length === 0) return;
  const markets = await tx.market.findMany({
    where: { brandId: change.brandId },
    select: {
      id: true,
      country: { select: { iso2: true } },
      languages: { select: { languageCode: true } },
    },
    orderBy: { id: 'asc' },
  });
  const moves = new Map<string, string>();
  for (const market of markets) {
    const serves = (limit: string | null | undefined) => !limit || limit === market.id;
    if (!serves(change.beforeMarketId) || !serves(change.afterMarketId)) continue;
    for (const { languageCode } of market.languages) {
      const from = slugFor(change.before, languageCode);
      const to = slugFor(change.after, languageCode);
      if (!from || !to || from === to) continue;
      const at = (slug: string) =>
        storefrontPath(market.country.iso2, languageCode, change.type, slug);
      moves.set(at(from), at(to));
    }
  }
  for (const [from, to] of moves) await move(tx, change.brandId, change.staffId, from, to);
}

async function move(tx: Tx, brandId: string, staffId: string, from: string, to: string) {
  // The new address is in use again: nothing may lead away from it, or the two could form a loop.
  await tx.redirect.updateMany({
    where: { brandId, fromPath: to, active: true },
    data: { active: false },
  });
  // Whatever led to the old address leads straight to the new one, so chains never grow.
  await tx.redirect.updateMany({
    where: { brandId, toTarget: from, fromPath: { not: to } },
    data: { toTarget: to },
  });
  const data = { toTarget: to, status: 301, source: 'SLUG_CHANGE' as const, active: true };
  await tx.redirect.upsert({
    where: { brandId_fromPath: { brandId, fromPath: from } },
    create: { id: uuidv7(), brandId, fromPath: from, createdByStaffId: staffId, ...data },
    update: data,
  });
}
