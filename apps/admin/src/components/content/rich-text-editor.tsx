'use client';

import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import type { RichText } from '@matilda/validation';
import {
  Bold,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Quote,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { Button, TextField, cx } from '@/components/ui/primitives';

/**
 * The editor for body text (D7-05). It offers only what the server accepts; the server checks the
 * saved document again and is the only place that turns it into HTML.
 */
export function RichTextEditor({
  label,
  value,
  onChange,
  language,
  disabled,
}: {
  label: string;
  value: RichText | undefined;
  onChange: (doc: RichText) => void;
  language: 'en' | 'ar';
  disabled?: boolean;
}) {
  const labelId = useId();
  const [linking, setLinking] = useState<string | null>(null);
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        code: false,
        codeBlock: false,
        heading: { levels: [2, 3, 4] },
        link: { openOnClick: false, autolink: false },
      }),
    ],
    content: value ?? '',
    editable: !disabled,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-labelledby': labelId,
        dir: language === 'ar' ? 'rtl' : 'ltr',
        lang: language,
        class: 'rich-text min-h-32 px-3 py-2 text-sm focus:outline-none',
      },
    },
    onUpdate: ({ editor: current }) => onChange(current.getJSON() as RichText),
  });
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: !!e?.isActive('bold'),
      italic: !!e?.isActive('italic'),
      underline: !!e?.isActive('underline'),
      strike: !!e?.isActive('strike'),
      h2: !!e?.isActive('heading', { level: 2 }),
      h3: !!e?.isActive('heading', { level: 3 }),
      bullet: !!e?.isActive('bulletList'),
      ordered: !!e?.isActive('orderedList'),
      quote: !!e?.isActive('blockquote'),
      link: !!e?.isActive('link'),
    }),
  });

  const tool = (name: string, icon: ReactNode, on: boolean | undefined, run: () => void) => (
    <button
      type="button"
      aria-label={name}
      title={name}
      aria-pressed={on}
      disabled={disabled || !editor}
      onClick={run}
      className={cx(
        'flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-xs font-semibold disabled:opacity-40',
        on ? 'bg-sunken text-ink' : 'text-ink-2 hover:bg-sunken',
      )}
    >
      {icon}
    </button>
  );
  const chain = () => editor!.chain().focus();

  return (
    <div className="mt-4 first:mt-0">
      <span id={labelId} className="mb-1 block text-[13px] font-medium">
        {label}
      </span>
      <div className="rounded-md border border-line-strong bg-surface">
        <div
          role="toolbar"
          aria-label={`${label}: formatting`}
          className="flex flex-wrap gap-0.5 border-b border-line p-1"
        >
          {tool('Bold', <Bold size={15} aria-hidden />, active?.bold, () =>
            chain().toggleBold().run(),
          )}
          {tool('Italic', <Italic size={15} aria-hidden />, active?.italic, () =>
            chain().toggleItalic().run(),
          )}
          {tool('Underline', <Underline size={15} aria-hidden />, active?.underline, () =>
            chain().toggleUnderline().run(),
          )}
          {tool('Strikethrough', <Strikethrough size={15} aria-hidden />, active?.strike, () =>
            chain().toggleStrike().run(),
          )}
          {tool('Heading', 'H2', active?.h2, () => chain().toggleHeading({ level: 2 }).run())}
          {tool('Subheading', 'H3', active?.h3, () => chain().toggleHeading({ level: 3 }).run())}
          {tool('Bulleted list', <List size={15} aria-hidden />, active?.bullet, () =>
            chain().toggleBulletList().run(),
          )}
          {tool('Numbered list', <ListOrdered size={15} aria-hidden />, active?.ordered, () =>
            chain().toggleOrderedList().run(),
          )}
          {tool('Quotation', <Quote size={15} aria-hidden />, active?.quote, () =>
            chain().toggleBlockquote().run(),
          )}
          {tool('Dividing line', <Minus size={15} aria-hidden />, undefined, () =>
            chain().setHorizontalRule().run(),
          )}
          {tool('Link', <LinkIcon size={15} aria-hidden />, active?.link, () =>
            setLinking(linking === null ? String(editor!.getAttributes('link').href ?? '') : null),
          )}
        </div>
        {linking !== null && (
          <div className="flex flex-wrap items-end gap-2 border-b border-line p-2">
            <div className="min-w-48 flex-1">
              <TextField
                label="Link address"
                help="A path such as /about-us, or an address starting with https://, mailto: or tel:"
                value={linking}
                onChange={(e) => setLinking(e.target.value)}
              />
            </div>
            <Button
              onClick={() => {
                const href = linking.trim();
                if (href) chain().extendMarkRange('link').setLink({ href }).run();
                else chain().extendMarkRange('link').unsetLink().run();
                setLinking(null);
              }}
            >
              Apply link
            </Button>
          </div>
        )}
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
