import assert from 'node:assert/strict';
import { test } from 'node:test';
import { redactPersonalData, scrubErrorReport } from './error-report.ts';

test('removes emails, phone numbers and tokens from text', () => {
  assert.equal(
    redactPersonalData(
      'Order for layla@example.com, call +971 50 123 4567, auth Bearer abc.def-123',
    ),
    'Order for [email], call [number], auth Bearer [token]',
  );
  assert.equal(redactPersonalData('Order 42 failed at step 3'), 'Order 42 failed at step 3');
  assert.equal(redactPersonalData('050 123 4567 or (04) 123-4567'), '[number] or [number]');
  assert.equal(
    redactPersonalData('Day 2026-12-28 from 127.0.0.1:4998, order 1234567'),
    'Day 2026-12-28 from 127.0.0.1:4998, order 1234567',
  );
});

test('drops the person and the request details from a report', () => {
  const report = scrubErrorReport({
    message: 'Mail to a@b.co failed',
    exception: { values: [{ value: 'No customer +971501234567' }] },
    request: { url: 'https://shop.test/en/checkout?email=a@b.co', cookies: 'sid=1', headers: {} },
    user: { email: 'a@b.co', ip_address: '1.2.3.4' },
    extra: { body: 'secret' },
    breadcrumbs: [{ message: 'GET /x?phone=0501234567', data: { url: '/x?phone=1' } }],
  });
  assert.deepEqual(report, {
    message: 'Mail to [email] failed',
    exception: { values: [{ value: 'No customer [number]' }] },
    request: { url: 'https://shop.test/en/checkout' },
    breadcrumbs: [{ message: 'GET /x?phone=[number]', data: undefined }],
  });
});
