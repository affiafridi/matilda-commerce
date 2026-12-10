import { z } from 'zod';
import { externalUrlSchema, sitePathSchema } from './content.ts';

/**
 * Shared contracts of the SEO module (Phase 7 step 7.6, docs/SEO.md): title templates, brand
 * organization data, per item overrides, storefront addresses and the content checks.
 */

// ---------------------------------------------------------------- page types and templates

export const SEO_PAGE_TYPES = [
  'HOME',
  'PRODUCT',
  'CATEGORY',
  'COLLECTION',
  'PAGE',
  'BLOG_POST',
] as const;
export const seoPageTypeSchema = z.enum(SEO_PAGE_TYPES);
export type SeoPageType = z.infer<typeof seoPageTypeSchema>;

export type TemplateVariable = 'name' | 'brand' | 'country' | 'category';

/** The words in braces each template may use. */
export const TEMPLATE_VARIABLES: Record<SeoPageType, readonly TemplateVariable[]> = {
  HOME: ['brand', 'country'],
  PRODUCT: ['name', 'brand', 'country', 'category'],
  CATEGORY: ['name', 'brand', 'country'],
  COLLECTION: ['name', 'brand', 'country'],
  PAGE: ['name', 'brand', 'country'],
  BLOG_POST: ['name', 'brand', 'country', 'category'],
};

export const DEFAULT_TITLE_TEMPLATES: Record<SeoPageType, string> = {
  HOME: '{brand}',
  PRODUCT: '{name} | {brand}',
  CATEGORY: '{name} | {brand}',
  COLLECTION: '{name} | {brand}',
  PAGE: '{name} | {brand}',
  BLOG_POST: '{name} | {brand}',
};

export function templateError(type: SeoPageType, template: string): string | null {
  const allowed: readonly string[] = TEMPLATE_VARIABLES[type];
  for (const [, name] of template.matchAll(/\{([^{}]*)\}/g)) {
    if (!allowed.includes(name!)) return `{${name}} cannot be used here.`;
  }
  return /[{}]/.test(template.replace(/\{[^{}]*\}/g, '')) ? 'A brace is not closed.' : null;
}

const template = (type: SeoPageType) =>
  z
    .string()
    .trim()
    .min(1)
    .max(200)
    .superRefine((value, ctx) => {
      const message = templateError(type, value);
      if (message) ctx.addIssue({ code: 'custom', message });
    });

export const titleTemplatesSchema = z.strictObject({
  HOME: template('HOME').optional(),
  PRODUCT: template('PRODUCT').optional(),
  CATEGORY: template('CATEGORY').optional(),
  COLLECTION: template('COLLECTION').optional(),
  PAGE: template('PAGE').optional(),
  BLOG_POST: template('BLOG_POST').optional(),
});
export type TitleTemplates = z.infer<typeof titleTemplatesSchema>;

const SEPARATOR = '[|\\-–—·:,]';

/** Fills a template; a missing value never leaves a doubled or dangling separator behind. */
export function renderTemplate(
  value: string,
  variables: Partial<Record<TemplateVariable, string | null>>,
): string {
  return value
    .replace(/\{([^{}]*)\}/g, (_, name: string) => variables[name as TemplateVariable] ?? '')
    .replace(/\s+/g, ' ')
    .replace(new RegExp(`(\\s${SEPARATOR})(?:\\s${SEPARATOR})+(?=\\s)`, 'g'), '$1')
    .replace(new RegExp(`^(?:\\s*${SEPARATOR}\\s)+|(?:\\s${SEPARATOR}\\s*)+$`, 'g'), '')
    .trim();
}

// ---------------------------------------------------------------- settings and overrides

/** Public facts about the brand, used for structured data. Nothing here is shown unless entered. */
export const organizationSchema = z.strictObject({
  name: z.string().trim().min(1).max(120).optional(),
  logoMediaId: z.uuid().optional(),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ()-]{3,30}$/, 'Use a phone number.')
    .optional(),
  email: z.email().max(200).optional(),
  sameAs: z.array(externalUrlSchema).max(10).optional(),
  /** Branches whose address may be published as a local business. None unless chosen. */
  localBusinessBranchIds: z.array(z.uuid()).max(20).optional(),
});
export type Organization = z.infer<typeof organizationSchema>;

/** `baseUpdatedAt` is the saved version the editor started from, or null for new settings. */
export const seoSettingSaveSchema = z.strictObject({
  titleTemplates: titleTemplatesSchema,
  defaultDescription: z.string().trim().min(1).max(400).nullable(),
  organization: organizationSchema.nullable(),
  baseUpdatedAt: z.iso.datetime({ offset: true }).nullable(),
});
export type SeoSettingSave = z.infer<typeof seoSettingSaveSchema>;

export const seoOverrideSaveSchema = z.strictObject({
  canonicalPath: sitePathSchema.nullable().default(null),
  noIndex: z.boolean().default(false),
  noFollow: z.boolean().default(false),
  imageMediaId: z.uuid().nullable().default(null),
});
export type SeoOverrideSave = z.infer<typeof seoOverrideSaveSchema>;

