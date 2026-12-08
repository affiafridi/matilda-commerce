'use client';

import { useEffect, useRef, useState } from 'react';

/** Which branch delivers. The choice is shown only; prices and slots follow it from step 8.4. */
export function BranchPicker({
  from,
  help,
  branches,
}: {
  from: string;
  help: string;
  branches: Array<{ name: string; city: string }>;
}) {
  const [chosen, setChosen] = useState(0);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', away);
      document.removeEventListener('keydown', key);
    };
  }, [open]);

  if (!branches.length) return <span />;
  return (
    <div ref={box}>
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="branches"
        onClick={() => setOpen(!open)}
      >
        {from} <b>{branches[chosen]?.name}</b>
        <i className="caret" aria-hidden />
      </button>
      <div className="pop" id="branches" hidden={!open}>
        <p>{help}</p>
        {branches.map((b, i) => (
          <label key={b.name}>
            <input
              type="radio"
              name="branch"
              checked={chosen === i}
              onChange={() => {
                setChosen(i);
                setOpen(false);
                button.current?.focus();
              }}
            />
            {b.name}
            <small>{b.city}</small>
          </label>
        ))}
      </div>
    </div>
  );
}
