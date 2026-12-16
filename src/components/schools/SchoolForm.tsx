import { useMemo, useState } from 'react';
import { createSaveGuard } from '../../utils/saveGuard';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { MAX, optionalPhone, optionalText, requiredChoice, requiredText, trimStrings, wholeNumber, zipCode } from '../../utils/formRules';
import { Input } from '../common/Input';
import { Select } from '../common/Select';
import { Textarea } from '../common/Textarea';
import { Button } from '../common/Button';
import { DialogFooter } from '../common/Modal';
import { useAppContext } from '../../context/useAppContext';
import type { School } from '../../types';
import { DistrictPicker } from './DistrictPicker';
import toast from 'react-hot-toast';
import { ACTIONS } from '../../constants/actions';

const schoolSchema = z.object({
  name: requiredText('School name', MAX.name),
  county: requiredChoice('Choose a county.'),
  address: requiredText('Address', MAX.address),
  city: requiredText('City', MAX.city),
  state: requiredChoice('Choose a state.'),
  zipCode: zipCode(),
  phone: optionalPhone(),
  schoolType: z.enum(['high_school', 'middle_school']),
  notes: optionalText('Notes', MAX.notes),
  enrollment: wholeNumber('Enrollment', { max: 100000 }),
  gradeRange: optionalText('Grade range', MAX.gradeRange),
  priorityTier: z.string().optional(),
});

type SchoolFormData = z.infer<typeof schoolSchema>;

interface SchoolFormProps {
  school?: School;
  onClose: () => void;
}

export function SchoolForm({ school, onClose }: SchoolFormProps) {
  const { state: appState, addSchool, updateSchool } = useAppContext();
  const isEditing = !!school;

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting, dirtyFields },
  } = useForm<SchoolFormData>({
    resolver: zodResolver(schoolSchema),
    defaultValues: school
      ? {
          name: school.name,
          county: school.county,
          address: school.address,
          city: school.city,
          state: school.state,
          zipCode: school.zipCode,
          phone: school.phone || '',
          schoolType: school.schoolType,
          notes: school.notes || '',
          // 106 schools (career and tech centers) have 0 stored, meaning not recorded: shown
          // blank so the at-least-1 rule doesn't block editing them; unchanged, it isn't saved.
          enrollment: school.enrollment != null ? String(school.enrollment) : '',
          gradeRange: school.gradeRange || '',
          priorityTier: school.priorityTier || 'standard',
        }
      : {
          state: 'IL',
          schoolType: 'high_school',
          priorityTier: 'standard',
        },
  });

  // County choices come from the counties that already have schools in the chosen
  // state, so Missouri schools get Missouri counties. The school's own county is
  // always included, so editing never silently blanks it.
  const selectedState = watch('state');
  // The district: picked from the district table, kept outside the form fields because
  // it's an id, not text. Saved only when it changes.
  const [district, setDistrict] = useState<{ id?: number; name?: string }>({ id: school?.districtId, name: school?.districtName });
  const countyOptions = useMemo(() => {
    const names = new Set(
      appState.schools.filter((s) => s.state === selectedState && s.county).map((s) => s.county)
    );
    if (school?.county) names.add(school.county);
    return [...names].sort((a, b) => a.localeCompare(b)).map((c) => ({ value: c, label: c }));
  }, [appState.schools, selectedState, school?.county]);

  // One save at a time; the form closes only once the database confirmed it (audit A08).
  const [guard] = useState(createSaveGuard);

  const onSubmit = async (raw: SchoolFormData) => {
    const data = trimStrings(raw);
    const enrollment = data.enrollment ? parseInt(data.enrollment, 10) : undefined;
    const gradeRange = data.gradeRange || undefined;
    const priorityTier = (data.priorityTier as 'high' | 'standard' | 'low' | undefined) || undefined;

    if (isEditing && school) {
      const edited: Partial<School> = {
        ...data,
        notes: data.notes || undefined,
        // Blank clears the stored number (sent as null), like the other optional fields.
        phone: data.phone?.trim() || undefined,
        enrollment,
        gradeRange,
        priorityTier,
      };
      // Save only what the user changed. Writing every field back would replace
      // values the form can't show faithfully, e.g. the scraper's "Public high
      // school" becoming "High School", or priority_tier being reset.
      const changes: Partial<School> = {};
      for (const key of Object.keys(dirtyFields) as (keyof SchoolFormData)[]) {
        (changes as Record<string, unknown>)[key] = edited[key as keyof School];
      }
      if (district.id !== school.districtId) {
        changes.districtId = district.id;
        changes.districtName = district.name;
      }
      if (Object.keys(changes).length === 0) {
        toast('No changes to save');
        onClose();
        return;
      }
      await guard(() => updateSchool({ ...school, ...changes }, changes), () => {
        toast.success('School updated successfully');
        onClose();
      });
    } else {
      await guard(() => addSchool({
        ...data,
        districtId: district.id,
        notes: data.notes || undefined,
        phone: data.phone?.trim() || undefined,
        isActive: true,
        enrollment,
        gradeRange,
        priorityTier,
      }), () => {
        toast.success('School added successfully');
        onClose();
      });
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      <Input
        label="School Name"
        required
        error={errors.name?.message}
        {...register('name')}
      />
      {/* A pick from the existing districts in the school's state; saved as district_id. */}
      <DistrictPicker
        value={district.id}
        state={selectedState ?? ''}
        onChange={(id, name) => setDistrict({ id, name })}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Select
          label="County"
          required
          options={countyOptions}
          placeholder="Select county"
          error={errors.county?.message}
          {...register('county')}
        />
        <Select
          label="School Type"
          required
          options={[
            { value: 'high_school', label: 'High School' },
            { value: 'middle_school', label: 'Middle School' },
          ]}
          error={errors.schoolType?.message}
          {...register('schoolType')}
        />
      </div>
      <Input
        label="Address"
        required
        error={errors.address?.message}
        {...register('address')}
      />
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Input
          label="City"
          required
          error={errors.city?.message}
          {...register('city')}
        />
        <Select
          label="State"
          required
          options={[
            { value: 'IL', label: 'Illinois' },
            { value: 'MO', label: 'Missouri' },
          ]}
          error={errors.state?.message}
          {...register('state')}
        />
        <Input
          label="Zip Code"
          required
          error={errors.zipCode?.message}
          {...register('zipCode')}
        />
      </div>
      <Input
        label="Phone"
        optional
        type="tel"
        placeholder="e.g. 618-555-0100"
        helpText="Editing it here keeps your number even if the school's website shows another."
        error={errors.phone?.message}
        {...register('phone')}
      />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Input
          label="Enrollment"
          optional
          type="number"
          helpText="Total student population; leave blank if not known"
          error={errors.enrollment?.message}
          {...register('enrollment')}
        />
        <Input
          label="Grade Range"
          optional
          placeholder="e.g. 9-12"
          helpText="Grades served by this school"
          error={errors.gradeRange?.message}
          {...register('gradeRange')}
        />
      </div>
      <Select
        label="Priority Tier"
        optional
        options={[
          { value: 'high', label: 'High' },
          { value: 'standard', label: 'Standard' },
          { value: 'low', label: 'Low' },
        ]}
        error={errors.priorityTier?.message}
        {...register('priorityTier')}
      />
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
          {isEditing ? ACTIONS.saveChanges : ACTIONS.addSchool}
        </Button>
      </DialogFooter>
    </form>
  );
}
