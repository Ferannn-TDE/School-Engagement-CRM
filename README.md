# SIUE Engineering Outreach CRM

A web app for the **SIUE School of Engineering** outreach team. It keeps track of
the high schools in Illinois and Missouri, the people who work there, the college fairs
and school events SIUE takes part in, and every visit, call, email or event a school has
had with SIUE. Reports show which schools and counties are being reached and which are
not.

**Who uses it:** the outreach staff in the School of Engineering (they log activities,
import attendance lists, keep contacts up to date and read the reports), and the
student developers and maintainers who look after the code, the database and the
monthly scraper.

- Live site: built by Vercel from `main`.
- Database and sign-in: Supabase (PostgreSQL).
- Database change log, open items and proposals: [`db/README.md`](db/README.md).
- Database Architecture: [db/Senior Project Architecture and Schema Doc 12.3.2026update.md](https://github.com/Ferannn-TDE/School-Engagement-CRM/blob/main/db/Senior%20Project%20Architecture%20and%20Schema%20Doc%2012.3.2026update.md).
- Database Developer notes and jumpstart: [db\Senior project Dev SQL jumpstart document updated 12.3.2026.md](https://github.com/Ferannn-TDE/School-Engagement-CRM/blob/main/db/Senior%20project%20Dev%20SQL%20jumpstart%20document%20updated%2012.3.2026.md).
- Database AI jumpstart Document : [db\Senior AI jumpstart SQL Database updated 12.3.2026.md](https://github.com/Ferannn-TDE/School-Engagement-CRM/blob/main/db/Senior%20AI%20jumpstart%20SQL%20Database%20updated%2012.3.2026.md).

---

## Stack

| Part | What we use |
|---|---|
| App | React 19, TypeScript, Vite 7 |
| Styling | Tailwind CSS v4 |
| Routing, state | React Router v7; React Context with `useReducer` (`src/context/AppContext.tsx`) |
| Tables, charts, forms | TanStack Table v8, Recharts v3, React Hook Form with Zod v4 |
| Spreadsheets | SheetJS (`xlsx`) and PapaParse for imports and exports |
| Backend | Supabase: PostgreSQL with row-level security, Auth (email and password) |
| Hosting | Vercel (`vercel.json` sends every path to `index.html`) |
| Scraper | Python 3.11 in `Scraper/`, run monthly by GitHub Actions |

## Folder layout

```
src/
  pages/        one file per screen (Dashboard, Schools, Contacts, Events, Import,
                Reports, Priorities, Counties, Generate Lists, Settings, Team, Archived …)
  components/   screen parts, grouped by area (schools, contacts, events, imports,
                reports, layout, common …)
  services/     every Supabase read and write; database column names are turned into
                app field names here and nowhere else
  context/      signed-in user, role, and the loaded data (AppContext)
  utils/        rules shared by screens and tests: reports, priorities, form rules,
                import matching, plain-English save errors
  hooks/, constants/, types/
db/             numbered SQL migrations (001–033), db/README.md, db/checks/
scripts/        the verify scripts and their fixtures
Scraper/        the Python scraper and its tests
.github/workflows/
  ci.yml                App CI: lint, typecheck, build and every verify script
  monthly-scraper.yml   the monthly scraper run
  scraper-tests.yml     the scraper's unit tests
```

## Run it locally

You need Node 24 (CI uses 24) and npm.

```bash
npm install
npm run dev        # http://localhost:5173, or the next free port if it's taken
```

Create a `.env` file in the project root with these two variables. Ask a current
maintainer for the values, or copy them from Supabase → Project Settings → API. Never
commit `.env`.

| Variable | What it is |
|---|---|
| `VITE_SUPABASE_URL` | The Supabase project address |
| `VITE_SUPABASE_ANON_KEY` | The Supabase public (anon) key. It ships to every browser; it is safe only because every table has row-level security |

Local development uses the **live** database. Anything you save locally is saved for
real, so use a name like `TEST - delete me` for trial records and archive them after.

Other commands:

```bash
npm run build      # typecheck and production build into dist/
npm run preview    # serve the built dist/ locally
npm run lint       # ESLint
```

## Deploys

- **Live site:** Vercel builds and deploys `main` on every merge.
- **Previews:** Vercel builds a preview for every pull request (and every pushed
  branch) and posts its link on the PR.
- **Branch protection:** `main` takes changes only through a pull request with **App
  CI** passing. Open a branch, open a PR into `main`, wait for App CI and the Vercel
  preview, check the preview, then merge.
- The build needs no secrets: the two `VITE_` variables are set in the Vercel project
  settings.

## Roles and sign-in

| Role | Can do |
|---|---|
| **viewer** | Read everything. Cannot change anything. |
| **editor** | Read and change data: schools, contacts, events, activities, imports. |
| **admin** | Everything an editor can, plus Settings → Team (change roles) and every problem report. |

- **New sign-ups start as viewers.** An admin raises them in Settings → Team. Every role
  change is logged there.
- **Everyone signs in with email and password.** There is no authenticator step for any
  role (db/037): what someone can do comes from their role alone.
- The database enforces roles, not just the screens: a viewer's save is refused by
  row-level security, and the app explains why.
- Handing over admin to a new maintainer, step by step: `db/README.md` → "Roles".

## How the data is protected

- **Archive instead of delete.** Nothing in the app deletes. Archiving hides a record
  from every list, count and report and keeps it in the database; Settings → Archived
  brings it back. Signed-in users have no delete permission at all, and
  `npm run verify:no-deletes` fails CI if code tries one.
- **Row-level security** on every table: signed-in users only, editors and admins for
  changes.
- **Bulk-delete guard.** A single delete of more than 100 rows is refused at the
  database (002), as a second layer.
- **Edit locks on scraped fields.** When a person edits a school or contact field the
  scraper also fills (phone, address, title …), that field is locked: the scraper never
  overwrites it. If the website later shows a different value, the school page asks
  "keep yours or use this?" (006, 012).
- **Who and when stamps.** Records show who last changed them and when, who verified
  them, who logged each activity, who imported each batch, and who archived what
  (009, 026, 027).
- Visitors' names from attendance lists are student data: editors and admins only, never
  in lists, exports or Reports (`npm run verify:no-names`). How to remove one:
  `db/README.md` → "Removing a visitor's name".

## Applying a database migration

Every database change is a numbered file in `db/` (`001_…sql` to `033_…sql`; the next
is **034**). Nothing is changed by hand in the Supabase dashboard. Changes are
expand/contract: stop using a column in one release, drop it in a later migration.

1. Write the migration as the next number. Each file has a **BEFORE APPLYING** section
   (read-only checks), the migration itself, **TEST** blocks, and a **REVERSE** section.
2. Open Supabase → SQL Editor. Run each BEFORE APPLYING query **one at a time** and
   check the result matches what the file expects. Stop if it doesn't.
3. Run the migration.
4. Run each TEST block one at a time and check every result.
5. Record the results in the file (the date, and what each check returned), and add or
   update its row in the table in `db/README.md` with its status. Commit both through a
   pull request.

Queries in the SQL Editor run as the database owner, which row-level security and the
edit locks treat like the scraper. `db/README.md` → "Edit locks" explains how to change
a locked field from there.

## The monthly scraper

The scraper keeps the school and staff lists current. Each run:

- downloads the official school directories (Illinois State Board of Education,
  Missouri DESE) and adds or updates schools;
- reads school websites for staff and school-calendar events, and the IACAC college
  fair list;
- snapshots the tables into the database's `backup` schema first, and saves a list of
  every value it changed as a downloadable file on the run;
- never overwrites a field a person has edited (the edit locks above).

It runs on the 1st of each month at 2:00 AM Central (`.github/workflows/monthly-scraper.yml`)
and can be started by hand from GitHub → Actions → Monthly School Scraper. The code is
in `Scraper/`, its tests in `Scraper/tests/` (run by the Scraper Tests workflow). It
connects straight to Postgres with the `DATABASE_URL` repository secret, not through the
app. **Sean owns the scraper**: ask him before changing it or the `50-states` branch.

Scraper environment variable names (values live in GitHub secrets or your shell, never
in the repo): `DATABASE_URL`, and for the IACAC events `IACAC_EVENTS_API_URL`,
`IACAC_KNACK_APP_ID`, `IACAC_KNACK_SCENE`, `IACAC_KNACK_VIEW`.

## Verify scripts and CI

App CI (`.github/workflows/ci.yml`) runs on every pull request into `main` and every
push to `main`: install, lint, typecheck, build, then the verify scripts below. None of
them needs a database or any secret.

| Command | What it checks |
|---|---|
| `npm run verify:import` | Reading uploaded spreadsheets: sheet and column detection, empty and wrong files |
| `npm run verify:activity-import` | Matching an attendance list's school names to schools, against a made-up fixture |
| `npm run verify:students` | Reading an SIUE students file: refused student-level headers, counts, types, repeated rows, and totals that equal the file's |
| `npm run verify:reports` | Every Reports figure against values worked out by hand |
| `npm run verify:numbers` | Every rule in `docs/numbers.md`, on made-up rows worked out by hand: one "today" (Chicago), upcoming events, attendance, archived schools, 6 and 12 months, the four Priorities groups, IL + MO = All, and Dashboard = Reports |
| `npm run verify:errors` | Every failed save explains why in plain words |
| `npm run verify:forms` | The shared form rules (required, email, phone, zip, numbers, dates) and table widths |
| `npm run verify:event-schools` | An event's schools are counted one way everywhere (host plus participants, once each) |
| `npm run verify:exports` | Every CSV export, Excel template and copied email list shows text as typed: a cell starting with =, +, -, @, a tab or a carriage return gets a leading ' so it can't run as a formula |
| `npm run verify:admin-export` | Export database (Settings) is shown to admins only, and the export checks the role with the database again |
| `npm run verify:auth-messages` | Sign-in and sign-up never say whether an email has an account: one message for every sign-in failure, and the same "check your email" screen for a new or existing email |
| `npm run verify:headers` | `vercel.json` sends the security headers on every page (no Content-Security-Policy yet), and every link that opens a new tab has `rel="noopener noreferrer"` |
| `npm run verify:workflows` | Every GitHub Action in `.github/workflows` is pinned to a full commit SHA, with its version in a comment |
| `npm run verify:bulk-verify` | Verify all acts on the schools the table shows (search and filters applied, every page), after a confirmation with the exact count |
| `npm run verify:combined-import` | The combined import adds new schools only; a school already stored is not changed, and the preview says so |
| `npm run verify:generate-lists` | Generate Lists blocks Copy and Download when the chosen event can't be found or activities didn't load, and the page needs activities to open |
| `npm run verify:saves` | The school, contact, event and program forms and every archive wait for the database before saying saved; a failed save keeps the form open, and a second click while saving does nothing |
| `npm run verify:event-edit` | The event form keeps times in Chicago time (no shift on a second edit, any browser zone, across daylight saving), has no End Date or Notes fields, and puts an event back if saving its schools fails |
| `npm run verify:clear-fields` | Clearing an optional field on a school, contact or event saves null; fields not changed are left out, and zero is kept as zero |
| `npm run verify:paged-reads` | Every database read that can return many rows is paged (1,000 rows per request), ordered by a unique key; fails on a new unpaged read |
| `npm run verify:dates` | Activity and event dates, in the forms and the importer, must be from 2000-01-01 to 2 years ahead; the message shows the date typed |
| `npm run verify:email-list` | Generate Lists copy and CSV leave out contacts with no email, keep each address once (any case or spacing), and list malformed addresses to fix on the contact |
| `npm run verify:copy` | Action names come from one list (`src/constants/actions.ts`), and dates and counts are formatted only through `src/utils/dates.ts` and `src/utils/numbers.ts` |
| `npm run verify:no-deletes` | No code under `src/` deletes from the database |
| `npm run verify:no-names` | Visitors' names can't reach lists, exports or Reports |
| `npm run verify:no-student-fields` | No student name, ID, birth date or email appears in the SIUE students code or migrations |
| `npm run verify:no-mfa` | No code under `src/` checks the sign-in level (aal) or calls the MFA API: access is by role only (db/037) |
| `npm run verify:reports-sql` | The SQL in `db/checks/reports_checks.sql` gives the same figures as the app, and the checks that must always hold do. CI runs it on a throwaway Postgres; elsewhere it needs one set in `REPORTS_TEST_DATABASE_URL`, and skips without it |

### Browser checks (accessibility and keyboard)

A second CI job, "Accessibility and keyboard", runs `npm run test:a11y` (Playwright). It
starts the app with a fake backend (`e2e/fake-supabase/server.mjs`), so it uses invented
schools and people (`Test Person 1`, `person1@example.test`) and can never reach the real
database: Vite gets the fake's address, and a test fails on any request to supabase.co.
The fake answers reads only; any request it doesn't handle gets an error that names it,
and the test that caused it fails.

- `e2e/a11y.spec.ts` runs axe (WCAG 2.2 A and AA) on every main page at 1440 and 375 px.
  `e2e/a11y-known.json` lists problems not fixed yet, each with the audit finding that
  fixes it; a page fails on a new problem and on a listed one that is gone.
- The other files in `e2e/` test dialogs, tables, buttons, labels, contrast and motion
  from the keyboard.
- `CPU_THROTTLE=4 npm run test:a11y` runs them with the page's CPU four times slower,
  like a slow CI machine.
- The checks open a page and wait for `data-loaded="<path>"` on `#main-content`, which
  the app sets once a page's data is in (`src/hooks/useLoadedMark.ts`; a component that
  loads data when it appears calls `usePendingLoad`). A failed check is retried once; CI
  lists any check that passed only on retry under "Summary of flaky checks".
- `SCREENS_DIR=$PWD/audit/phase5-screens/<name> npm run screens` saves screenshots at
  1440 and 375 px from the fake data.

The fake backend listens on port 54400 (kept clear of 54321–54329, which local
Supabase and Postgres stacks use; set `FAKE_SUPABASE_PORT` to change it). The first
time: `npx playwright install chromium`. Sign in to the fake by hand with
`node e2e/fake-supabase/server.mjs`, then
`VITE_SUPABASE_URL=http://127.0.0.1:54400 VITE_SUPABASE_ANON_KEY=fake npx vite --port 5190`,
as `admin@example.test` (or `editor@`, `viewer@`) with the password `fake-password`.

Run all the CI checks locally before opening a pull request:

```bash
npm run lint && npm run build && npm run verify:import && npm run verify:activity-import \
  && npm run verify:students && npm run verify:reports && npm run verify:numbers && npm run verify:errors && npm run verify:forms \
  && npm run verify:event-schools && npm run verify:no-deletes && npm run verify:no-names \
  && npm run verify:no-student-fields && npm run verify:no-mfa && npm run verify:exports \
  && npm run verify:admin-export && npm run verify:auth-messages \
  && npm run verify:headers && npm run verify:workflows \
  && npm run verify:bulk-verify \
  && npm run verify:combined-import \
  && npm run verify:generate-lists \
  && npm run verify:saves \
  && npm run verify:event-edit \
  && npm run verify:clear-fields \
  && npm run verify:paged-reads \
  && npm run verify:dates \
  && npm run verify:email-list \
  && npm run verify:copy
```

## Open items and proposals

Known issues that need an owner or a decision, and written-up proposals that aren't
built yet, are in [`db/README.md`](db/README.md) under **Open items** and **Proposals**,
next to the migration log.

---

## For staff

This part is for the people who use the app day to day.

**Importing activities (for example an event's attendance list)**

1. Go to **Import data → Activities** and click **Download template** if you need one.
   It has columns for school name, city and state, plus an optional Visitors count.
2. Choose the **activity type** and the **date** first. For event attendance, say which
   event the list is from: events on that date come first. Choose "No event", or "Other:
   type an event name" to add it.
3. Drop in your file (.xlsx, .xls or .csv). The app matches each row to a school.
4. **Review the matches** before saving: check the schools it found; for rows it was
   unsure about or couldn't match, search for the right school or leave them skipped;
   and decide about any archived schools it lists.
5. Save. The upload gets its own page under **Imports**. The same file can't be saved twice.

**Fixing an import:** open it under **Imports**. **Edit** changes the date, type, event or
description of everything it added; each row can be changed, removed or restored; and
**Replace with a corrected file** swaps the whole list in one step. Every change is in the
change log, and an edit to the whole import has an **Undo**.

**Rolling back a bad import:** on the same page, click **Roll back**. Its activities leave the
school pages and Reports at once. Nothing is deleted: **Restore** brings them back. School and
contact uploads work the same way: contacts they updated get their old details back, unless
someone edited them since.

**Linking old attendance lists:** **Imports → Lists not linked to an event** shows each list
with the events near its date. Link it, create its event, or skip it.

**Uploading SIUE student counts (Import data → SIUE students)**

Editors and admins upload, about once a term, how many current SIUE students came from
each high school. Viewers never see these counts anywhere in the app.

- **An upload is a complete term.** This upload should include all students for the term;
  it replaces the term's current upload. The earlier upload is kept as history (Recent
  uploads, "Replaced") and is never added in. Upload as often as you need: the newest one
  counts.
- **The file**: download the template from the tab. Columns: School name, City, State,
  Student count, and optionally Student type (Freshman, Transfer or Other) and CEEB code.
  Choose the term in the app. Counts are whole numbers of at least 1; rows with 0 are
  skipped, and any other bad count stops the upload until the file is fixed.
- **Counts only.** Never add a column for a student's name, ID, birth date or email: the
  app refuses a file with one (for example "Student Name" or "Banner ID") before reading it.
- **Matching** works as in the Activities tab: Matched rows are ticked, Suggested rows are
  never picked for you. Colleges, schools outside our list and entries like "Homeschool"
  are kept by name with their count, so the term's total always equals the file's.
- **Wrong upload?** Archive it under Recent uploads: the term goes back to its previous
  upload. Restore brings it back. Nothing is ever deleted.
- **Small numbers**: anywhere a count is shown or exported, a number under 5 reads
  "fewer than 5".

**Restoring something archived:** Settings → **Archived** lists archived schools,
contacts, events, programs and activities, each with a Restore button. Archived
imports are restored from their page under **Imports**, and SIUE student uploads from
Recent uploads, as above.

**Reporting a problem:** click **Report a problem** at the bottom right of any page,
say what happened, and send. It records the page and your browser for us. Admins
read the reports in Settings → Problem reports.

**Who to contact:**

- **Access and roles** (for example becoming an editor): Dr. Christopher Gordon
  (cgordon@siue.edu), or any admin listed under Settings → Team.
- **Problems:** the **Report a problem** button on any page.
- **Maintainer:** Oluwaferanmi Odedairo (oodedai@siue.edu) until handoff.
- **Maintainer after handoff: _TO FILL IN: name and email of the person SIUE assigns._**
