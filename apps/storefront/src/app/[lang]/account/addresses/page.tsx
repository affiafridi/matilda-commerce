import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AccountShell } from '@/components/account-shell';
import { AddressBook, type SavedAddress } from '@/components/address-book';
import { customerApi, requireCustomer } from '@/lib/customer';
import { api, getStore } from '@/lib/server';
import { meWords } from '@/lib/words';

type Props = { params: Promise<{ lang: string }> };

export const metadata: Metadata = { title: 'Addresses', robots: { index: false, follow: false } };

export default async function Page({ params }: Props) {
  const store = await getStore((await params).lang);
  await requireCustomer(store);
  const words = meWords(store);
  if (!words) notFound();
  const [saved, areas] = await Promise.all([
    customerApi<{ items: SavedAddress[] }>('/customer/addresses'),
    api<{ items: Array<{ id: string; name: string }> }>('/delivery/areas', store.query),
  ]);
  return (
    <AccountShell store={store} words={words.me}>
      <AddressBook
        addresses={saved?.items ?? []}
        areas={areas?.items ?? []}
        market={store.market.code}
        words={words.me}
      />
    </AccountShell>
  );
}
