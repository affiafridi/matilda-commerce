import { translator } from '@/i18n';
import { sameDay } from '@/lib/delivery';
import { api, type Store } from '@/lib/server';

interface Area {
  id: string;
  parentId: string | null;
  level: string;
  name: string;
  deliverable: boolean;
}

/**
 * Where the market delivers and until when today's delivery can be ordered, read live from the
 * delivery settings, so the page always says what checkout will accept.
 */
export async function DeliveryAreas({ store, heading }: { store: Store; heading: string | null }) {
  const t = translator(store.language.code);
  const [found, today] = await Promise.all([
    api<{ items: Area[] }>('/delivery/areas', store.query),
    sameDay(store),
  ]);
  const areas = found?.items ?? [];
  const tops = areas.filter((a) => !a.parentId);
  const under = (id: string) => areas.filter((a) => a.parentId === id && a.deliverable);
  const shown = tops.filter((a) => a.deliverable || under(a.id).length);
  return (
    <section className="prose delivery-areas">
      <h2>{heading ?? t('deliveryAreas')}</h2>
      {shown.length ? (
        <ul className="areas">
          {shown.map((a) => {
            const inside = under(a.id);
            return (
              <li key={a.id}>
                <b>{a.name}</b>
                {inside.length > 0 && <span>{inside.map((c) => c.name).join(', ')}</span>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t('deliveryAreasNone')}</p>
      )}
      <p className="orderby">
        {today.time ? t('sameDayBy', { time: today.time }) : t('sameDayClosed')}
      </p>
      <p className="muted">{t('deliveryAreasNote')}</p>
    </section>
  );
}
