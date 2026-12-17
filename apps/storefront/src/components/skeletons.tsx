import '@/styles/shop.css';
import '@/styles/product.css';
import '@/styles/cart.css';
import '@/styles/checkout.css';
import '@/styles/account-area.css';

/**
 * Placeholders shown while a page loads. Each one is built with the page's own classes, so the
 * blocks sit exactly where the real content will land and nothing jumps when it arrives.
 */

const Line = ({ cls = '', style }: { cls?: string; style?: React.CSSProperties }) => (
  <i className={`sk sk-line ${cls}`} style={style} />
);

/** A product card: photo, name and price, as in the grids. */
const Card = () => (
  <div>
    <div className="skel" />
    <i />
    <i />
  </div>
);

const Cards = ({ n, className = 'pgrid' }: { n: number; className?: string }) => (
  <div className={className}>
    {Array.from({ length: n }, (_, i) => (
      <Card key={i} />
    ))}
  </div>
);

/** A category, collection or search: filters on the side, title, grid of cards. */
export function ListingSkeleton() {
  return (
    <div className="shop" aria-busy="true">
      <aside className="filters" aria-hidden>
        <div className="sk-stack" style={{ gap: 22 }}>
          {Array.from({ length: 5 }, (_, g) => (
            <div key={g} className="sk-stack">
              <Line style={{ width: '45%', height: 14 }} />
              <Line />
              <Line cls="short" />
              {g < 3 && <Line />}
            </div>
          ))}
        </div>
      </aside>
      <section className="results">
        <nav className="crumb" aria-hidden>
          <Line style={{ width: 140 }} />
        </nav>
        <div className="title" aria-hidden>
          <Line cls="tall" style={{ width: 200, height: 30 }} />
          <Line style={{ width: 70 }} />
        </div>
        <Cards n={8} />
      </section>
    </div>
  );
}

/** A product page: crumb, thumbnails and photo, then name, price, sizes, message and buy button. */
export function ProductSkeleton() {
  return (
    <div className="pd" aria-busy="true">
      <nav className="crumb" aria-hidden>
        <Line style={{ width: 180 }} />
      </nav>
      <div className="gal" aria-hidden>
        <div className="thumbs">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="sk" style={{ aspectRatio: '4/5' }} />
          ))}
        </div>
        <div className="stage">
          <span className="sk" style={{ position: 'absolute', inset: 0 }} />
        </div>
      </div>
      <div className="buy" aria-hidden>
        <Line cls="tall" style={{ width: '60%', height: 34, marginBottom: 14 }} />
        <Line style={{ width: 130, marginBottom: 20 }} />
        <p className="pr">
          <Line style={{ width: 110, height: 24 }} />
        </p>
        <div className="grp">
          <Line style={{ width: 80, marginBottom: 12 }} />
          <div className="sizes">
            {Array.from({ length: 4 }, (_, i) => (
              <span key={i} className="sk" style={{ height: 58 }} />
            ))}
          </div>
        </div>
        <div className="grp">
          <span className="sk" style={{ height: 52 }} />
        </div>
        <div className="grp">
          <span className="sk" style={{ height: 76 }} />
        </div>
        <div className="cta">
          <span className="sk" style={{ height: 54, width: 120 }} />
          <span className="sk" style={{ height: 54 }} />
        </div>
      </div>
    </div>
  );
}

/** The cart: lines on the left, the summary on the right. */
export function CartSkeleton() {
  return (
    <div className="wrap" aria-busy="true">
      <section aria-hidden>
        <div style={{ marginBottom: 8 }}>
          <Line cls="tall" style={{ width: 170, height: 30 }} />
        </div>
        <ul className="lines">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i}>
              <figure>
                <span className="sk" style={{ display: 'block', height: '100%' }} />
              </figure>
              <div className="sk-stack" style={{ alignContent: 'start' }}>
                <Line style={{ width: '55%', height: 16 }} />
                <Line cls="short" />
                <Line style={{ width: 110, height: 34, marginTop: 8 }} />
              </div>
              <Line style={{ width: 70 }} />
            </li>
          ))}
        </ul>
      </section>
      <aside className="sum" aria-hidden>
        <div className="sk-stack" style={{ gap: 16 }}>
          <Line style={{ width: '100%' }} />
          <Line style={{ width: '100%' }} />
          <Line style={{ width: '100%', height: 20 }} />
          <span className="sk" style={{ height: 54, marginTop: 8 }} />
          <Line style={{ width: '100%', height: 44 }} />
        </div>
      </aside>
    </div>
  );
}

