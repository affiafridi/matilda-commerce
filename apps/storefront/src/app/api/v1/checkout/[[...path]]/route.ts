import { type NextRequest, NextResponse } from 'next/server';
import { answerHeaders, forward } from '@/lib/forward';

/** Only these checkout calls are passed on. `availability` is the delivery times for the cart. */
const ALLOWED = /^(availability|start|orders|orders\/[0-9a-f-]{36}\/payment\/cod)$/;

type Context = { params: Promise<{ path?: string[] }> };

export async function POST(request: NextRequest, { params }: Context) {
  const path = ((await params).path ?? []).join('/');
  if (!ALLOWED.test(path)) return new NextResponse(null, { status: 404 });
  const to = path === 'availability' ? '/delivery/availability' : `/checkout/${path}`;
  const res = await forward(request, to, await request.text());
  const data: unknown = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status, headers: answerHeaders(res) });
}
