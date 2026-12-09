'use client';

import { usePathname } from 'next/navigation';
import { useState } from 'react';

/** The email band above the footer on the home page. Sign-up is not open yet, and says so. */
export function Newsletter({
  home,
  words,
}: {
  home: string;
  words: Record<'title' | 'text' | 'label' | 'placeholder' | 'subscribe' | 'closed', string>;
}) {
  const [asked, setAsked] = useState(false);
  // The server sees the inner /en address and the browser the plain one.
  if ((usePathname().replace(/^\/en(?=\/|$)/, '') || '/') !== home) return null;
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
          setAsked(true);
        }}
      >
        <label className="vh" htmlFor="fe">
          {words.label}
        </label>
        <input id="fe" type="email" required placeholder={words.placeholder} />
        <button type="submit" className="btn">
          {words.subscribe}
        </button>
        <p className="fnote" role="status">
          {asked && words.closed}
        </p>
      </form>
    </div>
  );
}
