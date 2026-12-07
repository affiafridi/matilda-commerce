'use client';

import { Eye, EyeOff } from 'lucide-react';
import {
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  forwardRef,
  useId,
  useState,
} from 'react';

/** Shared look of text inputs and selects: one border, a focus ring drawn as a second border. */
export const FIELD_CONTROL =
  'h-[34px] w-full rounded-md border bg-surface px-2.5 text-sm text-ink placeholder:text-muted hover:border-[#a9a9b0] focus:border-focus focus:shadow-[0_0_0_1px_var(--focus)] focus:outline-none disabled:bg-sunken disabled:text-muted';

const cx = (...parts: Array<string | false | null | undefined>) => parts.filter(Boolean).join(' ');

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

type ButtonSize = 'md' | 'sm';

const BUTTON_BASE =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50';
const BUTTON_SIZE: Record<ButtonSize, string> = {
  md: 'h-8 px-3 text-sm',
  sm: 'h-7 px-2.5 text-[13px]',
};
const BUTTON_VARIANT: Record<ButtonVariant, string> = {
  primary: 'border-action bg-action text-action-ink shadow-btn hover:bg-action-hover',
  secondary: 'border-line-strong bg-surface text-ink shadow-btn hover:bg-hover',
  quiet: 'border-transparent bg-transparent text-ink-2 hover:bg-sunken hover:text-ink',
  danger: 'border-line-strong bg-surface text-danger shadow-btn hover:bg-danger-bg',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a busy state and blocks repeat submits while a request is in flight. */
  busy?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    busy = false,
    className,
    disabled,
    children,
    type = 'button',
    ...rest
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(BUTTON_BASE, BUTTON_SIZE[size], BUTTON_VARIANT[variant], className)}
      {...rest}
    >
      {children}
    </button>
  );
});

interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'id'> {
  label: string;
  error?: string | undefined;
  help?: string | undefined;
}

/** Labelled text input. The error and help text are tied to the input for screen readers. */
export const TextField = forwardRef<HTMLInputElement, FieldProps>(function TextField(
  { label, error, help, className, type = 'text', ...rest },
  ref,
) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const isPassword = type === 'password';
  const describedBy = [error ? `${id}-err` : null, help ? `${id}-help` : null]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="mt-4 first:mt-0">
      <label htmlFor={id} className="mb-1 block text-[13px] font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <input
          ref={ref}
          id={id}
          type={isPassword && shown ? 'text' : type}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy || undefined}
          className={cx(
            FIELD_CONTROL,
            error
              ? 'border-danger focus:border-danger focus:shadow-[0_0_0_1px_var(--danger)]'
              : 'border-line-strong',
            isPassword && 'pe-10',
            className,
          )}
          {...rest}
        />
        {isPassword && (
          <button
            type="button"
            onClick={() => setShown((v) => !v)}
            aria-label={shown ? 'Hide password' : 'Show password'}
            aria-pressed={shown}
            className="absolute inset-y-0 end-0 flex w-9 items-center justify-center rounded-e-md text-muted hover:text-ink"
          >
            {shown ? <EyeOff size={16} aria-hidden /> : <Eye size={16} aria-hidden />}
          </button>
        )}
      </div>
      {help && (
        <p id={`${id}-help`} className="mt-1 text-xs text-muted">
          {help}
        </p>
      )}
      {error && (
        <p id={`${id}-err`} className="mt-1 text-xs text-danger">
          {error}
        </p>
      )}
    </div>
  );
});

type AlertTone = 'danger' | 'warn' | 'ok' | 'info';
const ALERT_TONE: Record<AlertTone, string> = {
  danger: 'border-danger bg-danger-bg text-danger',
  warn: 'border-warn bg-warn-bg text-warn',
  ok: 'border-ok bg-ok-bg text-ok',
  info: 'border-info bg-info-bg text-ink-2',
};

/** Inline message. Errors are announced immediately; everything else politely. */
export function Alert({
  tone = 'info',
  children,
  className,
}: {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx(
        'rounded-md border-s-[3px] px-3 py-2.5 text-[13px]',
        ALERT_TONE[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}

/** Six-digit code (or recovery code) input; the browser can fill it from an SMS-free authenticator hint. */
export const CodeField = forwardRef<
  HTMLInputElement,
  Omit<FieldProps, 'type' | 'inputMode' | 'autoComplete'> & { recovery?: boolean }
>(function CodeField({ recovery = false, ...rest }, ref) {
  return (
    <TextField
      ref={ref}
      inputMode={recovery ? 'text' : 'numeric'}
      autoComplete="one-time-code"
      autoCapitalize="off"
      spellCheck={false}
      maxLength={recovery ? 32 : 6}
      className="font-mono tracking-[0.25em]"
      {...rest}
    />
  );
});

export function PageTitle({ title, lede }: { title: string; lede?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-xl font-semibold tracking-tight text-ink">{title}</h1>
      {lede && <p className="mt-1 text-[13px] text-muted">{lede}</p>}
    </div>
  );
}

export { cx };
