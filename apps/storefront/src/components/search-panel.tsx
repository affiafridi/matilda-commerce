'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { CloseIcon, SearchIcon } from './icons';

const OPEN = 'mf-search-open';
/** Opens the search panel, from the search box or the search button of a phone. */
export const openSearch = (typed = '') =>
  window.dispatchEvent(new CustomEvent(OPEN, { detail: typed }));

interface Hit {
  id: string;
  name: string;
  slug: string;
  from: boolean;
  price: string;
  image: string | null;
}

const say = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ''));

/** The query's letters, marked inside a name. */
function marked(text: string, q: string): ReactNode {
  const at = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  );
}

/**
 * The search that opens over the page when the search box is clicked: it asks the shop as the
 * visitor types (no page load), shows matching products with their photo and price, and offers
 * popular searches. Arrow keys move through the results, Enter opens one, Escape closes.
 */
export function SearchPanel({
  base,
  language,
  terms,
  words,
}: {
  base: string;
  language: string;
  terms: string[];
  words: Record<string, string>;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  // A skeleton only for an answer that is slow; a quick one swaps the list without a flash.
  const [slow, setSlow] = useState(false);
  const [active, setActive] = useState(-1);
  const term = q.trim();

  useEffect(() => {
    if (!loading) return;
    const timer = setTimeout(() => setSlow(true), 350);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [loading]);

  const ask = useCallback(
    (text: string, signal: AbortSignal) => {
      setLoading(true);
      const query = new URLSearchParams({ q: text, lang: language });
      fetch(`/api/v1/search?${query}`, { signal })
        .then((r) => (r.ok ? (r.json() as Promise<{ items: Hit[]; total: number }>) : null))
        .then((found) => {
          setHits(found?.items ?? []);
          setTotal(found?.total ?? 0);
          setActive(-1);
          setLoading(false);
        })
        .catch((error: unknown) => {
          if ((error as Error).name !== 'AbortError') setLoading(false);
        });
    },
    [language],
  );

  // Opened by the search box: start with the newest products.
  useEffect(() => {
    const open = (e: Event) => {
      setQ((e as CustomEvent<string>).detail);
      if (!dialog.current?.open) dialog.current?.showModal();
      requestAnimationFrame(() => input.current?.focus());
    };
    window.addEventListener(OPEN, open);
    return () => window.removeEventListener(OPEN, open);
  }, []);

  // A short pause after the last key, and an answer that arrives late never replaces a newer one.
  useEffect(() => {
    const control = new AbortController();
    const timer = setTimeout(() => ask(term, control.signal), term ? 160 : 0);
    return () => {
      clearTimeout(timer);
      control.abort();
    };
  }, [term, ask]);

  const close = () => dialog.current?.close();
  const results = `${base}/search?${new URLSearchParams({ q: term })}`;
  const suggestions = term
    ? terms.filter((t) => t.toLowerCase().includes(term.toLowerCase()))
    : terms;
  const shownTerms = suggestions.length ? suggestions : terms.slice(0, 3);

  const go = (to: string) => {
    close();
    router.push(to);
  };
  const keys = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!hits.length) return;
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((a) => (a + step + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = hits[active];
      if (hit) go(`${base}/product/${encodeURIComponent(hit.slug)}`);
      else if (term) go(results);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="spanel"
      aria-label={words.placeholder}
      // The focus handed back to a text box on closing does not take typing until it is renewed.
      onClose={() => {
        const box = document.activeElement;
        if (box instanceof HTMLInputElement) {
          box.blur();
          box.focus();
        }
      }}
      onClick={(e) => e.target === e.currentTarget && close()}
    >
      <div className="sbar">
        <SearchIcon size={20} />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label={words.placeholder}
          aria-expanded
          aria-controls="shits"
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `shit${active}` : undefined}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={words.placeholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={keys}
        />
        <button type="button" className="sclose" aria-label={words.close} onClick={close}>
          <CloseIcon />
        </button>
      </div>
      <p className="vh" aria-live="polite">
        {term && !loading ? say(words.count ?? '', { n: total }) : ''}
      </p>
      <div className="sres">
        <div className="sterms">
          <h3>{term ? words.suggestions : words.popular}</h3>
          {shownTerms.map((t) => (
            <Link key={t} href={`${base}/search?${new URLSearchParams({ q: t })}`} onClick={close}>
              {marked(t, term)}
            </Link>
          ))}
        </div>
        <div>
          <h3>
            {!term
              ? words.newest
              : loading && slow
                ? ''
                : hits.length
                  ? say(words.count ?? '', { n: total })
                  : ''}
          </h3>
          {loading && slow && (
            <ul className="sk-hits" aria-hidden>
              {Array.from({ length: term ? 6 : 4 }, (_, i) => (
                <li key={i} className="sk-hit">
                  <span className="sk" />
                  <span className="sk-stack">
                    <i className="sk sk-line" />
                    <i className="sk sk-line short" />
                  </span>
                  <i className="sk sk-line" style={{ width: '100%' }} />
                </li>
              ))}
            </ul>
          )}
          <ul
            className="shits"
            id="shits"
            role="listbox"
            aria-label={words.newest}
            hidden={loading && slow}
          >
            {hits.map((p, i) => (
              <li key={p.id}>
                <Link
                  id={`shit${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="shit"
                  href={`${base}/product/${encodeURIComponent(p.slug)}`}
                  onClick={close}
                >
                  <figure>
                    {/* eslint-disable-next-line @next/next/no-img-element -- sized by the API */}
                    {p.image && <img alt="" src={p.image} />}
                  </figure>
                  <span>{marked(p.name, term)}</span>
                  <b>
                    {p.from && `${words.from} `}
                    {p.price}
                  </b>
                </Link>
              </li>
            ))}
            {term && !(loading && slow) && hits.length === 0 && (
              <li className="sempty">{say(words.none ?? '', { q: term })}</li>
            )}
          </ul>
          {term && !(loading && slow) && total > hits.length && (
            <Link className="u sall" href={results} onClick={close}>
              {words.seeAll}
            </Link>
          )}
        </div>
      </div>
    </dialog>
  );
}
