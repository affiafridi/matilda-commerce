'use client';

import { useQuery } from '@tanstack/react-query';
import { DataTable, PageHeader, StatusTag } from '@/components/ui/kit';
import { errorMessage } from '@/lib/auth';
import { words } from '@/lib/commerce';
import { type ExportJob, fileSize } from '@/lib/finance';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

const KIND_NAMES: Record<string, string> = {
  ledger: 'Transactions',
  'order-list': 'Order list',
  'sales-summary': 'Sales',
  'money-received': 'Money received',
  'cash-days': 'Cash and day close',
  'order-value': 'Order value',
};
const kindName = (k: string) => KIND_NAMES[k] ?? words(k.toUpperCase().replaceAll('-', '_'));

/** The person's own exports of this brand. Files are kept 24 hours, then removed. */
export function ExportsScreen() {
  const { brandId, ready, api } = useBrandApi('exports');
  const list = useQuery({
    queryKey: ['exports', brandId],
    enabled: !!brandId,
    // Keep checking while a file is being prepared.
    refetchInterval: (q) =>
      q.state.data?.data.some((e) => e.status === 'QUEUED' || e.status === 'RUNNING')
        ? 3000
        : false,
    queryFn: () => api.get<{ data: ExportJob[] }>(''),
  });
  return (
    <>
      <PageHeader
        title="Exports"
        lede="Spreadsheet files you asked for from Transactions, Reports and Orders. Only you can download them, and each is removed after 24 hours."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Exports" />
      ) : (
        <DataTable
          stack
          caption="Your exports"
          rows={list.data?.data}
          rowKey={(e) => e.id}
          loading={list.isPending}
          error={list.isError ? errorMessage(list.error, 'We could not load your exports.') : null}
          onRetry={() => void list.refetch()}
          empty="No exports yet. Use the Export button on a report or on Transactions."
          columns={[
            {
              id: 'what',
              header: 'Export',
              cell: (e) => (
                <>
                  <span className="font-semibold">{kindName(e.kind)}</span>
                  <span className="block text-xs text-muted">
                    {e.filter.from === e.filter.to
                      ? e.filter.from
                      : `${e.filter.from} to ${e.filter.to}`}
                    {e.includePersonalData ? ', with customer details' : ''}
                  </span>
                </>
              ),
            },
            { id: 'asked', header: 'Asked', cell: (e) => formatDateTime(e.createdAt) },
            {
              id: 'status',
              header: 'Status',
              cell: (e) => (
                <>
                  <StatusTag
                    value={e.status}
                    label={
                      e.status === 'QUEUED' || e.status === 'RUNNING'
                        ? 'Preparing'
                        : words(e.status)
                    }
                  />
                  {e.error && <span className="block text-xs text-muted">{e.error}</span>}
                  {e.status === 'READY' && e.expiresAt && (
                    <span className="block text-xs text-muted">
                      {e.rowCount} rows, {fileSize(e.fileBytes)}. Removed{' '}
                      {formatDateTime(e.expiresAt)}
                    </span>
                  )}
                </>
              ),
            },
            {
              id: 'file',
              header: 'File',
              hideHeader: true,
              className: 'text-end',
              cell: (e) =>
                e.status === 'READY' ? (
                  <a
                    className="inline-flex h-8 items-center rounded-md border border-line-strong bg-surface px-3 text-sm font-medium shadow-btn hover:bg-hover"
                    href={`/api/v1/admin/brands/${brandId}/exports/${e.id}/file`}
                    download
                    onClick={() => setTimeout(() => void list.refetch(), 1500)}
                  >
                    Download
                  </a>
                ) : null,
            },
          ]}
        />
      )}
    </>
  );
}
