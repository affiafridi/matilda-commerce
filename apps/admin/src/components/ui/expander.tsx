import { ChevronRight } from 'lucide-react';
import { cx } from './primitives';

/** The arrow that opens and closes what sits under a table row. */
export function Expander({
  open,
  label,
  onToggle,
}: {
  open: boolean;
  label: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-label={label}
      onClick={onToggle}
      className="grid size-6 shrink-0 place-items-center rounded-md text-muted hover:bg-sunken hover:text-ink"
    >
      <ChevronRight
        size={15}
        aria-hidden
        className={cx('transition-transform', open && 'rotate-90')}
      />
    </button>
  );
}

/** A copy of the set with the key added or taken out. */
export function toggled(set: ReadonlySet<string>, key: string): Set<string> {
  const next = new Set(set);
  if (!next.delete(key)) next.add(key);
  return next;
}
