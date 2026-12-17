import { notFound } from 'next/navigation';
import { AccountShell } from '@/components/account-shell';
import { DetailsForms } from '@/components/details-forms';
import { requireCustomer } from '@/lib/customer';
import { titled } from '@/lib/page-title';
import { getStore } from '@/lib/server';
import { meWords } from '@/lib/words';

type Props = { params: Promise<{ lang: string }> };

export const generateMetadata = titled((t) => t.me.n2);

export default async function Page({ params }: Props) {
  const store = await getStore((await params).lang);
  const customer = await requireCustomer(store);
  const words = meWords(store);
  if (!words) notFound();
  return (
    <AccountShell store={store} words={words.me}>
      <DetailsForms
        customer={customer}
        market={store.market.code}
        base={store.base}
        languages={store.market.languages.map((l) => ({ code: l.code, name: l.nativeName }))}
        words={words.me}
      />
    </AccountShell>
  );
}
