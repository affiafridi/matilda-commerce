import type { ReactNode } from 'react';

export interface ReviewSummary {
  count: number;
  average: number | null;
  distribution: Array<{ stars: number; count: number }>;
}
export interface ReviewItem {
  id: string;
  rating: number;
  title: string | null;
  body: string | null;
  displayName: string;
  createdAt: string;
}
export interface ReviewList extends ReviewSummary {
  items: ReviewItem[];
}

export interface ReviewWords {
  reviews: string;
  noReviews: string;
  reviewCount: string;
  outOf: string;
  star: string;
}

/** Five stars, filled to the rating. The number is also written for screen readers. */
export function Stars({ value, label }: { value: number; label: string }) {
  return (
    <span className="stars" role="img" aria-label={label}>
      {[1, 2, 3, 4, 5].map((n) => (
        <svg key={n} viewBox="0 0 24 24" aria-hidden className={n <= Math.round(value) ? 'on' : ''}>
          <path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z" />
        </svg>
      ))}
    </span>
  );
}

/** The small rating under the product name; it links down to the reviews. */
export function RatingLine({ summary, words }: { summary: ReviewSummary; words: ReviewWords }) {
  if (!summary.count || summary.average === null) return null;
  return (
    <a className="rate" href="#reviews">
      <Stars value={summary.average} label={`${summary.average} ${words.outOf}`} />
      <span>
        {summary.average.toFixed(1)} · {summary.count} {words.reviewCount}
      </span>
    </a>
  );
}

/** The reviews list and rating summary; `form` is the write-a-review block for signed-in buyers. */
export function ReviewsSection({
  list,
  words,
  form,
  locale,
}: {
  list: ReviewList;
  words: ReviewWords;
  form: ReactNode;
  locale: string;
}) {
  const date = new Intl.DateTimeFormat(locale, { dateStyle: 'medium' });
  return (
    <section className="reviews" id="reviews" aria-labelledby="reviews-h">
      <h2 id="reviews-h">{words.reviews}</h2>
      {list.count > 0 && list.average !== null ? (
        <div className="rv-sum">
          <div className="rv-avg">
            <b>{list.average.toFixed(1)}</b>
            <Stars value={list.average} label={`${list.average} ${words.outOf}`} />
            <span>
              {list.count} {words.reviewCount}
            </span>
          </div>
          <ul className="rv-bars" aria-hidden>
            {list.distribution.map((d) => (
              <li key={d.stars}>
                <span>{d.stars}</span>
                <i>
                  <u style={{ width: `${(d.count / list.count) * 100}%` }} />
                </i>
                <em>{d.count}</em>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="rv-none">{words.noReviews}</p>
      )}
      {form}
      {list.items.length > 0 && (
        <ul className="rv-list">
          {list.items.map((r) => (
            <li key={r.id}>
              <div className="rv-head">
                <Stars value={r.rating} label={`${r.rating} ${words.outOf}`} />
                <b>{r.displayName}</b>
                <time dateTime={r.createdAt}>{date.format(new Date(r.createdAt))}</time>
              </div>
              {r.title && <h3 dir="auto">{r.title}</h3>}
              {/* Plain text: any markup in a review is shown, never run. */}
              {r.body && <p dir="auto">{r.body}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
