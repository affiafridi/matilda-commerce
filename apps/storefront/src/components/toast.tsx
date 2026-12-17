'use client';

import { useEffect, useState } from 'react';
import { onToast, type ToastMessage } from '@/lib/cart';

export function Toast() {
  const [message, setMessage] = useState<ToastMessage & { show: boolean }>({
    text: '',
    show: false,
  });
  useEffect(() => {
    let timer: number | undefined;
    const off = onToast((next) => {
      setMessage({ ...next, show: true });
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setMessage({ ...next, show: false }), 4500);
    });
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, []);
  const { action } = message;
  return (
    <div className={`toast${message.show ? ' show' : ''}`} role="status">
      <span>{message.text}</span>
      {action && message.show && (
        <button
          type="button"
          onClick={() => {
            setMessage({ ...message, show: false });
            action.run();
          }}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}
