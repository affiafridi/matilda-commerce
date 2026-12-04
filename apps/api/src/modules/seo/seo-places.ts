import type { Tx } from '../admin/brand-access';

export interface MarketPlace {
  id: string;
  code: string;
  iso2: string;
  country: string;
  languages: { code: string; isDefault: boolean }[];
}

/** The brand's active markets, oldest first, and where each of them is served. */
export async function brandPlaces(tx: Tx, brandId: string) {
  const rows = await tx.market.findMany({
    where: { brandId, status: 'ACTIVE', currencies: { some: {} } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      id: true,
      code: true,
      country: { select: { iso2: true, name: true } },
      languages: {
        select: { languageCode: true, isDefault: true },
        orderBy: { sortOrder: 'asc' },
      },
    },
  });
  const markets: MarketPlace[] = rows.map((m) => ({
    id: m.id,
    code: m.code,
    iso2: m.country.iso2,
    country: m.country.name,
    languages: m.languages.map((l) => ({ code: l.languageCode, isDefault: l.isDefault })),
  }));
  const domains = await tx.brandDomain.findMany({
    where: { brandId },
    orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }, { hostname: 'asc' }],
    select: { hostname: true, marketId: true, isPrimary: true },
  });
  /** The primary domain of the market, else of the brand; empty when none is registered. */
  const originOf = (marketId: string | null): string => {
    const found =
      domains.find((d) => d.marketId === marketId && d.isPrimary) ??
      domains.find((d) => d.marketId === null && d.isPrimary) ??
      domains.find((d) => d.marketId === marketId) ??
      domains.find((d) => d.marketId === null);
    return found ? `https://${found.hostname}` : '';
  };
  /** The markets a host speaks for: its own, or all those without a domain of their own. */
  const hostedBy = (hostMarketId: string | null): MarketPlace[] =>
    markets.filter((m) =>
      hostMarketId ? m.id === hostMarketId : !domains.some((d) => d.marketId === m.id),
    );
  return { markets, originOf, hostedBy };
}
