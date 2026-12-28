import type { Instrumentation } from 'next';

/** Runs once when the server starts; the settings check needs Node, so it is loaded only there. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await (await import('./instrumentation-node')).start();
}

/** Server errors go to error tracking when it is switched on (SENTRY_DSN). */
export const onRequestError: Instrumentation.onRequestError = async (...args) => {
  if (!process.env.SENTRY_DSN || process.env.NEXT_RUNTIME !== 'nodejs') return;
  (await import('@sentry/nextjs')).captureRequestError(...args);
};
