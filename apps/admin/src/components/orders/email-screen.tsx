'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useId, useState } from 'react';
import { Fields, PageHeader, Section, SelectField, ViewTabs } from '@/components/ui/kit';
import { Alert, Button, TextField, cx } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { problemText } from '@/lib/content';
import { formatDateTime } from '@/lib/forms';
import { http } from '@/lib/http';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { TextAreaField } from './shared';

interface Settings {
  configured: boolean;
  enabled: boolean;
  smtpHost?: string;
  smtpPort?: number;
  smtpSecure?: boolean;
  smtpUsername?: string | null;
  hasPassword?: boolean;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string | null;
  logoUrl?: string | null;
  accentColor?: string | null;
  footerText?: string | null;
  lastTestAt?: string | null;
  lastTestOk?: boolean | null;
  lastTestError?: string | null;
}
interface Alerts {
  alerts: Array<{ event: string; emails: string[] }>;
}

const ALERT_LABELS: Record<string, string> = {
  STAFF_NEW_ORDER: 'A new order is confirmed',
  STAFF_ORDER_CANCELLED: 'An order is cancelled',
  STAFF_PAYMENT_FAILED: 'A payment fails',
  STAFF_REFUND_REQUESTED: 'A refund is requested',
};

const PROVIDERS = [
  {
    id: 'gmail',
    name: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com',
    port: 587,
    hint: 'Username is your full Gmail address. For the password, create an "App password" in your Google account (your normal password will not work).',
  },
  {
    id: 'outlook',
    name: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    hint: 'Username is your full email address. SMTP sending must be allowed for the mailbox.',
  },
  {
    id: 'zoho',
    name: 'Zoho Mail',
    host: 'smtp.zoho.com',
    port: 465,
    hint: 'Username is your full Zoho address. Use an app-specific password if you use two-step sign-in.',
  },
  {
    id: 'sendgrid',
    name: 'SendGrid',
    host: 'smtp.sendgrid.net',
    port: 587,
    hint: 'Username is the word apikey. The password is your SendGrid API key.',
  },
];

/** Where email goes out from, how it looks, and who is told about orders. */
export function EmailScreen() {
  const { brandId, ready } = useBrandApi('email');
  const [tab, setTab] = useState('brand');
  const tabs = (
    <ViewTabs
      label="Email views"
      views={[
        { id: 'brand', label: 'SMTP settings' },
        { id: 'alerts', label: 'Order alerts' },
        { id: 'platform', label: 'Default sender' },
      ]}
      value={tab}
      onChange={setTab}
    />
  );
  return (
    <>
      <PageHeader
        title="Email"
        lede="The mail account that order, account and team emails are sent from, and which staff are told about new orders and problems."
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        {tabs}
        <Link
          href="/messages"
          className="text-[13px] text-muted underline underline-offset-4 hover:text-ink"
        >
          Edit what the emails say
        </Link>
      </div>
      <div>
        {tab === 'platform' ? (
          <Connection key="platform" platform brandId={null} />
        ) : !brandId ? (
          <NeedsBrand ready={ready} what="Email settings" />
        ) : tab === 'alerts' ? (
          <AlertsForm key={brandId} brandId={brandId} />
        ) : (
          <Connection key={brandId} platform={false} brandId={brandId} />
        )}
      </div>
    </>
  );
}

function Connection({ platform, brandId }: { platform: boolean; brandId: string | null }) {
  const canManage = useCan('email.manage');
  const queryClient = useQueryClient();
  const base = platform ? '/admin/email/platform' : `/admin/brands/${brandId}/email/settings`;
  const key = ['email-settings', platform ? 'platform' : brandId];
  const query = useQuery({
    queryKey: key,
    queryFn: () => http.get<Settings>(base),
    refetchOnWindowFocus: false,
  });
  if (query.isError) return <Alert tone="danger">{problemText(query.error)}</Alert>;
  if (!query.data) return null;
  return (
    <ConnectionForm
      key={`${query.dataUpdatedAt}`}
      initial={query.data}
      platform={platform}
      canManage={canManage}
      save={async (body) => {
        await http.put(base, body);
        await queryClient.invalidateQueries({ queryKey: key });
      }}
      test={(to) => http.post<{ ok: boolean; error: string | null }>(`${base}/test`, { to })}
      reload={() => queryClient.invalidateQueries({ queryKey: key })}
    />
  );
}

