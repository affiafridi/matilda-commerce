'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, Drawer, Facts, PageHeader, Section, StatusTag } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { money, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { ReasonDrawer, useStaffNames } from './shared';

interface Profile {
  id: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  phone: string | null;
  preferredLanguage: string | null;
  status: string;
  marketing: { consent: boolean; at: string | null; source: string | null };
  deletionRequestedAt: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  notificationPreferences: Array<{ channel: string; enabled: boolean }>;
  notes: Array<{ id: string; staffId: string; body: string; at: string }>;
  orders: Array<{
    id: string;
    number: string;
    status: string;
    paymentStatus: string;
    fulfillmentStatus: string;
    totalMinor: number;
    currency: string;
    placedAt: string;
  }>;
}

/** One customer of the brand: details, consent, internal notes and the orders this staff member may see. */
export function CustomerProfileScreen({ customerId }: { customerId: string }) {
  const { brandId, ready, api } = useBrandApi('customers');
  const { nameOf } = useStaffNames();
  const canEdit = useCan('customers.edit');
  const canNote = useCan('customers.notes');
  const [panel, setPanel] = useState<'edit' | 'note' | null>(null);
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['customers', brandId] });

  const profile = useQuery({
    queryKey: ['customers', brandId, customerId],
    enabled: !!brandId,
    queryFn: () => api.get<Profile>(customerId),
  });
  const c = profile.data;

  return (
    <>
      <PageHeader
        title={c?.fullName ?? 'Customer'}
        crumbs={[{ label: 'Customers', href: '/customers' }, { label: c?.fullName ?? 'Customer' }]}
        actions={
          c && (
            <>
              {canNote && <Button onClick={() => setPanel('note')}>Add a note</Button>}
              {canEdit && (
                <Button variant="primary" onClick={() => setPanel('edit')}>
                  Edit details
                </Button>
              )}
            </>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Customers" />
      ) : profile.isError ? (
        <Alert tone="danger">
          {errorMessage(profile.error, 'We could not load this customer.')}
        </Alert>
      ) : !c ? (
        <p className="text-[13px] text-muted">Loading the customer…</p>
      ) : (
        <>
          <Facts
            items={[
              ['Email', `${c.email}${c.emailVerified ? '' : ' (not verified)'}`],
              ['Phone', c.phone ?? '—'],
              ['Language', c.preferredLanguage ?? '—'],
              ['Status', <StatusTag key="s" value={c.status} />],
              [
                'Marketing',
                c.marketing.consent
                  ? `Opted in${c.marketing.at ? ` on ${formatDateTime(c.marketing.at)}` : ''}`
                  : 'Not opted in',
              ],
              [
                'Messages',
                c.notificationPreferences.length
                  ? c.notificationPreferences
                      .map((p) => `${words(p.channel)} ${p.enabled ? 'on' : 'off'}`)
                      .join(', ')
                  : 'Default settings',
              ],
              ['Joined', formatDateTime(c.createdAt)],
              ['Last sign-in', c.lastLoginAt ? formatDateTime(c.lastLoginAt) : 'Never'],
            ]}
          />
          <div className="mt-6" />
          <Section
            title="Orders"
            description="Only orders you may see in your own markets and branches are listed."
          >
            <DataTable
              caption="Orders of this customer"
              rows={c.orders}
              rowKey={(o) => o.id}
              empty="No orders you can see."
              columns={[
                {
                  id: 'number',
                  header: 'Order',
                  cell: (o) => (
                    <Link href={`/orders/${o.id}`} className="underline-offset-2 hover:underline">
                      {o.number}
                    </Link>
                  ),
                },
                { id: 'at', header: 'Placed', cell: (o) => formatDateTime(o.placedAt) },
                { id: 'status', header: 'Status', cell: (o) => words(o.status) },
                { id: 'payment', header: 'Payment', cell: (o) => words(o.paymentStatus) },
                {
                  id: 'total',
                  header: 'Total',
                  className: 'text-end',
                  cell: (o) => money(o.totalMinor, o.currency),
                },
              ]}
            />
          </Section>
          <Section title="Notes" description="Internal. The customer never sees these.">
            {c.notes.length === 0 ? (
              <p className="text-[13px] text-muted">No notes yet.</p>
            ) : (
              <ul className="space-y-3 text-[13px]">
                {c.notes.map((n) => (
                  <li key={n.id}>
                    <p className="whitespace-pre-wrap">{n.body}</p>
                    <p className="text-xs text-muted">
                      {nameOf(n.staffId)}, {formatDateTime(n.at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <ReasonDrawer
            open={panel === 'note'}
            title="Add a note"
            label="Note"
            help="Kept with your name and the time."
            submitLabel="Add note"
            onClose={() => setPanel(null)}
            onSubmit={async (body) => {
              await api.post(`${customerId}/notes`, { body });
              await refresh();
            }}
          />
          <EditDrawer
            key={`edit-${panel === 'edit'}`}
            open={panel === 'edit'}
            profile={c}
            onClose={() => setPanel(null)}
          />
        </>
      )}
    </>
  );
}

function EditDrawer({
  open,
  profile,
  onClose,
}: {
  open: boolean;
  profile: Profile;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('customers');
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [language, setLanguage] = useState(profile.preferredLanguage ?? '');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      const body = {
        ...(fullName.trim() !== profile.fullName ? { fullName: fullName.trim() } : {}),
        ...(phone.trim() !== (profile.phone ?? '') ? { phone: phone.trim() || null } : {}),
        ...(language.trim() !== (profile.preferredLanguage ?? '')
          ? { preferredLanguage: language.trim() || null }
          : {}),
      };
      if (Object.keys(body).length === 0) throw new Error('Change at least one detail.');
      return api.patch(profile.id, body);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['customers', brandId] });
      onClose();
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });
  return (
    <Drawer
      open={open}
      title="Edit details"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        The email address is the customer&apos;s sign-in and cannot be changed here.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField label="Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
      <TextField label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <TextField
        label="Language"
        help="A code such as en or ar."
        value={language}
        onChange={(e) => setLanguage(e.target.value)}
      />
    </Drawer>
  );
}
