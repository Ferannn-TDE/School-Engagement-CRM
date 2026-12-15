// Invented data for the browser checks. No real school, person, email or student count:
// every school name below is made up, every person is "Test Person N" at example.test,
// and every count is a small round number chosen by hand. Counties are real county
// names (they are places, not people) so the county pages have something to group.

const today = new Date();
const day = (offset) => {
  const d = new Date(today);
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};
const stamp = (offset) => `${day(offset)}T15:00:00+00:00`;

const SCHOOL_NAMES = [
  'Maple Ridge High School', 'Cedar Hollow Middle School', 'Riverbend Academy', 'Prairie View High School',
  'Oak Valley Elementary', 'Lakeshore STEM Academy', 'Northfield High School', 'Willow Creek Middle School',
  'Granite Point High School', 'Sunset Hills Elementary', 'Harbor Light Academy', 'Bluebird Lane Middle School',
  'Copperfield High School', 'Elm Street Elementary', 'Pinecrest Charter School', 'Meadowbrook High School',
  'Stonegate Middle School', 'Fox Run Elementary', 'Silver Lake High School', 'Brookside Technical Academy',
  'Ironwood High School', 'Clearwater Middle School', 'Highland Park Elementary', 'Westwood Preparatory School',
];
const COUNTIES = [
  ['Madison', 'IL'], ['St. Clair', 'IL'], ['Macoupin', 'IL'], ['Jersey', 'IL'], ['Clinton', 'IL'], ['Monroe', 'IL'],
  ['St. Louis', 'MO'], ['St. Charles', 'MO'], ['Jefferson', 'MO'], ['Franklin', 'MO'],
];
const CITIES = ['Springfield', 'Riverton', 'Fairview', 'Lakeside', 'Hillcrest', 'Brookfield'];

export const district = [
  { district_id: 1, district_name: 'Riverbend Unit District 1', state_code: 'IL' },
  { district_id: 2, district_name: 'Prairie Community Unit 2', state_code: 'IL' },
  { district_id: 3, district_name: 'Gateway School District 3', state_code: 'MO' },
];

export const schools = SCHOOL_NAMES.map((name, i) => {
  const [county, state] = COUNTIES[i % COUNTIES.length];
  return {
    facility_key: `FAKE-${String(i + 1).padStart(3, '0')}`,
    name,
    district_id: (i % 3) + 1,
    phone: `555-010-${String(1000 + i).slice(-4)}`,
    address: `${100 + i} Example Road`,
    class_size: 100 + i * 10,
    rating: null,
    type_of_school: i % 4 === 0 ? 'Middle' : 'High',
    admin: null,
    city: CITIES[i % CITIES.length],
    zipcode: state === 'IL' ? '62000' : '63000',
    grades_served: '9-12',
    website: `https://school${i + 1}.example.test`,
    county_name: county,
    is_active: i % 7 !== 0,
    notes: null,
    created_at: stamp(-400),
    updated_at: stamp(-30 - i),
    enrollment: 400 + i * 25,
    grade_range: '9-12',
    data_source: 'Fake fixture',
    is_verified: i % 3 !== 0,
    last_verified_at: i % 3 !== 0 ? stamp(-60) : null,
    verified_by: null,
    updated_by: null,
    last_scraped_at: null,
    source_status: null,
    source_checked_at: null,
    missed_runs: 0,
    missing_since: null,
    manual_fields: [],
    pending_scraped: null,
    website_override: null,
    staff_page_override: null,
    priority_tier: ['high', 'medium', 'low'][i % 3],
    state_code: state,
    archived: false,
  };
});

const JOBS = ['Principal', 'STEM Teacher', 'School Counselor', 'Science Department Chair', 'Assistant Principal'];
export const staff = Array.from({ length: 48 }, (_, i) => ({
  staff_id: i + 1,
  name: `Test Person ${i + 1}`,
  phone: `555-020-${String(1000 + i).slice(-4)}`,
  email: `person${i + 1}@example.test`,
  job_name: JOBS[i % JOBS.length],
  school_worked_at: schools[i % schools.length].facility_key,
  is_active: i % 9 !== 0,
  notes: null,
  created_at: stamp(-300),
  updated_at: stamp(-20 - (i % 15)),
  data_source: 'Fake fixture',
  is_verified: i % 4 !== 0,
  last_verified_at: i % 4 !== 0 ? stamp(-45) : null,
  verified_by: null,
  updated_by: null,
  last_scraped_at: null,
  missed_runs: 0,
  missing_since: null,
  manual_fields: [],
  pending_scraped: null,
  archived: false,
}));

export const contacts = staff.map((p) => ({ school_id: p.school_worked_at, staff_id: p.staff_id, archived: false }));

