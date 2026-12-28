'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ABANDONED_CART_DELAY_HOURS,
  CAMPAIGN_STATUSES,
  type CampaignAudience,
  type CampaignKind,
  type CampaignStatus,
} from '@matilda/validation';
import Link from 'next/link';
import { useState } from 'react';
import { MarketField } from '@/components/content/shared';
import { TextAreaField } from '@/components/orders/shared';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import {
  Checkbox,
  DataTable,
  Drawer,
  Facts,
  PageHeader,
  Pager,
  SelectField,
  StatusTag,
  Toolbar,
} from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { LANGUAGES, fromLocalInput, toLocalInput } from '@/lib/catalog';
import { words } from '@/lib/commerce';
import { problemText } from '@/lib/content';
import { http } from '@/lib/http';
import { NeedsBrand, toInt, useBrandApi } from '@/lib/ops';
import { formatDateTime } from '@/lib/forms';

interface Campaign {
  id: string;
  marketId: string | null;
  kind: CampaignKind;
  status: CampaignStatus;
  name: string;
  language: string;
  subject: string;
  body: string;
  audience: CampaignAudience;
  delayHours: number | null;
  scheduledAt: string | null;
}
type Results = Record<'PENDING' | 'SENT' | 'SKIPPED' | 'FAILED', number>;

const KIND_LABEL: Record<CampaignKind, string> = {
  BROADCAST: 'One-time email',
  ABANDONED_CART: 'Abandoned cart reminder',
};

export function CampaignsScreen() {
  const { brandId, ready, api } = useBrandApi('campaigns');
  const canEdit = useCan('marketing.edit');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | 'new' | null>(null);
  const list = useQuery({
    queryKey: ['campaigns', brandId, status, page],
    enabled: !!brandId,
    queryFn: () =>
      api.get<{ items: Campaign[]; total: number; pageSize: number }>(
        `?page=${page}${status ? `&status=${status}` : ''}`,
      ),
  });
  // Campaigns go out through the brand's email account, or the default sender when it has none.
  // Without permission to read those settings nothing is said either way.
  const sending = useQuery({
    queryKey: ['email-settings', 'can-send', brandId],
    enabled: !!brandId,
    retry: false,
    queryFn: async () => {
      const brand = await http.get<{ configured: boolean; enabled: boolean }>(
        `/admin/brands/${brandId}/email/settings`,
      );
      if (brand.configured && brand.enabled) return true;
      const fallback = await http.get<{ configured: boolean; enabled: boolean }>(
        '/admin/email/platform',
      );
      return fallback.configured && fallback.enabled;
    },
  });
  return (
    <>
      <PageHeader
        title="Campaigns"
        lede="Emails to customers who agreed to receive offers: a one-time message, or a reminder to shoppers who left items in their cart."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => setOpen('new')}>
              Add campaign
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Campaigns" />
      ) : (
        <>
          {sending.data === false && (
            <Alert tone="warn" className="mb-3">
              Email sending is not set up, so campaign messages are recorded but not delivered. Set
              it up under{' '}
              <Link href="/email" className="underline underline-offset-2">
                Settings, Email sending
              </Link>
              .
            </Alert>
          )}
          <Toolbar>
            <SelectField
              compact
              label="Status"
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {CAMPAIGN_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {words(s)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Campaigns"
            rows={list.data?.items}
            rowKey={(c) => c.id}
            loading={list.isPending}
            error={list.isError ? problemText(list.error) : null}
            onRetry={() => void list.refetch()}
            empty="No campaigns yet."
            columns={[
              {
                id: 'name',
                header: 'Campaign',
                cell: (c) => (
                  <button
                    type="button"
                    className="text-start font-medium underline-offset-2 hover:underline"
                    onClick={() => setOpen(c.id)}
                  >
                    {c.name}
                  </button>
                ),
              },
              { id: 'kind', header: 'Kind', cell: (c) => KIND_LABEL[c.kind] },
              { id: 'language', header: 'Language', cell: (c) => c.language },
              {
                id: 'when',
                header: 'Scheduled',
                cell: (c) => (c.scheduledAt ? formatDateTime(c.scheduledAt) : ''),
              },
              { id: 'status', header: 'Status', cell: (c) => <StatusTag value={c.status} /> },
            ]}
          />
          <Pager
            page={page}
            pageSize={list.data?.pageSize ?? 25}
            total={list.data?.total ?? 0}
            onPage={setPage}
          />
          {open && <Loaded id={open} onClose={() => setOpen(null)} onMade={setOpen} />}
        </>
      )}
    </>
  );
}

