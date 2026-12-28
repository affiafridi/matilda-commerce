import { combineRows, headlineRows } from './all-brands';

describe('all-brands view (D9-04)', () => {
  it('adds figures only within one currency', () => {
    const rows = combineRows([
      { currencyCode: 'AED', orders: 3, totalMinor: 4200 },
      { currencyCode: 'AED', orders: 1, totalMinor: 800 },
      { currencyCode: 'SAR', orders: 2, totalMinor: 500 },
    ]);
    expect(rows).toEqual([
      { currencyCode: 'AED', orders: 4, totalMinor: 5000 },
      { currencyCode: 'SAR', orders: 2, totalMinor: 500 },
    ]);
  });

  it('keeps kinds apart and never adds averages, percentages or rates', () => {
    const rows = combineRows([
      { currencyCode: 'AED', kind: 'UNPAID', orders: 1, averageOrderMinor: 900, onTimePercent: 80 },
      { currencyCode: 'AED', kind: 'UNPAID', orders: 2, averageOrderMinor: 100, onTimePercent: 50 },
      { currencyCode: 'AED', kind: 'PART_PAID', orders: 5, itemsPerOrder: 2, taxRateBps: 500 },
    ]);
    expect(rows).toEqual([
      { currencyCode: 'AED', kind: 'UNPAID', orders: 3 },
      { currencyCode: 'AED', kind: 'PART_PAID', orders: 5 },
    ]);
  });

  it('takes the headline part, without ids, names or nested values', () => {
    expect(
      headlineRows('cash-days', {
        branches: [
          {
            branchId: 'b1',
            branchName: 'Al Quoz',
            currencyCode: 'AED',
            expectedMinor: 100,
            days: [],
          },
        ],
      }),
    ).toEqual([{ currencyCode: 'AED', expectedMinor: 100 }]);
    expect(headlineRows('orders', { totals: { orders: 4, cancelled: 1 } })).toEqual([
      { orders: 4, cancelled: 1 },
    ]);
    expect(headlineRows('products', { products: [{ name: 'Rose box', quantity: 2 }] })).toEqual([]);
  });
});
