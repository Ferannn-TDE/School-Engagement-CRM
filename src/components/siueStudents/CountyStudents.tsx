import { Link } from 'react-router-dom';
import { GraduationCap } from 'lucide-react';
import { Card } from '../common/Card';
import { StudentsLoadError } from './StudentsLoadError';
import { useSiueStudents } from '../../context/useSiueStudents';
import type { School } from '../../types';
import { formatCount } from '../../utils/numbers';
import {
  byStudentsThenName,
  latestStudentTerm,
  studentCountText,
  studentTrend,
  studentsBySchool,
} from '../../utils/siueStudents';

// County pages: SIUE students from a county's schools (db/033), from each term's current
// upload. Editors and admins only. Only schools on our list count, so a county's total
// leaves out colleges and schools elsewhere. Counts under 5 read "fewer than 5".

function total(map: Map<string, { total: number }>): number {
  return [...map.values()].reduce((n, s) => n + s.total, 0);
}

/** One line for a county's card on the Counties page. */
export function CountyStudentsLine({ schools }: { schools: School[] }) {
  const { visible, data } = useSiueStudents();
  const term = latestStudentTerm(data);
  if (!visible || !term) return null;
  const bySchool = studentsBySchool(data, term, schools);
  const n = total(bySchool);
  return (
    <p className="flex items-center gap-1.5 mb-3 text-xs text-neutral-600">
      <GraduationCap size={14} className="text-neutral-400 shrink-0" />
      SIUE students ({term}): <span className="font-medium text-neutral-800">{n ? studentCountText(n) : 'none'}</span>
      {n > 0 && <span className="text-neutral-500">from {formatCount(bySchool.size)} school{bySchool.size === 1 ? '' : 's'}</span>}
    </p>
  );
}

/** The county page's card: the total, its schools that send students, and each term. */
export function CountyStudentsCard({ schools, title }: { schools: School[]; title: string }) {
  const { visible, data, error } = useSiueStudents();
  if (!visible) return null;
  const term = latestStudentTerm(data);
  const bySchool = studentsBySchool(data, term, schools);
  const n = total(bySchool);
  const names = new Map(schools.map((s) => [s.id, s]));
  const senders = [...bySchool.keys()].sort(byStudentsThenName(names, bySchool));
  const trend = studentTrend(data, schools, false);

  return (
    <Card>
      <div className="flex items-center gap-3 mb-4">
        <div className="p-2 rounded-lg bg-siue-red/10">
          <GraduationCap size={18} className="text-siue-red" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-neutral-800">SIUE students from {title}</h2>
          <p className="text-xs text-neutral-500">
            Current SIUE students who came from this county’s schools{term ? `, ${term}` : ''}. Schools on our list only. Editors and admins only.
          </p>
        </div>
      </div>
      {error ? (
        <StudentsLoadError />
      ) : !term ? (
        <p className="text-sm text-neutral-500">No SIUE student counts uploaded yet (Import → SIUE students).</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          <div>
            <p className="text-3xl font-bold text-neutral-800">{n ? studentCountText(n) : 'None'}</p>
            <p className="text-sm text-neutral-500">from {formatCount(bySchool.size)} of {formatCount(schools.length)} school{schools.length === 1 ? '' : 's'}</p>
            {trend.length > 1 && (
              <ul className="mt-3 space-y-0.5 text-sm text-neutral-600">
                {trend.slice().reverse().map((t) => (
                  <li key={t.term} className="flex justify-between gap-4 max-w-[14rem]">
                    <span>{t.term}</span>
                    <span className="tabular-nums">{t.total ? studentCountText(t.total) : 'none'}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="md:col-span-2 min-w-0">
            {senders.length === 0 ? (
              <p className="text-sm text-neutral-500">None of this county’s schools is in {term}’s upload.</p>
            ) : (
              <ul className="divide-y divide-neutral-100 text-sm">
                {senders.slice(0, 10).map((id) => (
                  <li key={id} className="flex items-center justify-between gap-3 py-1.5">
                    <Link to={`/schools/${encodeURIComponent(id)}`} className="truncate text-neutral-800 hover:text-siue-red" title={names.get(id)?.name}>
                      {names.get(id)?.name}
                    </Link>
                    <span className="tabular-nums whitespace-nowrap text-neutral-700">{studentCountText(bySchool.get(id)!.total)}</span>
                  </li>
                ))}
                {senders.length > 10 && <li className="py-1.5 text-xs text-neutral-500">and {senders.length - 10} more (Schools page, SIUE students column)</li>}
              </ul>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