function ConnectionForm({
  initial,
  platform,
  canManage,
  save,
  test,
  reload,
}: {
  initial: Settings;
  platform: boolean;
  canManage: boolean;
  save: (body: unknown) => Promise<void>;
  test: (to: string) => Promise<{ ok: boolean; error: string | null }>;
  reload: () => Promise<unknown>;
}) {
  const [host, setHost] = useState(initial.smtpHost ?? '');
  const [port, setPort] = useState(String(initial.smtpPort ?? 587));
  const [secure, setSecure] = useState(initial.smtpSecure ?? false);
  const [username, setUsername] = useState(initial.smtpUsername ?? '');
  const [password, setPassword] = useState('');
  const [fromName, setFromName] = useState(initial.fromName ?? '');
  const [fromEmail, setFromEmail] = useState(initial.fromEmail ?? '');
  const [replyTo, setReplyTo] = useState(initial.replyTo ?? '');
  const [logoUrl, setLogoUrl] = useState(initial.logoUrl ?? '');
  const [accent, setAccent] = useState(initial.accentColor ?? '');
  const [footer, setFooter] = useState(initial.footerText ?? '');
  const [testTo, setTestTo] = useState('');
  const known = PROVIDERS.find((p) => p.host === (initial.smtpHost ?? ''));
  const [provider, setProvider] = useState(known?.id ?? (initial.smtpHost ? 'other' : ''));
  const [savedOk, setSavedOk] = useState(false);
  const pick = (id: string) => {
    setProvider(id);
    const p = PROVIDERS.find((x) => x.id === id);
    if (p) {
      setHost(p.host);
      setPort(String(p.port));
      setSecure(p.port === 465);
    }
  };
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ ok: boolean; error: string | null } | null>(null);

  const saving = useMutation({
    mutationFn: () =>
      save({
        enabled: true,
        smtpHost: host.trim(),
        smtpPort: Number(port),
        smtpSecure: secure,
        smtpUsername: username.trim() || null,
        smtpPassword: password || undefined,
        fromName: fromName.trim(),
        fromEmail: fromEmail.trim(),
        replyTo: replyTo.trim() || null,
        logoUrl: logoUrl.trim() || null,
        accentColor: accent.trim() || null,
        footerText: footer.trim() || null,
      }),
    onSuccess: () => {
      setError(null);
      setSavedOk(true);
    },
    onError: (e) => {
      setSavedOk(false);
      setError(problemText(e));
    },
  });
  const testing = useMutation({
    mutationFn: () => test(testTo.trim()),
    onSuccess: async (r) => {
      setResult(r);
      await reload();
    },
    onError: (e) => setError(problemText(e)),
  });
  const off = !canManage;

  return (
    <>
      {platform && (
        <Alert tone="info" className="mb-4">
          This sender is used for staff emails (invitations, password resets) and for any brand that
          has no sender of its own.
        </Alert>
      )}
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      {!initial.configured && (
        <Alert tone="info" className="mb-4">
          Email is not set up yet. Fill in the SMTP settings below and press Save. Until then,
          customers do not receive any email.
        </Alert>
      )}
      <div className="grid items-start gap-x-4 lg:grid-cols-2">
        <Section
          title="SMTP settings"
          description="SMTP is the mail server that sends your emails. Choose your provider and we fill in the details."
        >
          <SelectField
            label="Email provider"
            value={provider}
            disabled={off}
            onChange={(e) => pick(e.target.value)}
          >
            <option value="">Choose…</option>
            {PROVIDERS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="other">Other (I have the details)</option>
          </SelectField>
          {provider && provider !== 'other' && (
            <p className="mt-2 text-xs text-muted">
              {PROVIDERS.find((p) => p.id === provider)?.hint}
            </p>
          )}
          {provider === 'other' && (
            <Fields>
              <TextField
                label="Server (for example smtp.example.com)"
                value={host}
                disabled={off}
                onChange={(e) => setHost(e.target.value)}
              />
              <TextField
                label="Port (587 or 465)"
                inputMode="numeric"
                value={port}
                disabled={off}
                onChange={(e) => {
                  setPort(e.target.value);
                  setSecure(e.target.value.trim() === '465');
                }}
              />
            </Fields>
          )}
        </Section>
        <Section
          title="SMTP login"
          description="The username and password your provider gave you for sending."
        >
          <Fields>
            <TextField
              label="Username"
              autoComplete="off"
              value={username}
              disabled={off}
              onChange={(e) => setUsername(e.target.value)}
            />
            <TextField
              label="Password"
              type="password"
              autoComplete="new-password"
              help={
                initial.hasPassword ? 'A password is saved. Leave empty to keep it.' : undefined
              }
              value={password}
              disabled={off}
              onChange={(e) => setPassword(e.target.value)}
            />
          </Fields>
        </Section>
        <Section title="Sender" description="What customers see in their inbox.">
          <Fields>
            <TextField
              label="Name (for example Matilda Flower)"
              value={fromName}
              disabled={off}
              onChange={(e) => setFromName(e.target.value)}
            />
            <TextField
              label="Email address"
              type="email"
              value={fromEmail}
              disabled={off}
              onChange={(e) => setFromEmail(e.target.value)}
            />
          </Fields>
        </Section>
        <details className="section-panel mb-4 rounded-lg border border-line bg-surface">
          <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-ink">
            Make it look like your brand (optional)
          </summary>
          <div className="px-4 pb-4">
            <Fields>
              <TextField
                label="Reply-to address"
                type="email"
                value={replyTo}
                disabled={off}
                onChange={(e) => setReplyTo(e.target.value)}
              />
              <TextField
                label="Logo web address (starts with https://)"
                value={logoUrl}
                disabled={off}
                onChange={(e) => setLogoUrl(e.target.value)}
              />
              <TextField
                label="Button colour (like #154D3F)"
                value={accent}
                disabled={off}
                onChange={(e) => setAccent(e.target.value)}
              />
            </Fields>
            <TextAreaField
              label="Text at the bottom of every email"
              rows={3}
              value={footer}
              disabled={off}
              onChange={(e) => setFooter(e.target.value)}
            />
          </div>
        </details>
      </div>
      {canManage && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <Button variant="primary" busy={saving.isPending} onClick={() => saving.mutate()}>
            Save email settings
          </Button>
          {savedOk && <span className="text-sm text-muted">Saved. Now send a test below.</span>}
        </div>
      )}
      {initial.configured && canManage && (
        <Section
          title="Send a test"
          description="We send a short message to the address you type, so you can see it works."
        >
          <div className="flex flex-wrap items-end gap-2">
            <TextField
              label="Send to"
              type="email"
              value={testTo}
              onChange={(e) => setTestTo(e.target.value)}
            />
            <Button
              busy={testing.isPending}
              disabled={!testTo.trim()}
              onClick={() => testing.mutate()}
            >
              Send test email
            </Button>
          </div>
          {result && (
            <Alert tone={result.ok ? 'ok' : 'danger'} className="mt-3">
              {result.ok ? 'The test email was accepted by the mail server.' : result.error}
            </Alert>
          )}
          {!result && initial.lastTestAt && (
            <p className="mt-3 text-xs text-muted">
              Last test {formatDateTime(initial.lastTestAt)}:{' '}
              {initial.lastTestOk ? 'worked' : (initial.lastTestError ?? 'failed')}
            </p>
          )}
        </Section>
      )}
    </>
  );
}

