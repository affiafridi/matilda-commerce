import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { CampaignAudience } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';

/** Campaigns belong to a brand; those of one market are checked over that market. */
@Injectable()
export class MarketingAccess extends BrandScopedAccess {}

export const emailHash = (email: string): string =>
  createHash('sha256').update(email.trim().toLowerCase()).digest('hex');

const DAY_MS = 86_400_000;

/**
 * Who a campaign may reach: active customers of the brand with a verified address and recorded
 * marketing consent, narrowed by the chosen filters. Unsubscribed addresses are removed after.
 */
function audienceWhere(
  campaign: { brandId: string; marketId: string | null; language: string },
  audience: CampaignAudience,
  now: Date,
): Prisma.CustomerWhereInput {
  const bought: Prisma.CustomerOrderWhereInput = {
    confirmedAt: { not: null },
    status: { not: 'CANCELLED' },
    ...(campaign.marketId && { marketId: campaign.marketId }),
  };
  const since = (days: number) => new Date(now.getTime() - days * DAY_MS);
  const filters: Prisma.CustomerWhereInput[] = [];
  // A campaign of one market is for the customers who have bought there.
  if (campaign.marketId || audience.hasOrdered) filters.push({ orders: { some: bought } });
  if (audience.orderedWithinDays) {
    const confirmedAt = { gte: since(audience.orderedWithinDays) };
    filters.push({ orders: { some: { ...bought, confirmedAt } } });
  }
  if (audience.notOrderedForDays) {
    const confirmedAt = { gte: since(audience.notOrderedForDays) };
    filters.push({ orders: { none: { ...bought, confirmedAt } } });
  }
  if (audience.onlyThisLanguage) filters.push({ preferredLanguage: campaign.language });
  return {
    brandId: campaign.brandId,
    status: 'ACTIVE',
    marketingConsent: true,
    emailVerifiedAt: { not: null },
    AND: filters,
  };
}

export async function recipients(
  tx: Tx,
  campaign: { brandId: string; marketId: string | null; language: string },
  audience: CampaignAudience,
  now: Date,
) {
  const suppressed = new Set(
    (
      await tx.marketingSuppression.findMany({
        where: { brandId: campaign.brandId },
        select: { emailHash: true },
      })
    ).map((s) => s.emailHash),
  );
  const customers = await tx.customer.findMany({
    where: audienceWhere(campaign, audience, now),
    select: { id: true, email: true },
    orderBy: { id: 'asc' },
  });
  return customers.filter((c) => !suppressed.has(emailHash(c.email)));
}
