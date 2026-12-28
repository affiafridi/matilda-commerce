/** An error a screen caught and showed; sent to error tracking only when it is switched on. */
export function reportError(error: unknown): void {
  if (!process.env.NEXT_PUBLIC_SENTRY_DSN) return;
  void import('./sentry-browser').then((Sentry) => Sentry.captureException(error));
}
