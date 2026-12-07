import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DELIVERY_ASSIGNMENT_STATUSES,
  FULFILLMENT_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
  PRODUCTION_STATUSES,
  REFUND_STATUSES,
} from '@matilda/validation';
import { STATUS_TONE, toneOf } from './status-tone.ts';

test('every order, payment, fulfilment, production, delivery and refund status has a tone', () => {
  const all = [
    ...ORDER_STATUSES,
    ...PAYMENT_STATUSES,
    ...FULFILLMENT_STATUSES,
    ...PRODUCTION_STATUSES,
    ...DELIVERY_ASSIGNMENT_STATUSES,
    ...REFUND_STATUSES,
  ];
  const missing = all.filter((s) => !(s in STATUS_TONE));
  assert.deepEqual(missing, []);
});

test('failures stand out and unknown words stay neutral', () => {
  assert.equal(toneOf('FAILED'), 'danger');
  assert.equal(toneOf('PAID'), 'ok');
  assert.equal(toneOf('SOMETHING_NEW'), 'off');
});
