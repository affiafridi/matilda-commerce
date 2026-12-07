import type { AttributionInput } from '@matilda/validation';

export const ORIGIN_CHANNELS = [
  'DIRECT',
  'ORGANIC_SEARCH',
  'PAID',
  'SOCIAL',
  'EMAIL',
  'REFERRAL',
] as const;
export type OriginChannel = (typeof ORIGIN_CHANNELS)[number];

type Visit = Omit<AttributionInput, 'first'>;

export interface StoredVisit {
  channel: OriginChannel;
  source: string | null;
  medium: string | null;
  campaign: string | null;
  referrerHost: string | null;
  landingPath: string | null;
}
export type StoredAttribution = StoredVisit & { first?: StoredVisit & { at: string } };

const SEARCH = /(^|\.)(google|bing|yahoo|duckduckgo|yandex|baidu|ecosia)\./;
const SOCIAL =
  /(^|\.)(instagram|facebook|fb|tiktok|snapchat|pinterest|youtube|linkedin|twitter|x|t|whatsapp|wa)(\.com|\.co|\.me|$)/;
const SOCIAL_NAMES = /^(instagram|ig|facebook|fb|tiktok|snapchat|pinterest|youtube|whatsapp)$/;
const PAID_MEDIA = /^(cpc|ppc|paid|paidsearch|paid_social|paid-social|display|cpm|ads?)$/;

function hostOf(url: string | undefined): string | null {
  if (!url || !URL.canParse(url)) return null;
  return new URL(url).hostname.replace(/^www\./, '').toLowerCase() || null;
}

/** One visit reduced to what is kept: no query strings, and a channel the server worked out. */
export function classifyVisit(visit: Visit, ownHosts: string[] = []): StoredVisit {
  let referrerHost = hostOf(visit.referrer);
  // Moving around the shop is not arriving from somewhere.
  if (referrerHost && ownHosts.some((h) => h.replace(/^www\./, '') === referrerHost)) {
    referrerHost = null;
  }
  const source = visit.utmSource?.toLowerCase() || null;
  const medium = visit.utmMedium?.toLowerCase() || null;
  const channel: OriginChannel =
    visit.adClick || (medium && PAID_MEDIA.test(medium))
      ? 'PAID'
      : medium === 'email'
        ? 'EMAIL'
        : medium === 'social' ||
            (source && SOCIAL_NAMES.test(source)) ||
            (referrerHost && SOCIAL.test(referrerHost))
          ? 'SOCIAL'
          : medium === 'organic' || (!source && referrerHost && SEARCH.test(referrerHost))
            ? 'ORGANIC_SEARCH'
            : source || referrerHost
              ? 'REFERRAL'
              : 'DIRECT';
  const search = referrerHost?.match(SEARCH)?.[2];
  return {
    channel,
    source: source ?? search ?? referrerHost,
    medium,
    campaign: visit.utmCampaign || null,
    referrerHost,
    landingPath: visit.landingPath?.split(/[?#]/)[0]?.slice(0, 500) || null,
  };
}

export function classifyAttribution(
  input: AttributionInput,
  ownHosts: string[] = [],
): StoredAttribution {
  const { first, ...last } = input;
  return {
    ...classifyVisit(last, ownHosts),
    ...(first ? { first: { ...classifyVisit(first, ownHosts), at: first.at } } : {}),
  };
}
