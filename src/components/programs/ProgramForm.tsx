import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MAX, optionalText, requiredChoice, requiredText, trimStrings } from '../../utils/formRules';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Textarea } from '../common/Textarea';
import { Button } from '../common/Button';
import { DialogFooter } from '../common/Modal';
import { ProgramCategoryLabels } from '../../types';
import type { Program } from '../../types';
import { ACTIONS } from '../../constants/actions';

const programSchema = z.object({
  name: requiredText('Program name', MAX.name),
  category: requiredChoice('Choose a category.'),
  description: optionalText('Description', MAX.description),
  // Other: "Please specify" is required, and shown instead of "Other" (db/028).
  categoryOther: optionalText('"Please specify"', MAX.other),
}).refine((d) => d.category !== 'other' || !!d.categoryOther?.trim(), { path: ['categoryOther'], message: 'Say what kind of program it is.' });

type ProgramFormData = z.infer<typeof programSchema>;

type ProgramPayload = Omit<Program, 'id' | 'schoolId' | 'createdAt' | 'updatedAt'>;

interface ProgramFormProps {
  program?: Program;
  /** Resolves to true once saved; the form shows nothing more (the caller closes it). */
  onSubmit: (data: ProgramPayload) => Promise<boolean>;
  onCancel: () => void;
}

export function ProgramForm({ program, onSubmit, onCancel }: ProgramFormProps) {
  const isEditing = !!program;

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ProgramFormData>({
    resolver: zodResolver(programSchema),
    defaultValues: program
      ? {
          name: program.name,
          category: program.category,
          categoryOther: program.categoryOther ?? '',
          description: program.description ?? '',
        }
      : {},
  });

  const handleFormSubmit = async (raw: ProgramFormData) => {
    const data = trimStrings(raw);
    // Awaited, so the button stays disabled (isSubmitting) until the save is done.
    await onSubmit({
      name: data.name,
      category: data.category as Program['category'],
      categoryOther: data.category === 'other' ? data.categoryOther?.trim() : undefined,
      description: data.description || undefined,
      isActive: true,
    });
  };

  const categoryOptions = Object.entries(ProgramCategoryLabels).map(([value, label]) => ({
    value,
    label,
  }));

  return (
    <form onSubmit={handleSubmit(handleFormSubmit)} className="space-y-4">
      <Input
        label="Program Name"
        required
        placeholder="e.g. AP Computer Science"
        error={errors.name?.message}
        {...register('name')}
      />
      <Select
        label="Category"
        required
        options={categoryOptions}
        placeholder="Select a category"
        error={errors.category?.message}
        {...register('category')}
      />
      {watch('category') === 'other' && (
        <Input
          label="Please specify"
          required
          placeholder="e.g. Drone club"
          error={errors.categoryOther?.message}
          {...register('categoryOther')}
        />
      )}
      <Textarea
        label="Description"
        optional
        rows={3}
        placeholder="Any relevant details about the program"
        error={errors.description?.message}
        {...register('description')}
      />
      <DialogFooter>
        <Button variant="ghost" type="button" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting} pendingLabel="Saving…">
          {isEditing ? ACTIONS.saveChanges : ACTIONS.addProgram}
        </Button>
      </DialogFooter>
    </form>
  );
}
