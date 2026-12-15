import { type ButtonHTMLAttributes, forwardRef } from 'react';
import { classNames } from '../../utils/helpers';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** An action is running: the button is disabled and busy, so it can't be sent twice. */
  loading?: boolean;
  /** What the button says while loading, e.g. "Saving…" (design system: pending says what is happening). */
  pendingLabel?: string;
}

const variantStyles: Record<Variant, string> = {
  primary:
    'bg-siue-red text-white hover:bg-siue-maroon focus-visible:ring-siue-red',
  secondary:
    'bg-white text-siue-red border border-siue-red hover:bg-red-50 focus-visible:ring-siue-red',
  destructive:
    'bg-error text-white hover:bg-red-800 focus-visible:ring-error',
  ghost:
    'bg-transparent text-neutral-600 hover:bg-neutral-100 focus-visible:ring-neutral-400',
};

// Design system "Command": compact 36 px on desktop, large 48 px; on a touch screen
// every button is at least 44 px tall, so it's easy to tap.
const sizeStyles: Record<Size, string> = {
  sm: 'min-h-9 px-3 py-1.5 text-sm pointer-coarse:min-h-11',
  md: 'min-h-9 px-4 py-2 text-sm pointer-coarse:min-h-11',
  lg: 'min-h-12 px-6 py-3 text-base',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, pendingLabel, className, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classNames(
        'inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors',
        'active:scale-95 transition-transform duration-100',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2',
        // Explicit colours, not opacity, so a disabled label stays readable (audit E05).
        'disabled:bg-neutral-100 disabled:text-neutral-500 disabled:border-neutral-200 disabled:cursor-not-allowed disabled:active:scale-100',
        variantStyles[variant],
        sizeStyles[size],
        className
      )}
      {...props}
    >
      {loading && (
        <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
        </svg>
      )}
      {loading && pendingLabel ? pendingLabel : children}
    </button>
  )
);

Button.displayName = 'Button';
