'use client';

import Link from 'next/link';
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import type { AccountWords } from '@/lib/words';

export type AccountView = 'login' | 'register' | 'forgot' | 'reset' | 'verify';
type Screen = AccountView | 'registered' | 'sent' | 'changed' | 'expired' | 'verified';

const SCREEN_PHOTO: Record<Screen, keyof AccountWords['photos']> = {
  login: 'login',
  register: 'register',
  registered: 'register',
  forgot: 'forgot',
  sent: 'forgot',
  reset: 'reset',
  changed: 'reset',
  expired: 'expired',
  verify: 'expired',
  verified: 'reset',
};

const MAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const COMMON = ['password', '123456', 'qwerty', 'matilda', 'flower', 'welcome', 'iloveyou'];

/** The live checklist under a new password. The API still decides. */
function rulesOf(value: string, email: string) {
  const lower = value.toLowerCase();
  const name = email.split('@')[0]?.toLowerCase() ?? '';
  return {
    len: value.length >= 10,
    mix: value.length > 0 && new Set(value).size >= 5 && !COMMON.some((c) => lower.includes(c)),
    mail: value.length > 0 && !(name.length >= 4 && lower.includes(name)),
  };
}

async function call(path: string, body: unknown, market: string) {
  try {
    const res = await fetch(`/api/v1/customer/auth/${path}?market=${market}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as { code?: string };
    return { status: res.status, code: data.code };
  } catch {
    return { status: 0, code: undefined };
  }
}

function Password({
  id,
  words,
  value,
  onChange,
  autoComplete,
  rules,
  email,
  invalid,
}: {
  id: string;
  words: AccountWords['words'];
  value: string;
  onChange: (v: string) => void;
  autoComplete: string;
  rules?: boolean;
  email?: string;
  invalid?: boolean;
}) {
  const [shown, setShown] = useState(false);
  const ok = rulesOf(value, email ?? '');
  return (
    <>
      <div className="pw">
        <input
          id={id}
          type={shown ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={rules ? `${id}-rules` : undefined}
          aria-invalid={invalid || undefined}
          required
        />
        <button
          type="button"
          aria-controls={id}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? words.hide : words.show}
        </button>
      </div>
      {rules && (
        <ul className="rules" id={`${id}-rules`} aria-live="polite">
          <li className={ok.len ? 'ok' : ''}>{words.r1}</li>
          <li className={ok.mix ? 'ok' : ''}>{words.r2}</li>
          <li className={ok.mail ? 'ok' : ''}>{words.r3}</li>
        </ul>
      )}
    </>
  );
}

const Mark = ({ children }: { children: ReactNode }) => (
  <span className="mark" aria-hidden="true">
    <svg width="26" height="26" viewBox="0 0 24 24">
      {children}
    </svg>
  </span>
);
const mailMark = (
  <Mark>
    <path
      d="M3.5 6.5h17v11h-17z M3.5 7l8.5 6.5L20.5 7"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </Mark>
);
const tickMark = (
  <Mark>
    <path d="m5 12.5 4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
  </Mark>
);

/**
 * Sign in, create an account, and the password and email links, as in the approved account
 * mockup. The API owns every decision; this only asks and shows the answer.
 */
export function AccountForms({
  view,
  token,
  market,
  base,
  home,
  data,
}: {
  view: AccountView;
  token: string;
  market: string;
  base: string;
  home: string;
  data: AccountWords;
}) {
  const { words, photos, terms, privacy } = data;
  const [screen, setScreen] = useState<Screen>(view === 'reset' && !token ? 'expired' : view);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [news, setNews] = useState(false);
  const [busy, setBusy] = useState(view === 'verify');
  const [problem, setProblem] = useState('');
  const [field, setField] = useState('');
  const [wait, setWait] = useState(0);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [screen]);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  // The link in the confirmation email: the page itself confirms.
  const confirmed = useRef(false);
  useEffect(() => {
    if (view !== 'verify' || confirmed.current) return;
    confirmed.current = true;
    void call('verify-email', { token }, market).then((r) => {
      setScreen(r.status === 204 ? 'verified' : 'verify');
      setBusy(false);
    });
  }, [view, token, market]);

  const fail = (status: number, code?: string) => {
    if (status === 429) return words.tooMany;
    if (code === 'WEAK_PASSWORD') return words.pwWeak;
    return words.failed;
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    setProblem('');
    setField('');
    if (!MAIL.test(email.trim()) && screen !== 'reset') return setField('email');
    if (screen === 'register' && !name.trim()) return setField('name');
    if (!password && screen !== 'forgot') return setField('password');
    setBusy(true);
    const mail = email.trim().toLowerCase();
    if (screen === 'login') {
      const r = await call('login', { email: mail, password }, market);
      if (r.status === 200) return window.location.assign(home);
      setProblem(r.status === 401 ? 'login' : fail(r.status));
    } else if (screen === 'register') {
      const r = await call(
        'register',
        {
          email: mail,
          password,
          fullName: name.trim(),
          ...(phone.trim() && { phone: `+971${phone.replace(/\D/g, '').replace(/^0+/, '')}` }),
          marketingConsent: news,
        },
        market,
      );
      if (r.status === 202) setScreen('registered');
      else if (r.code === 'WEAK_PASSWORD') setField('password');
      else setProblem(fail(r.status, r.code));
    } else if (screen === 'forgot') {
      const r = await call('forgot-password', { email: mail }, market);
      if (r.status === 202) {
        setScreen('sent');
        setWait(60);
      } else setProblem(fail(r.status));
    } else if (screen === 'reset') {
      const r = await call('reset-password', { token, password }, market);
      if (r.status === 204) setScreen('changed');
      else if (r.code === 'INVALID_TOKEN') setScreen('expired');
      else if (r.code === 'WEAK_PASSWORD') setField('password');
      else setProblem(fail(r.status, r.code));
    }
    setBusy(false);
  }

  async function again() {
    setWait(60);
    await call('forgot-password', { email: email.trim().toLowerCase() }, market);
  }

  const acct = `${base}/account`;
  const mailLike = (
    <p className="mail">
      <span>{screen === 'sent' ? words.sentP : words.regdP}</span>
      {screen === 'sent' ? ' ' : <br />}
      <b>{email.trim()}</b>
      {screen === 'sent' && <span>{words.sentP2}</span>}
    </p>
  );
  const flip = (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" className="flip">
      <path d="M20 12H5m6-6-6 6 6 6" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
  const fieldError = (key: string, text: string) =>
    field === key && (
      <p className="err" role="alert">
        {text}
      </p>
    );
  const bad = (key: string) => (field === key ? 'field invalid' : 'field');
  const title = (text: string) => (
    <h1 ref={heading} tabIndex={-1}>
      {text}
    </h1>
  );

  return (
    <div className="acct">
      <div className="pane">
        <div className="inner">
          {screen === 'login' && (
            <section>
              {title(words.loginH)}
              <p className="lead">{words.loginLead}</p>
              {problem && (
                <p className="alert" role="alert">
                  {problem === 'login' ? (
                    <>
                      <b>{words.loginErrh}</b>
                      <span>{words.loginErrp}</span>
                    </>
                  ) : (
                    <b>{problem}</b>
                  )}
                </p>
              )}
              <form noValidate onSubmit={submit}>
                <div className={bad('email')}>
                  <label htmlFor="le">{words.email}</label>
                  <input
                    id="le"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={field === 'email' || undefined}
                    required
                  />
                  {fieldError('email', words.emailErr)}
                </div>
                <div className={bad('password')}>
                  <label htmlFor="lp">
                    <span>{words.password}</span>
                    <Link className="u" href={`${acct}/forgot-password`}>
                      {words.forgot}
                    </Link>
                  </label>
                  <Password
                    id="lp"
                    words={words}
                    value={password}
                    onChange={setPassword}
                    autoComplete="current-password"
                    invalid={field === 'password'}
                  />
                  {fieldError('password', words.pwErrEmpty)}
                </div>
                <button className="btn" aria-busy={busy || undefined} disabled={busy}>
                  {words.loginBtn}
                </button>
              </form>
              <p className="or">{words.new}</p>
              <Link className="btn line" href={`${acct}/register`}>
                {words.create}
              </Link>
              <p className="small" style={{ marginTop: 24 }}>
                {words.guest}
              </p>
            </section>
          )}

          {screen === 'register' && (
            <section>
              {title(words.regH)}
              <p className="lead">{words.regLead}</p>
              <ul className="benefits">
                {[words.b1, words.b2, words.b3].map((b) => (
                  <li key={b}>
                    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        d="m5 12.5 4.5 4.5L19 7.5"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.5"
                      />
                    </svg>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
              {problem && (
                <p className="alert" role="alert">
                  <b>{problem}</b>
                </p>
              )}
              <form noValidate onSubmit={submit}>
                <div className={bad('name')}>
                  <label htmlFor="rn">{words.name}</label>
                  <input
                    id="rn"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                  {fieldError('name', words.nameErr)}
                </div>
                <div className={bad('email')}>
                  <label htmlFor="re">{words.email}</label>
                  <input
                    id="re"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={field === 'email' || undefined}
                    required
                  />
                  {fieldError('email', words.emailErr)}
                </div>
                <div className="field">
                  <label htmlFor="rm">
                    <span>{words.mobile}</span>
                    <span className="opt">{words.optional}</span>
                  </label>
                  <div className="phone">
                    <span>+971</span>
                    <input
                      id="rm"
                      type="tel"
                      autoComplete="tel-national"
                      inputMode="tel"
                      placeholder="50 123 4567"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                  <p className="hint">{words.mobileHint}</p>
                </div>
                <div className={bad('password')}>
                  <label htmlFor="rp">{words.password}</label>
                  <Password
                    id="rp"
                    words={words}
                    value={password}
                    onChange={setPassword}
                    autoComplete="new-password"
                    rules
                    email={email}
                    invalid={field === 'password'}
                  />
                  {fieldError('password', words.pwWeak)}
                </div>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={news}
                    onChange={(e) => setNews(e.target.checked)}
                  />
                  <span>{words.news}</span>
                </label>
                <button className="btn" aria-busy={busy || undefined} disabled={busy}>
                  {words.create}
                </button>
                <p className="small">
                  {words.termsA}{' '}
                  {terms && (
                    <Link className="u" href={`${base}${terms.path}`}>
                      {terms.label}
                    </Link>
                  )}{' '}
                  {words.termsAnd}{' '}
                  {privacy && (
                    <Link className="u" href={`${base}${privacy.path}`}>
                      {privacy.label}
                    </Link>
                  )}
                  .
                </p>
              </form>
              <p className="or">{words.have}</p>
              <Link className="btn line" href={acct}>
                {words.loginBtn}
              </Link>
            </section>
          )}

          {screen === 'registered' && (
            <section className="done">
              {mailMark}
              {title(words.regdH)}
              {mailLike}
              <p className="muted">{words.regdQ}</p>
              <Link className="btn" href={home}>
                {words.shop}
              </Link>
            </section>
          )}

          {screen === 'forgot' && (
            <section>
              <Link className="back" href={acct}>
                {flip}
                <span>{words.backlogin}</span>
              </Link>
              {title(words.fgH)}
              <p className="lead">{words.fgLead}</p>
              {problem && (
                <p className="alert" role="alert">
                  <b>{problem}</b>
                </p>
              )}
              <form noValidate onSubmit={submit}>
                <div className={bad('email')}>
                  <label htmlFor="fe">{words.email}</label>
                  <input
                    id="fe"
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={field === 'email' || undefined}
                    required
                  />
                  {fieldError('email', words.emailErr)}
                </div>
                <button className="btn" aria-busy={busy || undefined} disabled={busy}>
                  {words.fgBtn}
                </button>
              </form>
            </section>
          )}

          {screen === 'sent' && (
            <section className="done">
              {mailMark}
              {title(words.sentH)}
              {mailLike}
              <p className="muted">{words.sentQ}</p>
              <button type="button" className="btn line" disabled={wait > 0} onClick={again}>
                {wait > 0 ? words.wait.replace('{n}', String(wait)) : words.resendBtn}
              </button>
              <p className="small">
                <button type="button" className="u link" onClick={() => setScreen('forgot')}>
                  {words.other}
                </button>{' '}
                ·{' '}
                <Link className="u" href={acct}>
                  {words.backlogin}
                </Link>
              </p>
            </section>
          )}

          {screen === 'reset' && (
            <section>
              {title(words.rsH)}
              <p className="lead">{words.rsLead2}</p>
              {problem && (
                <p className="alert" role="alert">
                  <b>{problem}</b>
                </p>
              )}
              <form noValidate onSubmit={submit}>
                <div className={bad('password')}>
                  <label htmlFor="np">{words.newpw}</label>
                  <Password
                    id="np"
                    words={words}
                    value={password}
                    onChange={setPassword}
                    autoComplete="new-password"
                    rules
                    invalid={field === 'password'}
                  />
                  {fieldError('password', words.pwErr)}
                </div>
                <button className="btn" aria-busy={busy || undefined} disabled={busy}>
                  {words.rsBtn}
                </button>
              </form>
            </section>
          )}

          {screen === 'changed' && (
            <section className="done">
              {tickMark}
              {title(words.chH)}
              <p className="muted">{words.chP}</p>
              <Link className="btn" href={acct}>
                {words.loginBtn}
              </Link>
            </section>
          )}

          {screen === 'verified' && (
            <section className="done">
              {tickMark}
              {title(words.verifiedH)}
              <p className="muted">{words.verifiedP}</p>
              <Link className="btn" href={acct}>
                {words.loginBtn}
              </Link>
            </section>
          )}

          {(screen === 'expired' || (screen === 'verify' && !busy)) && (
            <section className="done">
              <Mark>
                <circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" strokeWidth="1.3" />
                <path d="M12 7.5V12l3 2" fill="none" stroke="currentColor" strokeWidth="1.3" />
              </Mark>
              {title(words.exH)}
              <p className="muted">{screen === 'verify' ? words.verifyBadP : words.exP}</p>
              {screen === 'verify' ? (
                <Link className="btn" href={acct}>
                  {words.loginBtn}
                </Link>
              ) : (
                <Link className="btn" href={`${acct}/forgot-password`}>
                  {words.exBtn}
                </Link>
              )}
              {screen !== 'verify' && (
                <p className="small">
                  <Link className="u" href={acct}>
                    {words.backlogin}
                  </Link>
                </p>
              )}
            </section>
          )}
        </div>
      </div>
      <figure className="photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- studio photograph */}
        <img alt="" src={photos[SCREEN_PHOTO[screen]]} />
      </figure>
    </div>
  );
}