function AlertsForm({ brandId }: { brandId: string }) {
  const canManage = useCan('email.manage');
  const queryClient = useQueryClient();
  const base = `/admin/brands/${brandId}/email/alerts`;
  const query = useQuery({
    queryKey: ['email-alerts', brandId],
    queryFn: () => http.get<Alerts>(base),
    refetchOnWindowFocus: false,
  });
  if (query.isError) return <Alert tone="danger">{problemText(query.error)}</Alert>;
  if (!query.data) return null;
  return (
    <AlertsEditor
      key={query.dataUpdatedAt}
      initial={query.data}
      canManage={canManage}
      save={async (body) => {
        await http.put(base, body);
        await queryClient.invalidateQueries({ queryKey: ['email-alerts', brandId] });
      }}
    />
  );
}

function AlertsEditor({
  initial,
  canManage,
  save,
}: {
  initial: Alerts;
  canManage: boolean;
  save: (body: unknown) => Promise<void>;
}) {
  const [lists, setLists] = useState<Record<string, string[]>>(
    Object.fromEntries(initial.alerts.map((a) => [a.event, a.emails])),
  );
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const run = useMutation({
    mutationFn: () =>
      save({
        alerts: initial.alerts.map((a) => ({
          event: a.event,
          emails: lists[a.event] ?? [],
        })),
      }),
    onSuccess: () => {
      setError(null);
      setSaved(true);
    },
    onError: (e) => {
      setSaved(false);
      setError(problemText(e));
    },
  });
  return (
    <>
      <Section
        title="Who is told"
        description="These addresses get a short email when the event happens. Type an address and press Enter to add it. Leave empty for no email."
      >
        {error && (
          <Alert tone="danger" className="mb-3">
            {error}
          </Alert>
        )}
        {saved && (
          <Alert tone="ok" className="mb-3">
            Saved.
          </Alert>
        )}
        <div className="grid gap-x-6 gap-y-4 lg:grid-cols-2">
          {initial.alerts.map((a) => (
            <div key={a.event}>
              <EmailTags
                label={ALERT_LABELS[a.event] ?? a.event}
                value={lists[a.event] ?? []}
                disabled={!canManage}
                onChange={(next) => {
                  setSaved(false);
                  setLists({ ...lists, [a.event]: next });
                }}
              />
            </div>
          ))}
        </div>
      </Section>
      {canManage && (
        <Button variant="primary" busy={run.isPending} onClick={() => run.mutate()}>
          Save alert addresses
        </Button>
      )}
    </>
  );
}

