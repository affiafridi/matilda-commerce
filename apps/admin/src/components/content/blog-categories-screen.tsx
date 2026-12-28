'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ContentStatus } from '@matilda/validation';
import { useState } from 'react';
import { DataTable, Drawer, PageHeader, StatusTag } from '@/components/ui/kit';
import { Alert, Button, TextField } from '@/components/ui/primitives';
import { useCan } from '@/lib/auth';
import { problemText, suggestSlug } from '@/lib/content';
import { NeedsBrand, nameOf, toInt, useBrandApi } from '@/lib/ops';

interface Category {
  id: string;
  status: ContentStatus;
  sortOrder: number;
  postCount: number;
  translations: Array<{ language: string; name: string; slug: string }>;
}

export function BlogCategoriesScreen() {
  const { brandId, ready, api } = useBrandApi('content');
  const canEdit = useCan('cms.edit');
  const [editing, setEditing] = useState<Category | 'new' | null>(null);
  const list = useQuery({
    queryKey: ['content', brandId, 'blog-categories'],
    enabled: !!brandId,
    queryFn: async () => (await api.get<{ items: Category[] }>('blog-categories')).items,
  });
  return (
    <>
      <PageHeader
        title="Blog categories"
        lede="Groups for blog posts, shown as filters on the blog. Lower Order numbers show first."
        actions={
          canEdit &&
          brandId && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              Add category
            </Button>
          )
        }
      />
      {!brandId ? (
        <NeedsBrand ready={ready} what="Blog categories" />
      ) : (
        <DataTable
          caption="Blog categories"
          rows={list.data}
          rowKey={(c) => c.id}
          loading={list.isPending}
          error={list.isError ? problemText(list.error) : null}
          onRetry={() => void list.refetch()}
          empty="No blog categories yet."
          columns={[
            {
              id: 'name',
              header: 'Category',
              cell: (c) => (
                <button
                  type="button"
                  className="text-start font-medium underline-offset-2 hover:underline"
                  onClick={() => setEditing(c)}
                >
                  {nameOf(c.translations, 'Untitled')}
                </button>
              ),
            },
            { id: 'order', header: 'Order', cell: (c) => c.sortOrder },
            { id: 'posts', header: 'Posts', cell: (c) => c.postCount },
            { id: 'status', header: 'Status', cell: (c) => <StatusTag value={c.status} /> },
          ]}
        />
      )}
      {editing !== null && (
        <CategoryDrawer
          category={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function CategoryDrawer({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const { brandId, api } = useBrandApi('content');
  const queryClient = useQueryClient();
  const canEdit = useCan('cms.edit');
  const canPublish = useCan('cms.publish');
  const of = (language: string) => category?.translations.find((t) => t.language === language);
  const [name, setName] = useState(of('en')?.name ?? '');
  const [slug, setSlug] = useState(of('en')?.slug ?? '');
  const [nameAr, setNameAr] = useState(of('ar')?.name ?? '');
  const [slugAr, setSlugAr] = useState(of('ar')?.slug ?? '');
  const [order, setOrder] = useState(String(category?.sortOrder ?? 0));
  const [error, setError] = useState<string | null>(null);

  const done = async () => {
    await queryClient.invalidateQueries({ queryKey: ['content', brandId] });
    onClose();
  };
  const save = useMutation({
    mutationFn: () => {
      const sortOrder = toInt(order);
      if (!name.trim() || !slug.trim()) throw new Error('Enter the English name and address.');
      if (sortOrder === null) throw new Error('Order is a whole number.');
      const translations = [
        { language: 'en', name: name.trim(), slug: slug.trim() },
        ...(nameAr.trim() ? [{ language: 'ar', name: nameAr.trim(), slug: slugAr.trim() }] : []),
        ...(category?.translations.filter((t) => t.language !== 'en' && t.language !== 'ar') ?? []),
      ];
      const body = { translations, sortOrder };
      return category
        ? api.patch(`blog-categories/${category.id}`, body)
        : api.post('blog-categories', body);
    },
    onSuccess: done,
    onError: (e) => setError(problemText(e)),
  });
  const act = useMutation({
    mutationFn: (action: string) => api.post(`blog-categories/${category!.id}/${action}`),
    onSuccess: done,
    onError: (e) => setError(problemText(e)),
  });
  const actions: Array<[string, string]> = !category
    ? []
    : category.status === 'ARCHIVED'
      ? [['reopen', 'Reopen']]
      : [
          category.status === 'PUBLISHED' ? ['unpublish', 'Take offline'] : ['publish', 'Publish'],
          ['archive', 'Archive'],
        ];

  return (
    <Drawer
      open
      title={category ? 'Edit category' : 'Add category'}
      onClose={onClose}
      footer={
        <>
          <Button onClick={onClose}>{canEdit ? 'Cancel' : 'Close'}</Button>
          {canEdit && (
            <Button variant="primary" busy={save.isPending} onClick={() => save.mutate()}>
              Save category
            </Button>
          )}
        </>
      }
    >
      {error && (
        <Alert tone="danger" className="mb-4">
          {error}
        </Alert>
      )}
      <TextField
        label="Name (English)"
        disabled={!canEdit}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => !slug && setSlug(suggestSlug(name))}
      />
      <TextField
        label="Address (English)"
        disabled={!canEdit}
        value={slug}
        onChange={(e) => setSlug(e.target.value)}
      />
      <TextField
        label="Name (Arabic, optional)"
        dir="rtl"
        lang="ar"
        disabled={!canEdit}
        value={nameAr}
        onChange={(e) => setNameAr(e.target.value)}
      />
      <TextField
        label="Address (Arabic)"
        disabled={!canEdit}
        value={slugAr}
        onChange={(e) => setSlugAr(e.target.value)}
      />
      <TextField
        label="Order"
        help="Lower numbers come first."
        inputMode="numeric"
        disabled={!canEdit}
        value={order}
        onChange={(e) => setOrder(e.target.value)}
      />
      {category && canPublish && (
        <div className="mt-6 border-t border-line pt-4">
          <p className="mb-2 flex items-center gap-2 text-[13px]">
            Status <StatusTag value={category.status} />
          </p>
          <div className="flex gap-2">
            {actions.map(([action, label]) => (
              <Button key={action} busy={act.isPending} onClick={() => act.mutate(action)}>
                {label}
              </Button>
            ))}
          </div>
        </div>
      )}
    </Drawer>
  );
}
