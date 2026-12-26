/**
 * Settings the admin cannot run without in production. Checked once when the server starts
 * (instrumentation.ts), so a missing setting stops the container instead of serving broken pages.
 */
export function startupProblems(env: Record<string, string | undefined>): string[] {
  const api = env.API_INTERNAL_URL?.trim();
  return !api || !/^https?:\/\//.test(api) ? ['API_INTERNAL_URL: the API address'] : [];
}
