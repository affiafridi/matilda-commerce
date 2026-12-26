/** Runs once when the server starts; the settings check needs Node, so it is loaded only there. */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') await import('./instrumentation-node');
}
