import { allocateProportionally } from './quote.service';

describe('allocateProportionally', () => {
  it('shares an amount in proportion and always adds up exactly', () => {
    expect(allocateProportionally(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateProportionally(5000, [20000])).toEqual([5000]);
    expect(allocateProportionally(1, [5, 5])).toEqual([1, 0]);
    for (const amount of [0, 1, 7, 99, 1000]) {
      const shares = allocateProportionally(amount, [3, 0, 11, 7]);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(amount);
      expect(shares[1]).toBe(0);
    }
  });

  it('gives nothing to lines with no weight, and nothing when there is nothing to share', () => {
    expect(allocateProportionally(10, [0, 0])).toEqual([0, 0]);
    expect(allocateProportionally(0, [4, 6])).toEqual([0, 0]);
  });
});
