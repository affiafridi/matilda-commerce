import { Injectable } from '@nestjs/common';
import { z } from '@matilda/validation';
import type { Prisma } from '../../generated/prisma/client';
import { type AdminActor } from '../admin/admin-common';
import { can } from '../iam/authorization/scope';
import { addDays, localNow, zonedInstant } from '../availability/local-time';
import { orderVisibility } from './order-scope';
import { OrdersAccess } from './orders.service';

export const overviewQuery = z.object({
  branchId: z.uuid().optional(),
  /** The day to report (YYYY-MM-DD); today in the market's time zone when left out. */
  date: z.iso.date().optional(),
});
export type OverviewQuery = z.infer<typeof overviewQuery>;

const BEST_SELLERS = 5;
/** Orders that count as sales: placed and neither unpaid nor cancelled. */
const SOLD = { notIn: ['DRAFT', 'PENDING_PAYMENT', 'CANCELLED'] as const };

interface Money {
  currency: string;
  totalMinor: number;
  orders: number;
}

function addMoney(list: Money[], currency: string, totalMinor: number): void {
  const found = list.find((m) => m.currency === currency);
  if (found) {
    found.totalMinor += totalMinor;
    found.orders += 1;
  } else list.push({ currency, totalMinor, orders: 1 });
}

const time = (d: Date | null): string | null => (d ? d.toISOString().slice(11, 16) : null);

/**
 * The staff Home page (docs/ADMIN-REBUILD-PLAN.md section 4): the day's figures and work queue.
 * Read only, and every figure is limited to the markets and branches in which the person holds
 * `orders.view` (decision DA-03).
 */
@Injectable()
export class OverviewService {
  constructor(private readonly access: OrdersAccess) {}

