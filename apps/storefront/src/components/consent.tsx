'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';

type Provider = 'GA4' | 'GTM' | 'META_PIXEL';
type Tags = Partial<Record<Provider, string>>;
interface Answer {
  recorded: boolean;
  choice: { analytics: boolean; marketing: boolean };
  policyVersion: string | null;
  tags: Tags;
}

const OPEN = 'mf-consent-open';
/** Opens the cookie choice again, from "Cookie settings" in the footer. */
export const openConsent = () => window.dispatchEvent(new Event(OPEN));

type Win = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
  fbq?: ((...args: unknown[]) => void) & { queue?: unknown[]; loaded?: boolean };
};

const script = (src: string) => {
  if (document.querySelector(`script[src="${src}"]`)) return;
  const el = document.createElement('script');
  el.async = true;
  el.src = src;
  document.head.appendChild(el);
};

/** Loads a tag once; only tags the visitor's choice allows ever reach this. */
function load(tags: Tags) {
  const w = window as Win;
  if (tags.GA4 || tags.GTM) w.dataLayer = w.dataLayer ?? [];
  if (tags.GA4 && !w.gtag) {
    w.gtag = function gtag() {
      // gtag reads the arguments object itself.
      // eslint-disable-next-line prefer-rest-params
      w.dataLayer!.push(arguments);
    };
    w.gtag('js', new Date());
    w.gtag('config', tags.GA4);
    script(`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.GA4)}`);
  }
  if (tags.GTM) {
    w.dataLayer!.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
    script(`https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.GTM)}`);
  }
  if (tags.META_PIXEL && !w.fbq) {
    const fbq = Object.assign(
      (...args: unknown[]) => {
        fbq.queue!.push(args);
      },
      { queue: [] as unknown[], loaded: true, version: '2.0', push: undefined as unknown },
    );
    fbq.push = fbq;
    w.fbq = fbq;
    w.fbq('init', tags.META_PIXEL);
    w.fbq('track', 'PageView');
    script('https://connect.facebook.net/en_US/fbevents.js');
  }
}

/**
 * The cookie choice. It is asked once (and again when the wording changes); until the visitor
 * says yes, no analytics or marketing tag is loaded. The API decides which tags a choice allows.
 */
export function Consent({
  market,
  base,
  policy,
  words,
}: {
  market: string;
  base: string;
  policy: string;
  words: Record<string, string>;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [details, setDetails] = useState(false);
  const [choice, setChoice] = useState({ analytics: false, marketing: false });
  const [busy, setBusy] = useState(false);
  const tags = useRef<Tags>({});
  const first = useRef(true);
  const query = `?${new URLSearchParams({ market })}`;

  const apply = useCallback((answer: Answer) => {
    tags.current = answer.tags ?? {};
    load(tags.current);
  }, []);

  useEffect(() => {
    let live = true;
    fetch(`/api/v1/consent${query}`)
      .then((r) => (r.ok ? (r.json() as Promise<Answer>) : null))
      .then((answer) => {
        if (!live || !answer) return;
        setChoice(answer.choice);
        apply(answer);
        if (!answer.recorded || answer.policyVersion !== policy) setOpen(true);
      })
      .catch(() => {});
    const again = () => {
      setDetails(true);
      setOpen(true);
    };
    window.addEventListener(OPEN, again);
    return () => {
      live = false;
      window.removeEventListener(OPEN, again);
    };
  }, [query, policy, apply]);

  // A page view for the pixel on each page after the first (GA4 counts them itself).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (tags.current.META_PIXEL) (window as Win).fbq?.('track', 'PageView');
  }, [pathname]);

  const save = async (next: { analytics: boolean; marketing: boolean }) => {
    setBusy(true);
    setChoice(next);
    const res = await fetch(`/api/v1/consent${query}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...next, policyVersion: policy }),
    }).catch(() => null);
    setBusy(false);
    // A tag that is already running cannot be unloaded: a fresh page leaves out what was withdrawn.
    const loaded = tags.current;
    if (res?.ok) {
      const answer = (await res.json()) as Answer;
      if (Object.keys(loaded).some((key) => !answer.tags?.[key as Provider])) {
        window.location.reload();
        return;
      }
      apply(answer);
    }
    setOpen(false);
    setDetails(false);
  };

  if (!open) return null;
  const row = (key: 'analytics' | 'marketing') => (
    <label className="crow">
      <span>
        <b>{words[key]}</b>
        <small>{words[`${key}Text`]}</small>
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={choice[key]}
        onChange={(e) => setChoice({ ...choice, [key]: e.target.checked })}
      />
    </label>
  );
  return (
    <section className="consent" role="dialog" aria-labelledby="consenth" aria-live="polite">
      <div className="ctext">
        <h2 id="consenth">{words.title}</h2>
        <p>
          {words.text}{' '}
          <Link className="u" href={`${base}/cookies`}>
            {words.policyLink}
          </Link>
        </p>
      </div>
      {details && (
        <div className="cdetails">
          <div className="crow">
            <span>
              <b>{words.necessary}</b>
              <small>{words.necessaryText}</small>
            </span>
            <input type="checkbox" role="switch" checked disabled />
          </div>
          {row('analytics')}
          {row('marketing')}
        </div>
      )}
      <div className="cacts">
        {details ? (
          <button type="button" className="btn" disabled={busy} onClick={() => void save(choice)}>
            {words.save}
          </button>
        ) : (
          <>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => void save({ analytics: true, marketing: true })}
            >
              {words.accept}
            </button>
            <button
              type="button"
              className="btn line"
              disabled={busy}
              onClick={() => void save({ analytics: false, marketing: false })}
            >
              {words.reject}
            </button>
            <button type="button" className="u" onClick={() => setDetails(true)}>
              {words.choose}
            </button>
          </>
        )}
      </div>
    </section>
  );
}

/** "Cookie settings" in the footer: opens the choice again. */
export function CookieSettings({ label }: { label: string }) {
  return (
    <button type="button" className="linkish" onClick={openConsent}>
      {label}
    </button>
  );
}
