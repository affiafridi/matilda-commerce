import { z } from 'zod';
import { languageCodeSchema, slugSchema } from './catalog.ts';
import { machine } from './commerce.ts';

/**
 * Shared contracts of the content and SEO modules (Phase 7, docs/PHASE-7-PLAN.md,
 * docs/CMS-AND-MARKETING.md, docs/SEO.md). The API checks these in its services and, from step
 * 7.2, the database must allow exactly the same states. Row shapes arrive with the schema.
 */

// ---------------------------------------------------------------- publishing (D7-03)

export const CONTENT_STATUSES = ['DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED'] as const;
export const contentStatusSchema = z.enum(CONTENT_STATUSES);
export type ContentStatus = z.infer<typeof contentStatusSchema>;
export const contentMachine = machine<ContentStatus>({
  DRAFT: ['SCHEDULED', 'PUBLISHED', 'ARCHIVED'],
  SCHEDULED: ['DRAFT', 'PUBLISHED', 'ARCHIVED'],
  PUBLISHED: ['DRAFT', 'ARCHIVED'],
  ARCHIVED: ['DRAFT'],
});

/** A blog post is a page of its own kind: one draft, publish and revision path (schema draft). */
export const CONTENT_KINDS = ['PAGE', 'LANDING', 'HOMEPAGE', 'BLOG_POST'] as const;
export const contentKindSchema = z.enum(CONTENT_KINDS);
export type ContentKind = z.infer<typeof contentKindSchema>;

/** Text per language. English is required, other languages are optional (as in the catalog). */
export const localizedText = (max: number) =>
  z.object({ en: z.string().trim().min(1).max(max), ar: z.string().trim().max(max).optional() });

// ---------------------------------------------------------------- links

/** A path on the brand's own site: one leading slash, no protocol-relative or backslash tricks. */
export const sitePathSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^\/(?!\/)[^\s\\]*$/u, 'Use a path that starts with a single slash.');

/** An outside address: https only, so a link can never run script. */
export const externalUrlSchema = z
  .string()
  .trim()
  .max(500)
  .regex(/^https:\/\/[^\s\\]+$/iu, 'Use an address that starts with https://');

export const contentLinkSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PAGE'), targetId: z.uuid() }),
  z.object({ kind: z.literal('CATEGORY'), targetId: z.uuid() }),
  z.object({ kind: z.literal('COLLECTION'), targetId: z.uuid() }),
  z.object({ kind: z.literal('PRODUCT'), targetId: z.uuid() }),
  z.object({ kind: z.literal('PATH'), path: sitePathSchema }),
  z.object({ kind: z.literal('EXTERNAL'), url: externalUrlSchema }),
]);
export type ContentLink = z.infer<typeof contentLinkSchema>;

// ---------------------------------------------------------------- rich text (D7-05)

/**
 * The editor's structured document. Only its outline is checked here; step 7.3 renders it on the
 * server through an allow list and sanitizes the result. Raw HTML is never accepted.
 */
export const richTextSchema = z.object({
  type: z.literal('doc'),
  content: z.array(z.record(z.string(), z.unknown())).max(500),
});
export type RichText = z.infer<typeof richTextSchema>;

export const localizedRichText = z.object({ en: richTextSchema, ar: richTextSchema.optional() });

// ---------------------------------------------------------------- page sections (D7-04)

export const SECTION_TYPES = [
  'HERO',
  'BANNER_ROW',
  'PRODUCT_RAIL',
  'CATEGORY_TILES',
  'TEXT',
  'FAQ',
  'DELIVERY_AREAS',
] as const;
export type SectionType = (typeof SECTION_TYPES)[number];

const sectionBase = { visible: z.boolean().default(true) };

