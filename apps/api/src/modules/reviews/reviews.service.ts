import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { type AdminActor, notFound } from '../admin/admin-common';
import { BrandScopedAccess, type Tx } from '../admin/brand-access';
import { featureOn } from '../features/feature-catalog';

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

export const reviewBody = z.object({
  productId: z.string().uuid(),
  rating: z.number().int().min(1).max(5),
  title: text(120),
  body: text(2000),
  language: z.enum(['en', 'ar']).default('en'),
});
export type ReviewBody = z.infer<typeof reviewBody>;

export const publicReviewQuery = z.object({
  page: z.coerce.number().int().min(1).max(200).default(1),
});

export const moderateBody = z.object({ status: z.enum(['APPROVED', 'REJECTED', 'PENDING']) });
export type ModerateBody = z.infer<typeof moderateBody>;

export const adminReviewQuery = z.object({
  status: z.enum(['PENDING', 'APPROVED', 'REJECTED']).optional(),
  page: z.coerce.number().int().min(1).max(500).default(1),
});

const PAGE_SIZE = 10;
const ADMIN_PAGE_SIZE = 25;

/** "Sara Ahmed Khan" becomes "Sara K."; the rest of the name and the email are never shown. */
export function displayNameOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'Customer';
  const first = parts[0] as string;
  const last = parts.length > 1 ? (parts[parts.length - 1] as string) : '';
  return last ? `${first} ${[...last][0]?.toUpperCase() ?? ''}.` : first;
}

/** Orders that prove a purchase: delivered or collected, or finished. */
const COUNTS_AS_RECEIVED: Prisma.CustomerOrderWhereInput = {
  OR: [{ fulfillmentStatus: { in: ['DELIVERED', 'PICKED_UP'] } }, { status: 'COMPLETED' }],
};

@Injectable()
export class ReviewsAccess extends BrandScopedAccess {}

