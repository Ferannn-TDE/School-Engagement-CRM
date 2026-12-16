import { useId, type ReactNode } from 'react';

/**
 * What Input, Select and Textarea share (design system "Field"): the label above, then
 * the control, then help text and any error, each tied to the control by a unique id.
 * A hint passed as a placeholder shows as help text instead: since audit E05 a
 * placeholder is as dark as typed text, so "Leave blank if not counted" could read as
 * a value.
 */
export function useField({ id, label, help, error, required, optional }: {
  id?: string;
  label?: string;
  help: (string | undefined)[];
  error?: string;
  required?: boolean;
  /** Say "(optional)" after the label (design system "Field": mark optional fields). */
  optional?: boolean;
}) {
  const auto = useId();
  const fieldId = id || auto;
  const hints = help.filter((h): h is string => !!h);
  const helpId = hints.length ? `${fieldId}-help` : undefined;
  const errorId = error ? `${fieldId}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(' ') || undefined;
  const controlProps = {
    id: fieldId,
    'aria-describedby': describedBy,
    'aria-invalid': error ? (true as const) : undefined,
    'aria-required': required || undefined,
  };
  const labelEl = label ? (
    <label htmlFor={fieldId} className="block text-label text-neutral-700 mb-1">
      {label}
      {required && <span className="text-error ml-0.5" aria-hidden="true">*</span>}
      {optional && !required && <span className="font-normal text-supporting"> (optional)</span>}
    </label>
  ) : null;
  const below: ReactNode = (
    <>
      {helpId && (
        <p id={helpId} className="mt-1 text-sm text-neutral-500">{hints.join(' ')}</p>
      )}
      {error && (
        <p id={errorId} className="mt-1 text-sm text-error" role="alert">{error}</p>
      )}
    </>
  );
  return { controlProps, labelEl, below };
}

/** Classes for the control itself: 16 px text in a box at least 44 px tall. */
export function fieldClass(error: string | undefined) {
  return [
    'w-full min-h-11 rounded-control border px-3 py-2 text-base transition-colors bg-white',
    'focus:outline-none focus:ring-2 focus:ring-offset-0',
    error
      ? 'border-error focus:ring-error/30'
      : 'border-control-border focus:border-siue-red focus:ring-siue-red/30',
  ].join(' ');
}
