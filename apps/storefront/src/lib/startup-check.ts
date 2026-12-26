/**
 * Settings the storefront cannot run without in production. Checked once when the server starts
 * (instrumentation.ts), so a missing secret stops the container instead of serving broken pages.
 */
export function startupProblems(env: Record<string, string | undefined>): string[] {
  const problems: string[] = [];
  const api = env.API_INTERNAL_URL?.trim();
  if (!api || !/^https?:\/\//.test(api)) problems.push('API_INTERNAL_URL: the API address');
  const secret = env.TRUSTED_PROXY_SECRET ?? '';
  if (secret.length < 32 || secret.includes('REPLACE_WITH')) {
    problems.push('TRUSTED_PROXY_SECRET: the same secret as the API, at least 32 characters');
  }
  if (env.STOREFRONT_INDEXABLE && !['true', 'false'].includes(env.STOREFRONT_INDEXABLE)) {
    problems.push('STOREFRONT_INDEXABLE: "true" or "false"');
  }
  return problems;
}
