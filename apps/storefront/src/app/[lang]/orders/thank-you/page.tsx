import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ThankYou } from '@/components/thank-you';
import { getCustomer } from '@/lib/customer';
import { getStore } from '@/lib/server';
import { checkoutWords } from '@/lib/words';
import '@/styles/thanks.css';

type Props = { params: Promise<{ lang: string }> };

export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function Page({ params }: Props) {
  const { lang } = await params;
  const store = await getStore(lang);
  const words = checkoutWords(store);
  if (!words) notFound();
  return (
    <ThankYou
      base={store.base}
      home={store.home}
      tracking={store.market.orderTrackingEnabled}
      signedIn={!!(await getCustomer())}
      market={store.market.code}
      words={words}
    />
  );
}
