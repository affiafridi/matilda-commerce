'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Picture } from '@/lib/types';

const ZOOM = 2.5;

/** Thumbnails, side zoom on hover, and swipe with dots on phones. */
export function Gallery({
  name,
  images,
  words,
}: {
  name: string;
  images: Picture[];
  words: { photos: string; photo: string };
}) {
  const [at, setAt] = useState(0);
  const [dot, setDot] = useState(0);
  const stage = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(false);

  useEffect(() => {
    const off = () => setZoom(false);
    window.addEventListener('scroll', off, { passive: true });
    return () => window.removeEventListener('scroll', off);
  }, []);

  const move = (e: React.MouseEvent) => {
    const box = stage.current;
    const buy = document.querySelector('.buy');
    if (!box || !buy || matchMedia('(max-width:980px)').matches) return setZoom(false);
    setZoom(true);
    const { clientX, clientY } = e;
    requestAnimationFrame(() => {
      const [l, p] = [lens.current, pane.current];
      const img = p?.firstElementChild as HTMLImageElement | null;
      if (!l || !p || !img) return;
      const r = box.getBoundingClientRect();
      const b = buy.getBoundingClientRect();
      const w = b.width + 16;
      const h = Math.min(r.height, innerHeight - Math.max(r.top, 0) - 12);
      Object.assign(p.style, {
        left: `${b.left - 8}px`,
        top: `${Math.max(r.top, 0)}px`,
        width: `${w}px`,
        height: `${h}px`,
      });
      const [lw, lh] = [w / ZOOM, h / ZOOM];
      const x = Math.max(0, Math.min(r.width - lw, clientX - r.left - lw / 2));
      const y = Math.max(0, Math.min(r.height - lh, clientY - r.top - lh / 2));
      Object.assign(l.style, {
        left: `${x}px`,
        top: `${y}px`,
        width: `${lw}px`,
        height: `${lh}px`,
      });
      Object.assign(img.style, {
        width: `${r.width * ZOOM}px`,
        height: `${r.height * ZOOM}px`,
        transform: `translate(${-x * ZOOM}px,${-y * ZOOM}px)`,
      });
    });
  };

  const rtl = () => (document.documentElement.dir === 'rtl' ? 1 : -1);
  const slides = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (slides.current) slides.current.style.transform = `translateX(${rtl() * 100 * at}%)`;
  }, [at]);

  return (
    <div className="gal">
      <div className="thumbs" role="group" aria-label={words.photos}>
        {images.map((image, i) => (
          <button
            key={image.urls.thumbnail}
            type="button"
            aria-label={`${words.photo} ${i + 1}`}
            aria-current={i === at}
            onClick={() => setAt(i)}
            onMouseEnter={() => setAt(i)}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- sized by the API */}
            <img alt="" src={image.urls.thumbnail} />
          </button>
        ))}
      </div>
      <div className="stage" ref={stage} onMouseMove={move} onMouseLeave={() => setZoom(false)}>
        <div
          className="slides"
          ref={slides}
          role="region"
          aria-label={words.photos}
          tabIndex={0}
          onScroll={(e) => {
            const el = e.currentTarget;
            setDot(Math.round(Math.abs(el.scrollLeft) / el.clientWidth));
          }}
        >
          {images.map((image, i) => (
            <figure key={image.urls.large}>
              {/* eslint-disable-next-line @next/next/no-img-element -- sized by the API */}
              <img
                alt={i ? '' : image.alt || name}
                src={image.urls.large ?? image.urls.medium}
                loading={i ? 'lazy' : undefined}
              />
            </figure>
          ))}
        </div>
        {images.length > 1 && (
          <div className="gdots" aria-hidden>
            {images.map((image, i) => (
              <i key={image.urls.large} className={i === dot ? 'on' : undefined} />
            ))}
          </div>
        )}
        {zoom && <div className="lens" ref={lens} />}
      </div>
      {zoom &&
        createPortal(
          // On the page itself, so nothing beside the photo can show through it.
          <div className="zoompane" ref={pane} aria-hidden>
            {/* eslint-disable-next-line @next/next/no-img-element -- the zoomed photo */}
            <img alt="" src={images[at]?.urls.large} />
          </div>,
          document.body,
        )}
    </div>
  );
}
