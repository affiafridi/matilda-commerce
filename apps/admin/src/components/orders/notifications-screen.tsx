'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  DataTable,
  Drawer,
  PageHeader,
  SelectField,
  StatusTag,
  ViewTabs,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { http } from '@/lib/http';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { TextAreaField } from './shared';

const EVENTS = [
  'ORDER_CONFIRMED',
  'PAYMENT_RECEIVED',
  'PAYMENT_FAILED',
  'ORDER_CANCELLED',
  'PRODUCTION_STARTED',
  'ORDER_READY',
  'OUT_FOR_DELIVERY',
  'ORDER_DELIVERED',
  'DELIVERY_FAILED',
  'REFUND_REQUESTED',
  'REFUND_COMPLETED',
  'DOCUMENT_ISSUED',
  'ACCOUNT_VERIFY_EMAIL',
  'ACCOUNT_ALREADY_EXISTS',
  'ACCOUNT_WELCOME',
  'ACCOUNT_PASSWORD_RESET',
  'ACCOUNT_PASSWORD_CHANGED',
  'ACCOUNT_DELETION_REQUESTED',
  'STAFF_NEW_ORDER',
  'STAFF_ORDER_CANCELLED',
  'STAFF_PAYMENT_FAILED',
  'STAFF_REFUND_REQUESTED',
] as const;
const INFO: Record<string, [string, string, string]> = {
  ORDER_CONFIRMED: ['Order confirmed', 'Customer', 'Sent when the order is placed and confirmed.'],
  PAYMENT_RECEIVED: ['Payment received', 'Customer', 'Sent when the payment goes through.'],
  PAYMENT_FAILED: ['Payment failed', 'Customer', 'Sent when a payment does not go through.'],
  ORDER_CANCELLED: ['Order cancelled', 'Customer', 'Sent when the order is cancelled.'],
  PRODUCTION_STARTED: [
    'Preparing the order',
    'Customer',
    'Sent when the kitchen or studio starts.',
  ],
  ORDER_READY: ['Order ready', 'Customer', 'Sent when the order is ready.'],
  OUT_FOR_DELIVERY: ['Out for delivery', 'Customer', 'Sent when the driver leaves.'],
  ORDER_DELIVERED: ['Delivered', 'Customer', 'Sent when the order is delivered.'],
  DELIVERY_FAILED: ['Delivery problem', 'Customer', 'Sent when a delivery could not be completed.'],
  REFUND_REQUESTED: ['Refund requested', 'Customer', 'Sent when a refund is started.'],
  REFUND_COMPLETED: ['Refund completed', 'Customer', 'Sent when the money is returned.'],
  DOCUMENT_ISSUED: ['Invoice or document ready', 'Customer', 'Sent when an invoice is issued.'],
  ACCOUNT_VERIFY_EMAIL: [
    'Confirm your email',
    'Account',
    'Sent after sign-up, with the confirm button.',
  ],
  ACCOUNT_ALREADY_EXISTS: [
    'Account already exists',
    'Account',
    'Sent when someone signs up with an email already used.',
  ],
  ACCOUNT_WELCOME: ['Welcome', 'Account', 'Sent once the email is confirmed.'],
  ACCOUNT_PASSWORD_RESET: [
    'Reset your password',
    'Account',
    'Sent when someone presses Forgot password.',
  ],
  ACCOUNT_PASSWORD_CHANGED: ['Password changed', 'Account', 'Sent after a password is changed.'],
  ACCOUNT_DELETION_REQUESTED: [
    'Account deletion requested',
    'Account',
    'Sent when a customer asks to delete their account.',
  ],
  STAFF_NEW_ORDER: [
    'New order alert',
    'Your team',
    'Goes to the addresses set in Email, Order alerts.',
  ],
  STAFF_ORDER_CANCELLED: [
    'Order cancelled alert',
    'Your team',
    'Goes to the addresses set in Email, Order alerts.',
  ],
  STAFF_PAYMENT_FAILED: [
    'Payment failed alert',
    'Your team',
    'Goes to the addresses set in Email, Order alerts.',
  ],
  STAFF_REFUND_REQUESTED: [
    'Refund requested alert',
    'Your team',
    'Goes to the addresses set in Email, Order alerts.',
  ],
};
const GROUPS = [
  ['Customer', 'Order updates', 'What customers receive as their order moves along.'],
  ['Account', 'Account emails', 'Sign-up, passwords and account changes.'],
  [
    'Your team',
    'Alerts to your team',
    'Short notices to staff. Choose who receives them under Email, Order alerts.',
  ],
] as const;
const CHANNELS = ['EMAIL', 'IN_APP'] as const;
const LANGUAGES = [
  ['en', 'English'],
  ['ar', 'Arabic'],
] as const;
const VARIABLES = [
  'customerName',
  'orderNumber',
  'total',
  'deliveryDate',
  'amount',
  'reason',
  'brandName',
  'link',
  'expires',
];

