'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { DataTable, PageHeader, SelectField, Toolbar } from '@/components/ui/kit';
import { errorMessage } from '@/lib/auth';
import { type DocumentRow, money, words } from '@/lib/commerce';
import { formatDateTime } from '@/lib/forms';
import { NeedsBrand, useBrandApi } from '@/lib/ops';

const KINDS = ['INVOICE', 'RECEIPT', 'CREDIT_NOTE'] as const;

/** Invoices, receipts and credit notes of the brand, newest first. Issued documents never change. */
export function DocumentsScreen() {
  const { brandId, ready, api } = useBrandApi('documents');
  const [kind, setKind] = useState('');
  const list = useQuery({
    queryKey: ['documents', brandId, kind],
    enabled: !!brandId,
    queryFn: () => api.get<{ items: DocumentRow[] }>(kind ? `?kind=${kind}` : ''),
  });

  return (
    <>
      <PageHeader
        title="Documents"
        lede="Invoices, receipts and credit notes. They are issued automatically when money is received or returned, and never change afterwards. The newest 200 are listed."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Documents" />
      ) : (
        <>
          <Toolbar>
            <SelectField
              compact
              label="Kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="">All</option>
              {KINDS.map((k) => (
                <option key={k} value={k}>
                  {words(k)}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          <DataTable
            caption="Documents"
            rows={list.data?.items}
            rowKey={(d) => d.id}
            loading={list.isPending}
            error={list.isError ? errorMessage(list.error, 'We could not load documents.') : null}
            onRetry={() => void list.refetch()}
            empty="No documents yet."
            columns={[
              { id: 'number', header: 'Number', cell: (d) => d.number },
              { id: 'kind', header: 'Kind', cell: (d) => words(d.kind) },
              {
                id: 'order',
                header: 'Order',
                cell: (d) => (
                  <Link
                    href={`/orders/${d.orderId}`}
                    className="underline-offset-2 hover:underline"
                  >
                    {d.orderNumber}
                  </Link>
                ),
              },
              { id: 'at', header: 'Issued', cell: (d) => formatDateTime(d.issuedAt) },
              {
                id: 'total',
                header: 'Total',
                className: 'text-end',
                cell: (d) => (d.totalMinor === null ? '—' : money(d.totalMinor, d.currency)),
              },
              {
                id: 'print',
                header: 'Print',
                hideHeader: true,
                className: 'text-end',
                cell: (d) => (
                  <a
                    href={`/api/v1/admin/brands/${brandId}/documents/${d.id}/print`}
                    target="_blank"
                    rel="noreferrer"
                    className="underline underline-offset-2"
                  >
                    Print<span className="sr-only"> {d.number}</span>
                  </a>
                ),
              },
            ]}
          />
        </>
      )}
    </>
  );
}
