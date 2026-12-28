import { browserEnvironment, errorReportOptions } from '@matilda/commerce';

// Browser errors go to error tracking only when the image was built with NEXT_PUBLIC_SENTRY_DSN;
// the library is then loaded after the page, so it never slows the first view.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn) {
  void import('./lib/sentry-browser').then((Sentry) =>
    Sentry.init(errorReportOptions({ dsn, environment: browserEnvironment(location.hostname) })),
  );
}
