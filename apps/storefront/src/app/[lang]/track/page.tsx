import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TrackOrder } from '@/components/track-order';
import { api, getStore } from '@/lib/server';
import { checkoutWords } from '@/lib/words';
import '@/styles/thanks.css';
import '@/styles/track.css';

type Props = { params: Promise<{ lang: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: Props) {
  const { lang } = await params;
  const store = await getStore(lang);
  const words = checkoutWords(store);
  if (!words || !store.market.orderTrackingEnabled) notFound();
  const areas = await api<{ items: Array<{ id: string; name: string }> }>(
    '/delivery/areas',
    store.query,
  );
  return (
    <TrackOrder
      market={store.market.code}
      language={store.language.code}
      timeZone={store.market.timezone}
      home={store.home}
      cities={areas?.items ?? []}
      words={words}
    />
  );
}
