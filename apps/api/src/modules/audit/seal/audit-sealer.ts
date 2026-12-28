import { mkdir, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { withScope } from '../../../database/scope';
import type { PrismaClient } from '../../../generated/prisma/client';
import {
  type AuditSeal,
  DAY_MS,
  GENESIS,
  SEAL_VERSION,
  auditLine,
  compareLines,
  dayOf,
  dayStart,
  daysToSeal,
  exportText,
  nextDay,
  sealOf,
  sha256,
} from './audit-seal';

const PLATFORM = { brandIds: [], platform: true } as const;
const BATCH = 5000;
const SEAL_FILE = /^audit-(\d{4}-\d{2}-\d{2})\.seal\.json$/;

export interface VerifyResult {
  days: number;
  firstDay: string | null;
  lastDay: string | null;
  problems: string[];
}

/**
 * Writes and checks the nightly audit seals (D10-08) in one folder: per UTC day, the entries as
 * `audit-YYYY-MM-DD.jsonl` and the seal as `audit-YYYY-MM-DD.seal.json`. Used by the hourly job
 * (only finished days are sealed, so extra runs do nothing) and by `audit:seal` / `audit:verify`.
 */
export class AuditSealer {
  readonly dir: string;

  constructor(
    private readonly client: PrismaClient,
    dir: string,
  ) {
    this.dir = path.resolve(dir);
  }

  /** Seals every finished day not sealed yet; returns the days sealed now. */
  async sealPending(now = new Date()): Promise<string[]> {
    const { seals } = await this.readSeals();
    const last = seals.at(-1);
    let first = last ? nextDay(last.day) : null;
    if (!first) {
      const oldest = await withScope(this.client, PLATFORM, (tx) =>
        tx.auditLog.findFirst({ orderBy: { occurredAt: 'asc' }, select: { occurredAt: true } }),
      );
      if (!oldest) return [];
      first = dayOf(oldest.occurredAt);
    }
    const days = daysToSeal(first, now);
    if (days.length === 0) return [];
    await mkdir(this.dir, { recursive: true });
    let previous = last?.seal ?? GENESIS;
    for (const day of days) {
      const lines = await this.linesOf(day);
      const text = exportText(lines);
      const entriesSha256 = sha256(text);
      const seal: AuditSeal = {
        version: SEAL_VERSION,
        day,
        count: lines.length,
        firstId: lines.length ? idOf(lines[0]!) : null,
        lastId: lines.length ? idOf(lines.at(-1)!) : null,
        entriesSha256,
        previousSeal: previous,
        seal: sealOf(day, lines.length, entriesSha256, previous),
        sealedAt: new Date().toISOString(),
      };
      // The copy first, then the seal: a seal file means the day is complete.
      await this.writeAtomic(`audit-${day}.jsonl`, text);
      await this.writeAtomic(`audit-${day}.seal.json`, `${JSON.stringify(seal, null, 2)}\n`);
      // The seal also goes into the log itself, so the next day's seal covers it.
      await withScope(this.client, PLATFORM, (tx) =>
        tx.auditLog.create({
          data: {
            actorType: 'SYSTEM',
            action: 'audit.seal',
            targetType: 'audit_day',
            targetId: day,
            after: { count: seal.count, seal: seal.seal },
          },
        }),
      );
      previous = seal.seal;
    }
    return days;
  }

  /** Checks the chain, each day's copy and the database against the seals. */
  async verify(now = new Date()): Promise<VerifyResult> {
    const { seals, problems } = await this.readSeals();
    const result = (): VerifyResult => ({
      days: seals.length,
      firstDay: seals[0]?.day ?? null,
      lastDay: seals.at(-1)?.day ?? null,
      problems,
    });
    if (seals.length === 0) {
      const oldest = await withScope(this.client, PLATFORM, (tx) =>
        tx.auditLog.findFirst({ orderBy: { occurredAt: 'asc' }, select: { occurredAt: true } }),
      );
      if (oldest && daysToSeal(dayOf(oldest.occurredAt), now).length > 0) {
        problems.push(`No seals in ${this.dir}, but the audit log has finished days.`);
      }
      return result();
    }

    let previous = GENESIS;
    let expectedDay = seals[0]!.day;
    for (const seal of seals) {
      const day = seal.day;
      if (day !== expectedDay)
        problems.push(`${expectedDay}: no seal (the next sealed day is ${day}).`);
      if (seal.previousSeal !== previous)
        problems.push(`${day}: does not link to the previous day's seal.`);
      if (sealOf(day, seal.count, seal.entriesSha256, seal.previousSeal) !== seal.seal) {
        problems.push(`${day}: the seal file was changed.`);
      }
      const copy = await readFile(path.join(this.dir, `audit-${day}.jsonl`), 'utf8').catch(
        () => null,
      );
      if (copy === null) problems.push(`${day}: the copy of the entries is missing.`);
      else if (sha256(copy) !== seal.entriesSha256)
        problems.push(`${day}: the copy of the entries was changed.`);

      const current = await this.linesOf(day);
      if (sha256(exportText(current)) !== seal.entriesSha256) {
        const sealed =
          copy !== null && sha256(copy) === seal.entriesSha256 ? splitLines(copy) : null;
        if (sealed) {
          const { changed, missing, added } = compareLines(sealed, current);
          const parts = [
            changed.length && `${changed.length} changed (ids ${list(changed)})`,
            missing.length && `${missing.length} removed (ids ${list(missing)})`,
            added.length && `${added.length} added afterwards (ids ${list(added)})`,
          ].filter(Boolean);
          problems.push(
            `${day}: the database differs from the sealed entries: ${parts.join(', ')}.`,
          );
        } else {
          problems.push(`${day}: the database differs from the sealed entries.`);
        }
      }
      previous = seal.seal;
      expectedDay = nextDay(day);
    }

    const firstStart = dayStart(seals[0]!.day);
    const earlier = await withScope(this.client, PLATFORM, (tx) =>
      tx.auditLog.count({ where: { occurredAt: { lt: firstStart } } }),
    );
    if (earlier > 0) {
      problems.push(`${earlier} entries are dated before the first sealed day (${seals[0]!.day}).`);
    }
    const lastDay = seals.at(-1)!.day;
    if (dayStart(lastDay).getTime() < now.getTime() - 3 * DAY_MS) {
      problems.push(`The last sealed day is ${lastDay}: sealing seems to have stopped.`);
    }
    return result();
  }

  private async readSeals(): Promise<{ seals: AuditSeal[]; problems: string[] }> {
    const names = await readdir(this.dir).catch(() => [] as string[]);
    const problems: string[] = [];
    const seals: AuditSeal[] = [];
    for (const name of names.filter((n) => SEAL_FILE.test(n)).sort()) {
      try {
        const seal = JSON.parse(await readFile(path.join(this.dir, name), 'utf8')) as AuditSeal;
        if (seal.day !== SEAL_FILE.exec(name)![1])
          throw new Error('day does not match the file name');
        seals.push(seal);
      } catch (error) {
        problems.push(
          `${name}: unreadable (${error instanceof Error ? error.message : String(error)}).`,
        );
      }
    }
    return { seals, problems };
  }

  /** The day's entries as canonical lines, oldest id first. */
  private async linesOf(day: string): Promise<string[]> {
    const from = dayStart(day);
    const to = new Date(from.getTime() + DAY_MS);
    const lines: string[] = [];
    let after: bigint | undefined;
    for (;;) {
      const rows = await withScope(this.client, PLATFORM, (tx) =>
        tx.auditLog.findMany({
          where: {
            occurredAt: { gte: from, lt: to },
            ...(after !== undefined && { id: { gt: after } }),
          },
          orderBy: { id: 'asc' },
          take: BATCH,
        }),
      );
      for (const row of rows) lines.push(auditLine(row));
      if (rows.length < BATCH) return lines;
      after = rows.at(-1)!.id;
    }
  }

  private async writeAtomic(name: string, text: string): Promise<void> {
    const target = path.join(this.dir, name);
    await writeFile(`${target}.tmp`, text, 'utf8');
    await rename(`${target}.tmp`, target);
  }
}

const idOf = (line: string): string => (JSON.parse(line) as { id: string }).id;
const splitLines = (text: string): string[] => text.split('\n').filter((line) => line.length > 0);
const list = (ids: string[]): string =>
  ids.length > 10 ? `${ids.slice(0, 10).join(', ')} and more` : ids.join(', ');
