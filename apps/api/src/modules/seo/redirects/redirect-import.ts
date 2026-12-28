import { normalizeSitePath, redirectSchema } from '@matilda/validation';
import { normalizeTarget } from './redirects.service';

/**
 * Turns an approved redirect map (docs/migration, Phase 10 step 10.12) into redirects. Columns
 * used: `old_address`, `new_address` and `match`. Rows still marked `review` are left out until
 * the owner decides them (change `match` to `approved`, or to `skip` to leave a page without a
 * redirect); the home page and rows pointing to themselves need no redirect.
 */

export interface PlannedRedirect {
  fromPath: string;
  to: string;
}
export interface ImportPlan {
  load: PlannedRedirect[];
  skipped: { path: string; reason: string }[];
  invalid: { line: number; reason: string }[];
}

/** RFC 4180 CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

const LOADED = new Set(['exact', 'proposed', 'approved']);

export function planImport(text: string): ImportPlan {
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, ''));
  const col = (name: string) => head?.indexOf(name) ?? -1;
  const [from, to, match] = [col('old_address'), col('new_address'), col('match')];
  if (from < 0 || to < 0 || match < 0) {
    throw new Error('The file needs the columns old_address, new_address and match.');
  }
  const plan: ImportPlan = { load: [], skipped: [], invalid: [] };
  const seen = new Map<string, string>();
  rows.forEach((cells, index) => {
    const line = index + 2;
    const old = (cells[from] ?? '').trim();
    const target = (cells[to] ?? '').trim();
    const decision = (cells[match] ?? '').trim().toLowerCase();
    if (!LOADED.has(decision)) {
      const reason =
        decision === 'review' ? 'still to be decided' : `marked ${decision || 'blank'}`;
      plan.skipped.push({ path: old, reason });
      return;
    }
    if (old.startsWith('/') && normalizeSitePath(old) === '/') {
      plan.skipped.push({ path: old, reason: 'the home page needs no redirect' });
      return;
    }
    const checked = redirectSchema.safeParse({ fromPath: old, to: target });
    if (!checked.success) {
      const issue = checked.error.issues[0];
      if (issue?.message === 'A redirect cannot point to itself') {
        plan.skipped.push({ path: old, reason: 'points to itself' });
      } else
        plan.invalid.push({ line, reason: `${old || '(empty)'}: ${issue?.message ?? 'invalid'}` });
      return;
    }
    const fromPath = normalizeSitePath(checked.data.fromPath);
    const normalized = normalizeTarget(checked.data.to);
    if (fromPath === normalized) {
      plan.skipped.push({ path: old, reason: 'points to itself' });
      return;
    }
    const earlier = seen.get(fromPath);
    if (earlier !== undefined) {
      if (earlier !== normalized) {
        plan.invalid.push({
          line,
          reason: `${fromPath} appears twice with different new addresses`,
        });
      }
      return;
    }
    seen.set(fromPath, normalized);
    plan.load.push({ fromPath, to: normalized });
  });
  return plan;
}
