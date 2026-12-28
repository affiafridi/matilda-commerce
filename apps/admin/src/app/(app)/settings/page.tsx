'use client';

import {
  Ban,
  BarChart3,
  CalendarDays,
  ChevronRight,
  Clock,
  CreditCard,
  Globe,
  ListChecks,
  Mail,
  Map,
  MapPin,
  ScrollText,
  Shield,
  Split,
  Store,
  ToggleRight,
  Truck,
  UserCog,
  Users,
} from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import { PageHeader } from '@/components/ui/kit';
import { FIELD_CONTROL, cx } from '@/components/ui/primitives';
import { heldPermissions, useAdminContext } from '@/lib/auth';
import { visibleNav } from '@/lib/nav';

/** What each setting is for: shown under its name and matched by the settings search. */
const KEYWORDS: Record<string, string> = {
  brands: 'Names, web addresses and which brand is active',
  markets: 'Countries, currencies, languages and time zone',
  branches: 'Locations that prepare and deliver orders',
  'payment-settings': 'Card payments and cash on delivery for each market',
  'delivery-zones': 'Which cities and areas each branch delivers to',
  'delivery-methods': 'Delivery charges, free-delivery amount, pickup',
  'delivery-slots': 'Slots, same-day cutoff, closed days',
  'delivery-restrictions': 'Products that cannot go to some areas or days',
  'delivery-calendar': 'Holidays and special opening hours',
  'delivery-assignment': 'How an order is given to a branch',
  'delivery-setup': 'What is still needed before delivery works',
  employees: 'Invite staff and choose where they can work',
  roles: 'What each role is allowed to do',
  audit: 'Every change, who made it and when',
  messages: 'The text of order, account and team emails, and what was sent',
  features: 'Switch website features such as reviews on or off for a brand',
  email: 'SMTP mail server, sender address, logo and who gets order alerts',
  tracking: 'Analytics tags and the consent banner',
  security: 'Password, two-step sign-in and sessions',
};

const ICON: Record<string, typeof Store> = {
  brands: Store,
  markets: Globe,
  branches: MapPin,
  'payment-settings': CreditCard,
  'delivery-zones': Map,
  'delivery-methods': Truck,
  'delivery-slots': Clock,
  'delivery-restrictions': Ban,
  'delivery-calendar': CalendarDays,
  'delivery-assignment': Split,
  'delivery-setup': ListChecks,
  employees: Users,
  roles: Shield,
  audit: ScrollText,
  messages: ScrollText,
  email: Mail,
  features: ToggleRight,
  tracking: BarChart3,
  security: UserCog,
};

/** One place for everything that is set up once: store, delivery, team and the rest. */
export default function SettingsPage() {
  const context = useAdminContext(true);
  const held = heldPermissions(context.data);
  const [search, setSearch] = useState('');
  const groups = visibleNav(held).settings.map((group) =>
    group.id !== 'other'
      ? group
      : {
          ...group,
          label: 'Email, messages and tracking',
          items: [
            ...(held.has('notifications.view')
              ? [{ id: 'messages', label: 'Email wording and sent log', href: '/messages' }]
              : []),
            ...group.items,
          ],
        },
  );
  const wanted = search.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => `${i.label} ${KEYWORDS[i.id]}`.toLowerCase().includes(wanted)),
    }))
    .filter((g) => g.items.length > 0);
  return (
    <div>
      <PageHeader
        title="Settings"
        actions={
          <input
            type="search"
            aria-label="Search settings"
            placeholder="Search settings"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cx(FIELD_CONTROL, 'w-64 border-line-strong')}
          />
        }
      />
      {shown.length === 0 && (
        <p role="status" className="text-[13px] text-muted">
          No setting matches “{search.trim()}”.
        </p>
      )}
      {shown.map((group) => (
        <section
          key={group.id}
          aria-labelledby={`settings-${group.id}`}
          className="grid gap-x-6 gap-y-3 border-t border-line py-5 md:grid-cols-[180px_minmax(0,1fr)]"
        >
          <h2 id={`settings-${group.id}`} className="pt-3 text-sm font-semibold">
            {group.label}
          </h2>
          <ul className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {group.items.map((item) => {
              const Icon = ICON[item.id] ?? Store;
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-labelledby={`set-${item.id}`}
                    aria-describedby={KEYWORDS[item.id] ? `set-${item.id}-about` : undefined}
                    className="flex h-full items-center gap-3 rounded-lg border border-line bg-surface p-3 text-[13px] hover:border-line-strong hover:shadow-pop"
                  >
                    <span
                      aria-hidden
                      className="grid size-9 shrink-0 place-items-center rounded-md bg-sunken"
                    >
                      <Icon size={17} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span id={`set-${item.id}`} className="block font-semibold">
                        {item.label}
                      </span>
                      {KEYWORDS[item.id] && (
                        <span
                          id={`set-${item.id}-about`}
                          className="mt-0.5 block text-xs leading-snug text-muted"
                        >
                          {KEYWORDS[item.id]}
                        </span>
                      )}
                    </span>
                    <ChevronRight size={15} aria-hidden className="shrink-0 text-muted" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
