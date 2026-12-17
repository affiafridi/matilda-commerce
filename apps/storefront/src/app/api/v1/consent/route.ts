import { type NextRequest, NextResponse } from 'next/server';
import { answerHeaders, CONSENT_COOKIE, consentVisitor, forward } from '@/lib/forward';

/** The visitor's cookie choice and the tags it allows. The API keeps every choice. */
export async function GET(request: NextRequest) {
  const res = await forward(request, '/consent', undefined);
  const data: unknown = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status, headers: answerHeaders(res) });
}

/** Records a choice. The random value naming the visitor lives in a cookie the page cannot read. */
export async function POST(request: NextRequest) {
  const sent = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const visitorId = consentVisitor(request);
  const body = JSON.stringify({
    analytics: sent.analytics === true,
    marketing: sent.marketing === true,
    policyVersion: typeof sent.policyVersion === 'string' ? sent.policyVersion : '',
    ...(visitorId && { visitorId }),
  });
  const res = await forward(request, '/consent', body);
  const data = (await res.json().catch(() => ({}))) as { visitorId?: string };
  const answer = NextResponse.json(
    { ...data, visitorId: undefined },
    { status: res.status, headers: answerHeaders(res) },
  );
  if (res.ok && data.visitorId) {
    answer.cookies.set(CONSENT_COOKIE, data.visitorId, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  return answer;
}
