'use client';

import { useEffect } from 'react';

/** Photos of a card change one by one while the pointer rests on it. */
export function CardPhotos() {
  useEffect(() => {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timers = new Map<HTMLElement, ReturnType<typeof setInterval> | undefined>();
    const show = (ph: HTMLElement, at: number) => {
      ph.querySelectorAll('a:first-child img').forEach((im, i) => {
        im.classList.toggle('on', i === at);
      });
      ph.querySelectorAll('.dots i').forEach((dot, i) => dot.classList.toggle('on', i === at));
    };
    const card = (e: PointerEvent) => {
      const ph = (e.target as Element).closest<HTMLElement>('.ph[data-imgs]');
      return ph && !ph.contains(e.relatedTarget as Node | null) ? ph : null;
    };
    const over = (e: PointerEvent) => {
      const ph = e.pointerType === 'touch' ? null : card(e);
      if (!ph || timers.has(ph)) return;
      const urls = ph.dataset.imgs?.split(' ') ?? [];
      const link = ph.querySelector('a');
      if (!link || urls.length < 2) return;
      if (!ph.querySelector('.dots')) {
        urls.slice(1).forEach((url) => {
          const img = document.createElement('img');
          img.alt = '';
          img.src = url;
          link.append(img);
        });
        const dots = document.createElement('span');
        dots.className = 'dots';
        dots.setAttribute('aria-hidden', 'true');
        urls.forEach(() => dots.append(document.createElement('i')));
        ph.append(dots);
        show(ph, 0);
      }
      let at = 0;
      const next = () => {
        at = (at + 1) % urls.length;
        show(ph, at);
      };
      if (still) next();
      timers.set(ph, still ? undefined : setInterval(next, 1200));
    };
    const out = (e: PointerEvent) => {
      const ph = card(e);
      if (!ph || !timers.has(ph)) return;
      clearInterval(timers.get(ph));
      timers.delete(ph);
      show(ph, 0);
    };
    document.addEventListener('pointerover', over);
    document.addEventListener('pointerout', out);
    return () => {
      document.removeEventListener('pointerover', over);
      document.removeEventListener('pointerout', out);
      timers.forEach((timer) => clearInterval(timer));
    };
  }, []);
  return null;
}
