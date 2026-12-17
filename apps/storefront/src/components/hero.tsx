'use client';

import Link from 'next/link';
import { type CSSProperties, useEffect, useRef, useState } from 'react';
import { Arrow, BackArrow, PauseIcon, PlayIcon } from './icons';

export interface Slide {
  photo: string;
  position: string;
  eyebrow: string;
  title: string[];
  text: string;
  cta: string;
  name: string;
  href: string;
}

const LENGTH = 6500;
const timing: CSSProperties & Record<'--dur', string> = { padding: 0, '--dur': `${LENGTH}ms` };
const pad = (n: number) => String(n).padStart(2, '0');

export function Hero({
  slides,
  words,
}: {
  slides: Slide[];
  words: Record<'featured' | 'previous' | 'next' | 'pause' | 'play' | 'peek', string>;
}) {
  const [at, setAt] = useState({ cur: 0, prev: -1 });
  const [paused, setPaused] = useState(false);
  const [hover, setHover] = useState(false);
  const [ready, setReady] = useState(false);
  const touch = useRef<number | null>(null);
  // Only the first photo is fetched with the page; the others wait until it has finished loading.
  const [rest, setRest] = useState(false);
  const { cur, prev } = at;
  const go = (n: number) =>
    setAt((s) => ({ cur: (n + slides.length) % slides.length, prev: s.cur }));

  useEffect(() => {
    // After the first paint, so the first slide animates in.
    const frame = requestAnimationFrame(() => {
      setReady(true);
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const load = () => setRest(true);
    if (document.readyState === 'complete') load();
    else window.addEventListener('load', load, { once: true });
    return () => window.removeEventListener('load', load);
  }, []);

  // The filling bar is the clock: when it finishes the next slide starts, so the bar, pausing and
  // hovering can never drift apart.
  const advance = (e: React.AnimationEvent) => {
    if (e.animationName === 'fill' && e.elapsedTime > 1) {
      setAt((s) => ({ cur: (s.cur + 1) % slides.length, prev: s.cur }));
    }
  };

  const next = slides[(cur + 1) % slides.length];
  return (
    <section
      className={paused || hover ? 'hero paused' : 'hero'}
      aria-roledescription="carousel"
      aria-label={words.featured}
      style={timing}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div className="hero-copy">
        <div className="copies">
          {slides.map((s, i) => {
            const Title = i === 0 ? 'h1' : 'h2';
            return (
              <div
                key={s.photo}
                className={ready && i === cur ? 'slide-copy on' : 'slide-copy'}
                role="group"
                aria-roledescription="slide"
                aria-label={`${i + 1} / ${slides.length}`}
                inert={i !== cur}
              >
                <p className="eyebrow">{s.eyebrow}</p>
                <Title className="htitle">
                  {s.title.map((line) => (
                    <span key={line} className="ln">
                      <span>{line}</span>
                    </span>
                  ))}
                </Title>
                <p className="hcopy-text">{s.text}</p>
                <div className="hcta">
                  <Link className="btn" href={s.href}>
                    {s.cta} <Arrow />
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
        <div className="hero-ctrl">
          <span className="count">
            {pad(cur + 1)} / {pad(slides.length)}
          </span>
          <div className="bars">
            {slides.map((s, i) => (
              <button
                key={s.photo}
                type="button"
                className={i < cur ? 'bar done' : i === cur ? 'bar now' : 'bar'}
                aria-label={`${i + 1} / ${slides.length}`}
                onClick={() => go(i)}
                onAnimationEnd={advance}
              >
                <i />
              </button>
            ))}
          </div>
          <div className="arrows">
            <button type="button" aria-label={words.previous} onClick={() => go(cur - 1)}>
              <BackArrow />
            </button>
            <button
              type="button"
              aria-label={paused ? words.play : words.pause}
              onClick={() => setPaused(!paused)}
            >
              {paused ? <PlayIcon /> : <PauseIcon />}
            </button>
            <button type="button" aria-label={words.next} onClick={() => go(cur + 1)}>
              <Arrow />
            </button>
          </div>
        </div>
      </div>
      <div
        className="hero-media"
        onTouchStart={(e) => {
          touch.current = e.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(e) => {
          if (touch.current === null) return;
          const moved = (e.changedTouches[0]?.clientX ?? 0) - touch.current;
          const rtl = document.documentElement.dir === 'rtl';
          if (Math.abs(moved) > 40) go(cur + (moved < 0 !== rtl ? 1 : -1));
          touch.current = null;
        }}
      >
        {slides.map((s, i) => (
          <div
            key={s.photo}
            className={i === cur ? 'slide-img on' : i === prev ? 'slide-img out' : 'slide-img'}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- full-width brand photos */}
            <img
              alt=""
              src={i === 0 || rest ? s.photo : undefined}
              style={{ objectPosition: s.position }}
              loading={i ? 'lazy' : 'eager'}
              fetchPriority={i ? undefined : 'high'}
            />
          </div>
        ))}
        {next && (
          <button type="button" className="next-peek" onClick={() => go(cur + 1)}>
            <span>
              {/* eslint-disable-next-line @next/next/no-img-element -- the next slide's photo */}
              <img alt="" src={rest ? next.photo : undefined} loading="lazy" />
            </span>
            <span style={{ width: 'auto', height: 'auto' }}>
              <small>{words.peek}</small>
              <b style={{ fontWeight: 400 }}>{next.name}</b>
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
