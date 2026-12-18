import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  EXPORT_TTL_HOURS,
  type ExportKind,
  type ExportRequest,
  REPORTS,
  type ReportFilter,
  type ReportKey,
  exportPermission,
  reportFilterSchema,
} from '@matilda/validation';
import { ApiException } from '../../common/errors/api-exception';
import { PrismaService } from '../../database/prisma.service';
import { withScope } from '../../database/scope';
import { Prisma } from '../../generated/prisma/client';
import { type AdminActor, notFound } from '../admin/admin-common';
import type { Tx } from '../admin/brand-access';
import { MEDIA_STORAGE, type MediaStorage } from '../catalog/media/storage';
import { AuthorizationService } from '../iam/authorization/authorization.service';
import { can } from '../iam/authorization/scope';
import { JobsService } from '../jobs/jobs.service';
import { type Cell, type Table, tableOf, toCsv } from './csv';
import { instantWindow } from './report-period';
import { ReportRunner } from './report-runner';
import { type ReportScope, ReportsAccess } from './reports-common';

const platform = { brandIds: [], platform: true } as const;
export const EXPORTS_QUEUE = 'exports';
/** Exports one person may have waiting or running at once. */
const MAX_OPEN = 3;
/** More rows than this is a sign the period is too long for a spreadsheet. */
export const MAX_EXPORT_ROWS = 100_000;
const BUILD_TIMEOUT_MS = 120_000;
const STUCK_AFTER_MS = 30 * 60_000;

const forbidden = () =>
  new ApiException(403, 'FORBIDDEN', 'You do not have permission to perform this action');
const conflict = (code: string, message: string) => new ApiException(409, code, message);

/** The permission needed to read what an export contains (on top of the export permission). */
export const readPermission = (kind: ExportKind): string =>
  kind === 'ledger'
    ? 'finance.view'
    : kind === 'order-list'
      ? 'orders.view'
      : REPORTS[kind as ReportKey];

/** Which part of each report goes into its file. */
const REPORT_TABLE: Record<ReportKey, string> = {
  'sales-summary': 'rows',
  'money-received': 'byMethod',
  outstanding: 'orders',
  refunds: 'refunds',
  tax: 'rows',
  'cash-days': 'closedDays',
  deliveries: 'byRider',
  riders: 'riders',
  orders: 'byBranch',
  production: 'byBranch',
  products: 'products',
  customers: 'topCustomers',
  channels: 'bySource',
  'order-value': 'byBranch',
};

type ExportRow = Awaited<ReturnType<PrismaService['client']['exportJob']['findFirstOrThrow']>>;

/**
 * CSV exports (Phase 9 step 9.9, D9-07). Asking needs the export permission (`finance.export`, or
 * `orders.export` for the order list; both sensitive, with step-up) and the right to read what is
 * exported; customer names, phones and addresses only with `customers.view`. The file is built in
 * the background with the requester's permissions at that moment, kept 24 hours, downloadable only
 * by the requester; asking, building and downloading are audited. Without a job queue (development,
 * tests) the file is built straight away.
 */
