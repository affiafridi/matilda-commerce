import {
  type SeoIssueCode,
  type SeoPageType,
  SEO_DESCRIPTION_RECOMMENDED,
  SEO_TITLE_RECOMMENDED,
} from '@matilda/validation';

/**
 * Practical content checks (D7-14): lengths, duplicates, missing translations, descriptions and
 * picture texts. No keyword scoring.
 */

export type CheckedType = SeoPageType | 'MENU' | 'BANNER';

export interface CheckedPage {
  type: SeoPageType;
  id: string;
  name: string;
  /** False when the language has no translation; nothing else is checked then. */
  translated: boolean;
  /** Pages kept out of search engines are not judged on how they would appear there. */
  indexed: boolean;
  title: string;
  /** The description written for the page, or its own summary; never the brand default. */
  description: string | null;
  /** True when the description was typed as such, so its length is the writer's choice. */
  written: boolean;
}

export interface SeoIssue {
  code: SeoIssueCode;
  type: CheckedType;
  id: string;
  name: string;
  detail: string | null;
}

const key = (text: string) => text.replace(/\s+/g, ' ').trim().toLocaleLowerCase();

function duplicates(
  pages: readonly CheckedPage[],
  field: (p: CheckedPage) => string | null,
  code: SeoIssueCode,
): SeoIssue[] {
  const groups = new Map<string, CheckedPage[]>();
  for (const page of pages) {
    const value = field(page);
    if (!value) continue;
    const group = groups.get(key(value));
    if (group) group.push(page);
    else groups.set(key(value), [page]);
  }
  return [...groups.values()]
    .filter((group) => group.length > 1)
    .flatMap((group) =>
      group.map((p) => ({
        code,
        type: p.type,
        id: p.id,
        name: p.name,
        detail: `${group.length} pages share: ${field(p)}`,
      })),
    );
}

export function pageIssues(pages: readonly CheckedPage[]): SeoIssue[] {
  const issues: SeoIssue[] = [];
  const add = (p: CheckedPage, code: SeoIssueCode, detail: string | null = null) =>
    issues.push({ code, type: p.type, id: p.id, name: p.name, detail });
  const judged: CheckedPage[] = [];
  for (const page of pages) {
    if (!page.indexed) continue;
    if (!page.translated) {
      add(page, 'TRANSLATION_MISSING');
      continue;
    }
    judged.push(page);
    if (page.title.length > SEO_TITLE_RECOMMENDED) {
      add(page, 'TITLE_TOO_LONG', `${page.title.length} characters: ${page.title}`);
    }
    if (!page.description) add(page, 'DESCRIPTION_MISSING');
    else if (page.written && page.description.length > SEO_DESCRIPTION_RECOMMENDED) {
      add(page, 'DESCRIPTION_TOO_LONG', `${page.description.length} characters`);
    }
  }
  return [
    ...issues,
    ...duplicates(judged, (p) => p.title, 'TITLE_DUPLICATE'),
    ...duplicates(judged, (p) => p.description, 'DESCRIPTION_DUPLICATE'),
  ];
}
