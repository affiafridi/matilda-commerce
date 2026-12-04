'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import {
  DataTable,
  Drawer,
  PageHeader,
  Section,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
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
] as const;
const CHANNELS = ['EMAIL', 'IN_APP'] as const;
const LANGUAGES = [
  ['en', 'English'],
  ['ar', 'Arabic'],
] as const;
const VARIABLES = ['customerName', 'orderNumber', 'total', 'deliveryDate', 'amount', 'reason'];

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

const tone = (s: string) =>
  ['FAILED', 'DEAD'].includes(s) ? 'FAILED' : s === 'SENT' ? 'ACTIVE' : 'DRAFT';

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

  const rows = EVENTS.flatMap((event) => CHANNELS.map((channel) => ({ event, channel })));

  return (
    <>
      <PageHeader
        title="Messages"
        lede="The emails and in-app messages customers receive about their orders. Until you write your own, a plain built-in wording is used."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Messages" />
      ) : (
        <>
          <Section
            title="Wording"
            description="A new version replaces the live one and earlier versions are kept, so every sent message can be traced. WhatsApp and SMS arrive when a provider is chosen."
          >
            <Toolbar>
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
            </Toolbar>
            <DataTable
              caption="Message wording"
              rows={rows}
              rowKey={(r) => `${r.event}-${r.channel}`}
              loading={templates.isPending}
              error={
                templates.isError
                  ? errorMessage(templates.error, 'We could not load messages.')
                  : null
              }
              empty="No events."
              columns={[
                { id: 'event', header: 'When', cell: (r) => words(r.event) },
                { id: 'channel', header: 'Channel', cell: (r) => words(r.channel) },
                {
                  id: 'source',
                  header: 'Wording',
                  cell: (r) => {
                    const t = current(r.event, r.channel);
                    return t ? `Your version ${t.version}` : 'Built in';
                  },
                },
                {
                  id: 'edit',
                  header: 'Edit',
                  hideHeader: true,
                  className: 'text-end',
                  cell: (r) => (
                    <Button onClick={() => setEditing(r)}>{canManage ? 'Edit' : 'View'}</Button>
                  ),
                },
              ]}
            />
          </Section>

          <Section
            title="What was sent"
            description="Recipients are partly hidden. Messages are kept for 30 days."
          >
            <Toolbar>
              <SelectField
                compact
                label="Status"
                value={logStatus}
                onChange={(e) => setLogStatus(e.target.value)}
              >
                <option value="">All</option>
                {['PENDING', 'SENT', 'FAILED', 'DEAD'].map((s) => (
                  <option key={s} value={s}>
                    {words(s)}
                  </option>
                ))}
              </SelectField>
            </Toolbar>
            <DataTable
              caption="Messages sent"
              rows={log.data?.items}
              rowKey={(r) => r.id}
              loading={log.isPending}
              error={log.isError ? errorMessage(log.error, 'We could not load the log.') : null}
              empty="Nothing sent yet."
              columns={[
                { id: 'at', header: 'Queued', cell: (r) => formatDateTime(r.createdAt) },
                { id: 'event', header: 'Message', cell: (r) => words(r.event) },
                { id: 'channel', header: 'Channel', cell: (r) => words(r.channel) },
                { id: 'to', header: 'To', cell: (r) => r.recipient || '—' },
                {
                  id: 'status',
                  header: 'Status',
                  cell: (r) => (
                    <>
                      <StatusTag value={tone(r.status)} label={words(r.status)} />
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
          </Section>

          {editing && (
            <TemplateDrawer
              key={`${editing.event}-${editing.channel}-${language}`}
              event={editing.event}
              channel={editing.channel}
              language={language}
              canManage={canManage}
              initial={
                current(editing.event, editing.channel) ??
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
  const [preview, setPreview] = useState<{ subject: string | null; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const email = channel === 'EMAIL';

  const show = useMutation({
    mutationFn: () =>
      api.post<{ subject: string | null; body: string }>('templates/preview', {
        subject: email ? subject : null,
        body,
      }),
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
      title={`${words(event)}, ${words(channel)}`}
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
        You can use these placeholders: {VARIABLES.map((v) => `{{${v}}}`).join(', ')}. Nothing else
        is allowed.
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
          <p className="whitespace-pre-wrap">{preview.body}</p>
        </div>
      )}
    </Drawer>
  );
}
