'use client';

import {
  BarChart3,
  Boxes,
  ChevronDown,
  FileText,
  Home,
  Megaphone,
  Menu,
  Package,
  Search,
  Settings,
  ShoppingBag,
  Store,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { type ComponentType, type ReactNode, useEffect, useRef, useState } from 'react';
import {
  heldPermissions,
  stageRoute,
  useAdminContext,
  useAuthSession,
  useResetAuth,
} from '@/lib/auth';
import { http } from '@/lib/http';
import { primaryDomain, useBrandDetails } from '@/lib/brands';
import { type Nav, type NavIcon, activeNav, visibleNav } from '@/lib/nav';
import { Wordmark } from '../auth-card';
import { ScopeProvider, useScope } from '../scope-context';
import { Alert, cx } from '../ui/primitives';
import { GlobalSearch } from './global-search';
import { StoreSwitcher } from './store-switcher';
import { useDismiss } from './use-dismiss';

const ICONS: Record<NavIcon, ComponentType<{ size?: number; 'aria-hidden'?: boolean }>> = {
  home: Home,
  orders: ShoppingBag,
  products: Package,
  inventory: Boxes,
  customers: Users,
  finance: Wallet,
  reports: BarChart3,
  marketing: Megaphone,
  content: FileText,
  seo: Search,
};

/** Gate + frame for every signed-in screen: session check, navigation, scope, account menu. */
export function AppShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const session = useAuthSession();
  const verified = session.data?.stage === 'VERIFIED';
  const context = useAdminContext(verified);
  const [mobileNav, setMobileNav] = useState(false);

  useEffect(() => {
    if (session.isPending) return;
    const route = stageRoute(session.data ?? null);
    if (route) router.replace(`${route}?next=${encodeURIComponent(pathname)}`);
  }, [session.isPending, session.data, router, pathname]);

  if (session.isError) {
    return (
      <div className="mx-auto max-w-md p-8">
        <Alert tone="danger">
          We could not reach the server. Check your connection and reload.
        </Alert>
      </div>
    );
  }
  if (!verified || !session.data || !context.data) {
    return (
      <div className="flex min-h-dvh items-center justify-center" role="status">
        <span className="text-[13px] text-muted">Loading…</span>
      </div>
    );
  }

  const permissions = heldPermissions(context.data);
  const nav = visibleNav(permissions);

  return (
    <ScopeProvider context={context.data}>
      <div className="min-h-dvh [--shell-top:52px]">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:rounded-md focus:border focus:border-line-strong focus:bg-surface focus:px-3 focus:py-2"
        >
          Skip to content
        </a>

        <header className="sticky top-0 z-20 grid h-[var(--shell-top)] grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center bg-chrome text-chrome-ink md:grid-cols-[236px_minmax(0,1fr)_auto]">
          <button
            type="button"
            onClick={() => setMobileNav(true)}
            aria-label="Open navigation"
            className="ms-2 flex size-8 items-center justify-center rounded-md hover:bg-chrome-2 md:hidden"
          >
            <Menu size={18} aria-hidden />
          </button>
          <StoreSwitcher />
          <div className="grid min-w-0 md:px-4">
            <GlobalSearch permissions={permissions} />
          </div>
          <div className="pe-3">
            <AccountMenu name={session.data.fullName} email={session.data.email} />
          </div>
        </header>

        <MobileNav open={mobileNav} onClose={() => setMobileNav(false)}>
          <Sidebar nav={nav} pathname={pathname} onNavigate={() => setMobileNav(false)} />
        </MobileNav>

        <div className="md:grid md:grid-cols-[236px_minmax(0,1fr)]">
          <aside className="sticky top-[var(--shell-top)] hidden h-[calc(100dvh-var(--shell-top))] border-e border-line md:block">
            <Sidebar nav={nav} pathname={pathname} />
          </aside>
          <main id="main" tabIndex={-1} className="min-w-0 px-4 py-5 md:px-5">
            {activeNav(pathname).sectionId === 'settings' && pathname !== '/settings' && (
              <nav aria-label="Breadcrumb" className="mb-1.5 text-[13px] text-muted">
                <Link href="/settings" className="hover:text-ink">
                  Settings
                </Link>
              </nav>
            )}
            {children}
          </main>
        </div>
      </div>
    </ScopeProvider>
  );
}

const LINK = 'flex items-center gap-2.5 rounded-md px-2.5 text-[13px]';