interface Template {
  id: string;
  marketId: string | null;
  event: string;
  channel: string;
  language: string;
  version: number;
  subject: string | null;
  body: string;
  status: string;
}
interface TemplateList {
  items: Template[];
  defaults: Record<string, { subject: string | null; body: string }>;
  defaultsAr?: Record<string, { subject: string | null; body: string }>;
}
interface LogRow {
  id: string;
  event: string;
  channel: string;
  status: string;
  attempts: number;
  lastError: string | null;
  orderId: string | null;
  recipient: string;
  createdAt: string;
  sentAt: string | null;
}

/** The words of the messages customers receive, per event, channel and language, and a log of what was sent. */
export function NotificationsScreen() {
  const { brandId, ready, api } = useBrandApi('notifications');
  const canManage = useCan('notifications.manage');
  const [language, setLanguage] = useState('en');
  const [logStatus, setLogStatus] = useState('');
  const [editing, setEditing] = useState<{ event: string; channel: string } | null>(null);

  const templates = useQuery({
    queryKey: ['notifications', brandId, 'templates'],
    enabled: !!brandId,
    queryFn: () => api.get<TemplateList>('templates'),
  });
  const log = useQuery({
    queryKey: ['notifications', brandId, 'log', logStatus],
    enabled: !!brandId,
    queryFn: () => api.get<{ items: LogRow[] }>(`log${logStatus ? `?status=${logStatus}` : ''}`),
  });

  /** The live brand-wide text: the highest active version, else the built-in wording. */
  const current = (event: string, channel: string) => {
    const live = (templates.data?.items ?? [])
      .filter(
        (t) =>
          t.event === event &&
          t.channel === channel &&
          t.language === language &&
          t.marketId === null &&
          t.status === 'ACTIVE',
      )
      .sort((a, b) => b.version - a.version)[0];
    return live ?? null;
  };

  const [tab, setTab] = useState('wording');
  const tabs = (
    <ViewTabs
      label="Messages views"
      views={[
        { id: 'wording', label: 'Message text' },

        { id: 'sent', label: 'Sent' },
      ]}
      value={tab}
      onChange={setTab}
    />
  );
  const rows = EVENTS.map((event) => ({ event }));
  const emailOnly = (event: string) => /^(ACCOUNT|STAFF)_/.test(event);

  return (
    <>
      <PageHeader title="Messages" />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Messages" />
      ) : (
        <>
          {tab === 'wording' ? (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                {tabs}
                <SelectField
                  compact
                  label="Language"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                >
                  {LANGUAGES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </SelectField>
              </div>
              {templates.isError && (
                <Alert tone="danger" className="mb-4">
                  {errorMessage(templates.error, 'We could not load messages.')}
                </Alert>
              )}
              {GROUPS.map(([who, title, help]) => (
                <div key={who} className="mb-5">
                  <h2 className="text-sm font-semibold text-ink">{title}</h2>
                  <p className="mb-2 mt-0.5 text-xs text-muted">{help}</p>
                  <DataTable
                    caption={title}
                    rows={rows.filter((r) => INFO[r.event]?.[1] === who)}
                    rowKey={(r) => r.event}
                    loading={templates.isPending}
                    empty="Nothing here."
                    columns={[
                      {
                        id: 'event',
                        header: 'Message',
                        cell: (r) => (
                          <>
                            <span className="font-medium">
                              {INFO[r.event]?.[0] ?? words(r.event)}
                            </span>
                            <span className="block text-xs text-muted">{INFO[r.event]?.[2]}</span>
                          </>
                        ),
                      },
                      ...CHANNELS.map((channel) => ({
                        id: channel,
                        header: channel === 'EMAIL' ? 'Email text' : 'On-site notice',
                        cell: (r: { event: string }) => {
                          if (channel === 'IN_APP' && emailOnly(r.event)) {
                            return <span className="text-muted">—</span>;
                          }
                          const t = current(r.event, channel);
                          return (
                            <div className="flex items-center gap-2">
                              <span className="text-xs text-muted">
                                {t ? 'Edited' : 'Standard'}
                              </span>
                              <Button
                                variant="quiet"
                                size="sm"
                                className="font-semibold underline underline-offset-4"
                                onClick={() => setEditing({ event: r.event, channel })}
                              >
                                {canManage ? 'Edit' : 'View'}
                              </Button>
                            </div>
                          );
                        },
                      })),
                    ]}
                  />
                </div>
              ))}
            </>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                {tabs}
                <SelectField
                  compact
                  label="Status"
                  value={logStatus}
                  onChange={(e) => setLogStatus(e.target.value)}
                >
                  <option value="">All</option>
                  {['PENDING', 'SENT', 'FAILED', 'DEAD'].map((st) => (
                    <option key={st} value={st}>
                      {words(st)}
                    </option>
                  ))}
                </SelectField>
              </div>
              <DataTable
                caption="Messages sent"
                rows={log.data?.items}
                rowKey={(r) => r.id}
                loading={log.isPending}
                error={log.isError ? errorMessage(log.error, 'We could not load the log.') : null}
                empty="Nothing sent yet."
                columns={[
                  { id: 'at', header: 'Queued', cell: (r) => formatDateTime(r.createdAt) },
                  {
                    id: 'event',
                    header: 'Message',
                    cell: (r) => INFO[r.event]?.[0] ?? words(r.event),
                  },
                  {
                    id: 'channel',
                    header: 'Sent by',
                    cell: (r) => (r.channel === 'EMAIL' ? 'Email' : 'On-site notice'),
                  },
                  { id: 'to', header: 'To', cell: (r) => r.recipient || '—' },
                  {
                    id: 'status',
                    header: 'Status',
                    cell: (r) => (
                      <>
                        <StatusTag value={r.status} label={words(r.status)} />
                        {r.lastError && (
                          <span className="block text-xs text-muted">{r.lastError}</span>
                        )}
                      </>
                    ),
                  },
                  {
                    id: 'order',
                    header: 'Order',
                    cell: (r) =>
                      r.orderId ? (
                        <Link
                          href={`/orders/${r.orderId}`}
                          className="underline-offset-2 hover:underline"
                        >
                          Open
                        </Link>
                      ) : (
                        '—'
                      ),
                  },
                ]}
              />
            </>
          )}

          {editing && (
            <TemplateDrawer
              key={`${editing.event}-${editing.channel}-${language}`}
              event={editing.event}
              channel={editing.channel}
              language={language}
              canManage={canManage}
              initial={
                current(editing.event, editing.channel) ??
                (language === 'ar' ? templates.data?.defaultsAr?.[editing.event] : undefined) ??
                templates.data?.defaults[editing.event] ?? { subject: null, body: '' }
              }
              onClose={() => setEditing(null)}
            />
          )}
        </>
      )}
    </>
  );
}