/** Editors choose content for a fixed set of blocks; the brand theme decides how they look. */
export const pageSectionSchema = z.discriminatedUnion('type', [
  z.strictObject({
    ...sectionBase,
    type: z.literal('HERO'),
    heading: localizedText(120),
    subheading: localizedText(240).optional(),
    mediaId: z.uuid(),
    link: contentLinkSchema.optional(),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('BANNER_ROW'),
    bannerIds: z.array(z.uuid()).min(1).max(6),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('PRODUCT_RAIL'),
    heading: localizedText(120),
    source: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('COLLECTION'), collectionId: z.uuid() }),
      z.object({ kind: z.literal('CATEGORY'), categoryId: z.uuid() }),
      z.object({ kind: z.literal('PRODUCTS'), productIds: z.array(z.uuid()).min(1).max(24) }),
    ]),
    limit: z.number().int().min(1).max(24).default(8),
  }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('CATEGORY_TILES'),
    heading: localizedText(120).optional(),
    categoryIds: z.array(z.uuid()).min(1).max(12),
  }),
  z.strictObject({ ...sectionBase, type: z.literal('TEXT'), body: localizedRichText }),
  z.strictObject({
    ...sectionBase,
    type: z.literal('FAQ'),
    heading: localizedText(120).optional(),
    items: z
      .array(z.object({ question: localizedText(240), answer: localizedText(2000) }))
      .min(1)
      .max(30),
  }),
  // The places the market delivers to and today's order-by time, read live from delivery settings.
  z.strictObject({
    ...sectionBase,
    type: z.literal('DELIVERY_AREAS'),
    heading: localizedText(120).optional(),
  }),
]);
export type PageSection = z.infer<typeof pageSectionSchema>;
export const MAX_SECTIONS_PER_PAGE = 30;
export const pageSectionsSchema = z.array(pageSectionSchema).max(MAX_SECTIONS_PER_PAGE);

// ---------------------------------------------------------------- banners and menus

export const BANNER_PLACEMENTS = [
  'HOME_HERO',
  'HOME_STRIP',
  'CATEGORY_TOP',
  'ANNOUNCEMENT',
] as const;
export const bannerPlacementSchema = z.enum(BANNER_PLACEMENTS);
export type BannerPlacement = z.infer<typeof bannerPlacementSchema>;

