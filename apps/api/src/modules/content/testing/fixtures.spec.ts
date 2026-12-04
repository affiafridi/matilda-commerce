import { campaignDraftSchema, pageSectionsSchema, redirectSchema } from '@matilda/validation';
import {
  CAKE_LANDING_SECTIONS,
  FIXTURE_CAMPAIGN,
  FIXTURE_REDIRECT,
  FLOWER_HOMEPAGE_SECTIONS,
} from './fixtures';

describe('content fixtures', () => {
  it('only hold sections, redirects and campaigns the shared contracts accept', () => {
    expect(pageSectionsSchema.safeParse(FLOWER_HOMEPAGE_SECTIONS).success).toBe(true);
    expect(pageSectionsSchema.safeParse(CAKE_LANDING_SECTIONS).success).toBe(true);
    expect(redirectSchema.safeParse(FIXTURE_REDIRECT).success).toBe(true);
    expect(campaignDraftSchema.safeParse(FIXTURE_CAMPAIGN).success).toBe(true);
  });
});