/**
 * Product reviews: only a customer who received the product can write one, one per product, and
 * staff approve before it is shown. Brand comes from the host (customer and public calls) or the
 * permission scope (admin calls); another brand's reviews are never reachable.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ReviewsAccess,
  ) {}

  private scoped<T>(brandId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    return withScope(this.prisma.client, { brandIds: [brandId] }, fn);
  }

  /** The delivered order that includes this product, if the customer has one. */
  private proof(tx: Tx, brandId: string, customerId: string, productId: string) {
    return tx.customerOrder.findFirst({
      where: {
        brandId,
        customerId,
        ...COUNTS_AS_RECEIVED,
        lines: { some: { productId, kind: 'PRODUCT' } },
      },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
  }

  // ------------------------------------------------------------------ public

  async summary(brandId: string, productId: string) {
    return this.scoped(brandId, async (tx) => {
      if (!(await featureOn(tx, brandId, 'reviews'))) {
        return {
          count: 0,
          average: null,
          distribution: [5, 4, 3, 2, 1].map((stars) => ({ stars, count: 0 })),
        };
      }
      const groups = await tx.productReview.groupBy({
        by: ['rating'],
        where: { brandId, productId, status: 'APPROVED' },
        _count: { _all: true },
      });
      const distribution = [5, 4, 3, 2, 1].map((stars) => ({
        stars,
        count: groups.find((g) => g.rating === stars)?._count._all ?? 0,
      }));
      const count = distribution.reduce((n, d) => n + d.count, 0);
      const sum = distribution.reduce((n, d) => n + d.count * d.stars, 0);
      return { count, average: count ? Math.round((sum / count) * 10) / 10 : null, distribution };
    });
  }

  async publicList(brandId: string, productId: string, page: number) {
    const summary = await this.summary(brandId, productId);
    if (summary.count === 0) return { ...summary, page, pageSize: PAGE_SIZE, items: [] };
    const items = await this.scoped(brandId, (tx) =>
      tx.productReview.findMany({
        where: { brandId, productId, status: 'APPROVED' },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          language: true,
          displayName: true,
          createdAt: true,
        },
      }),
    );
    return { ...summary, page, pageSize: PAGE_SIZE, items };
  }

  // ------------------------------------------------------------------ customer

  /** Whether this customer may review the product now, and what they already wrote. */
  async mine(brandId: string, customerId: string, productId: string) {
    return this.scoped(brandId, async (tx) => {
      if (!(await featureOn(tx, brandId, 'reviews'))) {
        return { canReview: false as const, reason: 'DISABLED' as const, existing: null };
      }
      const existing = await tx.productReview.findUnique({
        where: { productId_customerId: { productId, customerId } },
        select: { id: true, rating: true, title: true, body: true, status: true },
      });
      if (existing) return { canReview: false as const, reason: 'REVIEWED' as const, existing };
      const order = await this.proof(tx, brandId, customerId, productId);
      return order
        ? { canReview: true as const, existing: null }
        : { canReview: false as const, reason: 'NOT_PURCHASED' as const, existing: null };
    });
  }

  async create(brandId: string, customerId: string, input: ReviewBody) {
    return this.scoped(brandId, async (tx) => {
      if (!(await featureOn(tx, brandId, 'reviews'))) {
        throw new ApiException(403, 'FEATURE_OFF', 'Reviews are not available right now.');
      }
      const product = await tx.product.findFirst({
        where: { id: input.productId, brandId, status: 'PUBLISHED', deletedAt: null },
        select: { id: true },
      });
      if (!product) throw notFound('Product');
      const order = await this.proof(tx, brandId, customerId, input.productId);
      if (!order) {
        throw new ApiException(
          403,
          'REVIEW_NOT_ALLOWED',
          'Only customers who received this product can review it.',
        );
      }
      const customer = await tx.customer.findUniqueOrThrow({
        where: { id: customerId },
        select: { fullName: true },
      });
      try {
        const created = await tx.productReview.create({
          data: {
            brandId,
            productId: input.productId,
            customerId,
            orderId: order.id,
            rating: input.rating,
            title: input.title,
            body: input.body,
            language: input.language,
            displayName: displayNameOf(customer.fullName),
          },
          select: { id: true, status: true },
        });
        return created;
      } catch (e) {
        if ((e as { code?: string }).code === 'P2002') {
          throw new ApiException(
            409,
            'ALREADY_REVIEWED',
            'You have already reviewed this product.',
          );
        }
        throw e;
      }
    });
  }

  async removeMine(brandId: string, customerId: string, id: string): Promise<void> {
    await this.scoped(brandId, async (tx) => {
      const gone = await tx.productReview.deleteMany({ where: { id, brandId, customerId } });
      if (gone.count === 0) throw notFound('Review');
    });
  }

  // ------------------------------------------------------------------ admin

  list(actor: AdminActor, brandId: string, query: z.infer<typeof adminReviewQuery>) {
    return this.access.run(actor, brandId, 'reviews.view', async (tx) => {
      const where = { brandId, ...(query.status && { status: query.status }) };
      const [items, total, pending] = await Promise.all([
        tx.productReview.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          skip: (query.page - 1) * ADMIN_PAGE_SIZE,
          take: ADMIN_PAGE_SIZE,
          include: {
            product: { select: { translations: { select: { language: true, name: true } } } },
          },
        }),
        tx.productReview.count({ where }),
        tx.productReview.count({ where: { brandId, status: 'PENDING' } }),
      ]);
      return {
        total,
        pending,
        page: query.page,
        pageSize: ADMIN_PAGE_SIZE,
        items: items.map((r) => ({
          id: r.id,
          productId: r.productId,
          productName:
            r.product.translations.find((t) => t.language === 'en')?.name ??
            r.product.translations[0]?.name ??
            '',
          orderId: r.orderId,
          rating: r.rating,
          title: r.title,
          body: r.body,
          language: r.language,
          displayName: r.displayName,
          status: r.status,
          createdAt: r.createdAt.toISOString(),
          moderatedAt: r.moderatedAt?.toISOString() ?? null,
        })),
      };
    });
  }

  moderate(actor: AdminActor, brandId: string, id: string, input: ModerateBody) {
    return this.access.run(actor, brandId, 'reviews.moderate', async (tx) => {
      const before = await tx.productReview.findFirst({ where: { id, brandId } });
      if (!before) throw notFound('Review');
      const after = await tx.productReview.update({
        where: { id },
        data: {
          status: input.status,
          moderatedAt: input.status === 'PENDING' ? null : new Date(),
          moderatedBy: input.status === 'PENDING' ? null : actor.staffId,
        },
        select: { id: true, status: true },
      });
      await this.access.record(
        tx,
        actor,
        brandId,
        'review.moderate',
        'product_review',
        id,
        {
          status: before.status,
        },
        { status: after.status },
      );
      return after;
    });
  }
}
