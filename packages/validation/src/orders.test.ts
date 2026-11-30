import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DELIVERY_ASSIGNMENT_STATUSES,
  NOTIFICATION_JOB_STATUSES,
  PRODUCTION_STATUSES,
  REFUND_STATUSES,
  cancelOrderSchema,
  deliveryAssignmentMachine,
  manualOrderSourceSchema,
  notificationJobMachine,
  orderNoteSchema,
  productionMachine,
  refundMachine,
  refundRequestSchema,
} from './orders.ts';

test('every order-management machine covers all its states and only moves to known states', () => {
  const cases = [
    [productionMachine, PRODUCTION_STATUSES],
    [deliveryAssignmentMachine, DELIVERY_ASSIGNMENT_STATUSES],
    [refundMachine, REFUND_STATUSES],
    [notificationJobMachine, NOTIFICATION_JOB_STATUSES],
  ] as const;
  for (const [m, states] of cases) {
    const known = new Set<string>(states);
    assert.deepEqual(new Set(Object.keys(m.next)), known);
    for (const targets of Object.values(m.next) as string[][]) {
      for (const t of targets) assert.ok(known.has(t), t);
    }
  }
});

test('production goes through preparation, can be reworked and can be cancelled until done', () => {
  assert.equal(productionMachine.can('QUEUED', 'READY'), false);
  assert.equal(productionMachine.can('IN_PREPARATION', 'QUALITY_CHECK'), true);
  assert.equal(productionMachine.can('QUALITY_CHECK', 'REWORK'), true);
  assert.equal(productionMachine.can('REWORK', 'IN_PREPARATION'), true);
  assert.equal(productionMachine.can('READY', 'CANCELLED'), true);
  assert.equal(productionMachine.isFinal('CANCELLED'), true);
  assert.equal(productionMachine.can('CANCELLED', 'QUEUED'), false);
});

test('a refund is approved before it is processed, and a finished refund never changes', () => {
  assert.equal(refundMachine.can('REQUESTED', 'PROCESSING'), false);
  assert.equal(refundMachine.can('REQUESTED', 'APPROVED'), true);
  assert.equal(refundMachine.can('APPROVED', 'PROCESSING'), true);
  assert.equal(refundMachine.can('FAILED', 'PROCESSING'), true);
  assert.equal(refundMachine.isFinal('COMPLETED'), true);
  assert.equal(refundMachine.isFinal('REJECTED'), true);
});

test('a delivery cannot be delivered without going out, and a notification retries then dies', () => {
  assert.equal(deliveryAssignmentMachine.can('ASSIGNED', 'DELIVERED'), false);
  assert.equal(deliveryAssignmentMachine.can('OUT_FOR_DELIVERY', 'DELIVERED'), true);
  assert.equal(notificationJobMachine.can('FAILED', 'SENDING'), true);
  assert.equal(notificationJobMachine.can('FAILED', 'DEAD'), true);
  assert.equal(notificationJobMachine.isFinal('SENT'), true);
});

test('staff reasons, notes and refund requests are validated', () => {
  assert.equal(cancelOrderSchema.safeParse({ reason: 'x' }).success, false);
  assert.equal(cancelOrderSchema.safeParse({ reason: 'Customer asked to cancel' }).success, true);
  assert.equal(orderNoteSchema.parse({ body: ' Call before delivery ' }).internal, true);
  assert.equal(orderNoteSchema.safeParse({ body: '' }).success, false);
  const key = 'refund-key-0123456789';
  assert.equal(
    refundRequestSchema.safeParse({ amountMinor: 1.5, reason: 'Damaged', idempotencyKey: key })
      .success,
    false,
  );
  assert.equal(
    refundRequestSchema.safeParse({ amountMinor: 0, reason: 'Damaged', idempotencyKey: key })
      .success,
    false,
  );
  assert.equal(
    refundRequestSchema.safeParse({ amountMinor: 500, reason: 'Damaged', idempotencyKey: key })
      .success,
    true,
  );
});

test('manual orders cannot claim to come from the website', () => {
  assert.equal(manualOrderSourceSchema.safeParse('PHONE').success, true);
  assert.equal(manualOrderSourceSchema.safeParse('WEBSITE').success, false);
});
