/**
 * Liveness check for the container and the load balancer: answers as long as this server runs,
 * without calling the API (the API has its own check), so one slow service never restarts another.
 */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ status: 'ok' }, { headers: { 'Cache-Control': 'no-store' } });
}
