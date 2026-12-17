'use client';

import { useQuery } from '@tanstack/react-query';
import { SelectField } from '@/components/ui/kit';
import { Button, TextField } from '@/components/ui/primitives';
import { http } from '@/lib/http';
import { productName, toInt, useProducts, useVariations } from '@/lib/ops';

export interface DraftLine {
  key: string;
  productId: string;
  variationId: string;
  quantity: string;
  /** The product comes in sizes or other variations, so one must be chosen. */
  variable?: boolean;
  /** Per customization group: the chosen value ids, or the typed text. */
  answers: Record<string, { valueIds: string[]; text: string }>;
}

export const emptyLine = (): DraftLine => ({
  key: crypto.randomUUID(),
  productId: '',
  variationId: '',
  quantity: '1',
  answers: {},
});

/** The lines as the order APIs expect them; throws a plain message for what is still missing. */
export function toCartLines(lines: DraftLine[]) {
  return lines.map((l, i) => {
    const at = `Item ${i + 1}`;
    if (!l.productId) throw new Error(`${at}: choose a product.`);
    if (l.variable && !l.variationId) throw new Error(`${at}: choose the size or option.`);
    const quantity = toInt(l.quantity);
    if (!quantity || quantity < 1)
      throw new Error(`${at}: quantity is a whole number, at least 1.`);
    const options = Object.entries(l.answers)
      .filter(([, a]) => a.valueIds.length > 0 || a.text.trim())
      .map(([optionId, a]) => ({
        optionId,
        valueIds: a.valueIds,
        ...(a.text.trim() ? { text: a.text.trim() } : {}),
      }));
    return {
      productId: l.productId,
      ...(l.variationId ? { variationId: l.variationId } : {}),
      quantity,
      options,
    };
  });
}

interface Group {
  id: string;
  key: string;
  type: string;
  required: boolean;
  translations: Array<{ language: string; label: string }>;
  choices: Array<{
    id: string;
    key: string;
    translations: Array<{ language: string; label: string }>;
  }>;
}

const label = (t: Array<{ language: string; label: string }>, fallback: string) =>
  t.find((x) => x.language === 'en')?.label ?? t[0]?.label ?? fallback;

/** Product, variation, quantity and customization for each item of a staff-made order. */
export function LineEditor({
  brandId,
  lines,
  onChange,
}: {
  brandId: string;
  lines: DraftLine[];
  onChange: (lines: DraftLine[]) => void;
}) {
  return (
    <div className="space-y-4">
      {lines.map((line, i) => (
        <LineRow
          key={line.key}
          brandId={brandId}
          index={i}
          line={line}
          onChange={(next) => onChange(lines.map((l) => (l.key === line.key ? next : l)))}
          onRemove={
            lines.length > 1 ? () => onChange(lines.filter((l) => l.key !== line.key)) : null
          }
        />
      ))}
      <Button onClick={() => onChange([...lines, emptyLine()])}>Add another item</Button>
    </div>
  );
}

function LineRow({
  brandId,
  index,
  line,
  onChange,
  onRemove,
}: {
  brandId: string;
  index: number;
  line: DraftLine;
  onChange: (line: DraftLine) => void;
  onRemove: (() => void) | null;
}) {
  const { products } = useProducts(brandId);
  const product = products.find((p) => p.id === line.productId);
  const variable = product?.type === 'VARIABLE';
  const variations = useVariations(brandId, variable ? line.productId : null);
  const options = useQuery({
    queryKey: ['ops', brandId, 'options', line.productId],
    enabled: !!line.productId,
    queryFn: () =>
      http.get<{ groups: Group[] }>(
        `/admin/brands/${brandId}/catalog/products/${line.productId}/options`,
      ),
  });
  const answer = (id: string) => line.answers[id] ?? { valueIds: [], text: '' };
  const set = (id: string, value: { valueIds: string[]; text: string }) =>
    onChange({ ...line, answers: { ...line.answers, [id]: value } });

  return (
    <fieldset className="border-b border-line pb-4">
      <legend className="mb-2 text-[13px] font-semibold">Item {index + 1}</legend>
      <SelectField
        label="Product"
        value={line.productId}
        onChange={(e) =>
          onChange({
            ...line,
            productId: e.target.value,
            variable: products.find((p) => p.id === e.target.value)?.type === 'VARIABLE',
            variationId: '',
            answers: {},
          })
        }
      >
        <option value="">Choose a product</option>
        {products.map((p) => (
          <option key={p.id} value={p.id}>
            {productName(p)}
          </option>
        ))}
      </SelectField>
      <div className="mt-4 grid items-start gap-x-3 gap-y-4 sm:grid-cols-[minmax(0,1fr)_8rem] [&>*]:!mt-0">
        {variable ? (
          <SelectField
            label="Size or option"
            value={line.variationId}
            onChange={(e) => onChange({ ...line, variationId: e.target.value })}
          >
            <option value="">Choose…</option>
            {variations.data
              ?.filter((v) => v.active !== false)
              .map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
          </SelectField>
        ) : (
          <span />
        )}
        <TextField
          label="Quantity"
          inputMode="numeric"
          value={line.quantity}
          onChange={(e) => onChange({ ...line, quantity: e.target.value })}
        />
      </div>
      {options.data?.groups.map((g) => {
        const name = `${label(g.translations, g.key)}${g.required ? ' (required)' : ''}`;
        if (g.type === 'SELECT' || g.type === 'RADIO') {
          return (
            <SelectField
              key={g.id}
              label={name}
              value={answer(g.id).valueIds[0] ?? ''}
              onChange={(e) =>
                set(g.id, { valueIds: e.target.value ? [e.target.value] : [], text: '' })
              }
            >
              <option value="">None</option>
              {g.choices.map((c) => (
                <option key={c.id} value={c.id}>
                  {label(c.translations, c.key)}
                </option>
              ))}
            </SelectField>
          );
        }
        if (g.type === 'CHECKBOX') {
          const chosen = answer(g.id).valueIds;
          return (
            <fieldset key={g.id} className="mt-4">
              <legend className="mb-1 text-[13px] font-medium">{name}</legend>
              {g.choices.map((c) => (
                <label key={c.id} className="flex items-center gap-2 py-1 text-[13px]">
                  <input
                    type="checkbox"
                    className="size-4"
                    checked={chosen.includes(c.id)}
                    onChange={(e) =>
                      set(g.id, {
                        valueIds: e.target.checked
                          ? [...chosen, c.id]
                          : chosen.filter((id) => id !== c.id),
                        text: '',
                      })
                    }
                  />
                  {label(c.translations, c.key)}
                </label>
              ))}
            </fieldset>
          );
        }
        if (g.type === 'FILE') {
          return (
            <p key={g.id} className="mt-4 text-xs text-muted">
              {name}: files cannot be added from this form yet.
            </p>
          );
        }
        return (
          <TextField
            key={g.id}
            label={name}
            type={g.type === 'DATE' ? 'date' : 'text'}
            value={answer(g.id).text}
            onChange={(e) => set(g.id, { valueIds: [], text: e.target.value })}
          />
        );
      })}
      {onRemove && (
        <Button variant="quiet" className="mt-3" onClick={onRemove}>
          Remove item {index + 1}
        </Button>
      )}
    </fieldset>
  );
}
