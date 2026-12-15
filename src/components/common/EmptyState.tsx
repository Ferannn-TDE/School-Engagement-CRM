import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  /** The next step: a button or link (design system "Feedback": empty offers a next step). */
  action?: ReactNode;
  /** The title's heading level: 2 on a page, 3 inside a section that has its own heading. */
  level?: 2 | 3;
}

/** Nothing to show yet: what is missing, why, and the next step. The icon is decoration. */
export function EmptyState({ icon, title, description, action, level = 2 }: EmptyStateProps) {
  const Heading = level === 3 ? 'h3' : 'h2';
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="p-4 rounded-full bg-neutral-surface text-supporting mb-4" aria-hidden="true">{icon}</div>
      <Heading className="text-lg font-semibold text-ink mb-1">{title}</Heading>
      <p className="text-sm text-supporting max-w-md mb-6">{description}</p>
      {action}
    </div>
  );
}
