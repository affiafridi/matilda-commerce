'use client';

import { type FormEvent, useEffect, useState } from 'react';
import { csrfToken } from '@/lib/csrf';

export interface ReviewFormWords {
  writeReview: string;
  yourRating: string;
  reviewTitle: string;
  reviewText: string;
  sendReview: string;
  reviewThanks: string;
  reviewPending: string;
  reviewRejected: string;
  reviewOnlyBuyers: string;
  reviewSignIn: string;
  reviewFailed: string;
  star: string;
}

type Mine =
  | { canReview: true; existing: null }
  | { canReview: false; reason: 'REVIEWED'; existing: { status: string } }
  | { canReview: false; reason: 'NOT_PURCHASED'; existing: null };

/**
 * Write-a-review for signed-in customers who received the product. Eligibility is asked after the
 * page loads, so the product page itself stays the same for everyone. The server decides; this
 * only chooses what to show.
 */
export function ReviewForm({
  productId,
  market,
  language,
  account,
  words,
}: {
  productId: string;
  market: string;
  language: string;
  account: string;
  words: ReviewFormWords;
}) {
  const [state, setState] = useState<'loading' | 'signed-out' | Mine>('loading');
  const [rating, setRating] = useState(0);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const ask = async (): Promise<Mine | 'signed-out'> => {
      if (!csrfToken()) return 'signed-out';
      const res = await fetch(
        `/api/v1/customer/reviews/product/${productId}?${new URLSearchParams({ market })}`,
        { cache: 'no-store' },
      );
      if (res.status === 401) return 'signed-out';
      if (!res.ok) return { canReview: false, reason: 'NOT_PURCHASED', existing: null };
      return (await res.json()) as Mine;
    };
    ask()
      .catch((): 'signed-out' => 'signed-out')
      .then((found) => {
        if (!cancelled) setState(found);
      });
    return () => {
      cancelled = true;
    };
  }, [productId, market]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!rating) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/v1/customer/reviews?${new URLSearchParams({ market })}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken() },
        body: JSON.stringify({
          productId,
          rating,
          title: title.trim() || null,
          body: body.trim() || null,
          language: language === 'ar' ? 'ar' : 'en',
        }),
      });
      if (res.ok) setSent(true);
      else setMessage(res.status === 403 ? words.reviewOnlyBuyers : words.reviewFailed);
    } catch {
      setMessage(words.reviewFailed);
    } finally {
      setBusy(false);
    }
  }

  if (state === 'loading') return null;
  if (state === 'signed-out') {
    return (
      <p className="rv-note">
        <a href={account}>{words.reviewSignIn}</a>
      </p>
    );
  }
  if (sent) return <p className="rv-note ok">{words.reviewThanks}</p>;
  if (!state.canReview) {
    if (state.reason === 'REVIEWED') {
      return (
        <p className="rv-note">
          {state.existing.status === 'REJECTED'
            ? words.reviewRejected
            : state.existing.status === 'PENDING'
              ? words.reviewPending
              : null}
        </p>
      );
    }
    return <p className="rv-note">{words.reviewOnlyBuyers}</p>;
  }
  return (
    <form className="rv-form" onSubmit={submit}>
      <h3>{words.writeReview}</h3>
      <fieldset className="rv-pick">
        <legend>{words.yourRating}</legend>
        {[1, 2, 3, 4, 5].map((n) => (
          <label key={n} className={n <= rating ? 'on' : ''}>
            <input
              type="radio"
              name="rating"
              value={n}
              checked={rating === n}
              onChange={() => setRating(n)}
              aria-label={`${n} ${words.star}`}
            />
            <svg viewBox="0 0 24 24" aria-hidden>
              <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
            </svg>
          </label>
        ))}
      </fieldset>
      <label className="rv-f">
        <span>{words.reviewTitle}</span>
        <input
          value={title}
          maxLength={120}
          dir="auto"
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="rv-f">
        <span>{words.reviewText}</span>
        <textarea
          rows={4}
          value={body}
          maxLength={2000}
          dir="auto"
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      {message && (
        <p className="rv-note err" role="alert">
          {message}
        </p>
      )}
      <button type="submit" className="rv-send" disabled={busy || !rating}>
        {words.sendReview}
      </button>
    </form>
  );
}
