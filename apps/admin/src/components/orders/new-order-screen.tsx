'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { MarketSelect, useAreas, useDeliveryMarket } from '@/components/delivery/shared';
import { Fields, PageHeader, Section, SelectField } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { errorMessage, useCan } from '@/lib/auth';
import { toMinor } from '@/lib/catalog';
import { words } from '@/lib/commerce';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { type DraftLine, LineEditor, emptyLine, toCartLines } from './line-editor';
import { TextAreaField } from './shared';
import { type ChosenSlot, SlotPicker } from './slot-picker';

const SOURCES = ['PHONE', 'WHATSAPP', 'WALK_IN', 'MANUAL'] as const;

const EMPTY = {
  contactName: '',
  contactEmail: '',
  contactPhone: '',
  recipientName: '',
  recipientPhone: '',
  line1: '',
  line2: '',
  city: '',
  addressNotes: '',
  giftMessage: '',
  instructions: '',
  couponCode: '',
  fee: '',
  discount: '',
  reason: '',
};

/** An order taken by phone, WhatsApp or at the counter. The server prices and checks everything. */
export function NewOrderScreen() {
  const { brandId, ready, api } = useBrandApi('orders');
  const { markets, marketId, market, setMarketId } = useDeliveryMarket();
  const areas = useAreas();
  const router = useRouter();
  const queryClient = useQueryClient();
  const canCreate = useCan('orders.create');
  const canOverride = useCan('orders.override_price');
  const [source, setSource] = useState<string>('PHONE');
  const [lines, setLines] = useState<DraftLine[]>(() => [emptyLine()]);
  const [areaId, setAreaId] = useState('');
  const [slot, setSlot] = useState<ChosenSlot | null>(null);
  const [v, setV] = useState(EMPTY);
  const [anonymous, setAnonymous] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // One key per form, so a double click or a retry cannot create the order twice.
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const currency = market?.currencies.find((c) => c.isDefault)?.currencyCode ?? 'AED';
  const basket = JSON.stringify([marketId, areaId, lines]);

  const field = (
    key: keyof typeof EMPTY,
    label: string,
    extra: { help?: string; type?: string; inputMode?: 'tel' | 'email' | 'decimal' } = {},
  ) => (
    <TextField
      label={label}
      {...extra}
      value={v[key]}
      onChange={(e) => setV({ ...v, [key]: e.target.value })}
    />
  );

  const body = () => {
    if (!marketId) throw new Error('Choose the market.');
    const items = toCartLines(lines);
    const need: Array<[string, string]> = [
      [v.contactName, 'the customer name'],
      [v.contactEmail, 'the customer email'],
      [v.contactPhone, 'the customer phone'],
      [v.recipientName, 'the recipient name'],
      [v.recipientPhone, 'the recipient phone'],
      [areaId, 'the delivery area'],
      [v.line1, 'the address'],
    ];
    const missing = need.find(([value]) => !value.trim());
    if (missing) throw new Error(`Enter ${missing[1]}.`);
    if (!slot) throw new Error('Show the delivery times and choose one.');
    const amount = (text: string, what: string) => {
      if (!text.trim()) return undefined;
      const minor = toMinor(text, currency);
      if (minor === null) throw new Error(`${what} is not a valid amount.`);
      return minor;
    };
    const deliveryFeeMinor = amount(v.fee, 'The delivery fee');
    const extraDiscountMinor = amount(v.discount, 'The extra discount');
    const overriding = deliveryFeeMinor !== undefined || extraDiscountMinor !== undefined;
    if (overriding && v.reason.trim().length < 3) {
      throw new Error('Give a reason for changing the price.');
    }
    return {
      marketId,
      source,
      idempotencyKey,
      lines: items,
      contact: { name: v.contactName, email: v.contactEmail, phone: v.contactPhone },
      recipient: { name: v.recipientName, phone: v.recipientPhone },
      address: {
        areaId,
        line1: v.line1,
        ...(v.line2.trim() ? { line2: v.line2 } : {}),
        ...(v.city.trim() ? { city: v.city } : {}),
        ...(v.addressNotes.trim() ? { notes: v.addressNotes } : {}),
      },
      delivery: slot,
      ...(v.giftMessage.trim() ? { giftMessage: v.giftMessage } : {}),
      anonymousGift: anonymous,
      ...(v.instructions.trim() ? { instructions: v.instructions } : {}),
      ...(v.couponCode.trim() ? { couponCode: v.couponCode.trim() } : {}),
      ...(overriding
        ? {
            overrides: {
              ...(deliveryFeeMinor !== undefined ? { deliveryFeeMinor } : {}),
              ...(extraDiscountMinor !== undefined ? { extraDiscountMinor } : {}),
              reason: v.reason.trim(),
            },
          }
        : {}),
    };
  };

  const create = useMutation({
    mutationFn: async () => api.post<{ order: { id: string } }>('manual', body()),
    onSuccess: async ({ order }) => {
      await queryClient.invalidateQueries({ queryKey: ['orders', brandId] });
      router.push(`/orders/${order.id}`);
    },
    onError: (e) => setError(e instanceof Error && !('status' in e) ? e.message : errorMessage(e)),
  });

  return (
    <>
      <PageHeader
        title="New order"
        crumbs={[{ label: 'Orders', href: '/orders' }, { label: 'New order' }]}
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Orders" />
      ) : !canCreate ? (
        <Alert tone="info">You do not have permission to create orders.</Alert>
      ) : (
        <form
          className="max-w-2xl"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            setError(null);
            create.mutate();
          }}
        >
          <Section title="1. Where and how">
            <Fields>
              <MarketSelect
                markets={markets}
                value={marketId}
                onChange={(id) => {
                  setMarketId(id);
                  setSlot(null);
                }}
              />
              <SelectField
                label="Order taken by"
                value={source}
                onChange={(e) => setSource(e.target.value)}
              >
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {words(s)}
                  </option>
                ))}
              </SelectField>
            </Fields>
          </Section>
          <Section title="2. Items" description="Choose each product, its size and options.">
            <LineEditor
              brandId={brandId}
              lines={lines}
              onChange={(next) => {
                setLines(next);
                setSlot(null);
              }}
            />
          </Section>
          <Section
            title="3. Customer"
            description="The person placing the order. They get the order emails."
          >
            {field('contactName', 'Customer name')}
            <Fields>
              {field('contactPhone', 'Customer phone', { type: 'tel', inputMode: 'tel' })}
              {field('contactEmail', 'Customer email', { type: 'email', inputMode: 'email' })}
            </Fields>
          </Section>
          <Section
            title="4. Recipient and delivery"
            description="Who receives the order, where, and when."
            action={
              <Button
                size="sm"
                onClick={() =>
                  setV({ ...v, recipientName: v.contactName, recipientPhone: v.contactPhone })
                }
              >
                Same as customer
              </Button>
            }
          >
            <Fields>
              {field('recipientName', 'Recipient name')}
              {field('recipientPhone', 'Recipient phone', { type: 'tel', inputMode: 'tel' })}
            </Fields>
            <SelectField
              label="Delivery area"
              value={areaId}
              onChange={(e) => {
                setAreaId(e.target.value);
                setSlot(null);
              }}
            >
              <option value="">Choose an area</option>
              {areas.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.translations.find((t) => t.language === 'en')?.name ?? a.code}
                </option>
              ))}
            </SelectField>
            {field('line1', 'Address', { help: 'Building or villa, street.' })}
            <Fields>
              {field('line2', 'Apartment, floor (optional)')}
              {field('city', 'City (optional)')}
            </Fields>
            {field('addressNotes', 'Directions for the rider (optional)', {
              help: 'Landmarks, gate code, where to park.',
            })}
            <div className="mt-4">
              {marketId && (
                <SlotPicker
                  key={basket}
                  marketId={marketId}
                  areaId={areaId}
                  lines={lines}
                  value={slot}
                  onChange={setSlot}
                />
              )}
            </div>
          </Section>
          <Section title="5. Card message and notes (optional)">
            <TextAreaField
              label="Card message"
              help="Printed on the gift card exactly as written."
              value={v.giftMessage}
              onChange={(e) => setV({ ...v, giftMessage: e.target.value })}
            />
            <label className="mt-3 flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                className="size-4"
                checked={anonymous}
                onChange={(e) => setAnonymous(e.target.checked)}
              />
              Do not tell the recipient who sent it
            </label>
            <TextAreaField
              label="Instructions for the branch"
              help="For example: call the recipient before delivery."
              value={v.instructions}
              onChange={(e) => setV({ ...v, instructions: e.target.value })}
            />
            {field('couponCode', 'Coupon code')}
          </Section>
          {canOverride && (
            <Section
              title="Price changes (optional)"
              description="Only when a manager agreed a different price. Leave empty to use the normal price."
            >
              <Fields>
                {field('fee', `Delivery fee (${currency})`, { inputMode: 'decimal' })}
                {field('discount', `Extra discount (${currency})`, { inputMode: 'decimal' })}
              </Fields>
              {field('reason', 'Reason for the change')}
            </Section>
          )}
          {error && (
            <Alert tone="danger" className="mb-3">
              {error}
            </Alert>
          )}
          <p className="mb-3 text-[13px] text-muted">
            The price is worked out when you create the order. The order then waits for payment: on
            the next page, press Record a payment when the customer pays. A fully paid order is
            confirmed.
          </p>
          <Button variant="primary" type="submit" busy={create.isPending}>
            Create order
          </Button>
        </form>
      )}
    </>
  );
}
