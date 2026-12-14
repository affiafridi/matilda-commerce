import { notFound } from 'next/navigation';
import { ThankYou } from '@/components/thank-you';
import { getCustomer } from '@/lib/customer';
import { titled } from '@/lib/page-title';
import { getStore } from '@/lib/server';
import { checkoutWords } from '@/lib/words';
import '@/styles/thanks.css';

type Props = { params: Promise<{ lang: string }> };

export const generateMetadata = titled((t) => t.checkout.thanks);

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
