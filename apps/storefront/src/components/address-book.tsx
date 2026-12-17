'use client';

import { type FormEvent, useRef, useState } from 'react';
import { csrfToken } from '@/lib/csrf';
import type { MeWords } from '@/lib/words';

export interface SavedAddress {
  id: string;
  label: string | null;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  areaId: string;
  city: string | null;
  notes: string | null;
  isDefault: boolean;
}

const BLANK = {
  label: '',
  recipientName: '',
  phone: '',
  line1: '',
  areaId: '',
  notes: '',
  isDefault: false,
};

async function send(method: string, path: string, market: string, body?: unknown) {
  try {
    const res = await fetch(`/api/v1/customer/${path}?market=${market}`, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { code?: string };
    return { status: res.status, code: data.code };
  } catch {
    return { status: 0, code: undefined };
  }
}

/** Saved addresses: one panel each, and a form that takes the list's place for adding or editing. */
export function AddressBook({
  addresses,
  areas,
  market,
  words,
}: {
  addresses: SavedAddress[];
  areas: Array<{ id: string; name: string }>;
  market: string;
  words: MeWords['me'];
}) {
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [form, setForm] = useState(BLANK);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const removing = useRef<HTMLDialogElement>(null);
  const [toRemove, setToRemove] = useState<string | null>(null);
  const areaName = (id: string) => areas.find((a) => a.id === id)?.name ?? '';

  // The page is read on the server; after a change it is read again.
  const refresh = () => window.location.reload();

  function open(address?: SavedAddress) {
    setProblem('');
    setForm(
      address
        ? {
            label: address.label ?? '',
            recipientName: address.recipientName,
            phone: address.phone.replace(/^\+971\s*/, ''),
            line1: address.line1,
            areaId: address.areaId,
            notes: address.notes ?? '',
            isDefault: address.isDefault,
          }
        : { ...BLANK, areaId: areas[0]?.id ?? '', isDefault: addresses.length === 0 },
    );
    setEditing(address?.id ?? 'new');
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const digits = form.phone.replace(/\D/g, '').replace(/^0+/, '');
    if (!form.recipientName.trim() || digits.length < 7 || !form.line1.trim() || !form.areaId) {
      setProblem(words.needFields);
      return;
    }
    setBusy(true);
    const body = {
      label: form.label.trim() || null,
      recipientName: form.recipientName.trim(),
      phone: `+971${digits}`,
      line1: form.line1.trim(),
      areaId: form.areaId,
      notes: form.notes.trim() || null,
      isDefault: form.isDefault,
    };
    const r =
      editing === 'new'
        ? await send('POST', 'addresses', market, body)
        : await send('PATCH', `addresses/${editing}`, market, body);
    if (r.status === 200 || r.status === 201) refresh();
    else {
      setProblem(
        r.code === 'TOO_MANY_ADDRESSES'
          ? words.addrMax
          : r.status === 429
            ? words.tooMany
            : words.failed,
      );
      setBusy(false);
    }
  }

  async function makeDefault(id: string) {
    setBusy(true);
    const r = await send('PATCH', `addresses/${id}`, market, { isDefault: true });
    if (r.status === 200) refresh();
    else setBusy(false);
  }

  async function confirmRemove() {
    if (!toRemove) return;
    setBusy(true);
    const r = await send('DELETE', `addresses/${toRemove}`, market);
    if (r.status === 204) refresh();
    else {
      setBusy(false);
      removing.current?.close();
    }
  }

  const set = (key: keyof typeof BLANK) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  if (editing) {
    return (
      <form onSubmit={(e) => void save(e)} noValidate style={{ maxWidth: 620 }} className="panel">
        <h2>{editing === 'new' ? words.aNew : words.editAddress}</h2>
        {problem && (
          <p className="alert" role="alert">
            {problem}
          </p>
        )}
        <div className="two">
          <div className="field">
            <label htmlFor="al">
              <span>{words.aLabel}</span> <span>{words.optional}</span>
            </label>
            <input id="al" value={form.label} onChange={set('label')} maxLength={60} />
          </div>
          <div className="field">
            <label htmlFor="ar">{words.aRec}</label>
            <input
              id="ar"
              value={form.recipientName}
              onChange={set('recipientName')}
              autoComplete="name"
            />
          </div>
        </div>
        <div className="two">
          <div className="field">
            <label htmlFor="ap">{words.mobile}</label>
            <div className="phone">
              <span>+971</span>
              <input
                id="ap"
                type="tel"
                inputMode="tel"
                value={form.phone}
                onChange={set('phone')}
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="ac">{words.aCity}</label>
            <select id="ac" value={form.areaId} onChange={set('areaId')}>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label htmlFor="a1">{words.aL1}</label>
          <input id="a1" value={form.line1} onChange={set('line1')} autoComplete="address-line1" />
        </div>
        <div className="field">
          <label htmlFor="an">
            <span>{words.aNotes}</span> <span>{words.optional}</span>
          </label>
          <input id="an" value={form.notes} onChange={set('notes')} maxLength={300} />
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={form.isDefault}
            disabled={editing !== 'new' && addresses.find((a) => a.id === editing)?.isDefault}
            onChange={(e) => setForm((f) => ({ ...f, isDefault: e.target.checked }))}
          />
          <span>{words.aSetdef}</span>
        </label>
        <div className="btnrow">
          <button className="btn" disabled={busy}>
            {words.aSave}
          </button>
          <button type="button" className="u" onClick={() => setEditing(null)}>
            {words.cancel}
          </button>
        </div>
      </form>
    );
  }

  return (
    <>
      <div className="addbar">
        <p className="muted">{words.aLead}</p>
        {addresses.length < 10 && (
          <button type="button" className="u" onClick={() => open()}>
            {words.aAdd}
          </button>
        )}
      </div>
      {!addresses.length && <p className="note">{words.noAddresses}</p>}
      <div className="alist">
        {addresses.map((a) => (
          <div className="arow" key={a.id}>
            <div>
              <p className="lab">
                {a.label || words.n3}
                {a.isDefault && <i>{words.aDef}</i>}
              </p>
              <p>
                {[a.recipientName, [a.line1, areaName(a.areaId)].filter(Boolean).join(', ')].join(
                  ' · ',
                )}
              </p>
            </div>
            <div className="row">
              <button type="button" className="u" onClick={() => open(a)}>
                {words.edit}
              </button>
              {!a.isDefault && (
                <button
                  type="button"
                  className="u"
                  disabled={busy}
                  onClick={() => void makeDefault(a.id)}
                >
                  {words.aMakedef}
                </button>
              )}
              <button
                type="button"
                className="u"
                onClick={() => {
                  setToRemove(a.id);
                  removing.current?.showModal();
                }}
              >
                {words.remove}
              </button>
            </div>
          </div>
        ))}
      </div>
      <dialog ref={removing} aria-labelledby="rm-h">
        <h2 id="rm-h">{words.removeAsk}</h2>
        <div className="btnrow" style={{ gap: 24 }}>
          <button className="btn danger" disabled={busy} onClick={() => void confirmRemove()}>
            {words.remove}
          </button>
          <button type="button" className="u" onClick={() => removing.current?.close()}>
            {words.cancel}
          </button>
        </div>
      </dialog>
    </>
  );
}