// ---------------------------------------------------------------- storefront addresses (D7-07)

/**
 * First words of other storefront addresses. Categories and pages sit directly under the language,
 * so neither can use them (or each other's address).
 */
export const RESERVED_CATEGORY_SLUGS: readonly string[] = [
  'product',
  'products',
  'collections',
  'pages',
  'blog',
  'search',
  'cart',
  'track',
  'checkout',
  'account',
  'orders',
  'en',
  'ar',
  'api',
  'brands',
];

const SECTION: Record<Exclude<SeoPageType, 'HOME'>, string> = {
  PRODUCT: 'product',
  CATEGORY: '',
  COLLECTION: 'collections',
  PAGE: '',
  BLOG_POST: 'blog',
};

/**
 * The one place that knows how storefront addresses are built: English at `/…`, other languages at `/{language}/…`.
 * The domain decides the country. Categories and pages have no section of their own.
 * Canonical addresses, language links and (from step 7.8) sitemaps and feeds all use it.
 */
export function storefrontPath(language: string, type: SeoPageType, slug?: string | null): string {
  const code = language.toLowerCase();
  const root = code === 'en' ? '' : `/${code}`;
  if (type === 'HOME') return root || '/';
  const section = SECTION[type] ? `/${SECTION[type]}` : '';
  return slug ? `${root}${section}/${encodeURIComponent(slug)}` : `${root}${section}`;
}

/** Language and country as search engines expect them, such as `ar-AE`. */
export const hreflangCode = (language: string, countryIso2: string): string =>
  `${language.split('-')[0]!.toLowerCase()}-${countryIso2.toUpperCase()}`;

// ---------------------------------------------------------------- content checks (D7-14)

export const SEO_ISSUE_CODES = [
  'TRANSLATION_MISSING',
  'TITLE_TOO_LONG',
  'TITLE_DUPLICATE',
  'DESCRIPTION_MISSING',
  'DESCRIPTION_TOO_LONG',
  'DESCRIPTION_DUPLICATE',
  'IMAGE_ALT_MISSING',
  'BROKEN_LINK',
] as const;
export const seoIssueCodeSchema = z.enum(SEO_ISSUE_CODES);
export type SeoIssueCode = z.infer<typeof seoIssueCodeSchema>;

// ---------------------------------------------------------------- redirects and 404s (step 7.7)

const decoded = (segment: string): string => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/**
 * One spelling for every address, so that a redirect saved by hand matches what a browser asks for:
 * no query or anchor, no trailing slash, and every segment percent-encoded the same way.
 */
export function normalizeSitePath(path: string): string {
  const bare = path.split(/[?#]/)[0]!;
  const joined = bare
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(decoded(segment)))
    .join('/');
  return `/${joined}`;
}

export const redirectUpdateSchema = z
  .strictObject({
    to: z.union([sitePathSchema, externalUrlSchema]),
    status: z.union([z.literal(301), z.literal(302)]),
    active: z.boolean(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, 'Send at least one field to change.');
export type RedirectUpdate = z.infer<typeof redirectUpdateSchema>;

/** What the storefront tells us about an address that had nothing to show. */
export const notFoundReportSchema = z.strictObject({
  path: z.string().trim().min(1).max(2000).startsWith('/'),
  referrer: z.string().trim().max(2000).nullish(),
});
export type NotFoundReport = z.infer<typeof notFoundReportSchema>;

/** Rarely requested missing addresses are forgotten after this long (schema draft, section 12). */
export const NOT_FOUND_RETENTION_DAYS = 90;
export const NOT_FOUND_RARE_BELOW = 10;
export const MAX_NOT_FOUND_PATHS = 10_000;

// ---------------------------------------------------------------- robots and the feed (step 7.8)

// One line per value: no spaces or line breaks can slip another directive in.
const robotsPathSchema = z
  .string()
  .max(300)
  .regex(/^\/[^\s#]*$/, 'Start with / and use no spaces or #.');

export const robotsRuleSchema = z.strictObject({
  userAgent: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9*._ -]{1,100}$/, 'Use a crawler name or *.'),
  allow: z.array(robotsPathSchema).max(50).default([]),
  disallow: z.array(robotsPathSchema).max(50).default([]),
});
export type RobotsRule = z.infer<typeof robotsRuleSchema>;

export const robotsSaveSchema = z.strictObject({ rules: z.array(robotsRuleSchema).max(20) });
export type RobotsSave = z.infer<typeof robotsSaveSchema>;

export const feedSaveSchema = z.strictObject({
  enabled: z.boolean(),
  includeOutOfStock: z.boolean().default(true),
});
export type FeedSave = z.infer<typeof feedSaveSchema>;

export const SITEMAP_KINDS = ['pages', 'posts', 'products', 'categories', 'collections'] as const;
export type SitemapKind = (typeof SITEMAP_KINDS)[number];
