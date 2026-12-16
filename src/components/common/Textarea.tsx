import { type TextareaHTMLAttributes, forwardRef } from 'react';
import { classNames } from '../../utils/helpers';
import { fieldClass, useField } from './Field';

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  /** Say "(optional)" after the label. */
  optional?: boolean;
  helpText?: string;
}

/** A labelled text area. A `placeholder` hint shows as help text under it (Field.tsx). */
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ label, error, optional, helpText, placeholder, className, id, required, ...props }, ref) => {
    const { controlProps, labelEl, below } = useField({ id, label, help: [placeholder, helpText], error, required, optional });
    return (
      <div className="w-full">
        {labelEl}
        <textarea
          ref={ref}
          className={classNames(fieldClass(error), 'resize-y min-h-[80px]', className)}
          {...controlProps}
          {...props}
        />
        {below}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';
