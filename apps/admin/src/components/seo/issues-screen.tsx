'use client';

import { useQuery } from '@tanstack/react-query';
import {
  SEO_ENTITIES,
  SEO_ISSUE_CODES,
  type SeoEntity,
  type SeoIssueCode,
} from '@matilda/validation';
import { useState } from 'react';
import { MarketField } from '@/components/content/shared';
import { DataTable, PageHeader, Pager, SelectField, Toolbar } from '@/components/ui/kit';
import { Alert, Button } from '@/components/ui/primitives';
import { LANGUAGES } from '@/lib/catalog';
import { words } from '@/lib/commerce';
import { problemText } from '@/lib/content';
import { NeedsBrand, useBrandApi } from '@/lib/ops';
import { OverrideDrawer } from './override-drawer';

const ISSUE_LABEL: Record<SeoIssueCode, string> = {
  TRANSLATION_MISSING: 'Translation missing',
  TITLE_TOO_LONG: 'Title longer than recommended',
  TITLE_DUPLICATE: 'Same title as another page',
  DESCRIPTION_MISSING: 'No description',
  DESCRIPTION_TOO_LONG: 'Description longer than recommended',
  DESCRIPTION_DUPLICATE: 'Same description as another page',
  IMAGE_ALT_MISSING: 'Picture without alt text',
  BROKEN_LINK: 'Link to something that is not live',
};
const PAGE_SIZE = 25;

interface Issue {
  code: SeoIssueCode;
  type: string;
  id: string;
  name: string;
  detail: string | null;
}

/** A blog post is stored as a page, so its search options are those of a page. */
const entityOf = (type: string): SeoEntity | null => {
  const entity = type === 'BLOG_POST' ? 'PAGE' : type;
  return (SEO_ENTITIES as readonly string[]).includes(entity) ? (entity as SeoEntity) : null;
};

export function IssuesScreen() {
  const { brandId, ready, api } = useBrandApi('seo');
  const [language, setLanguage] = useState('en');
  const [marketId, setMarketId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [page, setPage] = useState(1);
  const [options, setOptions] = useState<{ entity: SeoEntity; issue: Issue } | null>(null);
  const report = useQuery({
    queryKey: ['seo', brandId, 'issues', language, marketId, code, page],
    enabled: !!brandId,
    queryFn: () => {
      const params = new URLSearchParams({
        language,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      });
      if (marketId) params.set('marketId', marketId);
      if (code) params.set('code', code);
      return api.get<{ checked: number; incomplete: boolean; total: number; items: Issue[] }>(
        `issues?${params}`,
      );
    },
  });
  const filter =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setPage(1);
    };

  return (
    <>
      <PageHeader
        title="Search checks"
        lede="Problems that can hurt how the website shows in Google, such as a missing description or a broken link. Press Search options on a row to fix it."
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Search checks" />
      ) : (
        <>
          <Toolbar>
            <SelectField
              compact
              label="Language"
              value={language}
              onChange={(e) => filter(setLanguage)(e.target.value)}
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code}>
                  {l.name}
                </option>
              ))}
            </SelectField>
            <MarketField value={marketId} onChange={filter(setMarketId)} />
            <SelectField
              compact
              label="Problem"
              value={code}
              onChange={(e) => filter(setCode)(e.target.value)}
            >
              <option value="">All</option>
              {SEO_ISSUE_CODES.map((c) => (
                <option key={c} value={c}>
                  {ISSUE_LABEL[c]}
                </option>
              ))}
            </SelectField>
          </Toolbar>
          {report.data && (
            <p className="mb-3 text-[13px] text-muted" role="status">
              {report.data.checked} pages checked, {report.data.total} problems.
            </p>
          )}
          {report.data?.incomplete && (
            <Alert tone="warn" className="mb-3">
              The brand has more items than one report reads, so this list is not complete.
            </Alert>
          )}
          <DataTable
            caption="Problems found"
            rows={report.data?.items}
            rowKey={(i) => `${i.code}:${i.type}:${i.id}:${i.detail}`}
            loading={report.isPending}
            error={report.isError ? problemText(report.error) : null}
            onRetry={() => void report.refetch()}
            empty="No problems found."
            columns={[
              { id: 'problem', header: 'Problem', cell: (i) => ISSUE_LABEL[i.code] },
              { id: 'type', header: 'Where', cell: (i) => words(i.type) },
              { id: 'name', header: 'Name', cell: (i) => i.name },
              { id: 'detail', header: 'Detail', cell: (i) => i.detail ?? '' },
              {
                id: 'options',
                header: 'Options',
                hideHeader: true,
                className: 'text-end',
                cell: (i) => {
                  const entity = entityOf(i.type);
                  return (
                    entity && (
                      <Button onClick={() => setOptions({ entity, issue: i })}>
                        Search options
                      </Button>
                    )
                  );
                },
              },
            ]}
          />
          <Pager
            page={page}
            pageSize={PAGE_SIZE}
            total={report.data?.total ?? 0}
            onPage={setPage}
          />
          {options && (
            <OverrideDrawer
              entity={options.entity}
              id={options.issue.id}
              name={options.issue.name}
              onClose={() => setOptions(null)}
            />
          )}
        </>
      )}
    </>
  );
}
