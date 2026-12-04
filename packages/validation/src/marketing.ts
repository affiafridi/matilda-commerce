import { z } from 'zod';
import { languageCodeSchema } from './catalog.ts';
import { machine } from './commerce.ts';

/**
 * Shared contracts of marketing, consent and tracking (Phase 7, docs/PHASE-7-PLAN.md, decisions
 * D7-08 to D7-12). Nothing here sends a message or loads a tag; it fixes what may be asked for.
 */

// ---------------------------------------------------------------- campaigns (D7-10, D7-12)

export const CAMPAIGN_KINDS = ['BROADCAST', 'ABANDONED_CART'] as const;
export const campaignKindSchema = z.enum(CAMPAIGN_KINDS);
export type CampaignKind = z.infer<typeof campaignKindSchema>;

/** Email only in this phase. */
export const CAMPAIGN_CHANNELS = ['EMAIL'] as const;
export const campaignChannelSchema = z.enum(CAMPAIGN_CHANNELS);

export const CAMPAIGN_STATUSES = [
  'DRAFT',
  'SCHEDULED',
  'SENDING',
  'SENT',
  'CANCELLED',
  'FAILED',
] as const;
export const campaignStatusSchema = z.enum(CAMPAIGN_STATUSES);
export type CampaignStatus = z.infer<typeof campaignStatusSchema>;
export const campaignMachine = machine<CampaignStatus>({
  DRAFT: ['SCHEDULED', 'SENDING', 'CANCELLED'],
  SCHEDULED: ['DRAFT', 'SENDING', 'CANCELLED'],
  SENDING: ['SENT', 'FAILED', 'CANCELLED'],
  FAILED: ['SENDING', 'CANCELLED'],
  SENT: [],
  CANCELLED: [],
});

/** One message per recipient and campaign; `SKIPPED` records why nobody was written to. */
export const CAMPAIGN_SEND_STATUSES = ['PENDING', 'SENT', 'SKIPPED', 'FAILED'] as const;
export const campaignSendStatusSchema = z.enum(CAMPAIGN_SEND_STATUSES);

export type CampaignSendStatus = z.infer<typeof campaignSendStatusSchema>;
export const campaignSendMachine = machine<CampaignSendStatus>({
  PENDING: ['SENT', 'SKIPPED', 'FAILED'],
  FAILED: ['PENDING', 'SKIPPED'],
  SENT: [],
  SKIPPED: [],
});

/** Why an address no longer receives marketing from a brand. */
export const SUPPRESSION_REASONS = ['UNSUBSCRIBE', 'BOUNCE', 'COMPLAINT'] as const;
export type SuppressionReason = (typeof SUPPRESSION_REASONS)[number];

/** Hours after a cart is abandoned before the single reminder goes out (D7-12). */
export const ABANDONED_CART_DELAY_HOURS = { min: 1, max: 168, default: 24 } as const;

/** One line of text. A line break in a subject could smuggle extra headers into a message. */
const oneLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]*$/u, 'Use a single line of text');

export const campaignDraftSchema = z.object({
  name: oneLine(120),
  kind: campaignKindSchema,
  marketId: z.uuid().optional(),
  language: languageCodeSchema,
  subject: oneLine(160),
  body: z.string().trim().min(1).max(20_000),
});
export type CampaignDraft = z.infer<typeof campaignDraftSchema>;

// ---------------------------------------------------------------- consent (D7-08)

/** What a visitor may allow. Strictly necessary storage needs no choice and is not listed. */
export const CONSENT_CATEGORIES = ['ANALYTICS', 'MARKETING'] as const;
export const consentCategorySchema = z.enum(CONSENT_CATEGORIES);
export type ConsentCategory = z.infer<typeof consentCategorySchema>;

/** A choice is always complete: nothing is assumed when a category is not mentioned. */
export const consentChoiceSchema = z.strictObject({
  analytics: z.boolean(),
  marketing: z.boolean(),
});
export type ConsentChoice = z.infer<typeof consentChoiceSchema>;

export const NO_CONSENT: ConsentChoice = { analytics: false, marketing: false };

// ---------------------------------------------------------------- tracking (D7-08, D7-09)

export const TRACKING_PROVIDERS = ['GA4', 'GTM', 'META_PIXEL'] as const;
export const trackingProviderSchema = z.enum(TRACKING_PROVIDERS);
export type TrackingProvider = z.infer<typeof trackingProviderSchema>;

/** Which consent each browser tag needs before the storefront is told about it. */
export const PROVIDER_CONSENT: Record<TrackingProvider, ConsentCategory> = {
  GA4: 'ANALYTICS',
  GTM: 'ANALYTICS',
  META_PIXEL: 'MARKETING',
};