@Injectable()
export class ExportsService {
  private readonly logger = new Logger(ExportsService.name);
  /** Set by the job once its worker listens; until then exports are built during the request. */
  private background = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly access: ReportsAccess,
    private readonly authorization: AuthorizationService,
    private readonly jobs: JobsService,
    private readonly reports: ReportRunner,
    @Inject(MEDIA_STORAGE) private readonly storage: MediaStorage,
  ) {}

  async request(actor: AdminActor, brandId: string, input: ExportRequest) {
    this.assertMayExport(actor, brandId, input.kind, input.includePersonalData);
    const job = await this.access.runReaching(
      actor,
      brandId,
      [exportPermission(input.kind)],
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`export:${actor.staffId}`}))`;
        const open = await tx.exportJob.count({
          where: {
            brandId,
            requestedByStaffId: actor.staffId,
            status: { in: ['QUEUED', 'RUNNING'] },
          },
        });
        if (open >= MAX_OPEN) {
          throw conflict(
            'EXPORT_BUSY',
            `You already have ${open} exports being prepared. Wait for one to finish.`,
          );
        }
        const row = await tx.exportJob.create({
          data: {
            brandId,
            kind: input.kind,
            filter: input.filter,
            includePersonalData: input.includePersonalData,
            requestedByStaffId: actor.staffId,
          },
        });
        await this.access.record(
          tx,
          actor,
          brandId,
          'export.request',
          'export_job',
          row.id,
          undefined,
          {
            kind: input.kind,
            filter: input.filter,
            includePersonalData: input.includePersonalData,
          },
        );
        return row;
      },
    );
    if (this.background) {
      try {
        await this.jobs.queue(EXPORTS_QUEUE).add('build', { id: job.id }, { jobId: job.id });
        return this.view(job);
      } catch (error) {
        this.logger.warn(`Export queue unavailable, building now: ${String(error)}`);
      }
    }
    return this.view(await this.build(job.id));
  }

  /** The person's own exports of this brand, newest first. */
  list(actor: AdminActor, brandId: string) {
    return this.access.runReaching(
      actor,
      brandId,
      ['finance.export', 'orders.export'],
      async (tx) => {
        const rows = await tx.exportJob.findMany({
          where: { brandId, requestedByStaffId: actor.staffId },
          orderBy: { createdAt: 'desc' },
          take: 50,
        });
        return { data: rows.map((r) => this.view(r)) };
      },
    );
  }

  /** The file of a ready export, for the person who asked for it, within 24 hours. */
  async download(actor: AdminActor, brandId: string, id: string) {
    const row = await this.access.runReaching(
      actor,
      brandId,
      ['finance.export', 'orders.export'],
      async (tx) => {
        const found = await tx.exportJob.findFirst({
          where: { id, brandId, requestedByStaffId: actor.staffId },
        });
        if (!found) throw notFound('Export');
        this.assertMayExport(actor, brandId, found.kind as ExportKind, found.includePersonalData);
        if (
          found.status !== 'READY' ||
          !found.fileKey ||
          !found.expiresAt ||
          found.expiresAt <= new Date()
        ) {
          throw conflict('EXPORT_NOT_READY', 'This export is not ready, or its file has expired.');
        }
        await tx.exportJob.update({ where: { id }, data: { downloadedAt: new Date() } });
        await this.access.record(tx, actor, brandId, 'export.download', 'export_job', id);
        return found;
      },
    );
    const data = await this.storage.get(row.fileKey ?? '');
    if (!data) throw conflict('EXPORT_NOT_READY', 'This export file is no longer available.');
    return { data, filename: `${row.kind}-${dayOf(row.createdAt)}.csv` };
  }

  // ------------------------------------------------------------------ background work

  /** Called by the job when its worker is listening. */
  useBackground(): void {
    this.background = true;
  }

  /** Builds one queued export (called by the job, or straight away without a queue). */
  async build(id: string): Promise<ExportRow> {
    const claimed = await withScope(this.prisma.client, platform, async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM export_job WHERE id = ${id}::uuid AND status = 'QUEUED' FOR UPDATE SKIP LOCKED`;
      if (rows.length === 0) return null;
      return tx.exportJob.update({
        where: { id },
        data: { status: 'RUNNING', startedAt: new Date() },
      });
    });
    if (!claimed) {
      return withScope(this.prisma.client, platform, (tx) =>
        tx.exportJob.findUniqueOrThrow({ where: { id } }),
      );
    }
    try {
      const table = await this.tableFor(claimed);
      if (table.rows.length > MAX_EXPORT_ROWS) {
        throw new ApiException(
          422,
          'EXPORT_TOO_LARGE',
          `More than ${MAX_EXPORT_ROWS} rows. Choose a shorter period.`,
        );
      }
      const data = Buffer.from(toCsv(table), 'utf8');
      const fileKey = `exports/${claimed.brandId}/${claimed.id}.csv`;
      await this.storage.put(fileKey, data);
      return await withScope(this.prisma.client, platform, (tx) =>
        tx.exportJob.update({
          where: { id },
          data: {
            status: 'READY',
            fileKey,
            fileBytes: data.length,
            rowCount: table.rows.length,
            finishedAt: new Date(),
            expiresAt: new Date(Date.now() + EXPORT_TTL_HOURS * 3_600_000),
          },
        }),
      );
    } catch (error) {
      // Only our own plain-language messages reach the person; anything else is logged.
      const message =
        error instanceof ApiException
          ? error.message
          : 'The export could not be prepared. Try again.';
      if (!(error instanceof ApiException)) this.logger.error(error);
      return withScope(this.prisma.client, platform, (tx) =>
        tx.exportJob.update({
          where: { id },
          data: { status: 'FAILED', error: message, finishedAt: new Date() },
        }),
      );
    }
  }

  /** Queued exports left behind (a restart), and files past their 24 hours. */
  async sweep(now = new Date()): Promise<{ built: number; expired: number }> {
    const queued = await withScope(this.prisma.client, platform, (tx) =>
      tx.exportJob.findMany({
        where: { status: 'QUEUED', createdAt: { lt: new Date(now.getTime() - 60_000) } },
        select: { id: true },
        take: 10,
      }),
    );
    for (const q of queued) await this.build(q.id);
    // A build cut off by a restart never finishes; mark it failed so the person can ask again.
    await withScope(this.prisma.client, platform, (tx) =>
      tx.exportJob.updateMany({
        where: { status: 'RUNNING', startedAt: { lt: new Date(now.getTime() - STUCK_AFTER_MS) } },
        data: {
          status: 'FAILED',
          error: 'The export was interrupted. Try again.',
          finishedAt: now,
        },
      }),
    );
    const due = await withScope(this.prisma.client, platform, (tx) =>
      tx.exportJob.findMany({
        where: { status: 'READY', expiresAt: { lte: now } },
        select: { id: true, fileKey: true },
        take: 200,
      }),
    );
    for (const d of due) {
      if (d.fileKey) await this.storage.delete(d.fileKey);
      await withScope(this.prisma.client, platform, (tx) =>
        tx.exportJob.update({ where: { id: d.id }, data: { status: 'EXPIRED' } }),
      );
    }
    return { built: queued.length, expired: due.length };
  }

  // ------------------------------------------------------------------ what goes in the file

  private async tableFor(job: ExportRow): Promise<Table> {
    const grants = await this.authorization.loadGrants(job.requestedByStaffId);
    const actor: AdminActor = {
      staffId: job.requestedByStaffId,
      sessionId: `export:${job.id}`,
      grants,
    };
    const kind = job.kind as ExportKind;
    // The requester's permissions now, not when they asked: a revoked permission stops the file.
    this.assertMayExport(actor, job.brandId, kind, job.includePersonalData);
    const filter = reportFilterSchema.parse(job.filter);
    if (kind === 'ledger')
      return this.withBranchNames(job.brandId, await this.ledger(actor, job.brandId, filter));
    if (kind === 'order-list') {
      return this.withBranchNames(
        job.brandId,
        await this.orderList(actor, job.brandId, filter, job.includePersonalData),
      );
    }
    const report = await this.reports.run(kind, actor, job.brandId, filter);
    let rows = (report[REPORT_TABLE[kind]] ?? []) as Record<string, unknown>[];
    if (kind === 'customers' && !job.includePersonalData)
      rows = rows.map((r) => ({ ...r, name: null }));
    return this.withBranchNames(job.brandId, tableOf(rows));
  }

  /** Every money record entry of the period, oldest first. */
  private ledger(actor: AdminActor, brandId: string, filter: ReportFilter) {
    return this.long(actor, brandId, 'finance.view', filter, async (tx, scope) => {
      const rows = await tx.$queryRaw<Record<string, unknown>[]>(Prisma.sql`
        SELECT e.business_day::text AS "businessDay", e.occurred_at AS "occurredAt",
               e.kind::text AS kind, e.method::text AS method, e.currency_code AS "currencyCode",
               e.amount_minor AS "amountMinor", e.branch_id AS "branchId", o.number AS "orderNumber",
               e.reason, e.source_key AS "sourceKey"
          FROM finance_entry e
          LEFT JOIN customer_order o ON o.id = e.order_id AND o.brand_id = e.brand_id
         WHERE ${this.access.where(scope, 'e')}
           AND e.business_day BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY e.business_day, e.occurred_at, e.id
         LIMIT ${MAX_EXPORT_ROWS + 1}`);
      return tableOf(rows);
    });
  }

  /** Orders placed in the period; personal details only when asked for and allowed. */
  private orderList(actor: AdminActor, brandId: string, filter: ReportFilter, personal: boolean) {
    return this.long(actor, brandId, 'orders.view', filter, async (tx, scope) => {
      const w = instantWindow(filter);
      const rows = await tx.$queryRaw<
        (Record<string, unknown> & { address: unknown })[]
      >(Prisma.sql`
        SELECT o.number, to_char(o.placed_at AT TIME ZONE m.timezone, 'YYYY-MM-DD HH24:MI') AS "placedAt",
               o.status::text AS status, o.payment_status::text AS "paymentStatus",
               o.fulfillment_status::text AS "fulfillmentStatus", o.source::text AS source,
               o.branch_id AS "branchId", o.delivery_date::text AS "deliveryDate",
               to_char(o.slot_start, 'HH24:MI') AS "slotStart", to_char(o.slot_end, 'HH24:MI') AS "slotEnd",
               o.currency_code AS "currencyCode", o.subtotal_minor AS "subtotalMinor",
               o.discount_minor AS "discountMinor", o.delivery_fee_minor AS "deliveryFeeMinor",
               o.tax_minor AS "taxMinor", o.total_minor AS "totalMinor", o.coupon_code AS "couponCode"
               ${
                 personal
                   ? Prisma.sql`, o.contact_name AS "contactName", o.contact_phone AS "contactPhone",
                     o.contact_email AS "contactEmail", o.recipient_name AS "recipientName",
                     o.recipient_phone AS "recipientPhone", o.delivery_address AS address`
                   : Prisma.empty
               }
          FROM customer_order o
          JOIN market m ON m.id = o.market_id
         WHERE ${this.access.where(scope, 'o')} AND o.status <> 'DRAFT'
           AND o.placed_at >= ${w.start} AND o.placed_at < ${w.end}
           AND (o.placed_at AT TIME ZONE m.timezone)::date BETWEEN ${filter.from}::date AND ${filter.to}::date
         ORDER BY o.placed_at
         LIMIT ${MAX_EXPORT_ROWS + 1}`);
      return tableOf(
        rows.map(({ address, ...r }) => (personal ? { ...r, address: addressText(address) } : r)),
      );
    });
  }

  /** A report read with a longer time limit than a screen request (big periods take longer). */
  private long<T>(
    actor: AdminActor,
    brandId: string,
    permission: string,
    filter: ReportFilter,
    fn: (tx: Tx, scope: ReportScope) => Promise<T>,
  ): Promise<T> {
    this.access.assertReaches(actor, brandId, [permission]);
    return this.prisma.client.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT set_config('app.brand_ids', ${brandId}, true), set_config('app.platform', '', true)`;
        return fn(tx, this.access.scopeFor(actor, brandId, permission, filter));
      },
      { timeout: BUILD_TIMEOUT_MS },
    );
  }

  /** Adds a "Branch" column with the branch name next to every branch id. */
  private async withBranchNames(brandId: string, table: Table): Promise<Table> {
    if (!table.columns.some((c) => c.key === 'branchId')) return table;
    const ids = [
      ...new Set(
        table.rows.map((r) => r.branchId).filter((v): v is string => typeof v === 'string'),
      ),
    ];
    const branches = await withScope(this.prisma.client, { brandIds: [brandId] }, (tx) =>
      tx.branch.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }),
    );
    const names = new Map(branches.map((b) => [b.id, String(b.name)]));
    const columns = table.columns.flatMap((c) =>
      c.key === 'branchId' ? [{ key: 'branch', label: 'Branch' }, c] : [c],
    );
    const rows = table.rows.map((r): Record<string, Cell> => ({
      ...r,
      branch: typeof r.branchId === 'string' ? (names.get(r.branchId) ?? '') : 'No branch yet',
    }));
    return { columns, rows };
  }

  private assertMayExport(actor: AdminActor, brandId: string, kind: ExportKind, personal: boolean) {
    this.access.assertReaches(actor, brandId, [exportPermission(kind)]);
    this.access.assertReaches(actor, brandId, [readPermission(kind)]);
    if (personal && !can(actor.grants, 'customers.view', { brandId })) throw forbidden();
  }

  private view(r: ExportRow) {
    return {
      id: r.id,
      kind: r.kind,
      filter: r.filter,
      includePersonalData: r.includePersonalData,
      status: r.status,
      rowCount: r.rowCount,
      fileBytes: r.fileBytes,
      error: r.error,
      createdAt: r.createdAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      downloadedAt: r.downloadedAt?.toISOString() ?? null,
    };
  }
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** A stored address as one line of text. */
export function addressText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'object') return String(value);
  return Object.values(value as Record<string, unknown>)
    .filter((v) => v !== null && v !== undefined && v !== '' && typeof v !== 'object')
    .map(String)
    .join(', ');
}
