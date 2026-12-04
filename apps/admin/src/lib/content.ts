import type {
  BannerPlacement,
  ContentKind,
  ContentLink,
  ContentStatus,
  PageSection,
  PageTranslationInput,
} from '@matilda/validation';
import { ApiError } from '@matilda/api-client';

/** Shapes and small helpers of the content screens (Phase 7 step 7.11). The API checks it all. */

export interface PageSummary {
  id: string;
  kind: ContentKind;
  status: ContentStatus;
  marketId: string | null;
  blogCategoryId: string | null;
  publishAt: string | null;
  unpublishAt: string | null;
  publishedRevision: number | null;
  draftVersion: number;
  updatedAt: string;
  translations: PageTranslationInput[];
}

export interface PageDetail extends PageSummary {
  sections: PageSection[];
  authorName: string | null;
  coverMediaId: string | null;
}

export interface Banner {
  id: string;
  placement: BannerPlacement;
  status: ContentStatus;
  live: boolean;
  marketId: string | null;
  priority: number;
  startsAt: string | null;
  endsAt: string | null;
  mediaId: string;
  mobileMediaId: string | null;
  link: ContentLink | null;
  translations: Array<{
    language: string;
    heading: string | null;
    subheading: string | null;
    linkLabel: string | null;
  }>;
}

export const KIND_LABEL: Record<ContentKind, string> = {
  PAGE: 'Page',
  LANDING: 'Landing page',
  HOMEPAGE: 'Homepage',
  BLOG_POST: 'Blog post',
};

export const PLACEMENT_LABEL: Record<BannerPlacement, string> = {
  HOME_HERO: 'Homepage, main picture',
  HOME_STRIP: 'Homepage, strip',
  CATEGORY_TOP: 'Top of category pages',
  ANNOUNCEMENT: 'Announcement bar',
};

export const titleOf = (rows: Array<{ language: string; title: string }>) =>
  rows.find((t) => t.language === 'en')?.title ?? rows[0]?.title ?? 'Untitled';

/** The server's message followed by the fields it refused, so nothing is left to guess. */
export function problemText(error: unknown, fallback = 'Something went wrong.'): string {
  if (error instanceof ApiError) {
    const fields = error.body?.errors ?? [];
    const detail = fields
      .slice(0, 5)
      .map((f) => `${fieldLabel(f.path)}: ${f.message}`)
      .join(' ');
    const message = error.status >= 500 ? 'The server had a problem.' : error.body?.message;
    return [message ?? fallback, detail].filter(Boolean).join(' — ');
  }
  return error instanceof Error ? error.message : fallback;
}

/** "sections.1.heading.en" as "Section 2, heading en". */
export function fieldLabel(path: string): string {
  const parts = path.split('.');
  const named: Record<string, string> = { sections: 'Section', translations: 'Language' };
  const head = named[parts[0] ?? ''];
  if (head && /^\d+$/.test(parts[1] ?? '')) {
    const rest = parts.slice(2).join(' ');
    return `${head} ${Number(parts[1]) + 1}${rest ? `, ${rest}` : ''}`;
  }
  return parts.join(' ');
}

/** A list with the item at `from` moved by `by` places; unchanged when that leaves the list. */
export function moved<T>(list: readonly T[], from: number, by: number): T[] {
  const to = from + by;
  const copy = [...list];
  if (to < 0 || to >= copy.length) return copy;
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item as T);
  return copy;
}

/** Optional second-language text: left out entirely when empty. */
export const local = (en: string, ar: string | undefined) =>
  ar?.trim() ? { en: en.trim(), ar: ar.trim() } : { en: en.trim() };

/** A first suggestion for a page address from its English title; the editor can change it. */
export const suggestSlug = (title: string) =>
  title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/, '');
