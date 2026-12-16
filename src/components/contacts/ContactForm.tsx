import { useState } from 'react';
import { createSaveGuard } from '../../utils/saveGuard';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MAX, optionalEmail, optionalPhone, optionalText, requiredChoice, requiredText, trimStrings } from '../../utils/formRules';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Textarea } from '../common/Textarea';
import { Button } from '../common/Button';
import { DialogFooter } from '../common/Modal';
import { useAppContext } from '../../context/useAppContext';
import { ContactRoleLabels } from '../../types';
import type { Contact } from '../../types';
import { roleFromTitle } from '../../utils/contactRoles';
import toast from 'react-hot-toast';
import { ACTIONS } from '../../constants/actions';

const contactSchema = z.object({
  firstName: requiredText('First name', MAX.personName),
  lastName: optionalText('Last name', MAX.personName),
  // 1,833 scraped contacts have no email; requiring one made them impossible to edit.
  email: optionalEmail(),
  phone: optionalPhone(),
  title: optionalText('Job title', MAX.title),
  schoolId: requiredChoice('Choose a school.'),
  notes: optionalText('Notes', MAX.notes),
});

type ContactFormData = z.infer<typeof contactSchema>;

interface ContactFormProps {
  contact?: Contact;
  onClose: () => void;
}

export function ContactForm({ contact, onClose }: ContactFormProps) {
  const { state, addContact, updateContact } = useAppContext();
  const isEditing = !!contact;

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<ContactFormData>({
    resolver: zodResolver(contactSchema),
    defaultValues: contact
      ? {
          firstName: contact.firstName,
          lastName: contact.lastName,
          email: contact.email,
          phone: contact.phone || '',
          title: contact.title || '',
          schoolId: contact.schoolId,
          notes: contact.notes || '',
        }
      : { email: '', title: '' },
  });

  const category = roleFromTitle(watch('title'));

  // One save at a time; the form closes only once the database confirmed it (audit A08).
  const [guard] = useState(createSaveGuard);

  const onSubmit = async (raw: ContactFormData) => {
    const data = trimStrings(raw);
    const edited: Partial<Contact> = {
      ...data,
      lastName: data.lastName || '',
      phone: data.phone || undefined,
      notes: data.notes || undefined,
      title: data.title?.trim() ?? '',
      role: roleFromTitle(data.title),
    };

    if (isEditing && contact) {
      // Save only what the user changed: the job title stays as typed (never a
      // category key), and the school link is only touched if the school changed.
      const changes: Partial<Contact> = {};
      for (const key of Object.keys(dirtyFields) as (keyof ContactFormData)[]) {
        (changes as Record<string, unknown>)[key] = edited[key as keyof Contact];
      }
      if (Object.keys(changes).length === 0) {
        toast('No changes to save');
        onClose();
        return;
      }
      if ('title' in changes) changes.role = edited.role;
      await guard(() => updateContact({ ...contact, ...changes }, changes), () => {
        toast.success('Contact updated successfully');
        onClose();
      });
    } else {
      await guard(() => addContact({
        ...(edited as Omit<Contact, 'id' | 'createdAt' | 'updatedAt'>),
        isActive: true,
      }), () => {
        toast.success('Contact added successfully');
        onClose();
      });
    }
  };

  // Active schools, plus the contact's own school even if it has been deactivated,
  // so editing never blanks the school.
  const schoolOptions = state.schools
    .filter((s) => s.isActive || s.id === contact?.schoolId)
    .map((s) => ({ value: s.id, label: s.name }));

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="First Name"
          required
          error={errors.firstName?.message}
          {...register('firstName')}
        />
        <Input
          label="Last Name"
          optional
          error={errors.lastName?.message}
          {...register('lastName')}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Email"
          optional
          type="email"
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Phone"
          optional
          type="tel"
          error={errors.phone?.message}
          {...register('phone')}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Job title"
          optional
          placeholder="e.g. School Counselor"
          helpText={`Category: ${ContactRoleLabels[category]}`}
          error={errors.title?.message}
          {...register('title')}
        />
        <Select
          label="School"
          required
          options={schoolOptions}
          placeholder="Select school"
          error={errors.schoolId?.message}
          {...register('schoolId')}
        />
      </div>
      <Textarea
        label="Notes"
        optional
        rows={3}
        error={errors.notes?.message}
        {...register('notes')}
      />
      <DialogFooter>
        <Button variant="ghost" type="button" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" loading={isSubmitting} pendingLabel="Saving…">
          {isEditing ? ACTIONS.saveChanges : ACTIONS.addContact}
        </Button>
      </DialogFooter>
    </form>
  );
}
