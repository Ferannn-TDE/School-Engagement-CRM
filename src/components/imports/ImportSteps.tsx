import { Check } from 'lucide-react';
import { classNames } from '../../utils/helpers';

/**
 * Where an upload is: "1 Choose a file · 2 Review and confirm · 3 Done" (design gap D3).
 * The current step is marked for screen readers with aria-current="step".
 */
export function ImportSteps({ steps, current }: { steps: string[]; current: number }) {
  return (
    <ol aria-label="Import steps" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {steps.map((label, i) => {
        const done = i < current;
        const now = i === current;
        return (
          <li key={label} aria-current={now ? 'step' : undefined} className="flex items-center gap-2">
            {i > 0 && <span aria-hidden="true" className="text-neutral-400">›</span>}
            <span
              className={classNames(
                'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5',
                now ? 'bg-informational-surface text-informational font-semibold' : done ? 'text-neutral-700' : 'text-neutral-500',
              )}
            >
              {done ? <Check size={14} aria-hidden="true" /> : <span aria-hidden="true">{i + 1}</span>}
              {label}
              {done && <span className="sr-only"> (done)</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * How file rows meet what's already stored, shown before a file is chosen (design gap D3).
 * The rules are planDirectoryImport's (utils/directoryImport.ts); this only describes them.
 */
export function MatchRules() {
  return (
    <section aria-label="How rows are matched" className="rounded-lg border border-neutral-200 bg-white p-4 text-sm text-neutral-600">
      <h2 className="font-medium text-neutral-700 mb-1">How rows are matched</h2>
      <ul className="list-disc pl-5 space-y-0.5">
        <li>New schools and contacts come in as Unverified, for staff to review.</li>
        <li>A school already on the list is used as it is, never changed. Schools match by name, city and state.</li>
        <li>A contact already on file (the same email, or the same name at the same school when there is no email) is matched, not added twice.</li>
        <li>A row that matches an archived school or contact waits for you to choose: restore it or skip the row.</li>
      </ul>
    </section>
  );
}
