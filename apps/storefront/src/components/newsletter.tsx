'use client';

import { useState } from 'react';

export type NewsletterWords = Record<
  'title' | 'text' | 'label' | 'placeholder' | 'subscribe' | 'consent' | 'closed',
  string
>;

/** There is no sign-up service yet, so sending says so and keeps nothing. */
export function Newsletter({ words }: { words: NewsletterWords }) {
  const [sent, setSent] = useState(false);
  return (
    <div className="fnews">
      <div>
        <h2>{words.title}</h2>
        <p>{words.text}</p>
      </div>
      <form
        className="fform"
        onSubmit={(e) => {
          e.preventDefault();
          setSent(true);
        }}
      >
        <label className="vh" htmlFor="news-email">
          {words.label}
        </label>
        <input
          id="news-email"
          type="email"
          autoComplete="email"
          placeholder={words.placeholder}
          required
        />
        <button className="btn">{words.subscribe}</button>
        <label className="fconsent">
          <input type="checkbox" required />
          {words.consent}
        </label>
        <p className="fconsent" role="status">
          {sent ? words.closed : ''}
        </p>
      </form>
    </div>
  );
}
