import { type SelectHTMLAttributes, forwardRef } from 'react';
import { classNames } from '../../utils/helpers';
import { fieldClass, useField } from './Field';

interface SelectOption {
  value: string;
  label: string;
}

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  /** Say "(optional)" after the label. */
  optional?: boolean;
  options: SelectOption[];
  /** The empty first choice, e.g. "Choose a school" (a choice, not a hint). */
  placeholder?: string;
  helpText?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(
  ({ label, error, optional, helpText, options, placeholder, className, id, required, ...props }, ref) => {
    const { controlProps, labelEl, below } = useField({ id, label, help: [helpText], error, required, optional });
    return (
      <div className="w-full">
        {labelEl}
        <select ref={ref} className={classNames(fieldClass(error), className)} {...controlProps} {...props}>
          {placeholder && <option value="">{placeholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {below}
      </div>
    );
  }
);

Select.displayName = 'Select';
