/**
 * Modelled Phase 7 content, used ONLY by tests: a flower homepage and a cake landing page, so the
 * content engine is exercised by more than one brand's needs. Never seeded as business data.
 */
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const FLOWER_HOMEPAGE_SECTIONS = [
  {
    type: 'HERO',
    heading: { en: 'Test hero', ar: 'اختبار' },
    mediaId: id(1),
    link: { kind: 'COLLECTION', targetId: id(2) },
  },
  {
    type: 'PRODUCT_RAIL',
    heading: { en: 'Test rail' },
    source: { kind: 'COLLECTION', collectionId: id(2) },
  },
  { type: 'CATEGORY_TILES', categoryIds: [id(3), id(4)] },
] as const;

export const CAKE_LANDING_SECTIONS = [
  { type: 'BANNER_ROW', bannerIds: [id(5)] },
  {
    type: 'TEXT',
    body: { en: { type: 'doc', content: [{ type: 'paragraph' }] } },
  },
  {
    type: 'FAQ',
    items: [{ question: { en: 'How early should I order?' }, answer: { en: 'Test answer' } }],
  },
] as const;

export const FIXTURE_REDIRECT = {
  fromPath: '/product/test-old-cake/',
  to: '/products/test-cake',
} as const;

export const FIXTURE_CAMPAIGN = {
  name: 'Test campaign',
  kind: 'BROADCAST',
  language: 'en',
  subject: 'Test subject',
  body: 'Test body',
} as const;
