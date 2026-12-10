import Link from 'next/link';
import { CookieSettings } from './consent';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import type { Shop } from '@/lib/shop';
import type { MenuEntry } from '@/lib/types';
import { themeOf } from '@/themes';
import { Newsletter } from './newsletter';

export function Footer({ store, shop }: { store: Store; shop: Shop }) {
  const t = translator(store.language.code);
  const { theme, say } = themeOf(store);
  const to = (target: string) =>
    target.startsWith('http') ? target : href(store.base, { kind: 'PATH', path: target });
  const item = (e: MenuEntry) =>
    e.link ? <Link href={href(store.base, e.link)}>{e.label}</Link> : <span>{e.label}</span>;
  const published = shop.published.FOOTER.length ? shop.published.FOOTER : null;
  const columns = published ?? (theme ? null : shop.fallback.slice(0, 4));

  // A link to a category that does not exist is left out, and so is the tracking page when the
  // market has switched order tracking off.
  const exists = (target: string) => {
    if (target === '/track') return store.market.orderTrackingEnabled;
    const category = /^\/categories\/([^?]+)/.exec(target)?.[1];
    return !category || shop.categories.has(category);
  };

  return (
    <footer className="foot">
      {theme && store.features.newsletter !== false && (
        <Newsletter
          home={store.home}
          words={{
            title: say(theme.text.newsTitle),
            text: say(theme.text.newsText),
            label: say(theme.text.emailLabel),
            placeholder: say(theme.text.emailPlaceholder),
            subscribe: say(theme.text.subscribe),
            closed: say(theme.text.newsClosed),
          }}
        />
      )}
      <div className="fcols">
        <div className="fbrand">
          <p className="fmark">
            {/* eslint-disable-next-line @next/next/no-img-element -- the brand mark */}
            <img src={`/brands/${store.brand.themeKey}/logo-light.png`} alt={store.brand.name} />
          </p>
          {theme && <p>{say(theme.text.about)}</p>}
        </div>
        {columns?.map((column) => (
          <div key={column.label}>
            <h3>{column.children.length ? column.label : item(column)}</h3>
            <ul>
              {column.children
                .filter((child) => !(child.link?.kind === 'PATH' && !exists(child.link.path)))
                .map((child) => (
                  <li key={child.label}>{item(child)}</li>
                ))}
            </ul>
          </div>
        ))}
        {!published &&
          theme?.footer.map((column) => (
            <div key={column.title.en}>
              <h3>{say(column.title)}</h3>
              <ul>
                {column.links
                  .filter(([, target]) => exists(target))
                  .map(([label, target]) => (
                    <li key={label.en}>
                      <Link href={to(target)}>{say(label)}</Link>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        {theme && (
          <div>
            <h3>{say(theme.text.talk)}</h3>
            <ul>
              <li>
                <a href={`tel:${theme.phone.replaceAll(' ', '')}`}>
                  <bdi dir="ltr">{theme.phone}</bdi>
                </a>
              </li>
              <li>
                <a href={theme.whatsapp}>{say(theme.text.whatsapp)}</a>
              </li>
              <li>{say(theme.text.place)}</li>
            </ul>
          </div>
        )}
      </div>
      <div className="fbottom">
        <span>
          © {new Date().getFullYear()} {store.brand.name}
          {!theme && `. ${t('rights')}`}
        </span>
        {theme && (
          <>
            <nav aria-label={say(theme.text.legal)}>
              {theme.legal.map(([label, target]) =>
                target === '#cookie-settings' ? (
                  <CookieSettings key={label.en} label={say(label)} />
                ) : (
                  <Link key={label.en} href={to(target)}>
                    {say(label)}
                  </Link>
                ),
              )}
            </nav>
            <ul className="pay" aria-label={say(theme.text.payments)}>
              {theme.payments.map(([file, name]) => (
                <li key={file}>
                  <span>
                    {/* eslint-disable-next-line @next/next/no-img-element -- small logos */}
                    <img src={`/brands/${store.brand.themeKey}/pay/${file}`} alt={name} />
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </footer>
  );
}
