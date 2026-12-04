import type { Tx } from '../admin/brand-access';

/** A cancelled order no longer uses its promotions and coupon: the counters go back down (D5-11, D6-06). */
export async function giveBackPromotionUsage(tx: Tx, orderId: string): Promise<void> {
  const usages = await tx.promotionUsage.findMany({ where: { orderId } });
  for (const u of usages) {
    await tx.$executeRaw`UPDATE "promotion" SET "used_count" = GREATEST("used_count" - 1, 0) WHERE "id" = ${u.promotionId}::uuid`;
    if (u.couponId) {
      await tx.$executeRaw`UPDATE "coupon" SET "used_count" = GREATEST("used_count" - 1, 0) WHERE "id" = ${u.couponId}::uuid`;
    }
  }
  await tx.promotionUsage.deleteMany({ where: { orderId } });
}
