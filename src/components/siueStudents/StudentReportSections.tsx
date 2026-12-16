import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSiueStudents } from '../../context/useSiueStudents';
import { StudentsLoadError } from './StudentsLoadError';
import { useUrlState } from '../../hooks/useUrlState';
import { IN_APP_LOGGING_START } from '../../constants/reportSettings';
import { formatDay } from '../../utils/reports';
import { type ListSpec } from '../../utils/reportLists';
import { countyLabel } from '../../utils/counties';
import { classNames } from '../../utils/helpers';
import type { School } from '../../types';
import type { SiueStudentOther } from '../../types/siueStudents';
import {
  byStudentsThenName, otherInstitutions, sortableCount, outreachGroups, studentCountText, studentTerms, studentTrend,
  studentsBySchool, studentsText, typeSplitText, type SchoolStudents,
} from '../../utils/siueStudents';
import { Figure, ListModal, Note, ReportSection, Tile, Tiles } from '../reports/ReportParts';
import type { ReportModel } from '../reports/ReportSections';
import { formatCount } from '../../utils/numbers';

// Reports: SIUE students by high school (db/033). Editors and admins only. Every count
// on screen and in every CSV goes through studentCountText ("fewer than 5" under 5).
// The wording describes overlap only: schools we visited, never students we recruited.

