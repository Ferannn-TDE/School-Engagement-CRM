import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle } from 'lucide-react';
import { Badge } from '../common/Badge';
import { Button } from '../common/Button';
import { Card } from '../common/Card';
import type { DirectorySummary, RowPlan, RowStatus } from '../../utils/directoryImport';

// The pieces both school/contact upload flows share: what each row will do, the rows that
// can't be saved and why, and the result with the way to the import's page.

const STATUS: Record<RowStatus, { label: string; variant: 'success' | 'info' | 'warning' | 'default' | 'error' }> = {
  new: { label: 'New', variant: 'success' },
  update: { label: 'Updates a contact', variant: 'info' },
  existing: { label: 'Exists, not changed', variant: 'warning' },
  restore: { label: 'Archived: restore', variant: 'info' },
  skip: { label: 'Left out', variant: 'default' },
  problem: { label: 'Can’t be saved', variant: 'error' },
};

export function RowStatusBadge({ row }: { row: RowPlan | undefined }) {
  if (!row) return null;
  const { label, variant } = STATUS[row.status];
  return <span title={row.note}><Badge variant={variant}>{label}</Badge></span>;
}

/** Rows that won't be saved, each with its reason. */
export function ProblemRows({ problems, saved = false }: { problems: { label: string; reason: string }[]; saved?: boolean }) {
  if (!problems.length) return null;
  const n = problems.length;
  return (
    <div role="status" className="mb-4 p-4 rounded-lg border border-red-100 bg-red-50 text-left">
      <p className="text-sm font-medium text-error flex items-center gap-2">
        <AlertCircle size={16} className="shrink-0" />
        {n} row{n === 1 ? '' : 's'} {saved ? (n === 1 ? 'wasn’t saved' : 'weren’t saved') : 'can’t be saved'}. {saved ? 'Fix and upload just those rows.' : 'The other rows still can.'}
      </p>
      <ul className="mt-2 max-h-48 overflow-y-auto space-y-1 text-sm text-neutral-700">
        {problems.map((p, i) => <li key={i}>{p.label}: {p.reason}</li>)}
      </ul>
    </div>
  );
}

export function DirectoryImportDone({ summary: s, importId, onAgain }: { summary: DirectorySummary; importId: string; onAgain: () => void }) {
  const line = (n: number, text: string, tone: string) => n > 0 && (
    <p className="text-sm text-neutral-700"><strong className={tone}>{n}</strong> {text}</p>
  );
  return (
    <Card>
      <div className="text-center py-8">
        <CheckCircle size={48} className="mx-auto mb-4 text-success" />
        <h2 className="text-xl font-semibold text-neutral-800 mb-4">Import complete</h2>
        <div className="grid sm:grid-cols-2 gap-4 max-w-lg mx-auto mb-4 text-left">
          <div className="p-3 bg-neutral-50 rounded-lg">
            <p className="text-sm font-semibold text-neutral-700 mb-1">Schools</p>
            <p className="text-sm text-neutral-700"><strong className="text-success">{s.schoolsCreated}</strong> new</p>
            {line(s.schoolsExisting, 'already existed, not changed', 'text-info')}
          </div>
          <div className="p-3 bg-neutral-50 rounded-lg">
            <p className="text-sm font-semibold text-neutral-700 mb-1">Contacts</p>
            <p className="text-sm text-neutral-700"><strong className="text-success">{s.contactsCreated}</strong> new</p>
            {line(s.contactsUpdated, 'updated', 'text-info')}
            {line(s.contactsUnchanged, 'already up to date', 'text-neutral-600')}
          </div>
        </div>
        {(s.restored > 0 || s.skipped > 0) && (
          <p className="text-sm text-neutral-600 mb-4">
            Archived records: <strong>{s.restored}</strong> restored, <strong>{s.skipped}</strong> row{s.skipped === 1 ? '' : 's'} left out.
          </p>
        )}
        <div className="max-w-lg mx-auto"><ProblemRows problems={s.problems} saved /></div>
        <p className="text-sm text-amber-700 bg-amber-50 rounded-lg px-4 py-2 inline-block mb-6">
          New records are marked <strong>Unverified</strong>. Review them on the Schools and Contacts pages.
        </p>
        <div className="flex flex-wrap justify-center items-center gap-4">
          <Link to={`/imports/${importId}`} className="text-sm font-medium text-siue-red hover:underline">See this import, or roll it back</Link>
          <Button variant="secondary" onClick={onAgain}>Import more</Button>
        </div>
      </div>
    </Card>
  );
}
