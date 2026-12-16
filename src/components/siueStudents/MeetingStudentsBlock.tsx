import { useMemo } from 'react';
import { StudentsLoadError } from './StudentsLoadError';
import { useSiueStudents } from '../../context/useSiueStudents';
import { useUrlState } from '../../hooks/useUrlState';
import type { ActivityRecord, School } from '../../types';
import { IN_APP_LOGGING_START } from '../../constants/reportSettings';
import { formatDay, type Day } from '../../utils/reports';
import { formatCount } from '../../utils/numbers';
import {
  byStudentsThenName, otherInstitutions, outreachGroups, studentCountText, studentTerms, studentsBySchool, studentsText,
} from '../../utils/siueStudents';

const TOP = 5;

/**
 * Meeting summary: SIUE students by high school (db/033), for editors and admins only.
 * The same term and Freshmen-only choice as the Reports page (the same address settings)
 * and the same figures. Counts under 5 read "fewer than 5". Overlap only, never cause.
 */
export function MeetingStudentsBlock({ schools, activities, region, today }: {
  schools: School[]; activities: ActivityRecord[]; region: string; today: Day;
}) {
  const { visible, data, error } = useSiueStudents();
  const [termParam] = useUrlState('siueTerm');
  const [freshParam] = useUrlState('siueType');
  const fresh = freshParam === 'freshmen';
  const terms = studentTerms(data);
  const term = terms.includes(termParam) ? termParam : terms[0] ?? null;

  const f = useMemo(() => {
    const bySchool = studentsBySchool(data, term, schools, fresh);
    const inList = [...bySchool.values()].reduce((n, s) => n + s.total, 0);
    const other = otherInstitutions(data, term, !region, fresh).reduce((n, o) => n + o.studentCount, 0);
    const names = new Map(schools.map((s) => [s.id, s]));
    return {
      bySchool, inList, other, names,
      top: [...bySchool.keys()].sort(byStudentsThenName(names, bySchool)).slice(0, TOP),
      groups: outreachGroups(schools, activities, bySchool, today),
    };
  }, [data, term, schools, activities, fresh, region, today]);

  if (visible && error) return <div className="md:col-span-2 print:col-span-2"><StudentsLoadError /></div>;
  if (!visible || !term) return null;
  const who = fresh ? 'freshmen' : 'students';
  const g = f.groups;

  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4 break-inside-avoid md:col-span-2 print:col-span-2">
      <h2 className="text-sm font-semibold text-neutral-800 mb-2">SIUE students by high school ({term}{fresh ? ', freshmen only' : ''})</h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 print:grid-cols-2">
        <div>
          <ul className="text-sm text-neutral-700 space-y-1 mb-2">
            <li><b>{studentsText(f.inList + f.other).replace('students', who)}</b>{region ? ' from schools on our list' : ' in all'}{!region && f.other > 0 && <>, {studentCountText(f.other)} of them from colleges or schools not on our list</>}</li>
            <li><b>{formatCount(f.bySchool.size)}</b> schools on our list have current SIUE {who}</li>
            <li><b>{formatCount(g.visitedSends.length)}</b> of the {formatCount(g.visitedSends.length + g.visitedNone.length)} schools we’ve had outreach with have SIUE {who}</li>
            <li><b>{formatCount(g.neverSends.length)}</b> have SIUE {who} but no outreach logged or imported</li>
          </ul>
          <p className="text-xs text-neutral-500">
            Current students mostly left high school 1–4 years ago, so this compares them with outreach over the whole history, not just this year. In-app logging started {formatDay(IN_APP_LOGGING_START)}; earlier outreach shows only where it was imported. It shows overlap, not cause.
          </p>
        </div>
        <table className="w-full table-fixed text-sm self-start">
          <thead><tr className="text-xs text-neutral-500 border-b border-neutral-200">
            <th className="text-left font-medium py-1 pr-2">Top schools</th>
            <th className="text-left font-medium py-1 w-28">SIUE {who}</th>
          </tr></thead>
          <tbody>
            {f.top.map((id) => (
              <tr key={id} className="border-b border-neutral-100 last:border-0">
                <td className="py-1 pr-2 break-words">{f.names.get(id)?.name ?? id}</td>
                <td className="py-1 tabular-nums">{studentCountText(f.bySchool.get(id)!.total)}</td>
              </tr>
            ))}
            {f.top.length === 0 && <tr><td colSpan={2} className="py-1 text-neutral-500">None on our list.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
  );
}
