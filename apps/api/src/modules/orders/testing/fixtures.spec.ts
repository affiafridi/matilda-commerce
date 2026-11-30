import {
  cancelOrderSchema,
  cartLineInputSchema,
  productionStatusSchema,
  refundRequestSchema,
} from '@matilda/validation';
import {
  CAKE_PRODUCTION_PLAN,
  FIXTURE_CARTS,
  FIXTURE_REASON,
  FIXTURE_REFUND_REQUEST,
} from './fixtures';

describe('commerce fixtures', () => {
  it('only hold lines the shared cart contract accepts, and never a price', () => {
    for (const cart of FIXTURE_CARTS) {
      expect(cart.lines.length).toBeGreaterThan(0);
      for (const line of cart.lines) {
        expect(cartLineInputSchema.safeParse(line).success).toBe(true);
        expect(line).not.toHaveProperty('price');
      }
    }
  });
});

describe('order management fixtures', () => {
  it('only hold requests the shared contracts accept', () => {
    expect(cancelOrderSchema.safeParse({ reason: FIXTURE_REASON }).success).toBe(true);
    expect(refundRequestSchema.safeParse(FIXTURE_REFUND_REQUEST).success).toBe(true);
    for (const task of CAKE_PRODUCTION_PLAN.tasks) {
      expect(productionStatusSchema.safeParse(task.status).success).toBe(true);
    }
    expect(CAKE_PRODUCTION_PLAN.orderCart).toBe(FIXTURE_CARTS[1]?.code);
  });
});
