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

const ABOUT: Record<string, string> = {
  brands: 'Names, web addresses and which brand is active',
  markets: 'Countries, currencies, languages and tax',
  branches: 'Locations that prepare and deliver orders',
  'payment-settings': 'Payment gateway account for the chosen brand',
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
  messages: 'Order confirmations and delivery updates',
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
  messages: Mail,
  tracking: BarChart3,
  security: UserCog,
};

const PURPOSE: Record<string, string> = {
  store: 'Who you are and how you get paid',
  delivery: 'Where and when you deliver',
  team: 'Who can sign in and what they can do',
  other: 'What customers receive and what is measured',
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
          label: 'Customer messages and tracking',
          items: [
            ...(held.has('notifications.view')
              ? [{ id: 'messages', label: 'Email and WhatsApp messages', href: '/messages' }]
              : []),
            ...group.items,
          ],
        },
  );
  const wanted = search.trim().toLowerCase();
  const shown = groups
    .map((g) => ({
      ...g,
      items: g.items.filter((i) => `${i.label} ${ABOUT[i.id]}`.toLowerCase().includes(wanted)),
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
          className="grid gap-x-6 gap-y-3 border-t border-line py-5 md:grid-cols-[200px_minmax(0,1fr)]"
        >
          <div>
            <h2 id={`settings-${group.id}`} className="text-sm font-semibold">
              {group.label}
            </h2>
            <p className="mt-0.5 text-[13px] text-muted">{PURPOSE[group.id]}</p>
          </div>
          <ul className="grid gap-2.5 sm:grid-cols-2">
            {group.items.map((item) => {
              const Icon = ICON[item.id] ?? Store;
              return (
                <li key={item.id}>
                  <Link
                    href={item.href}
                    aria-labelledby={`set-${item.id}`}
                    aria-describedby={`set-${item.id}-about`}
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
                      <span id={`set-${item.id}-about`} className="block text-muted">
                        {ABOUT[item.id]}
                      </span>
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