/** Checkout: the stacked steps, and the order summary beside them. */
export function CheckoutSkeleton() {
  return (
    <div className="co" aria-busy="true">
      <div aria-hidden className="sk-stack" style={{ gap: 28 }}>
        {Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="sk-stack" style={{ gap: 14 }}>
            <Line cls="tall" style={{ width: 220 }} />
            {i === 0 && (
              <>
                <span className="sk" style={{ height: 50 }} />
                <span className="sk" style={{ height: 50 }} />
                <span className="sk" style={{ height: 50 }} />
              </>
            )}
          </div>
        ))}
      </div>
      <div
        aria-hidden
        className="sk-stack"
        style={{ gap: 16, background: 'var(--cream)', padding: 24 }}
      >
        {Array.from({ length: 2 }, (_, i) => (
          <div key={i} style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 14 }}>
            <span className="sk" style={{ aspectRatio: '4/5' }} />
            <div className="sk-stack" style={{ alignContent: 'center' }}>
              <Line />
              <Line cls="short" />
            </div>
          </div>
        ))}
        <Line style={{ width: '100%' }} />
        <Line style={{ width: '100%', height: 20 }} />
      </div>
    </div>
  );
}

/** The account area: heading and tabs, then the list of orders. */
export function AccountSkeleton() {
  return (
    <div className="me" aria-busy="true">
      <div className="bar" aria-hidden>
        <div style={{ paddingBottom: 14 }}>
          <Line cls="tall" style={{ width: 180, height: 30 }} />
        </div>
        <div className="tabs" style={{ paddingBottom: 15 }}>
          {[70, 80, 90, 64].map((w) => (
            <Line key={w} style={{ width: w }} />
          ))}
        </div>
      </div>
      <section className="on" aria-hidden>
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="sk-orow">
            <span className="sk" style={{ aspectRatio: '1' }} />
            <div className="sk-stack">
              <Line style={{ width: '50%', height: 14 }} />
              <Line cls="short" />
            </div>
            <Line style={{ width: 80 }} />
          </div>
        ))}
      </section>
    </div>
  );
}

/** A short form in the middle of the page: order tracking, sign-in and password screens. */
export function FormSkeleton() {
  return (
    <div className="sk-form" aria-busy="true">
      <div className="sk-stack" aria-hidden style={{ gap: 14, justifyItems: 'center' }}>
        <Line cls="tall" style={{ width: 240, height: 34 }} />
        <Line style={{ width: '70%' }} />
        <span className="sk" style={{ height: 52, width: '100%', marginTop: 18 }} />
        <span className="sk" style={{ height: 52, width: '100%' }} />
        <span className="sk" style={{ height: 52, width: '100%', marginTop: 6 }} />
      </div>
    </div>
  );
}

/** The home page: the hero, then a row of products. */
export function HomeSkeleton() {
  return (
    <div className="home" aria-busy="true">
      <section className="hero" aria-hidden>
        <div className="hero-copy" style={{ display: 'grid', alignContent: 'center', gap: 18 }}>
          <Line style={{ width: 160 }} />
          <Line cls="tall" style={{ width: '80%', height: 44 }} />
          <Line cls="tall" style={{ width: '60%', height: 44 }} />
          <Line style={{ width: '70%' }} />
          <span className="sk" style={{ height: 50, width: 190 }} />
        </div>
        <div className="hero-media">
          <span className="sk" style={{ display: 'block', height: '100%', minHeight: 320 }} />
        </div>
      </section>
      <section style={{ padding: '40px var(--pad) 0' }} aria-hidden>
        <Line cls="tall" style={{ width: 240, height: 28, marginBottom: 22 }} />
        <Cards n={5} />
      </section>
    </div>
  );
}

/** Any other page: a heading and a block of text. */
export function PageSkeleton() {
  return (
    <div className="sk-page" aria-busy="true">
      <div className="sk-stack" aria-hidden style={{ maxWidth: 720 }}>
        <Line cls="tall" />
        <Line />
        <Line />
        <Line cls="short" />
      </div>
    </div>
  );
}
