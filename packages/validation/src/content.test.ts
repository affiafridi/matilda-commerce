import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONTENT_STATUSES,
  contentLinkSchema,
  contentMachine,
  pageSectionSchema,
  redirectSchema,
  scheduleSchema,
} from './content.ts';
import {
  CAMPAIGN_STATUSES,
  NO_CONSENT,
  allowedProviders,
  campaignMachine,
  consentChoiceSchema,
  trackingIdSchema,
} from './marketing.ts';

const id = '00000000-0000-4000-8000-000000000001';

test('content and campaign machines cover all their states and only move to known states', () => {
  for (const [m, states] of [
    [contentMachine, CONTENT_STATUSES],
    [campaignMachine, CAMPAIGN_STATUSES],
  ] as const) {
    const known = new Set<string>(states);
    assert.deepEqual(new Set(Object.keys(m.next)), known);
    for (const targets of Object.values(m.next) as string[][]) {
      for (const t of targets) assert.ok(known.has(t), t);
    }
  }
});

test('archived content returns only as a draft, and a sent campaign never changes', () => {
  assert.equal(contentMachine.can('ARCHIVED', 'PUBLISHED'), false);
  assert.equal(contentMachine.can('ARCHIVED', 'DRAFT'), true);
  assert.equal(campaignMachine.isFinal('SENT'), true);
  assert.equal(campaignMachine.can('CANCELLED', 'SENDING'), false);
});

test('links can never carry script or leave the site by a trick', () => {
  for (const path of [
    'javascript:alert(1)',
    '//evil.example',
    '/\\evil.example',
    'about',
    '/a b',
  ]) {
    assert.equal(contentLinkSchema.safeParse({ kind: 'PATH', path }).success, false, path);
  }
  for (const url of ['http://example.test', 'javascript:alert(1)', 'data:text/html,x']) {
    assert.equal(contentLinkSchema.safeParse({ kind: 'EXTERNAL', url }).success, false, url);
  }
  assert.equal(contentLinkSchema.safeParse({ kind: 'PATH', path: '/ورد' }).success, true);
  assert.equal(
    contentLinkSchema.safeParse({ kind: 'EXTERNAL', url: 'https://example.test/x' }).success,
    true,
  );
});

test('a section is one of the fixed blocks and takes no extra fields such as raw HTML', () => {
  const faq = {
    type: 'FAQ',
    items: [{ question: { en: 'When?' }, answer: { en: 'Today' } }],
  };
  assert.equal(pageSectionSchema.safeParse(faq).success, true);
  assert.equal(pageSectionSchema.safeParse({ ...faq, html: '<script>' }).success, false);
  assert.equal(pageSectionSchema.safeParse({ type: 'HTML', html: 'x' }).success, false);
  assert.equal(pageSectionSchema.safeParse({ type: 'BANNER_ROW', bannerIds: [] }).success, false);
  assert.equal(pageSectionSchema.safeParse({ type: 'BANNER_ROW', bannerIds: [id] }).success, true);
});

test('a schedule ends after it starts', () => {
  const startsAt = '2027-01-02T00:00:00+04:00';
  assert.equal(
    scheduleSchema.safeParse({ startsAt, endsAt: '2027-01-01T00:00:00+04:00' }).success,
    false,
  );
  assert.equal(scheduleSchema.safeParse({ startsAt }).success, true);
});

test('a redirect starts at a plain path and never points to itself', () => {
  assert.equal(redirectSchema.parse({ fromPath: '/old', to: '/new' }).status, 301);
  assert.equal(redirectSchema.safeParse({ fromPath: '/a', to: '/a' }).success, false);
  assert.equal(redirectSchema.safeParse({ fromPath: '/a?x=1', to: '/b' }).success, false);
  assert.equal(redirectSchema.safeParse({ fromPath: '/a', to: '//evil.example' }).success, false);
});

test('no tag is allowed without the matching consent', () => {
  assert.deepEqual(allowedProviders(NO_CONSENT), []);
  assert.deepEqual(allowedProviders({ analytics: true, marketing: false }), ['GA4', 'GTM']);
  assert.deepEqual(allowedProviders({ analytics: false, marketing: true }), ['META_PIXEL']);
  assert.equal(consentChoiceSchema.safeParse({ analytics: true }).success, false);
});

test('tracking identifiers have their expected form', () => {
  assert.equal(trackingIdSchema.GA4.safeParse('G-AB12CD34').success, true);
  assert.equal(trackingIdSchema.GTM.safeParse('GTM-<script>').success, false);
  assert.equal(trackingIdSchema.META_PIXEL.safeParse('abc').success, false);
});
