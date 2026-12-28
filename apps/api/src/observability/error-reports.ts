import * as Sentry from '@sentry/node';
import { errorReportOptions } from '@matilda/commerce';
import type { Env } from '../config/env';

/**
 * Error tracking (Sentry, Phase 10 step 10.5), on only when SENTRY_DSN is set. Reports carry the
 * error and where it happened, never the person: no IP addresses, cookies, headers, bodies or
 * query strings, and emails, phone numbers and tokens in messages are masked. No tracing.
 */
export function startErrorReports(env: Env): void {
  if (!env.SENTRY_DSN) return;
  Sentry.init(
    errorReportOptions({
      dsn: env.SENTRY_DSN,
      environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
      ...(env.SENTRY_RELEASE && { release: env.SENTRY_RELEASE }),
    }),
  );
}

/** A fault worth a person's attention; does nothing while error tracking is off. */
export function reportError(error: unknown, tags: Record<string, string> = {}): void {
  Sentry.captureException(error, { tags });
}
