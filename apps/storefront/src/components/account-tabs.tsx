'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { csrfToken } from '@/lib/csrf';

/** Orders, details and addresses, and a way out. The tab of the page being read is marked. */
export function AccountTabs({
  base,
  market,
  words,
}: {
  base: string;
  market: string;
  words: { orders: string; details: string; addresses: string; signOut: string };
}) {
  const path = usePathname();
  const [busy, setBusy] = useState(false);
  const here = (suffix: string) =>
    suffix === ''
      ? path === `${base}/account` || path.startsWith(`${base}/account/orders`)
      : path.startsWith(`${base}/account/${suffix}`);

  async function signOut() {
    setBusy(true);
    await fetch(`/api/v1/customer/auth/logout?market=${market}`, {
      method: 'POST',
      headers: { 'X-CSRF-Token': csrfToken() },
    }).catch(() => undefined);
    window.location.assign(`${base}/account`);
  }

  const tab = (suffix: string, label: string) => (
    <Link
      href={`${base}/account${suffix && `/${suffix}`}`}
      aria-current={here(suffix) ? 'page' : undefined}
    >
      {label}
    </Link>
  );
  return (
    <nav className="tabs" aria-label={words.orders}>
      {tab('', words.orders)}
      {tab('details', words.details)}
      {tab('addresses', words.addresses)}
      <button type="button" onClick={() => void signOut()} disabled={busy}>
        {words.signOut}
      </button>
    </nav>
  );
}