const TOP = 10;
const KIND_LABELS: Record<SiueStudentOther['kind'], string> = {
  college: 'College or not K-12',
  not_in_list: 'Not on our list',
  placeholder: 'Placeholder (for example Homeschool)',
};
const schoolLink = (id: string) => `/schools/${encodeURIComponent(id)}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function schoolList(ids: string[], schools: Map<string, School>, students: Map<string, SchoolStudents>, title: string, subtitle: string, filename: string): ListSpec {
  return {
    title, subtitle, filename,
    columns: [
      { key: 'school', label: 'School' },
      { key: 'county', label: 'County' },
      { key: 'state', label: 'State' },
      { key: 'students', label: 'SIUE students', numeric: true },
    ],
    rows: [...ids].sort(byStudentsThenName(schools, students)).map((id) => {
      const s = schools.get(id);
      const n = students.get(id)?.total ?? 0;
      return {
        link: schoolLink(id),
        cells: { school: s?.name ?? id, county: s ? countyLabel(s.county, undefined) : '', state: s?.state ?? '', students: n ? studentCountText(n) : 'none' },
      };
    }),
  };
}

function otherList(rows: SiueStudentOther[], term: string, filename: string): ListSpec {
  // One row per name, city and state, the types added together.
  const byName = new Map<string, { o: SiueStudentOther; n: number }>();
  for (const o of rows) {
    const key = [o.nameAsTyped, o.cityAsTyped, o.stateAsTyped, o.kind].join('|');
    const e = byName.get(key) ?? { o, n: 0 };
    e.n += o.studentCount;
    byName.set(key, e);
  }
  return {
    title: 'Students from colleges and schools not on our list', subtitle: `${term}, names as the file gave them`, filename,
    columns: [
      { key: 'name', label: 'Name in the file' },
      { key: 'place', label: 'City and state' },
      { key: 'kind', label: 'Kind' },
      { key: 'students', label: 'SIUE students', numeric: true },
    ],
    rows: [...byName.values()]
      .sort((a, b) => sortableCount(b.n) - sortableCount(a.n) || a.o.nameAsTyped.localeCompare(b.o.nameAsTyped))
      .map(({ o, n }) => ({
        cells: { name: o.nameAsTyped, place: [o.cityAsTyped, o.stateAsTyped].filter(Boolean).join(', '), kind: KIND_LABELS[o.kind], students: studentCountText(n) },
      })),
  };
}

/** Term choice and the Freshmen-only toggle, kept in the address. */
function Controls({ terms, term, setTerm, fresh, setFresh }: {
  terms: string[]; term: string; setTerm: (t: string) => void; fresh: boolean; setFresh: (v: string) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm print:hidden">
      {terms.length > 1 && (
        <label className="flex items-center gap-2 text-neutral-600">
          Term
          <select value={term} onChange={(e) => setTerm(e.target.value)} className="rounded-lg border border-neutral-200 px-2 py-1 pointer-coarse:min-h-10">
            {terms.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
      )}
      <div className="inline-flex rounded-lg border border-neutral-200 bg-white overflow-hidden" role="group" aria-label="Student type">
        {[['', 'All students'], ['freshmen', 'Freshmen only']].map(([value, label], i) => (
          <button key={value} type="button" aria-pressed={fresh === (value === 'freshmen')} onClick={() => setFresh(value)}
            className={classNames('px-3 py-1.5 pointer-coarse:min-h-10', i > 0 && 'border-l border-neutral-200',
              fresh === (value === 'freshmen') ? 'bg-siue-red/10 text-siue-maroon font-semibold' : 'text-neutral-600 hover:bg-neutral-50')}>
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Editors and admins only. */
export function StudentReportSections({ m }: { m: ReportModel }) {
  const { visible } = useSiueStudents();
  return visible ? <VisibleSections m={m} /> : null;
}

/** Its own component, so an open list of schools goes with the role that may see it (audit C05). */
function VisibleSections({ m }: { m: ReportModel }) {
  const { data, error } = useSiueStudents();
  const [openedList, open] = useState<ListSpec | null>(null);
  const [termParam, setTerm] = useUrlState('siueTerm');
  const [freshParam, setFresh] = useUrlState('siueType');
  const fresh = freshParam === 'freshmen';
  const terms = useMemo(() => studentTerms(data), [data]);
  const term = terms.includes(termParam) ? termParam : terms[0] ?? null;
  const includeOther = !m.region;
  const { schools, activities } = m.data;

  const figures = useMemo(() => {
    const bySchool = studentsBySchool(data, term, schools, fresh);
    const other = otherInstitutions(data, term, includeOther, fresh);
    const inList = [...bySchool.values()].reduce((n, s) => n + s.total, 0);
    const otherTotal = other.reduce((n, o) => n + o.studentCount, 0);
    const byType: SchoolStudents = { total: inList + otherTotal, byType: {} };
    for (const s of bySchool.values()) for (const [t, n] of Object.entries(s.byType)) byType.byType[t as keyof SchoolStudents['byType']] = (byType.byType[t as keyof SchoolStudents['byType']] ?? 0) + n;
    for (const o of other) byType.byType[o.studentType] = (byType.byType[o.studentType] ?? 0) + o.studentCount;
    const counties = new Map<string, { name: string; ids: string[]; n: number }>();
    for (const s of schools) {
      const n = bySchool.get(s.id)?.total ?? 0;
      if (!n) continue;
      const key = `${s.state}|${s.county.trim()}`;
      const e = counties.get(key) ?? { name: countyLabel(s.county, s.state), ids: [], n: 0 };
      e.ids.push(s.id);
      e.n += n;
      counties.set(key, e);
    }
    return {
      bySchool, other, inList, otherTotal, total: inList + otherTotal, byType,
      counties: [...counties.values()].sort((a, b) => sortableCount(b.n) - sortableCount(a.n) || a.name.localeCompare(b.name)),
      trend: studentTrend(data, schools, includeOther, fresh),
      groups: outreachGroups(schools, activities, bySchool, m.today),
      names: new Map(schools.map((s) => [s.id, s])),
    };
  }, [data, term, schools, activities, fresh, includeOther, m.today]);

  const who = fresh ? 'freshmen' : 'students';
  const place = m.region === 'IL' ? 'Illinois' : m.region === 'MO' ? 'Missouri' : 'Illinois and Missouri';
  const source = 'each term’s current SIUE students upload (Import → SIUE students), matched to schools on our list; counts under 5 read “fewer than 5”. Editors and admins only.';

  if (error || !term) {
    return (
      <ReportSection label="SIUE students" question="Where do our students come from?" source={source}>
        {error ? <StudentsLoadError /> : (
          <Note title="No SIUE student counts uploaded yet.">
            Upload a term’s counts under Import → SIUE students to see which high schools current SIUE students came from.
          </Note>
        )}
      </ReportSection>
    );
  }

  const f = figures;
  const senders = [...f.bySchool.keys()].sort(byStudentsThenName(f.names, f.bySchool));
  const list = (ids: string[], title: string, name: string) => () =>
    schoolList(ids, f.names, f.bySchool, title, `${term}, ${fresh ? 'freshmen only, ' : ''}${place}`, `${name}-${slug(term)}${fresh ? '-freshmen' : ''}`);
  const split = typeSplitText(f.byType);
  const g = f.groups;
  const visited = g.visitedSends.length + g.visitedNone.length;
  const controls = <Controls terms={terms} term={term} setTerm={setTerm} fresh={fresh} setFresh={setFresh} />;

  return (
    <>
      <ReportSection
        label="SIUE students"
        question="Which high schools do current SIUE students come from?"
        takeaway={<>{term}: <b>{studentsText(f.total).replace('students', who)}</b>
          {includeOther
            ? <> in all{f.bySchool.size > 0 && <>, from <b>{formatCount(f.bySchool.size)} {f.bySchool.size === 1 ? 'school' : 'schools'}</b> on our list</>}</>
            : <> from {f.bySchool.size > 0 && <b>{formatCount(f.bySchool.size)}</b>} {place} {f.bySchool.size === 1 ? 'school' : 'schools'} on our list</>}.</>}
        source={`${source}${includeOther ? '' : ' Under Illinois or Missouri, colleges and schools not on our list are left out: they belong to no state’s list.'}`}
      >
        {controls}
        <Tiles>
          <Tile hero label={fresh ? 'Freshmen' : 'SIUE students'} value={studentCountText(f.total)} note={split ?? undefined} />
          <Tile label="From schools on our list" note={`${formatCount(f.bySchool.size)} schools`}
            value={<Figure value={studentCountText(f.inList)} onOpen={open} list={list(senders, 'Schools current SIUE students came from', 'siue-students-by-school')} />} />
          {includeOther && (
            <Tile label="From colleges and schools not on our list"
              value={f.other.length ? <Figure value={studentCountText(f.otherTotal)} onOpen={open} list={() => otherList(f.other, term, `siue-students-elsewhere-${slug(term)}${fresh ? '-freshmen' : ''}`)} /> : 'none'} />
          )}
        </Tiles>

        <div className="grid gap-6 lg:grid-cols-2">
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-neutral-500">Top schools</p>
            {senders.length === 0 ? <p className="text-sm text-neutral-500">None on our list.</p> : (
              <ol className="divide-y divide-neutral-100 text-sm">
                {senders.slice(0, TOP).map((id) => (
                  <li key={id} className="flex items-center justify-between gap-3 py-1.5">
                    <Link to={schoolLink(id)} className="truncate text-neutral-800 hover:text-siue-red" title={f.names.get(id)?.name}>{f.names.get(id)?.name}</Link>
                    <span className="tabular-nums whitespace-nowrap text-neutral-700">{studentCountText(f.bySchool.get(id)!.total)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="min-w-0 space-y-2">
            <p className="text-xs text-neutral-500">Top counties</p>
            {f.counties.length === 0 ? <p className="text-sm text-neutral-500">None.</p> : (
              <ol className="divide-y divide-neutral-100 text-sm">
                {f.counties.slice(0, TOP).map((c) => (
                  <li key={c.name} className="flex items-center justify-between gap-3 py-1.5">
                    <Figure value={c.name} onOpen={open} list={list(c.ids, `SIUE students from ${c.name}`, `siue-students-${slug(c.name)}`)} />
                    <span className="tabular-nums whitespace-nowrap text-neutral-700">{studentCountText(c.n)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>

        {f.trend.length > 1 && (
          <div className="space-y-2">
            <p className="text-xs text-neutral-500">By term (each term’s current upload)</p>
            <ul className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
              {f.trend.map((t) => (
                <li key={t.term} className={classNames('tabular-nums', t.term === term ? 'font-semibold text-neutral-800' : 'text-neutral-600')}>
                  {t.term}: {t.total ? studentCountText(t.total) : 'none'}
                </li>
              ))}
            </ul>
          </div>
        )}
      </ReportSection>

      <ReportSection
        label="Outreach vs enrollment"
        question="Do the schools we’ve visited have students at SIUE?"
        takeaway={<>Of the <b>{formatCount(visited)}</b> {place} schools we’ve had any outreach with, <b>{formatCount(g.visitedSends.length)}</b> have current SIUE {who} in {term}.
          {g.neverSends.length > 0 && <> <b>{formatCount(g.neverSends.length)}</b> {g.neverSends.length === 1 ? 'school has' : 'schools have'} SIUE {who} but no outreach logged or imported.</>}</>}
        source="activities ever logged or imported for each school, up to today (2020–2026 history included), and the term’s current SIUE students upload. Visited = any activity of any type. This shows where the two overlap; it doesn’t show that outreach caused anyone to enroll."
      >
        {controls}
        <Note title="Read this with care">
          Current students mostly left high school 1–4 years ago, so this compares them with outreach over the whole history, not just this year.
          {' '}In-app logging started {formatDay(IN_APP_LOGGING_START)}; earlier outreach shows only where it was imported.
        </Note>
        <Tiles>
          <Tile label={`Visited, with SIUE ${who}`}
            value={<Figure value={g.visitedSends.length} onOpen={open} list={list(g.visitedSends, `Visited, with SIUE ${who}`, 'visited-with-students')} />} />
          <Tile label={`Visited, no SIUE ${who}`}
            value={<Figure value={g.visitedNone.length} onOpen={open} list={list(g.visitedNone, `Visited, no SIUE ${who}`, 'visited-no-students')} />} />
          <Tile label={`Not visited, with SIUE ${who}`} note="See Priorities"
            value={<Figure value={g.neverSends.length} onOpen={open} list={list(g.neverSends, `Not visited, with SIUE ${who}`, 'not-visited-with-students')} />} />
          <Tile label="Neither"
            value={<Figure value={g.neither.length} onOpen={open} list={list(g.neither, `Not visited, no SIUE ${who}`, 'not-visited-no-students')} />} />
        </Tiles>
      </ReportSection>
      <ListModal list={openedList} onClose={() => open(null)} />
    </>
  );
}
