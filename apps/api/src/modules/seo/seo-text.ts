import {
  type Organization,
  type SeoPageType,
  type TemplateVariable,
  type TitleTemplates,
  DEFAULT_TITLE_TEMPLATES,
  SEO_DESCRIPTION_RECOMMENDED,
  renderTemplate,
} from '@matilda/validation';
import type { Tx } from '../admin/brand-access';

/** The settings that apply to one market and language, after fallbacks. */
export interface PlaceSettings {
  templates: Record<SeoPageType, string>;
  defaultDescription: string | null;
  organization: Organization;
}

export interface SettingRow {
  marketId: string | null;
  language: string;
  titleTemplates: unknown;
  defaultDescription: string | null;
  organization: unknown;
}

/**
 * A market's settings refine the brand's. Wording (templates, description) is taken from the
 * requested language only; facts such as phone and logo fall back to the English settings.
 */
export function mergeSettings(
  rows: readonly SettingRow[],
  marketId: string | null,
  language: string,
): PlaceSettings {
  const find = (lang: string, market: string | null) =>
    rows.find((r) => r.language === lang && r.marketId === market);
  const places = marketId ? [null, marketId] : [null];
  const wording = places.flatMap((m) => find(language, m) ?? []);
  const facts = [...new Set(['en', language])].flatMap((lang) =>
    places.flatMap((m) => find(lang, m) ?? []),
  );
  return {
    templates: Object.assign(
      {},
      DEFAULT_TITLE_TEMPLATES,
      ...wording.map((r) => r.titleTemplates as TitleTemplates),
    ) as Record<SeoPageType, string>,
    defaultDescription:
      wording.reduce<string | null>((found, r) => r.defaultDescription ?? found, null) ?? null,
    organization: Object.assign(
      {},
      ...facts.map((r) => (r.organization ?? {}) as Organization),
    ) as Organization,
  };
}

export const settingRows = (tx: Tx, brandId: string): Promise<SettingRow[]> =>
  tx.seoSetting.findMany({ where: { brandId } });

/** The title the page carries: the one typed for it, else the template of its type. */
export function titleFor(
  settings: PlaceSettings,
  type: SeoPageType,
  explicit: string | null | undefined,
  variables: Partial<Record<TemplateVariable, string | null>>,
): string {
  if (explicit) return explicit;
  return (
    renderTemplate(settings.templates[type], variables) || variables.name || variables.brand || ''
  );
}

/** Plain text shortened to the recommended description length, never in the middle of a word. */
export function shorten(text: string | null | undefined): string | null {
  const plain = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!plain) return null;
  if (plain.length <= SEO_DESCRIPTION_RECOMMENDED) return plain;
  const cut = plain.slice(0, SEO_DESCRIPTION_RECOMMENDED - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 80 ? cut.slice(0, space) : cut).trimEnd()}…`;
}