  get(actor: AdminActor, brandId: string, query: OverviewQuery, now = new Date()) {
    return this.access.runReaching(actor, brandId, ['orders.view'], async (tx) => {
      const market = await tx.market.findFirst({
        where: { brandId },
        orderBy: { createdAt: 'asc' },
        select: { timezone: true },
      });
      const timezone = market?.timezone ?? 'UTC';
      const date = query.date ?? localNow(now, timezone).date;
      const day = new Date(`${date}T00:00:00Z`);
      const placedOn = (from: string) => ({
        gte: zonedInstant(from, 0, timezone),
        lt: zonedInstant(addDays(date, 1), 0, timezone),
      });

      const visible: Prisma.CustomerOrderWhereInput = {
        AND: [
          orderVisibility(actor, brandId, 'orders.view'),
          query.branchId ? { branchId: query.branchId } : {},
        ],
        brandId,
      };
      const where = (extra: Prisma.CustomerOrderWhereInput): Prisma.CustomerOrderWhereInput => ({
        ...visible,
        AND: [...(visible.AND as Prisma.CustomerOrderWhereInput[]), extra],
      });

      const [placed, due, awaitingPayment, deliveriesWithoutDriver, lines, lastWeek] =
        await Promise.all([
          tx.customerOrder.findMany({
            where: where({ status: { notIn: [...SOLD.notIn] }, placedAt: placedOn(date) }),
            select: { branchId: true, currencyCode: true, totalMinor: true, deliveryDate: true },
          }),
          tx.customerOrder.findMany({
            where: where({ status: { notIn: [...SOLD.notIn] }, deliveryDate: day }),
            select: {
              status: true,
              fulfillmentStatus: true,
              productionStartedAt: true,
              slotStart: true,
              slotEnd: true,
            },
          }),
          tx.customerOrder.count({ where: where({ status: 'PENDING_PAYMENT' }) }),
          tx.customerOrder.count({
            where: where({
              status: { in: ['CONFIRMED', 'IN_PROGRESS'] },
              deliveryDate: day,
              fulfillmentStatus: { notIn: ['PICKUP_READY', 'PICKED_UP', 'DELIVERED'] },
              deliveryAssignments: {
                none: { status: { in: ['ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED'] } },
              },
            }),
          }),
          tx.orderLine.findMany({
            where: {
              brandId,
              productId: { not: null },
              order: where({
                status: { notIn: [...SOLD.notIn] },
                placedAt: placedOn(addDays(date, -6)),
              }),
            },
            select: {
              productId: true,
              name: true,
              quantity: true,
              revision: true,
              order: { select: { currentRevision: true } },
            },
          }),
          tx.customerOrder.findMany({
            where: where({
              status: { notIn: [...SOLD.notIn] },
              placedAt: {
                gte: zonedInstant(addDays(date, -7), 0, timezone),
                lt: zonedInstant(addDays(date, -6), 0, timezone),
              },
            }),
            select: { currencyCode: true, totalMinor: true },
          }),
        ]);

      const sales: Money[] = [];
      const branches = new Map<string | null, { orders: number; sales: Money[] }>();
      let sameDay = 0;
      for (const o of placed) {
        addMoney(sales, o.currencyCode, o.totalMinor);
        if (o.deliveryDate?.getTime() === day.getTime()) sameDay += 1;
        const branch = branches.get(o.branchId) ?? { orders: 0, sales: [] };
        branch.orders += 1;
        addMoney(branch.sales, o.currencyCode, o.totalMinor);
        branches.set(o.branchId, branch);
      }

      const slots = new Map<
        string,
        {
          start: string | null;
          end: string | null;
          total: number;
          delivered: number;
          out: number;
          preparing: number;
          waiting: number;
        }
      >();
      let notStarted = 0;
      for (const o of due) {
        if (o.status === 'CONFIRMED' && !o.productionStartedAt) notStarted += 1;
        const start = time(o.slotStart);
        const end = time(o.slotEnd);
        const key = `${start ?? ''}-${end ?? ''}`;
        const slot = slots.get(key) ?? {
          start,
          end,
          total: 0,
          delivered: 0,
          out: 0,
          preparing: 0,
          waiting: 0,
        };
        slot.total += 1;
        if (o.fulfillmentStatus === 'DELIVERED' || o.fulfillmentStatus === 'PICKED_UP') {
          slot.delivered += 1;
        } else if (o.fulfillmentStatus === 'OUT_FOR_DELIVERY') slot.out += 1;
        else if (o.productionStartedAt) slot.preparing += 1;
        else slot.waiting += 1;
        slots.set(key, slot);
      }

      const sold = new Map<string, { productId: string; name: unknown; quantity: number }>();
      for (const l of lines) {
        if (!l.productId || l.revision !== l.order.currentRevision) continue;
        const item = sold.get(l.productId) ?? { productId: l.productId, name: l.name, quantity: 0 };
        item.quantity += l.quantity;
        sold.set(l.productId, item);
      }

      const previousSales: Money[] = [];
      for (const o of lastWeek) addMoney(previousSales, o.currencyCode, o.totalMinor);

      const week = await tx.customerOrder.groupBy({
        by: ['originChannel'],
        where: where({
          status: { notIn: [...SOLD.notIn] },
          placedAt: placedOn(addDays(date, -6)),
          source: 'WEBSITE',
        }),
        _count: { _all: true },
      });

      const best = [...sold.values()]
        .sort((a, b) => b.quantity - a.quantity)
        .slice(0, BEST_SELLERS);
      const photos = best.length
        ? await tx.productMedia.findMany({
            where: { productId: { in: best.map((b) => b.productId) } },
            orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
            select: { productId: true, mediaAssetId: true },
          })
        : [];

      // Catalog is brand-wide, so it needs a catalog grant over the brand, not an order grant.
      const productsWithoutPrice = can(actor.grants, 'products.view', { brandId })
        ? await tx.product.count({
            where: {
              brandId,
              status: 'PUBLISHED',
              deletedAt: null,
              MarketPriceProductRel2: { none: {} },
              variations: { none: { MarketPriceVariationRel3: { some: {} } } },
            },
          })
        : null;

      return {
        date,
        today: { orders: placed.length, sameDay, sales },
        /** The same weekday last week, for comparison. */
        previous: { orders: lastWeek.length, sales: previousSales },
        attention: {
          notStarted,
          awaitingPayment,
          deliveriesWithoutDriver,
          productsWithoutPrice,
        },
        slots: [...slots.values()].sort((a, b) => (a.start ?? '').localeCompare(b.start ?? '')),
        branches: [...branches].map(([branchId, v]) => ({ branchId, ...v })),
        /** Website orders of the last 7 days by how the shopper arrived. */
        origins: week
          .map((g) => ({ channel: g.originChannel, orders: g._count._all }))
          .sort((a, b) => b.orders - a.orders),
        bestSellers: best.map((item) => ({
          ...item,
          imageId: photos.find((m) => m.productId === item.productId)?.mediaAssetId ?? null,
        })),
      };
    });
  }
}