/** When something is live. Either end may be open; an end must come after its start. */
export const scheduleSchema = z
  .object({
    startsAt: z.iso.datetime({ offset: true }).optional(),
    endsAt: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((s) => !s.startsAt || !s.endsAt || Date.parse(s.endsAt) > Date.parse(s.startsAt), {
    message: 'The end must be after the start',
    path: ['endsAt'],
  });

export const MENU_LOCATIONS = ['HEADER', 'FOOTER', 'MOBILE'] as const;
export const menuLocationSchema = z.enum(MENU_LOCATIONS);
export type MenuLocation = z.infer<typeof menuLocationSchema>;

// ---------------------------------------------------------------- SEO and redirects (D7-06)

export const seoMetaSchema = z.object({
  title: z.string().trim().max(200).optional(),
  description: z.string().trim().max(400).optional(),
  canonicalPath: sitePathSchema.optional(),
  noIndex: z.boolean().default(false),
  noFollow: z.boolean().default(false),
  imageMediaId: z.uuid().optional(),
});
export type SeoMeta = z.infer<typeof seoMetaSchema>;

/** Recommended lengths used by the content checks (D7-14); longer text is allowed but reported. */
export const SEO_TITLE_RECOMMENDED = 60;
export const SEO_DESCRIPTION_RECOMMENDED = 160;

export const REDIRECT_STATUSES = [301, 302] as const;
export const redirectSchema = z
  .object({
    fromPath: sitePathSchema.refine((p) => !p.includes('?') && !p.includes('#'), {
      message: 'The old address is a path without a query or anchor',
    }),
    to: z.union([sitePathSchema, externalUrlSchema]),
    status: z.union([z.literal(301), z.literal(302)]).default(301),
  })
  .refine((r) => r.fromPath !== r.to, {
    message: 'A redirect cannot point to itself',
    path: ['to'],
  });
export type RedirectInput = z.infer<typeof redirectSchema>;

export const contentSlugSchema = slugSchema;

export const SEO_ENTITIES = ['PRODUCT', 'CATEGORY', 'COLLECTION', 'PAGE'] as const;
export const seoEntitySchema = z.enum(SEO_ENTITIES);
export type SeoEntity = z.infer<typeof seoEntitySchema>;

export const REDIRECT_SOURCES = ['MANUAL', 'SLUG_CHANGE', 'IMPORT'] as const;
export type RedirectSource = (typeof REDIRECT_SOURCES)[number];
/** The longest run of redirects a visitor may be sent through. */
export const MAX_REDIRECT_CHAIN = 5;

// ---------------------------------------------------------------- product feeds

export const FEED_CHANNELS = ['GOOGLE_MERCHANT'] as const;
export const feedChannelSchema = z.enum(FEED_CHANNELS);
export type FeedChannel = z.infer<typeof feedChannelSchema>;
export const FEED_RUN_STATUSES = ['RUNNING', 'SUCCEEDED', 'FAILED'] as const;
export type FeedRunStatus = (typeof FEED_RUN_STATUSES)[number];
export const feedRunMachine = machine<FeedRunStatus>({
  RUNNING: ['SUCCEEDED', 'FAILED'],
  SUCCEEDED: [],
  FAILED: [],
});

// ---------------------------------------------------------------- pages and blog (step 7.3)

const optionalText = (max: number) => z.string().trim().max(max).nullish();

export const pageTranslationInputSchema = z.strictObject({
  language: languageCodeSchema,
  title: z.string().trim().min(1).max(200),
  /** Needed before publishing; may be left out while drafting. */
  slug: contentSlugSchema.nullish(),
  excerpt: optionalText(500),
  seoTitle: optionalText(200),
  seoDescription: optionalText(400),
});
export type PageTranslationInput = z.infer<typeof pageTranslationInputSchema>;

const oneOfEachLanguage = (list: readonly { language: string }[]) =>
  new Set(list.map((t) => t.language)).size === list.length;
const hasEnglish = (list: readonly { language: string }[]) => list.some((t) => t.language === 'en');

const pageTranslationsSchema = z
  .array(pageTranslationInputSchema)
  .min(1)
  .max(10)
  .refine(oneOfEachLanguage, 'Each language appears once.')
  .refine(hasEnglish, 'English is required.');

const pageFields = {
  marketId: z.uuid().nullable(),
  translations: pageTranslationsSchema,
  sections: pageSectionsSchema,
  blogCategoryId: z.uuid().nullable(),
  authorName: z.string().trim().min(1).max(120).nullable(),
  coverMediaId: z.uuid().nullable(),
};

export const contentPageCreateSchema = z.strictObject({
  kind: contentKindSchema,
  translations: pageFields.translations,
  marketId: pageFields.marketId.default(null),
  sections: z.array(pageSectionSchema).max(MAX_SECTIONS_PER_PAGE).default([]),
  blogCategoryId: pageFields.blogCategoryId.default(null),
  authorName: pageFields.authorName.default(null),
  coverMediaId: pageFields.coverMediaId.default(null),
});
export type ContentPageCreate = z.infer<typeof contentPageCreateSchema>;

/** A change names the draft version it was made from, so two editors never overwrite each other. */
export const contentPageUpdateSchema = z
  .strictObject(pageFields)
  .partial()
  .extend({ draftVersion: z.number().int().min(1) });
export type ContentPageUpdate = z.infer<typeof contentPageUpdateSchema>;

const instant = z.iso.datetime({ offset: true });
const endsAfter = (start: string | undefined, end: string | null | undefined) =>
  !end || Date.parse(end) > (start ? Date.parse(start) : Date.now());

export const contentPublishSchema = z
  .strictObject({ unpublishAt: instant.nullish() })
  .refine((v) => endsAfter(undefined, v.unpublishAt), {
    message: 'The end must be in the future',
    path: ['unpublishAt'],
  });
export type ContentPublish = z.infer<typeof contentPublishSchema>;

export const contentScheduleSchema = z
  .strictObject({ publishAt: instant, unpublishAt: instant.nullish() })
  .refine((v) => Date.parse(v.publishAt) > Date.now(), {
    message: 'Choose a time in the future',
    path: ['publishAt'],
  })
  .refine((v) => endsAfter(v.publishAt, v.unpublishAt), {
    message: 'The end must be after the start',
    path: ['unpublishAt'],
  });
export type ContentSchedule = z.infer<typeof contentScheduleSchema>;

const categoryTranslationsSchema = z
  .array(
    z.strictObject({
      language: languageCodeSchema,
      name: z.string().trim().min(1).max(120),
      slug: contentSlugSchema,
    }),
  )
  .min(1)
  .max(10)
  .refine(oneOfEachLanguage, 'Each language appears once.')
  .refine(hasEnglish, 'English is required.');

export const blogCategoryCreateSchema = z.strictObject({
  translations: categoryTranslationsSchema,
  sortOrder: z.number().int().min(0).max(10_000).default(0),
});
export type BlogCategoryCreate = z.infer<typeof blogCategoryCreateSchema>;

export const blogCategoryUpdateSchema = z
  .strictObject({
    translations: categoryTranslationsSchema,
    sortOrder: z.number().int().min(0).max(10_000),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change.');
export type BlogCategoryUpdate = z.infer<typeof blogCategoryUpdateSchema>;

export const BLOG_CATEGORY_ACTIONS = ['publish', 'unpublish', 'archive', 'reopen'] as const;

// ---------------------------------------------------------------- banners (step 7.4)

const bannerTranslationsSchema = z
  .array(
    z.strictObject({
      language: languageCodeSchema,
      heading: optionalText(120),
      subheading: optionalText(240),
      linkLabel: optionalText(60),
    }),
  )
  .min(1)
  .max(10)
  .refine(oneOfEachLanguage, 'Each language appears once.')
  .refine(hasEnglish, 'English is required.');

const bannerFields = {
  placement: bannerPlacementSchema,
  marketId: z.uuid().nullable(),
  translations: bannerTranslationsSchema,
  mediaId: z.uuid(),
  mobileMediaId: z.uuid().nullable(),
  link: contentLinkSchema.nullable(),
  /** Higher numbers are shown first. */
  priority: z.number().int().min(0).max(10_000),
  startsAt: instant.nullable(),
  endsAt: instant.nullable(),
};

export const bannerCreateSchema = z.strictObject({
  placement: bannerFields.placement,
  translations: bannerFields.translations,
  mediaId: bannerFields.mediaId,
  marketId: bannerFields.marketId.default(null),
  mobileMediaId: bannerFields.mobileMediaId.default(null),
  link: bannerFields.link.default(null),
  priority: bannerFields.priority.default(0),
  startsAt: bannerFields.startsAt.default(null),
  endsAt: bannerFields.endsAt.default(null),
});
export type BannerCreate = z.infer<typeof bannerCreateSchema>;

export const bannerUpdateSchema = z
  .strictObject(bannerFields)
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change.');
export type BannerUpdate = z.infer<typeof bannerUpdateSchema>;

/** The actions that move a banner or a blog category between states. */
export const BANNER_ACTIONS = ['publish', 'unpublish', 'archive', 'reopen'] as const;

// ---------------------------------------------------------------- menus and footer (step 7.4)

export const MAX_MENU_ITEMS = 100;

const menuLabel = localizedText(80);
const menuLeaf = z.strictObject({ label: menuLabel, link: contentLinkSchema });
const hasPurpose = (item: { link?: unknown; children: unknown[] }) =>
  Boolean(item.link) || item.children.length > 0;
const purpose = 'An entry needs a link or entries below it.';
const menuBranch = z
  .strictObject({
    label: menuLabel,
    link: contentLinkSchema.optional(),
    children: z.array(menuLeaf).max(20).default([]),
  })
  .refine(hasPurpose, purpose);
const menuRoot = z
  .strictObject({
    label: menuLabel,
    link: contentLinkSchema.optional(),
    children: z.array(menuBranch).max(20).default([]),
  })
  .refine(hasPurpose, purpose);

/** Three levels at most: for a footer, columns, their entries and one level below. */
export const menuItemsSchema = z
  .array(menuRoot)
  .max(30)
  .refine(
    (items) =>
      items.reduce(
        (n, item) => n + 1 + item.children.reduce((m, c) => m + 1 + c.children.length, 0),
        0,
      ) <= MAX_MENU_ITEMS,
    `A menu holds at most ${MAX_MENU_ITEMS} entries.`,
  );
export type MenuItem = z.infer<typeof menuRoot>;

/** `baseUpdatedAt` is the saved version the editor started from, or null for a new menu. */
export const menuSaveSchema = z.strictObject({
  items: menuItemsSchema,
  baseUpdatedAt: instant.nullable(),
});
export type MenuSave = z.infer<typeof menuSaveSchema>;
