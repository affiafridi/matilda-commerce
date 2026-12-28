'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Drawer, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage } from '@/lib/auth';
import { fromMinor, toMinor } from '@/lib/catalog';
import { type OrderDetail, money } from '@/lib/commerce';
import { NeedsBrand, useBrandApi, useBrandPlaces } from '@/lib/ops';
import { ReasonDrawer, TextAreaField, useStaffNames } from './shared';

const failure = (e: unknown) =>
  e instanceof Error && !('status' in e) ? e.message : errorMessage(e);

/** Refreshes everything that shows this order after an action. */
function useRefresh(brandId: string | null) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['orders', brandId] }),
      queryClient.invalidateQueries({ queryKey: ['order-extras', brandId] }),
    ]);
}

// ------------------------------------------------------------------ money received

const METHODS = [
  ['BANK_TRANSFER', 'Bank transfer'],
  ['CARD_MACHINE', 'Card machine'],
  ['CASH', 'Cash'],
  ['OTHER', 'Other'],
] as const;

/** Money received outside the gateway: bank transfer, card machine or cash. */
export function RecordPaymentDrawer({
  open,
  orderId,
  currency,
  dueMinor,
  onClose,
}: {
  open: boolean;
  orderId: string;
  currency: string;
  dueMinor: number;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('BANK_TRANSFER');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // One key per opening of the form: a double click records the receipt once.
  const [key] = useState(() => `staff-${crypto.randomUUID()}`);

  const save = useMutation({
    mutationFn: () => {
      const amountMinor = toMinor(amount, currency);
      if (!amountMinor) throw new Error('Enter the amount received, for example 120 or 120.50.');
      if (amountMinor > dueMinor) throw new Error('That is more than the order still owes.');
      if (!reference.trim()) throw new Error('Enter the bank, receipt or machine reference.');
      return api.post(`${orderId}/payments/manual`, {
        amountMinor,
        method,
        reference: reference.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
        idempotencyKey: key,
      });
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });

  return (
    <Drawer
      open={open}
      title="Record a payment"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Record payment
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        Use this for money that arrived outside the card gateway. It is kept with its reference and
        your name. Still due: {money(dueMinor, currency)}.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField
        label={`Amount received (${currency})`}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      <SelectField
        label="How it was paid"
        value={method}
        onChange={(e) => setMethod(e.target.value)}
      >
        {METHODS.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </SelectField>
      <TextField
        label="Reference"
        help="Bank transfer number, receipt or card machine slip."
        value={reference}
        onChange={(e) => setReference(e.target.value)}
      />
      <TextField label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
    </Drawer>
  );
}

// ------------------------------------------------------------------ hold, resume, cancel, note

/** One action that needs a reason and nothing else (hold, resume, cancel, return). */
export function OrderReasonAction({
  open,
  orderId,
  path,
  title,
  intro,
  submitLabel,
  danger,
  onClose,
}: {
  open: boolean;
  orderId: string;
  path: 'hold' | 'resume' | 'cancel' | 'delivery-return';
  title: string;
  intro: string;
  submitLabel: string;
  danger?: boolean;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  return (
    <ReasonDrawer
      open={open}
      title={title}
      intro={intro}
      submitLabel={submitLabel}
      danger={danger ?? false}
      onClose={onClose}
      onSubmit={async (reason) => {
        await api.post(`${orderId}/${path}`, { reason });
        await refresh();
      }}
    />
  );
}

export function NoteDrawer({
  open,
  orderId,
  onClose,
}: {
  open: boolean;
  orderId: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  return (
    <ReasonDrawer
      open={open}
      title="Add a note"
      intro="Internal notes are for the team and are never shown to the customer."
      label="Note"
      help="Kept with your name and the time."
      submitLabel="Add note"
      onClose={onClose}
      onSubmit={async (body) => {
        await api.post(`${orderId}/notes`, { body, internal: true });
        await refresh();
      }}
    />
  );
}

// ------------------------------------------------------------------ branch and rider

export function AssignBranchDrawer({
  open,
  orderId,
  marketId,
  onClose,
}: {
  open: boolean;
  orderId: string;
  marketId: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const { branches } = useBrandPlaces();
  const refresh = useRefresh(brandId);
  const options = branches.filter((b) => b.markets.some((l) => l.marketId === marketId));
  const [branchId, setBranchId] = useState('');
  return (
    <ReasonDrawer
      key={open ? 'open' : 'closed'}
      open={open}
      title="Assign a branch"
      intro="Choose the branch that will prepare and deliver this order."
      label="Reason (optional)"
      submitLabel="Assign branch"
      extra={
        <SelectField label="Branch" value={branchId} onChange={(e) => setBranchId(e.target.value)}>
          <option value="">Choose a branch</option>
          {options.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </SelectField>
      }
      onClose={onClose}
      onSubmit={async (reason) => {
        if (!branchId) throw new Error('Choose a branch.');
        await api.post(`${orderId}/branch`, { branchId, reason });
        await refresh();
      }}
    />
  );
}

export function AssignRiderDrawer({
  open,
  orderId,
  onClose,
}: {
  open: boolean;
  orderId: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const { staff } = useStaffNames();
  const refresh = useRefresh(brandId);
  const [riderId, setRiderId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => {
      if (!riderId) throw new Error('Choose who will deliver.');
      return api.post(`${orderId}/delivery`, { riderStaffId: riderId });
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });
  return (
    <Drawer
      open={open}
      title="Assign a rider"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Assign
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        Only people who may deliver for this order&apos;s branch can be assigned; the server checks
        this.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <SelectField label="Rider" value={riderId} onChange={(e) => setRiderId(e.target.value)}>
        <option value="">Choose a person</option>
        {staff.map((s) => (
          <option key={s.id} value={s.id}>
            {s.fullName}
          </option>
        ))}
      </SelectField>
    </Drawer>
  );
}

/**
 * Finishing a cash on delivery trip: the rider says how much cash they took at the door, filled in
 * with the amount due. A different amount needs a reason. The cash stays with the rider until it is
 * counted at the branch, which records the payment.
 */
export function DeliveredWithCashDrawer({
  open,
  orderId,
  assignmentId,
  dueMinor,
  currency,
  onClose,
}: {
  open: boolean;
  orderId: string;
  assignmentId: string;
  dueMinor: number;
  currency: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  const [amount, setAmount] = useState(() => fromMinor(dueMinor, currency));
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const amountMinor = toMinor(amount, currency);
  const differs = amountMinor !== null && amountMinor !== dueMinor;
  const save = useMutation({
    mutationFn: () => {
      if (amountMinor === null)
        throw new Error('Enter the cash collected, for example 120 or 120.50.');
      if (amountMinor > dueMinor) throw new Error('That is more than the order owes.');
      if (differs && reason.trim().length < 3) throw new Error('Say why the amount is different.');
      return api.patch(`${orderId}/delivery/${assignmentId}`, {
        status: 'DELIVERED',
        proofNote: 'Handed to the recipient',
        cash: { amountMinor, ...(differs ? { reason: reason.trim() } : {}) },
      });
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });
  return (
    <Drawer
      open={open}
      title="Delivered, cash collected"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Mark as delivered
          </Button>
        </>
      }
    >
      <p className="mb-4 text-[13px] text-muted">
        {money(dueMinor, currency)} was due on delivery. The cash stays with the rider until it is
        counted at the branch; the payment is recorded then.
      </p>
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField
        label={`Cash collected (${currency})`}
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
      />
      {differs && (
        <TextAreaField
          label="Why is it different?"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      )}
    </Drawer>
  );
}

/** A trip failing needs the reason; the other steps are single clicks handled by the caller. */
export function FailDeliveryDrawer({
  open,
  orderId,
  assignmentId,
  onClose,
}: {
  open: boolean;
  orderId: string;
  assignmentId: string;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  return (
    <ReasonDrawer
      open={open}
      title="Delivery failed"
      intro="Say what happened, for example the recipient was not at home. The order can then be assigned again or returned."
      label="What happened"
      submitLabel="Mark as failed"
      danger
      onClose={onClose}
      onSubmit={async (failureReason) => {
        await api.patch(`${orderId}/delivery/${assignmentId}`, {
          status: 'FAILED',
          failureReason,
        });
        await refresh();
      }}
    />
  );
}

// ------------------------------------------------------------------ refund request

export function RefundRequestDrawer({
  open,
  orderId,
  currency,
  availableMinor,
  onClose,
}: {
  open: boolean;
  orderId: string;
  currency: string;
  availableMinor: number;
  onClose: () => void;
}) {
  const { brandId, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  const [amount, setAmount] = useState('');
  // One key per opening: a double click asks once.
  const [key] = useState(() => `refund-${crypto.randomUUID()}`);
  return (
    <ReasonDrawer
      key={open ? 'open' : 'closed'}
      open={open}
      title="Ask for a refund"
      intro={`Someone else must approve it before money moves. Up to ${money(availableMinor, currency)} can still be refunded.`}
      submitLabel="Ask for refund"
      extra={
        <TextField
          label={`Amount (${currency})`}
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
        />
      }
      onClose={onClose}
      onSubmit={async (reason) => {
        const amountMinor = toMinor(amount, currency);
        if (!amountMinor) throw new Error('Enter the amount to refund, for example 120 or 120.50.');
        if (amountMinor > availableMinor)
          throw new Error('That is more than can still be refunded.');
        await api.post(`${orderId}/refunds`, { amountMinor, reason, idempotencyKey: key });
        await refresh();
      }}
    />
  );
}

// ------------------------------------------------------------------ amend details

/** Corrections that do not change the price: who, where and the notes. Only what changed is sent. */
export function AmendDrawer({
  open,
  order,
  onClose,
}: {
  open: boolean;
  order: OrderDetail;
  onClose: () => void;
}) {
  const { brandId, ready, api } = useBrandApi('orders');
  const refresh = useRefresh(brandId);
  const start = {
    contactName: order.contact.name,
    contactEmail: order.contact.email,
    contactPhone: order.contact.phone,
    recipientName: order.recipient.name,
    recipientPhone: order.recipient.phone,
    line1: order.deliveryAddress.line1 ?? '',
    line2: order.deliveryAddress.line2 ?? '',
    city: order.deliveryAddress.city ?? '',
    addressNotes: order.deliveryAddress.notes ?? '',
    giftMessage: order.giftMessage ?? '',
    instructions: order.instructions ?? '',
  };
  const [v, setV] = useState(start);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof start, label: string) => (
    <TextField
      label={label}
      value={v[key]}
      onChange={(e) => setV((s) => ({ ...s, [key]: e.target.value }))}
    />
  );

  const save = useMutation({
    mutationFn: () => {
      const changed = (k: keyof typeof start) => v[k].trim() !== start[k];
      const group = (pairs: Array<[keyof typeof start, string]>) =>
        Object.fromEntries(
          pairs.filter(([k]) => changed(k)).map(([k, name]) => [name, v[k].trim()]),
        );
      const contact = group([
        ['contactName', 'name'],
        ['contactEmail', 'email'],
        ['contactPhone', 'phone'],
      ]);
      const recipient = group([
        ['recipientName', 'name'],
        ['recipientPhone', 'phone'],
      ]);
      const address = group([
        ['line1', 'line1'],
        ['line2', 'line2'],
        ['city', 'city'],
        ['addressNotes', 'notes'],
      ]);
      const body = {
        reason: reason.trim(),
        ...(Object.keys(contact).length ? { contact } : {}),
        ...(Object.keys(recipient).length ? { recipient } : {}),
        ...(Object.keys(address).length ? { address } : {}),
        ...(changed('giftMessage') ? { giftMessage: v.giftMessage.trim() || null } : {}),
        ...(changed('instructions') ? { instructions: v.instructions.trim() || null } : {}),
      };
      if (Object.keys(body).length === 1) throw new Error('Change at least one detail.');
      if (body.reason.length < 3) throw new Error('Write a reason of at least a few words.');
      return api.post(`${order.id}/amend`, body);
    },
    onSuccess: async () => {
      await refresh();
      onClose();
    },
    onError: (e) => setError(failure(e)),
  });

  return (
    <Drawer
      open={open}
      title="Change details"
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
            Save changes
          </Button>
        </>
      }
    >
      {!ready ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : (
        <>
          <p className="mb-4 text-[13px] text-muted">
            For corrections that do not change the price. Each change is recorded as a new version
            of the order with your reason. This is possible until preparation starts.
          </p>
          {error && (
            <Alert tone="danger" className="mb-4">
              {error}
            </Alert>
          )}
          {field('contactName', 'Customer name')}
          {field('contactEmail', 'Customer email')}
          {field('contactPhone', 'Customer phone')}
          {field('recipientName', 'Recipient name')}
          {field('recipientPhone', 'Recipient phone')}
          {field('line1', 'Address')}
          {field('line2', 'Address line 2')}
          {field('city', 'City')}
          {field('addressNotes', 'Address notes')}
          {field('giftMessage', 'Gift message')}
          {field('instructions', 'Delivery instructions')}
          <TextAreaField
            label="Reason for the change"
            rows={2}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </>
      )}
    </Drawer>
  );
}
