import type { RobotsRule } from '@matilda/validation';

export const DEFAULT_ROBOTS: readonly RobotsRule[] = [
  { userAgent: '*', allow: ['/'], disallow: [] },
];

export function robotsTxt(rules: readonly RobotsRule[], sitemapUrl: string | null): string {
  const groups = (rules.length ? rules : DEFAULT_ROBOTS).map((rule) => {
    const lines = [
      ...rule.allow.map((path) => `Allow: ${path}`),
      ...rule.disallow.map((path) => `Disallow: ${path}`),
    ];
    // A group with no rule at all is written as "nothing is disallowed".
    return [`User-agent: ${rule.userAgent}`, ...(lines.length ? lines : ['Disallow:'])].join('\n');
  });
  return `${[...groups, ...(sitemapUrl ? [`Sitemap: ${sitemapUrl}`] : [])].join('\n\n')}\n`;
}
