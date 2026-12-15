import { type InputHTMLAttributes, forwardRef } from 'react';
import { classNames } from '../../utils/helpers';
import { fieldClass, useField } from './Field';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  /** Say "(optional)" after the label. */
  optional?: boolean;
  helpText?: string;
}

/** A labelled text field. A `placeholder` hint shows as help text under it (Field.tsx). */
export const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ label, error, optional, helpText, placeholder, className, id, required, ...props }, ref) => {
    const { controlProps, labelEl, below } = useField({ id, label, help: [placeholder, helpText], error, required, optional });
    return (
      <div className="w-full">
        {labelEl}
        <input ref={ref} className={classNames(fieldClass(error), className)} {...controlProps} {...props} />
        {below}
      </div>
    );
  }
);

Input.displayName = 'Input';
