import Link from 'next/link';
import { translator } from '@/i18n';
import { href } from '@/lib/navigation';
import type { Store } from '@/lib/server';
import type { Shop } from '@/lib/shop';
import type { MenuEntry } from '@/lib/types';
import { themeOf } from '@/themes';
import { SOCIAL } from './icons';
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

  return (
    <footer className="foot">
      {theme && (
        <Newsletter
          words={{
            title: say(theme.text.newsTitle),
            text: say(theme.text.newsText),
            label: say(theme.text.emailLabel),
            placeholder: say(theme.text.emailPlaceholder),
            subscribe: say(theme.text.subscribe),
            consent: say(theme.text.consent),
            closed: say(theme.text.newsClosed),
          }}
        />
      )}
      <div className="fcols">
        <div className="fbrand">
          <p className="fmark">{store.brand.name}</p>
          {theme && (
            <>
              <p>{say(theme.text.about)}</p>
              <div className="social">
                {(['instagram', 'facebook', 'tiktok'] as const).map((name) => {
                  const url = theme.social[name];
                  return url ? (
                    <a key={name} href={url} aria-label={name}>
                      {SOCIAL[name]}
                    </a>
                  ) : null;
                })}
                <a href={theme.whatsapp} aria-label="WhatsApp">
                  {SOCIAL.whatsapp}
                </a>
              </div>
            </>
          )}
        </div>
        {columns?.map((column) => (
          <div key={column.label}>
            <h2>{column.children.length ? column.label : item(column)}</h2>
            <ul>
              {column.children.map((child) => (
                <li key={child.label}>{item(child)}</li>
              ))}
            </ul>
          </div>
        ))}
        {!published &&
          theme?.footer.map((column) => (
            <div key={column.title.en}>
              <h2>{say(column.title)}</h2>
              <ul>
                {column.links.map(([label, target]) => (
                  <li key={label.en}>
                    <Link href={to(target)}>{say(label)}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        {theme && (
          <div>
            <h2>{say(theme.text.talk)}</h2>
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
              {theme.legal.map(([label, target]) => (
                <Link key={label.en} href={to(target)}>
                  {say(label)}
                </Link>
              ))}
            </nav>
            <ul className="pay" aria-label={say(theme.text.payments)}>
              {theme.payments.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </>
        )}
      </div>
    </footer>
  );
}