function Loaded({
  id,
  onClose,
  onMade,
}: {
  id: string;
  onClose: () => void;
  onMade: (id: string) => void;
}) {
  const { brandId, api } = useBrandApi('campaigns');
  const campaign = useQuery({
    queryKey: ['campaigns', brandId, 'one', id],
    enabled: id !== 'new',
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnMount: 'always',
    queryFn: () => api.get<Campaign & { results: Results }>(id),
  });
  if (id === 'new') return <CampaignDrawer campaign={null} onClose={onClose} onMade={onMade} />;
  if (campaign.isError) {
    return (
      <Drawer open title="Campaign" onClose={onClose}>
        <Alert tone="danger">{problemText(campaign.error)}</Alert>
      </Drawer>
    );
  }
  if (!campaign.data) return null;
  return (
    <CampaignDrawer
      key={`${campaign.data.id}:${campaign.dataUpdatedAt}`}
      campaign={campaign.data}
      onClose={onClose}
      onMade={onMade}
    />
  );
}

function CampaignDrawer({
  campaign,
  onClose,
  onMade,
}: {
  campaign: (Campaign & { results: Results }) | null;
  onClose: () => void;
  onMade: (id: string) => void;
}) {
  const { brandId, api } = useBrandApi('campaigns');
  const queryClient = useQueryClient();
  const mayEdit = useCan('marketing.edit');
  const canSend = useCan('marketing.send');
  const status = campaign?.status ?? 'DRAFT';
  const canEdit = mayEdit && status === 'DRAFT';

  const [kind, setKind] = useState<CampaignKind>(campaign?.kind ?? 'BROADCAST');
  const [name, setName] = useState(campaign?.name ?? '');
  const [marketId, setMarketId] = useState(campaign?.marketId ?? null);
  const [language, setLanguage] = useState(campaign?.language ?? 'en');
  const [subject, setSubject] = useState(campaign?.subject ?? '');
  const [body, setBody] = useState(campaign?.body ?? '');
  const [hasOrdered, setHasOrdered] = useState(campaign?.audience.hasOrdered ?? false);
  const [within, setWithin] = useState(String(campaign?.audience.orderedWithinDays ?? ''));
  const [notFor, setNotFor] = useState(String(campaign?.audience.notOrderedForDays ?? ''));
  const [sameLanguage, setSameLanguage] = useState(campaign?.audience.onlyThisLanguage ?? false);
  const [delay, setDelay] = useState(
    String(campaign?.delayHours ?? ABANDONED_CART_DELAY_HOURS.default),
  );
  const [at, setAt] = useState(toLocalInput(campaign?.scheduledAt));
  const [dirty, setDirty] = useState(!campaign);
  const [confirming, setConfirming] = useState<'schedule' | 'cancel' | null>(null);
  const [message, setMessage] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setDirty(true);
    };
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['campaigns', brandId] });
  const fail = (e: unknown) => {
    setConfirming(null);
    setMessage({ tone: 'danger', text: problemText(e) });
  };

  const save = useMutation({
    mutationFn: () => {
      const days = (text: string) => {
        if (!text.trim()) return undefined;
        const n = toInt(text);
        if (!n) throw new Error('Days are a whole number above zero.');
        return n;
      };
      const hours = toInt(delay);
      if (kind === 'ABANDONED_CART' && !hours) throw new Error('Enter the delay in hours.');
      const input = {
        name: name.trim(),
        kind,
        marketId: marketId ?? undefined,
        language,
        subject: subject.trim(),
        body: body.trim(),
        audience:
          kind === 'BROADCAST'
            ? {
                ...(hasOrdered && { hasOrdered }),
                orderedWithinDays: days(within),
                notOrderedForDays: days(notFor),
                ...(sameLanguage && { onlyThisLanguage: true }),
              }
            : {},
        delayHours: kind === 'ABANDONED_CART' ? hours! : undefined,
      };
      return campaign ? api.put<Campaign>(campaign.id, input) : api.post<Campaign>('', input);
    },
    onSuccess: async (saved) => {
      setDirty(false);
      setMessage({ tone: 'ok', text: 'Draft saved.' });
      await refresh();
      if (!campaign) onMade(saved.id);
    },
    onError: fail,
  });
  const run = useMutation({
    mutationFn: async (action: 'audience' | 'test' | 'schedule' | 'unschedule' | 'cancel') => {
      const id = campaign!.id;
      if (action === 'audience') {
        const found = await api.get<{ count: number; limit: number }>(`${id}/audience`);
        return `This would reach ${found.count} customers now (limit ${found.limit}).`;
      }
      if (action === 'test') {
        const sent = await api.post<{ sentTo: string }>(`${id}/test`);
        return `Test sent to ${sent.sentTo}.`;
      }
      const when = fromLocalInput(at);
      await api.post(`${id}/${action}`, action === 'schedule' && when ? { at: when } : {});
      return null;
    },
    onSuccess: async (text) => {
      setConfirming(null);
      if (text) setMessage({ tone: 'ok', text });
      else await refresh();
    },
    onError: fail,
  });

  const reminder = kind === 'ABANDONED_CART';
  const saved = !!campaign && !dirty;

  return (
    <Drawer
      open
      title={campaign ? campaign.name : 'Add campaign'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit && (
            <Button
              variant="primary"
              disabled={!dirty}
              busy={save.isPending}
              onClick={() => save.mutate()}
            >
              Save draft
            </Button>
          )}
        </>
      }
    >
      {message && (
        <Alert tone={message.tone} className="mb-4">
          {message.text}
        </Alert>
      )}
      {campaign && (
        <div className="mb-4">
          <Facts
            items={[
              ['Status', <StatusTag key="s" value={status} />],
              ['Sent', campaign.results.SENT],
              ['Waiting', campaign.results.PENDING],
              ['Skipped', campaign.results.SKIPPED],
              ['Failed', campaign.results.FAILED],
            ]}
          />
        </div>
      )}
      <SelectField
        label="Kind"
        value={kind}
        disabled={!canEdit || !!campaign}
        onChange={(e) => edit(setKind)(e.target.value as CampaignKind)}
      >
        {Object.entries(KIND_LABEL).map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Name (not shown to customers)"
        disabled={!canEdit}
        value={name}
        onChange={(e) => edit(setName)(e.target.value)}
      />
      <MarketField value={marketId} disabled={!canEdit} onChange={edit(setMarketId)} />
      <SelectField
        label="Language"
        value={language}
        disabled={!canEdit}
        onChange={(e) => edit(setLanguage)(e.target.value)}
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.name}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Subject"
        dir="auto"
        disabled={!canEdit}
        value={subject}
        onChange={(e) => edit(setSubject)(e.target.value)}
      />
      <TextAreaField
        label="Message"
        dir="auto"
        rows={8}
        help="Plain text. The unsubscribe link is added by itself."
        disabled={!canEdit}
        value={body}
        onChange={(e) => edit(setBody)(e.target.value)}
      />
      {reminder ? (
        <TextField
          label="Hours after the cart is left"
          inputMode="numeric"
          disabled={!canEdit}
          value={delay}
          onChange={(e) => edit(setDelay)(e.target.value)}
        />
      ) : (
        <fieldset className="mt-4">
          <legend className="text-[13px] font-medium">Who receives it</legend>
          <Checkbox
            label="Only customers who have ordered"
            checked={hasOrdered}
            disabled={!canEdit}
            onChange={(e) => edit(setHasOrdered)(e.target.checked)}
          />
          <TextField
            label="Ordered within the last days (optional)"
            inputMode="numeric"
            disabled={!canEdit}
            value={within}
            onChange={(e) => edit(setWithin)(e.target.value)}
          />
          <TextField
            label="Not ordered for days (optional)"
            inputMode="numeric"
            disabled={!canEdit}
            value={notFor}
            onChange={(e) => edit(setNotFor)(e.target.value)}
          />
          <Checkbox
            label="Only customers who prefer this language"
            checked={sameLanguage}
            disabled={!canEdit}
            onChange={(e) => edit(setSameLanguage)(e.target.checked)}
          />
        </fieldset>
      )}

      {campaign && (
        <div className="mt-6 space-y-3 border-t border-line pt-4">
          <div className="flex flex-wrap gap-2">
            {!reminder && (
              <Button disabled={!saved} onClick={() => run.mutate('audience')}>
                Count recipients
              </Button>
            )}
            {mayEdit && (
              <Button disabled={!saved} onClick={() => run.mutate('test')}>
                Send me a test
              </Button>
            )}
          </div>
          {canSend && status === 'DRAFT' && (
            <>
              {!reminder && (
                <TextField
                  label="Send at (empty means now)"
                  type="datetime-local"
                  value={at}
                  onChange={(e) => setAt(e.target.value)}
                />
              )}
              <Button disabled={!saved} onClick={() => setConfirming('schedule')}>
                {reminder ? 'Switch reminder on' : 'Schedule sending'}
              </Button>
            </>
          )}
          {canSend && status === 'SCHEDULED' && (
            <Button onClick={() => run.mutate('unschedule')}>Return to draft</Button>
          )}
          {canSend && ['DRAFT', 'SCHEDULED', 'SENDING', 'FAILED'].includes(status) && (
            <Button variant="danger" onClick={() => setConfirming('cancel')}>
              Cancel campaign
            </Button>
          )}
        </div>
      )}
      <ConfirmDialog
        open={confirming !== null}
        title={
          confirming === 'cancel'
            ? 'Cancel this campaign?'
            : reminder
              ? 'Switch the reminder on?'
              : 'Send this campaign?'
        }
        confirmLabel={confirming === 'cancel' ? 'Cancel campaign' : 'Confirm'}
        cancelLabel="Back"
        danger={confirming === 'cancel'}
        busy={run.isPending}
        onCancel={() => setConfirming(null)}
        onConfirm={() => confirming && run.mutate(confirming)}
      >
        {confirming === 'cancel'
          ? 'Messages not yet sent will not go out. Sent messages cannot be recalled.'
          : 'Customers will receive email. Sent messages cannot be recalled.'}
      </ConfirmDialog>
    </Drawer>
  );
}
