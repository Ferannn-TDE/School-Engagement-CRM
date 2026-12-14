import { GraduationCap } from 'lucide-react';
import { Card } from '../common/Card';
import { StudentsLoadError } from './StudentsLoadError';
import { useSiueStudents } from '../../context/useSiueStudents';
import { schoolStudentTerms, studentCountText, typeSplitText } from '../../utils/siueStudents';
import { ScrollRegion } from '../common/ScrollRegion';

/**
 * School page: how many current SIUE students came from this school, per term, from
 * each term's current upload (db/033). Editors and admins only: nothing is shown to
 * anyone else. Counts under 5 read "fewer than 5", and the split by type is shown only
 * when no part of it is under 5.
 */
export function SchoolStudentsCard({ schoolId }: { schoolId: string }) {
  const { visible, data, loading, error } = useSiueStudents();
  if (!visible) return null;
  const terms = schoolStudentTerms(data, schoolId);

  return (
    <Card>
      <div className="flex items-center gap-3 mb-3">
        <div className="p-2 rounded-lg bg-siue-red/10">
          <GraduationCap size={20} className="text-siue-red" />
        </div>
        <div>
          <h3 className="text-base font-semibold text-neutral-800">SIUE students from this school</h3>
          <p className="text-xs text-neutral-500">Current SIUE students who came from this school, from each term’s upload. Editors and admins only.</p>
        </div>
      </div>
      {error ? (
        <StudentsLoadError />
      ) : !data && loading ? (
        <p className="text-sm text-neutral-500">Loading…</p>
      ) : terms.length === 0 ? (
        <p className="text-sm text-neutral-500">
          {data?.uploads.length ? 'None in any term’s current upload.' : 'No SIUE student counts uploaded yet (Import → SIUE students).'}
        </p>
      ) : (
        <ScrollRegion label="SIUE students">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-neutral-200 text-left text-xs text-neutral-500">
                <th scope="col" className="py-2 pr-4 font-medium">Term</th>
                <th scope="col" className="py-2 pr-4 font-medium text-right">Students</th>
                <th scope="col" className="py-2 font-medium">By type</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100">
              {terms.map(({ term, students }) => (
                <tr key={term}>
                  <td className="py-2 pr-4 text-neutral-800 whitespace-nowrap">{term}</td>
                  <td className="py-2 pr-4 text-right font-medium text-neutral-800 whitespace-nowrap">{studentCountText(students.total)}</td>
                  <td className="py-2 text-neutral-600">{typeSplitText(students) ?? <span className="text-neutral-400">Not shown</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs text-neutral-500">
            “Not shown”: the file had no student type, all the students were one type, or a type had fewer than 5 students. Counts under 5 read “fewer than 5”.
          </p>
        </ScrollRegion>
      )}
    </Card>
  );
}
