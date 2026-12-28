'use client';

import { useEffect } from 'react';
import { avifOf } from '@/lib/media-url';

/** Photos of a card change one by one while the pointer rests on it. */
export function CardPhotos() {
  useEffect(() => {
    const timers = new Map<HTMLElement, ReturnType<typeof setInterval>>();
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
      if (link.querySelectorAll('img').length < urls.length) {
        urls.slice(1).forEach((url) => {
          const img = document.createElement('img');
          img.alt = '';
          img.className = 'more';
          const avif = avifOf(url);
          if (!avif) {
            img.src = url;
            link.append(img);
            return;
          }
          // The same AVIF-or-WebP choice as the first photo (see Photo).
          const picture = document.createElement('picture');
          const source = document.createElement('source');
          source.type = 'image/avif';
          source.srcset = avif;
          picture.append(source, img);
          img.src = url;
          link.append(picture);
        });
        show(ph, 0);
      }
      let at = 0;
      const photos = () => [...ph.querySelectorAll<HTMLImageElement>('a img')];
      // Only move on to a photo that has finished loading, so a slow one never shows a blank card.
      const next = () => {
        const to = (at + 1) % urls.length;
        const img = photos()[to];
        if (img && !(img.complete && img.naturalWidth > 0)) return;
        at = to;
        show(ph, at);
      };
      timers.set(ph, setInterval(next, 1000));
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
