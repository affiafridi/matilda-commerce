import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PrismaPg } from '@prisma/adapter-pg';
import type { Pool } from 'pg';
import { PrismaClient } from '../../../generated/prisma/client';
import { createPool, resetAuditLog, testAppUrl, testOwnerUrl } from '../../../test-support/test-db';
import { AuditSealer } from './audit-sealer';

describe('audit seals (database)', () => {
  let owner: Pool;
  let client: PrismaClient;
  let dir: string;
  let sealer: AuditSealer;
  const now = new Date('2026-12-26T02:00:00Z');

  /**
   * As the table owner with the append-only trigger and forced row security switched off: what
   * someone with full database access could do. The application itself can only append.
   */
  const tamper = async (sql: string, params: unknown[] = []) => {
    const c = await owner.connect();
    try {
      await c.query('ALTER TABLE audit_log DISABLE TRIGGER USER');
      await c.query('ALTER TABLE audit_log NO FORCE ROW LEVEL SECURITY');
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.platform', 'on', true)");
      await c.query(sql, params);
      await c.query('COMMIT');
    } finally {
      await c.query('ALTER TABLE audit_log ENABLE TRIGGER USER');
      await c.query('ALTER TABLE audit_log FORCE ROW LEVEL SECURITY');
      c.release();
    }
  };
  const insert = (occurredAt: string, action: string) =>
    tamper(
      `INSERT INTO audit_log (occurred_at, actor_type, action, target_type, after)
       VALUES ($1, 'SYSTEM', $2, 'thing', '{"b":1,"a":2}')`,
      [occurredAt, action],
    );

  beforeAll(async () => {
    owner = createPool(testOwnerUrl());
    client = new PrismaClient({ adapter: new PrismaPg({ connectionString: testAppUrl() }) });
  });
  afterAll(async () => {
    await client.$disconnect();
    await owner.end();
  });
  beforeEach(async () => {
    await resetAuditLog(owner);
    dir = await mkdtemp(path.join(tmpdir(), 'audit-seals-'));
    sealer = new AuditSealer(client, dir);
    await insert('2026-12-23T08:00:00Z', 'first.day');
    await insert('2026-12-25T09:00:00Z', 'third.day.a');
    await insert('2026-12-25T23:59:00Z', 'third.day.b');
    await insert('2026-12-26T01:00:00Z', 'today');
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  it('seals each finished day, empty ones too, and only once', async () => {
    expect(await sealer.sealPending(now)).toEqual(['2026-12-23', '2026-12-24', '2026-12-25']);
    expect(await sealer.sealPending(now)).toEqual([]);
    const seal = JSON.parse(await readFile(path.join(dir, 'audit-2026-12-25.seal.json'), 'utf8'));
    expect(seal).toMatchObject({ day: '2026-12-25', count: 2 });
    const empty = JSON.parse(await readFile(path.join(dir, 'audit-2026-12-24.seal.json'), 'utf8'));
    expect(empty.count).toBe(0);
    // Each seal is recorded in the log itself, so the next day's seal covers it.
    expect(await client.auditLog.count({ where: { action: 'audit.seal' } })).toBe(0); // row security
    const c = await owner.connect();
    try {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.platform', 'on', true)");
      const r = await c.query(
        "SELECT count(*)::int AS n FROM audit_log WHERE action = 'audit.seal'",
      );
      await c.query('COMMIT');
      expect(r.rows[0].n).toBe(3);
    } finally {
      c.release();
    }
    expect((await sealer.verify(now)).problems).toEqual([]);
  });

  it('finds a changed, removed or back-dated entry', async () => {
    await sealer.sealPending(now);
    await tamper("UPDATE audit_log SET action = 'covered.up' WHERE action = 'third.day.a'");
    await tamper("DELETE FROM audit_log WHERE action = 'first.day'");
    await insert('2026-12-24T12:00:00Z', 'back.dated');
    const { problems } = await sealer.verify(now);
    expect(problems).toEqual([
      expect.stringMatching(/^2026-12-23: the database differs .*1 removed/),
      expect.stringMatching(/^2026-12-24: the database differs .*1 added afterwards/),
      expect.stringMatching(/^2026-12-25: the database differs .*1 changed/),
    ]);
  });

  it('finds a rewritten copy, a rewritten seal and a missing day', async () => {
    await sealer.sealPending(now);
    const copy = path.join(dir, 'audit-2026-12-23.jsonl');
    await writeFile(copy, (await readFile(copy, 'utf8')).replace('first.day', 'other'));
    const sealFile = path.join(dir, 'audit-2026-12-25.seal.json');
    const seal = JSON.parse(await readFile(sealFile, 'utf8'));
    await writeFile(sealFile, JSON.stringify({ ...seal, count: 1 }));
    await rm(path.join(dir, 'audit-2026-12-24.seal.json'));
    const { problems } = await sealer.verify(now);
    expect(problems).toEqual(
      expect.arrayContaining([
        '2026-12-23: the copy of the entries was changed.',
        '2026-12-24: no seal (the next sealed day is 2026-12-25).',
        "2026-12-25: does not link to the previous day's seal.",
        '2026-12-25: the seal file was changed.',
      ]),
    );
  });

  it('says when sealing has stopped', async () => {
    await sealer.sealPending(now);
    const later = new Date('2026-12-30T12:00:00Z');
    expect((await sealer.verify(later)).problems).toEqual([
      'The last sealed day is 2026-12-25: sealing seems to have stopped.',
    ]);
  });
});
