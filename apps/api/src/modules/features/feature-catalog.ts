import type { Tx } from '../admin/brand-access';

/**
 * The storefront features Super Admin can switch on or off for a brand. A feature without a saved
 * switch is ON, so adding one here changes nothing until somebody turns it off. Add a feature by
 * adding a line here and checking `featureOn` where it works.
 */
export const FEATURES = [
  {
    key: 'reviews',
    label: 'Product reviews',
    description:
      'Customers who received a product can review it, and approved reviews and star ratings show on product pages. Off hides them and stops new reviews.',
  },
  {
    key: 'newsletter',
    label: 'Newsletter sign-up',
    description: 'The email sign-up band above the footer of the home page.',
  },
] as const;

export type FeatureKey = (typeof FEATURES)[number]['key'];

export const isFeatureKey = (key: string): key is FeatureKey => FEATURES.some((f) => f.key === key);

/** Every feature of the brand with its switch (on unless turned off). Run inside the brand's scope. */
export async function featureSwitches(
  tx: Tx,
  brandId: string,
): Promise<Record<FeatureKey, boolean>> {
  const rows = await tx.brandFeature.findMany({ where: { brandId } });
  return Object.fromEntries(
    FEATURES.map((f) => [f.key, rows.find((r) => r.key === f.key)?.enabled ?? true]),
  ) as Record<FeatureKey, boolean>;
}

export async function featureOn(tx: Tx, brandId: string, key: FeatureKey): Promise<boolean> {
  const row = await tx.brandFeature.findUnique({ where: { brandId_key: { brandId, key } } });
  return row?.enabled ?? true;
}
