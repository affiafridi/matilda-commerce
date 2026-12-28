/**
 * Personal data removed from error reports before they leave our servers or the visitor's browser
 * (Sentry, Phase 10 step 10.5). Reports keep what helps fix a fault (the error, where it happened,
 * the address without its query) and drop who it happened to.
 */

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// Phone-like: 9 or more digits with optional +, spaces, brackets or dashes (dates and IPs stay).
const PHONE = /\+?\(?\d[\d\s()-]{7,}\d/g;
const digits = (text: string) => text.replace(/\D/g, '').length;
const BEARER = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+/g;

export function redactPersonalData(text: string): string {
  return text
    .replace(EMAIL, '[email]')
    .replace(BEARER, '$1 [token]')
    .replace(PHONE, (run) => (digits(run) >= 9 ? '[number]' : run));
}

/** The address without query string or fragment (they can hold tokens, emails or searches). */
export function bareUrl(url: string): string {
  return url.split(/[?#]/)[0]!;
}

/**
 * For Sentry's `dataCollection`: nothing about the visitor or the request is collected, and no
 * local variables (they can hold an order or a customer), on top of `scrubErrorReport`.
 */
export const PRIVATE_DATA_COLLECTION = {
  userInfo: false,
  cookies: false,
  httpHeaders: false,
  httpBodies: [] as never[],
  urlQueryParams: false,
  graphQL: { document: false, variables: false },
  genAI: { inputs: false, outputs: false },
  mcp: { inputs: false, outputs: false },
  databaseQueryData: false,
  queues: false,
  stackFrameVariables: false,
};

interface ReportLike {
  message?: string;
  exception?: { values?: { value?: string }[] };
  request?: { url?: string };
  user?: unknown;
  breadcrumbs?: { message?: string; data?: unknown }[];
  extra?: unknown;
  contexts?: Record<string, unknown>;
}

/** For Sentry's `beforeSend`: strips the person, the request details and personal data in texts. */
export function scrubErrorReport<T extends ReportLike>(report: T): T {
  if (report.message) report.message = redactPersonalData(report.message);
  for (const item of report.exception?.values ?? []) {
    if (item.value) item.value = redactPersonalData(item.value);
  }
  if (report.request) {
    report.request = report.request.url ? { url: bareUrl(report.request.url) } : {};
  }
  delete report.user;
  delete report.extra;
  if (report.contexts) delete report.contexts.state;
  report.breadcrumbs = (report.breadcrumbs ?? []).map((crumb) => ({
    ...crumb,
    ...(crumb.message && { message: redactPersonalData(crumb.message) }),
    data: undefined,
  }));
  return report;
}

/** The same Sentry settings for the API, the storefront and the admin, servers and browsers. */
export function errorReportOptions(settings: {
  dsn: string;
  environment: string;
  release?: string;
}) {
  return {
    dsn: settings.dsn,
    environment: settings.environment,
    ...(settings.release && { release: settings.release }),
    dataCollection: PRIVATE_DATA_COLLECTION,
    maxBreadcrumbs: 30,
    beforeSend: <T extends ReportLike>(report: T): T => scrubErrorReport(report),
  };
}

/** Browsers: staging addresses start with `staging.`; everything else counts as production. */
export const browserEnvironment = (hostname: string): string =>
  hostname.startsWith('staging.') ? 'staging' : 'production';
