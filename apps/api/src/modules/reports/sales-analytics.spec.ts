import type { SalesDayRow } from './daily-summary';
import { addValue, finishValue, perOrder, topPerCurrency } from './sales-analytics.service';

const row = (over: Partial<SalesDayRow>): SalesDayRow => ({
  day: '2026-12-10',
  marketId: 'm',
  branchId: null,
  currencyCode: 'AED',
  source: 'WEBSITE',
  ordersCount: 0,
  itemsCount: 0,
  subtotalMinor: 0,
  discountMinor: 0,
  deliveryFeeMinor: 0,
  taxMinor: 0,
  totalMinor: 0,
  cancelledCount: 0,
  cancelledTotalMinor: 0,
  newCustomerOrders: 0,
  ...over,
});

describe('sales analytics figures (step 9.8)', () => {
  it('works out average order value and items per order, without tax in net sales', () => {
    const f = { orders: 0, items: 0, totalMinor: 0, netSalesMinor: 0 };
    addValue(f, row({ ordersCount: 2, itemsCount: 3, totalMinor: 21000, taxMinor: 1000 }));
    addValue(f, row({ ordersCount: 1, itemsCount: 2, totalMinor: 10500, taxMinor: 500 }));
    expect(finishValue(f)).toEqual({
      orders: 3,
      items: 5,
      totalMinor: 31500,
      netSalesMinor: 30000,
      averageOrderMinor: 10500,
      itemsPerOrder: 1.67,
    });
    expect(perOrder(4, 0)).toBe(0);
  });

  it('keeps the largest few of each currency', () => {
    const items = [
      { c: 'SAR', n: 5 },
      { c: 'AED', n: 1 },
      { c: 'AED', n: 9 },
      { c: 'AED', n: 4 },
      { c: 'SAR', n: 7 },
    ];
    expect(
      topPerCurrency(
        items,
        (i) => i.c,
        (i) => i.n,
        2,
      ),
    ).toEqual([
      { c: 'AED', n: 9 },
      { c: 'AED', n: 4 },
      { c: 'SAR', n: 7 },
      { c: 'SAR', n: 5 },
    ]);
  });
});
