import { type ButtonHTMLAttributes, forwardRef } from 'react';
import { classNames } from '../../utils/helpers';

type Variant = 'primary' | 'secondary' | 'destructive' | 'ghost';
type Size = 'sm' | 'md' | 'lg';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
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

const sizeStyles: Record<Size, string> = {
  // On touch screens every button is at least 40px tall, so it's easy to tap.
  sm: 'px-3 py-1.5 text-sm pointer-coarse:min-h-10',
  md: 'px-4 py-2 text-sm pointer-coarse:min-h-10',
  lg: 'px-6 py-3 text-base',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading, className, disabled, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classNames(
        'inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors',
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
      {children}
    </button>
  )
);

Button.displayName = 'Button';
