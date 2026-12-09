import { type NextRequest, NextResponse } from 'next/server';
import { answerHeaders, forward } from '@/lib/forward';

/** A guest's order, found by its number and email. The API limits the tries and decides. */
export async function POST(request: NextRequest) {
  const res = await forward(request, '/orders/lookup', await request.text());
  const data: unknown = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status, headers: answerHeaders(res) });
}