function TemplateDrawer({
  event,
  channel,
  language,
  canManage,
  initial,
  onClose,
}: {
  event: string;
  channel: string;
  language: string;
  canManage: boolean;
  initial: { subject: string | null; body: string };
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('notifications');
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState(initial.subject ?? '');
  const [body, setBody] = useState(initial.body);
  const [preview, setPreview] = useState<{
    subject: string | null;
    body: string;
    html?: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const email = channel === 'EMAIL';

  const show = useMutation({
    mutationFn: async () => {
      const plain = await api.post<{ subject: string | null; body: string }>('templates/preview', {
        subject: email ? subject : null,
        body,
      });
      if (!email) return plain;
      // The finished page, as the customer will see it.
      const page = await http.post<{ html: string }>(`/admin/brands/${brandId}/email/preview`, {
        subject,
        body,
        language,
      });
      return { ...plain, html: page.html };
    },
    onSuccess: (r) => {
      setError(null);
      setPreview(r);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const save = useMutation({
    mutationFn: () =>
      api.post('templates', {
        event,
        channel,
        language,
        marketId: null,
        subject: email ? subject : null,
        body,
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications', brandId] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Drawer
      open
      title={`${INFO[event]?.[0] ?? words(event)} (${channel === 'EMAIL' ? 'email' : 'on-site notice'})`}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Close</Button>
          <Button busy={show.isPending} onClick={() => show.mutate()}>
            Preview
          </Button>
          {canManage && (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save new version
            </Button>
          )}
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        Placeholders fill in real details when the email is sent:{' '}
        {VARIABLES.map((v) => `{{${v}}}`).join(', ')}. To add a button, write a line like{' '}
        {'[Button text]({{link}})'}. Press Preview to see the finished email.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {email && (
        <TextField
          label="Subject"
          value={subject}
          disabled={!canManage}
          onChange={(e) => setSubject(e.target.value)}
        />
      )}
      <TextAreaField
        label="Message"
        rows={8}
        value={body}
        disabled={!canManage}
        onChange={(e) => setBody(e.target.value)}
      />
      {preview && (
        <div className="mt-5 rounded-md border border-line bg-sunken p-3 text-[13px]">
          <p className="mb-1 text-xs text-muted">Preview with sample values</p>
          {preview.subject && <p className="font-medium">{preview.subject}</p>}
          {preview.html ? (
            <iframe
              title="Email preview"
              sandbox=""
              srcDoc={preview.html}
              className="mt-2 h-[420px] w-full rounded border border-line bg-white"
            />
          ) : (
            <p className="whitespace-pre-wrap">{preview.body}</p>
          )}
        </div>
      )}
    </Drawer>
  );
}
