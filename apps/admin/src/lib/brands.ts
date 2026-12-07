'use client';

import { useQuery } from '@tanstack/react-query';
import { useCan } from './auth';
import { http } from './http';
import type { Brand } from './types';

/** Marks that tell brands apart in the switcher, assigned by name order (never by brand). */
const MARKS = ['#5b4a8a', '#7a4a2f', '#144b3c', '#1f4f7a', '#7a2f4a', '#4a5a2f'];

export function brandMark(brandId: string, brands: Array<{ id: string; name: string }>): string {
  const ordered = [...brands].sort((a, b) => a.name.localeCompare(b.name));
  const at = ordered.findIndex((b) => b.id === brandId);
  return MARKS[Math.max(at, 0) % MARKS.length]!;
}

/** Domains and status of the brands, for people allowed to read them; empty for everyone else. */
export function useBrandDetails(): Brand[] {
  const allowed = useCan('brands.view');
  const query = useQuery({
    queryKey: ['admin', 'brands'],
    enabled: allowed,
    queryFn: () => http.get<Brand[]>('/admin/brands'),
  });
  return query.data ?? [];
}

export const primaryDomain = (brands: Brand[], brandId: string | null): string | null =>
  brands.find((b) => b.id === brandId)?.domains.find((d) => d.isPrimary)?.hostname ?? null;