const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Email addresses shown as removable tags: type one, press Enter, comma or space to add it. */
function EmailTags({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const id = useId();
  const commit = (raw: string) => {
    const parts = raw
      .split(/[\s,;]+/)
      .map((p) => p.trim().toLowerCase())
      .filter(Boolean);
    if (parts.length === 0) return;
    const bad = parts.find((p) => !EMAIL_SHAPE.test(p));
    if (bad) {
      setProblem(`"${bad}" is not a valid email address.`);
      return;
    }
    setProblem(null);
    setDraft('');
    onChange([...new Set([...value, ...parts])]);
  };
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-sm font-medium text-ink">
        {label}
      </label>
      <div
        className={cx(
          'flex min-h-9 flex-wrap items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2 py-1.5 focus-within:border-ink focus-within:ring-1 focus-within:ring-ink',
          disabled && 'opacity-60',
        )}
      >
        {value.map((email) => (
          <span
            key={email}
            className="inline-flex items-center gap-1 rounded border border-line bg-sunken py-0.5 pe-1 ps-2 text-[13px]"
          >
            {email}
            {!disabled && (
              <button
                type="button"
                aria-label={`Remove ${email}`}
                onClick={() => onChange(value.filter((v) => v !== email))}
                className="rounded px-1 text-muted hover:bg-hover hover:text-ink"
              >
                ×
              </button>
            )}
          </span>
        ))}
        {!disabled && (
          <input
            id={id}
            type="email"
            value={draft}
            placeholder={value.length === 0 ? 'name@example.com' : ''}
            onChange={(e) => {
              setDraft(e.target.value);
              setProblem(null);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',' || e.key === ' ') {
                e.preventDefault();
                commit(draft);
              } else if (e.key === 'Backspace' && !draft && value.length > 0) {
                onChange(value.slice(0, -1));
              }
            }}
            onBlur={() => draft.trim() && commit(draft)}
            className="min-w-[10rem] flex-1 bg-transparent py-0.5 text-sm outline-none focus-visible:outline-none"
          />
        )}
      </div>
      {problem && <p className="mt-1 text-xs text-danger">{problem}</p>}
    </div>
  );
}