export const trackingIdSchema = {
  GA4: z.string().regex(/^G-[A-Z0-9]{4,20}$/, 'A GA4 measurement ID looks like G-XXXXXXX'),
  GTM: z.string().regex(/^GTM-[A-Z0-9]{4,12}$/, 'A Tag Manager ID looks like GTM-XXXXXXX'),
  META_PIXEL: z.string().regex(/^[0-9]{10,20}$/, 'A Meta Pixel ID is a number'),
} satisfies Record<TrackingProvider, z.ZodType<string>>;

// ---------------------------------------------------------------- server events (D7-09)

export const SERVER_EVENT_TARGETS = ['META_CAPI', 'GA4'] as const;
export type ServerEventTarget = (typeof SERVER_EVENT_TARGETS)[number];

/** Which consent a purchase event needs before it is sent from the server. */
export const SERVER_TARGET_CONSENT: Record<ServerEventTarget, ConsentCategory> = {
  META_CAPI: 'MARKETING',
  GA4: 'ANALYTICS',
};

export const SERVER_EVENT_STATUSES = [
  'PENDING',
  'SENDING',
  'SENT',
  'FAILED',
  'DEAD',
  'SKIPPED',
] as const;
export type ServerEventStatus = (typeof SERVER_EVENT_STATUSES)[number];
export const serverEventMachine = machine<ServerEventStatus>({
  PENDING: ['SENDING', 'SKIPPED'],
  SENDING: ['SENT', 'FAILED'],
  FAILED: ['SENDING', 'DEAD', 'SKIPPED'],
  SENT: [],
  DEAD: [],
  SKIPPED: [],
});

/** The tags a visitor's choice allows. Used by the public API so nothing else is ever sent. */
export function allowedProviders(choice: ConsentChoice): TrackingProvider[] {
  return TRACKING_PROVIDERS.filter((p) =>
    PROVIDER_CONSENT[p] === 'ANALYTICS' ? choice.analytics : choice.marketing,
  );
}

// ---------------------------------------------------------------- tracking settings (step 7.9)

export const trackingIdsSchema = z.strictObject({
  GA4: trackingIdSchema.GA4.optional(),
  GTM: trackingIdSchema.GTM.optional(),
  META_PIXEL: trackingIdSchema.META_PIXEL.optional(),
});
export type TrackingIds = z.infer<typeof trackingIdsSchema>;

// A key left out keeps the stored one; null removes it. Keys are never read back.
const secretSchema = (min: number) => z.string().trim().min(min).max(600).nullable().optional();

export const trackingConfigSaveSchema = z.strictObject({
  marketId: z.uuid().nullable().optional(),
  enabled: z.boolean(),
  ids: trackingIdsSchema,
  secrets: z
    .strictObject({ gaApiSecret: secretSchema(8), metaAccessToken: secretSchema(20) })
    .default({}),
});
export type TrackingConfigSave = z.infer<typeof trackingConfigSaveSchema>;

export const trackingEnableSchema = z.strictObject({ enabled: z.boolean() });
export type TrackingEnable = z.infer<typeof trackingEnableSchema>;

export const consentSaveSchema = z.strictObject({
  visitorId: z.string().min(16).max(128).optional(),
  analytics: z.boolean(),
  marketing: z.boolean(),
  /** The version of the wording the visitor was shown. */
  policyVersion: z.string().trim().min(1).max(40),
});
export type ConsentSave = z.infer<typeof consentSaveSchema>;

// ---------------------------------------------------------------- campaign requests (step 7.10)

/** The only filters a campaign may use. None of them widens beyond consented customers. */
export const campaignAudienceSchema = z.strictObject({
  hasOrdered: z.boolean().optional(),
  orderedWithinDays: z.int().min(1).max(730).optional(),
  notOrderedForDays: z.int().min(1).max(730).optional(),
  onlyThisLanguage: z.boolean().optional(),
});
export type CampaignAudience = z.infer<typeof campaignAudienceSchema>;

export const campaignSaveSchema = campaignDraftSchema
  .extend({
    audience: campaignAudienceSchema.default({}),
    delayHours: z
      .int()
      .min(ABANDONED_CART_DELAY_HOURS.min)
      .max(ABANDONED_CART_DELAY_HOURS.max)
      .default(ABANDONED_CART_DELAY_HOURS.default),
  })
  .strict();
export type CampaignSave = z.infer<typeof campaignSaveSchema>;

export const campaignScheduleSchema = z.strictObject({
  at: z.iso.datetime({ offset: true }).optional(),
});
export type CampaignSchedule = z.infer<typeof campaignScheduleSchema>;

/** The send limit of one campaign (D7-10). */
export const MAX_CAMPAIGN_RECIPIENTS = 10_000;

export const unsubscribeSchema = z.strictObject({ token: z.string().min(20).max(600) });
export type Unsubscribe = z.infer<typeof unsubscribeSchema>;
