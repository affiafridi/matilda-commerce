import { createHash } from 'node:crypto';

/**
 * Tamper evidence for the audit log (D10-08). Each night the previous day's entries (UTC) are
 * written out as one canonical line each, and the day gets a seal: a SHA-256 fingerprint of those
 * lines chained to the previous day's seal. Changing, removing or back-dating a past entry changes
 * that day's fingerprint, and rewriting a seal breaks every later link. The seals and the copies
 * live outside the database and go with the backups, so someone with database access alone cannot
 * rewrite history unnoticed.
 */

export const SEAL_VERSION = 1;
/** The link before the first sealed day. */
export const GENESIS = '0'.repeat(64);

export interface AuditSeal {
  version: typeof SEAL_VERSION;
  /** The UTC day covered, `YYYY-MM-DD`. */
  day: string;
  count: number;
  firstId: string | null;
  lastId: string | null;
  /** SHA-256 of the day's export file (each canonical line followed by a line break). */
  entriesSha256: string;
  previousSeal: string;
  seal: string;
  sealedAt: string;
}

/** The columns of one audit entry, in a fixed order. */
export interface AuditLine {
  id: bigint;
  occurredAt: Date;
  actorType: string;
  actorId: string | null;
  brandId: string | null;
  marketId: string | null;
  branchId: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  outcome: string;
  before: unknown;
  after: unknown;
  ip: string | null;
  userAgent: string | null;
  requestId: string | null;
}

/** JSON with object keys sorted at every level, so the same data always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'bigint') return JSON.stringify(value.toString());
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function auditLine(row: AuditLine): string {
  return canonicalJson({
    id: row.id,
    occurredAt: row.occurredAt,
    actorType: row.actorType,
    actorId: row.actorId,
    brandId: row.brandId,
    marketId: row.marketId,
    branchId: row.branchId,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    outcome: row.outcome,
    before: row.before ?? null,
    after: row.after ?? null,
    ip: row.ip,
    userAgent: row.userAgent,
    requestId: row.requestId,
  });
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/** The export file's text: every line followed by a line break (empty for a day with no entries). */
export const exportText = (lines: readonly string[]): string =>
  lines.map((line) => `${line}\n`).join('');

export function sealOf(day: string, count: number, entriesSha256: string, previousSeal: string) {
  return sha256(
    `matilda-audit-seal-v${SEAL_VERSION}\n${day}\n${count}\n${entriesSha256}\n${previousSeal}`,
  );
}

export const DAY_MS = 86_400_000;
export const dayOf = (at: Date): string => at.toISOString().slice(0, 10);
export const dayStart = (day: string): Date => new Date(`${day}T00:00:00.000Z`);
export const nextDay = (day: string): string => dayOf(new Date(dayStart(day).getTime() + DAY_MS));

/** A day is sealed only once it is over by this margin, so slow transactions have committed. */
export const SETTLE_MS = 30 * 60_000;

/** The days from `first` up to the last one that is over (by the margin) at `now`. */
export function daysToSeal(first: string, now: Date): string[] {
  const days: string[] = [];
  for (let day = first; dayStart(day).getTime() + DAY_MS + SETTLE_MS <= now.getTime();) {
    days.push(day);
    day = nextDay(day);
  }
  return days;
}

/** The ids whose line differs between the sealed copy and the database now. */
export function compareLines(sealed: readonly string[], current: readonly string[]) {
  const idOf = (line: string) => (JSON.parse(line) as { id: string }).id;
  const before = new Map(sealed.map((line) => [idOf(line), line]));
  const now = new Map(current.map((line) => [idOf(line), line]));
  const changed: string[] = [];
  const missing: string[] = [];
  const added: string[] = [];
  for (const [id, line] of before) {
    const cur = now.get(id);
    if (cur === undefined) missing.push(id);
    else if (cur !== line) changed.push(id);
  }
  for (const id of now.keys()) if (!before.has(id)) added.push(id);
  return { changed, missing, added };
}