const ACTIVITY_TYPES = ['email', 'call', 'visit', 'event_participation', 'other'];
export const activities = Array.from({ length: 60 }, (_, i) => ({
  activity_id: `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  school_id: schools[i % 18].facility_key,
  contact_id: i % 2 === 0 ? String(staff[i % staff.length].staff_id) : null,
  event_id: null,
  activity_type: ACTIVITY_TYPES[i % ACTIVITY_TYPES.length],
  date: day(-(i * 9) + (i < 2 ? 20 : 0)),
  description: `Fake outreach note ${i + 1}`,
  outcome: i % 3 === 0 ? 'Follow up next month' : null,
  import_batch_id: null,
  attendee_count: i % 5 === 3 ? 20 + i : null,
  activity_type_other: i % 5 === 4 ? 'Mentoring session' : null,
  created_by: 'admin@example.test',
  updated_at: stamp(-i),
  updated_by: null,
  archived: false,
}));

const EVENT_NAMES = ['Summer program visit', 'Engineering open house', 'Robotics showcase', 'STEM career fair',
  'Bridge building day', 'Family science night', 'Coding club kickoff', 'Teacher workshop'];
export const events = EVENT_NAMES.map((name, i) => ({
  event_id: i + 1,
  schools_involved: schools[i].facility_key,
  location: `${CITIES[i % CITIES.length]}, ${i % 3 === 2 ? 'MO' : 'IL'}`,
  time: '09:00',
  date: day(i < 4 ? 7 + i * 6 : -10 - i * 20),
  attendance: i % 3 === 1 ? null : 40 + i * 5,
  is_scraped: false,
  external_id: null,
  fair_name: name,
  category: null,
  event_type: ['outreach_fair', 'campus_visit', 'workshop', 'summer_camp'][i % 4],
  event_type_other: null,
  end_time: '11:00',
  notes: null,
  created_at: stamp(-100),
  updated_at: stamp(-10),
  archived: false,
}));

export const event_schools = events.slice(0, 4).map((e, i) => ({
  event_id: e.event_id, school_id: schools[i + 5].facility_key, archived: false,
}));

export const programs = schools.slice(0, 6).map((s, i) => ({
  program_id: `10000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
  school_id: s.facility_key,
  name: ['Robotics club', 'Science Olympiad', 'Project Lead The Way', 'Math league', 'Coding club', 'Engineering elective'][i],
  category: 'club',
  category_other: null,
  description: null,
  is_active: true,
  created_at: stamp(-200),
  updated_at: stamp(-50),
  archived: false,
}));

export const import_batches = [
  {
    batch_id: '20000000-0000-4000-8000-000000000001',
    file_name: 'fake-sign-in-sheet.xlsx',
    file_hash: 'fakehash0001',
    activity_type: 'event_participation',
    activity_type_other: null,
    activity_date: day(-12),
    event_id: null,
    row_count: 3,
    description: 'Fake sign-in sheet',
    created_at: stamp(-12),
    created_by: 'admin@example.test',
    archived: false,
    archived_at: null,
    archived_by: null,
  },
];

export const all_imports = import_batches.map((b) => ({
  import_id: b.batch_id, kind: 'activities', file_name: b.file_name, row_count: b.row_count, created_at: b.created_at,
  created_by: b.created_by, archived: false, archived_at: null, archived_by: null, activity_type: b.activity_type,
  activity_type_other: null, activity_date: b.activity_date, event_id: null, live_activities: 3,
  schools_created: null, contacts_created: null, contacts_updated: null,
}));

export const user_roles = [
  { user_id: 'fake-admin', email: 'admin@example.test', role: 'admin', created_at: stamp(-300), updated_at: stamp(-300) },
  { user_id: 'fake-editor', email: 'editor@example.test', role: 'editor', created_at: stamp(-200), updated_at: stamp(-200) },
  { user_id: 'fake-viewer', email: 'viewer@example.test', role: 'viewer', created_at: stamp(-100), updated_at: stamp(-100) },
];

export const siue_student_current_batches = [
  { term: 'Fall 2026', batch_id: '30000000-0000-4000-8000-000000000001', file_name: 'fake-counts.xlsx', created_at: stamp(-40), created_by: 'admin@example.test' },
];
export const siue_student_current = schools.slice(0, 10).map((s, i) => ({
  term: 'Fall 2026', batch_id: siue_student_current_batches[0].batch_id, school_id: s.facility_key,
  student_type: i % 2 ? 'continuing' : 'new', student_count: 10 + i * 5,
}));
export const siue_student_batches = siue_student_current_batches.map((b) => ({
  ...b, file_hash: 'fakehash0002', row_count: 10, archived: false, archived_at: null, archived_by: null,
}));

/**
 * Every table and view the fake knows. A request for any other name is an error that
 * names it, never an empty success. A table listed here with no rows is a known table
 * that is genuinely empty in this fixture.
 */
export const TABLES = {
  schools, staff, contacts, activities, events, event_schools, programs, district,
  import_batches, all_imports, import_rows: [], import_changes: [],
  directory_imports: [], directory_import_items: [],
  user_roles, role_changes: [], bug_reports: [],
  siue_student_current, siue_student_current_other: [], siue_student_current_batches, siue_student_batches,
};