/** The sections of the work, the open section's pages, and Settings at the bottom. */
function Sidebar({
  nav,
  pathname,
  onNavigate,
}: {
  nav: Nav;
  pathname: string;
  onNavigate?: () => void;
}) {
  const active = activeNav(pathname);
  const { scope } = useScope();
  const domain = primaryDomain(useBrandDetails(), scope.brandId);
  const waiting = useNotStarted(nav.sections.some((s) => s.id === 'orders'));
  return (
    <nav aria-label="Main" className="flex h-full flex-col overflow-y-auto px-2 py-2.5">
      <ul className="space-y-0.5">
        {nav.sections.map((section) => {
          const Icon = ICONS[section.icon];
          const open = active.sectionId === section.id;
          const first = section.items[0];
          if (!first) return null;
          const single = section.items.length === 1;
          return (
            <li key={section.id}>
              <Link
                href={first.href}
                aria-current={open ? (single ? 'page' : 'true') : undefined}
                onClick={onNavigate}
                className={cx(
                  LINK,
                  'h-8 font-medium',
                  open
                    ? 'bg-surface text-ink ring-1 ring-line'
                    : 'text-ink-2 hover:bg-sunken hover:text-ink',
                )}
              >
                <Icon size={16} aria-hidden />
                {section.label}
                {section.id === 'orders' && waiting > 0 && (
                  <span
                    aria-hidden
                    title={`${waiting} not started`}
                    className="ms-auto rounded-full bg-sunken px-1.5 text-[11px] text-muted"
                  >
                    {waiting}
                  </span>
                )}
              </Link>
              {open && !single && (
                <ul className="ms-5 mt-0.5 border-s border-line pb-1.5 ps-1.5">
                  {section.items.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        aria-current={active.itemId === item.id ? 'page' : undefined}
                        onClick={onNavigate}
                        className={cx(
                          LINK,
                          'h-7',
                          active.itemId === item.id
                            ? 'bg-sunken font-medium text-ink'
                            : 'text-muted hover:bg-sunken hover:text-ink',
                        )}
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {domain && (
        <div className="mt-4">
          <p className="px-2.5 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted">
            Sales channels
          </p>
          <a
            href={`https://${domain}`}
            target="_blank"
            rel="noreferrer"
            className={cx(LINK, 'h-8 text-ink-2 hover:bg-sunken hover:text-ink')}
          >
            <Store size={16} aria-hidden />
            <span className="truncate">{domain}</span>
          </a>
        </div>
      )}
      {nav.settings.length > 0 && (
        <div className="mt-auto border-t border-line pt-2">
          <Link
            href="/settings"
            aria-current={active.sectionId === 'settings' ? 'true' : undefined}
            onClick={onNavigate}
            className={cx(
              LINK,
              'h-8 font-medium',
              active.sectionId === 'settings'
                ? 'bg-surface text-ink ring-1 ring-line'
                : 'text-ink-2 hover:bg-sunken hover:text-ink',
            )}
          >
            <Settings size={16} aria-hidden />
            Settings
          </Link>
        </div>
      )}
    </nav>
  );
}

/** Today's orders nobody has started, from the same overview Home uses. */
function useNotStarted(allowed: boolean): number {
  const { scope, key } = useScope();
  const query = useQuery({
    queryKey: ['nav', 'not-started', key],
    enabled: allowed && !!scope.brandId,
    refetchInterval: 60_000,
    queryFn: () =>
      http.get<{ attention: { notStarted: number } }>(
        `/admin/brands/${scope.brandId}/overview` +
          (scope.branchId ? `?branchId=${scope.branchId}` : ''),
      ),
  });
  return query.data?.attention?.notStarted ?? 0;
}

function MobileNav({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    else if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      aria-label="Navigation"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className="m-0 h-dvh max-h-dvh w-72 max-w-[85vw] border-e border-line bg-canvas p-0 text-ink md:hidden"
    >
      <div className="flex h-12 items-center justify-between border-b border-line px-4">
        <Wordmark />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close navigation"
          className="flex size-8 items-center justify-center rounded-md hover:bg-sunken"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="h-[calc(100dvh-3rem)]">{children}</div>
    </dialog>
  );
}

function AccountMenu({ name, email }: { name: string; email: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const resetAuth = useResetAuth();

  useDismiss(open, root, trigger, () => setOpen(false));

  async function signOut() {
    try {
      await http.post('/admin/auth/logout', {}, { redirectOn401: false });
    } catch {
      // Already signed out is fine.
    }
    resetAuth('/sign-in');
  }

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-label={name}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex h-8 items-center gap-2 rounded-md px-1.5 text-[13px] hover:bg-chrome-2"
      >
        <span
          aria-hidden
          className="flex size-6 items-center justify-center rounded-full bg-chrome-ink text-[11px] font-semibold text-chrome"
        >
          {name
            .split(/\s+/)
            .slice(0, 2)
            .map((w) => w.charAt(0).toUpperCase())
            .join('')}
        </span>
        <span className="hidden max-w-[10rem] truncate md:block">{name}</span>
        <ChevronDown size={14} aria-hidden className="hidden md:block" />
      </button>
      {open && (
        <div className="absolute end-0 top-10 z-20 w-60 rounded-lg border border-line bg-surface py-1 text-ink shadow-pop">
          <div className="border-b border-line px-3 pb-2 pt-1">
            <p className="truncate text-[13px] font-medium">{name}</p>
            <p className="truncate text-xs text-muted">{email}</p>
          </div>
          <Link
            href="/account/security"
            onClick={() => setOpen(false)}
            className="block px-3 py-2 text-[13px] hover:bg-sunken"
          >
            Security
          </Link>
          <button
            type="button"
            onClick={signOut}
            className="block w-full px-3 py-2 text-start text-[13px] hover:bg-sunken"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
