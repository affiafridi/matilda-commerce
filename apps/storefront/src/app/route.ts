import { NextResponse } from 'next/server';
import { getContext } from '@/lib/server';

/** The bare address leads to the shop of this domain's market and language. */
export async function GET() {
  const context = await getContext();
  const market = context?.market ?? context?.markets[0];
  const language =
    context?.language ??
    market?.languages.find((l) => l.isDefault)?.code ??
    market?.languages[0]?.code;
  if (!market || !language) return new NextResponse('Unknown shop', { status: 404 });
  // A relative address keeps whatever hostname and protocol the visitor used.
  return new NextResponse(null, {
    status: 307,
    headers: { Location: `/${market.code}/${language}` },
  });
}
