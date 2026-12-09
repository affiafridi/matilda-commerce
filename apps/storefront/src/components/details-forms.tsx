'use client';

import { type FormEvent, useRef, useState } from 'react';
import { csrfToken } from '@/lib/csrf';
import type { Customer } from '@/lib/customer';
import type { MeWords } from '@/lib/words';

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

/** The customer's details, the password, and deleting the account. */
export function DetailsForms({
  customer,
  market,
  base,
  languages,
  words,
}: {
  customer: Customer;
  market: string;
  base: string;
  languages: Array<{ code: string; name: string }>;
  words: MeWords['me'];
}) {
  const [name, setName] = useState(customer.fullName);
  // The phone is kept as typed after +971; the API stores the full number.
  const [phone, setPhone] = useState((customer.phone ?? '').replace(/^\+971\s*/, ''));
  const [language, setLanguage] = useState(
    customer.preferredLanguage ?? languages[0]?.code ?? 'en',
  );
  const [news, setNews] = useState(customer.marketingConsent);
  const [saved, setSaved] = useState('');
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState('');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [pwProblem, setPwProblem] = useState('');
  const [confirm, setConfirm] = useState('');
  const [delProblem, setDelProblem] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);

  const fail = (status: number, code?: string) => {
    if (status === 429) return words.tooMany;
    if (code === 'WEAK_PASSWORD') return words.weakPw;
    if (code === 'INVALID_CREDENTIALS') return words.wrongPw;
    return words.failed;
  };

  async function saveDetails(e: FormEvent) {
    e.preventDefault();
    setSaved('');
    setProblem('');
    setBusy('details');
    const digits = phone.replace(/\D/g, '').replace(/^0+/, '');
    const r = await send('PATCH', 'me', market, {
      fullName: name.trim(),
      phone: digits ? `+971${digits}` : null,
      preferredLanguage: language,
      marketingConsent: news,
    });
    if (r.status === 200) setSaved(words.saved);
    else setProblem(fail(r.status, r.code));
    setBusy('');
  }

  async function changePassword(e: FormEvent) {
    e.preventDefault();
    setSaved('');
    setPwProblem('');
    setBusy('password');
    const r = await send('POST', 'me/password', market, {
      currentPassword: current,
      newPassword: next,
    });
    if (r.status === 204) {
      setSaved(words.pwChanged);
      setCurrent('');
      setNext('');
    } else setPwProblem(fail(r.status, r.code));
    setBusy('');
  }

  async function deleteAccount(e: FormEvent) {
    e.preventDefault();
    setDelProblem('');
    setBusy('delete');
    const r = await send('POST', 'me/deletion-request', market, { password: confirm });
    if (r.status === 202) window.location.assign(`${base}/account`);
    else {
      setDelProblem(fail(r.status, r.code));
      setBusy('');
    }
  }

  return (
    <>
      <div className="pair">
        <form onSubmit={(e) => void saveDetails(e)} noValidate>
          <h2>{words.dH}</h2>
          {problem && (
            <p className="alert" role="alert">
              {problem}
            </p>
          )}
          <div className="two">
            <div className="field">
              <label htmlFor="dn">{words.name}</label>
              <input
                id="dn"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="dm">{words.mobile}</label>
              <div className="phone">
                <span>+971</span>
                <input
                  id="dm"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel-national"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                />
              </div>
            </div>
          </div>
          <div className="two">
            <div className="field">
              <label htmlFor="de">{words.email}</label>
              <input id="de" value={customer.email} readOnly dir="ltr" />
            </div>
            <div className="field">
              <label htmlFor="dl">{words.lang}</label>
              <select id="dl" value={language} onChange={(e) => setLanguage(e.target.value)}>
                {languages.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={news} onChange={(e) => setNews(e.target.checked)} />
            <span>{words.news}</span>
          </label>
          <div className="btnrow">
            <button className="btn" disabled={busy === 'details'}>
              {words.save}
            </button>
            {saved === words.saved && (
              <span className="saved" role="status">
                {saved}
              </span>
            )}
          </div>
        </form>
        <form onSubmit={(e) => void changePassword(e)} noValidate>
          <h2>{words.pwH}</h2>
          {pwProblem && (
            <p className="alert" role="alert">
              {pwProblem}
            </p>
          )}
          <div className="field">
            <label htmlFor="pc">{words.pwCur}</label>
            <input
              id="pc"
              type="password"
              autoComplete="current-password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pn">{words.newpw}</label>
            <input
              id="pn"
              type="password"
              autoComplete="new-password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              required
            />
            <p className="hint">{words.pwHint}</p>
          </div>
          <div className="btnrow">
            <button className="btn line" disabled={busy === 'password' || !current || !next}>
              {words.pwBtn}
            </button>
            {saved === words.pwChanged && (
              <span className="saved" role="status">
                {saved}
              </span>
            )}
          </div>
        </form>
      </div>
      <p className="note">
        <span>{words.dMailhint}</span>
        <button type="button" className="u red" onClick={() => dialog.current?.showModal()}>
          {words.delBtn}
        </button>
      </p>
      <dialog ref={dialog} aria-labelledby="del-h">
        <h2 id="del-h">{words.delTitle}</h2>
        <p className="muted">{words.delAsk}</p>
        <form onSubmit={(e) => void deleteAccount(e)} noValidate>
          {delProblem && (
            <p className="alert" role="alert">
              {delProblem}
            </p>
          )}
          <div className="field">
            <label htmlFor="dp">{words.pwH}</label>
            <input
              id="dp"
              type="password"
              autoComplete="current-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
            />
          </div>
          <div className="btnrow" style={{ gap: 24 }}>
            <button className="btn danger" disabled={busy === 'delete' || !confirm}>
              {words.delConfirm}
            </button>
            <button type="button" className="u" onClick={() => dialog.current?.close()}>
              {words.keep}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
