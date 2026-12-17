import type { ReactNode } from 'react';
import type { Store } from '@/lib/server';
import type { MeWords } from '@/lib/words';
import { AccountTabs } from './account-tabs';
import '@/styles/account-area.css';

/** The frame of every signed-in account page: the title, the tabs, then the page. */
export function AccountShell({
  store,
  words,
  children,
}: {
  store: Store;
  words: MeWords['me'];
  children: ReactNode;
}) {
  return (
    <div className="me">
      <div className="bar">
        <h1>{words.mine}</h1>
        <AccountTabs
          base={store.base}
          market={store.market.code}
          words={{
            orders: words.n1,
            details: words.n2,
            addresses: words.n3,
            signOut: words.n4,
          }}
        />
      </div>
      <section className="on">{children}</section>
    </div>
  );
}
