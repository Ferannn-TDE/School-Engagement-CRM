# Database notes for maintainers

The live database is Supabase (PostgreSQL). Every change to it is a numbered file in
this folder, applied in order through the Supabase SQL Editor and committed only after
it has been applied and checked. Nothing is changed by hand in the dashboard: that is
how 001 and 002 went missing once (found and re-applied on 2026-09-26/28).

| File | What it does |
|---|---|
| `001_restrict_reference_table_deletes.sql` | Signed-in users cannot delete from `district`, `county`, `state`. Applied (re-applied 2026-09-26/28 after going missing). |
| `002_guard_bulk_deletes.sql` | A single delete of more than 100 rows from the app is refused. Applied (re-applied 2026-09-26/28 after going missing). |
| `003_require_mfa_aal2.sql` | The six data tables require a completed two-factor sign-in (aal2). Records rules first added in the dashboard. Applied; date not recorded. |
| `004_restrict_signup_to_siue.sql` | Only `@siue.edu` addresses can create an account (auth hook, enabled in Authentication → Hooks). Applied; switched off by 025 on 2026-11-09, so sign-up is now open to any email. |
| `005_county_views_by_state.sql` | County views group by county **and** state (40 names exist in both IL and MO). Applied; date not recorded. |
| `006_protect_manual_edits.sql` | A client's edit is never overwritten by the scraper (below). Applied; date not recorded. |
| `007_event_category_testing_dates.sql` | `events.category`; the 15 existing SAT/ACT/PSAT events are marked `school_testing_date` (busy dates, not outreach). Same rules as the scraper's testing-dates list, which also covers AP exams. Applied; date not recorded. |
| `008_county_views_skip_testing_dates.sql` | The county views ignore testing dates, so they don't count as events or make a school "engaged". Applied; date not recorded. |
| `009_archive_instead_of_delete.sql` | `archived`, `archived_at`, `archived_by` on schools, staff, contacts, events, programs and activities; `archive_school` / `restore_school` and `archive_contact` / `restore_contact`; the county views skip archived rows. The app never deletes; Settings → Archived restores. Applied; date not recorded. |
| `010_deny_deletes_from_signed_in_users.sql` | Signed-in users cannot delete from any table (001 covered the three reference tables; this covers the six data tables). The owner (scraper, SQL Editor) is unaffected. Applied; date not recorded. |
| `011_freshness_tracking.sql` | Freshness columns: `last_scraped_at`, `source_status` (working / broken / not_found), `source_checked_at`, `missed_runs` and `missing_since` on schools (staff: `last_scraped_at`, `missed_runs`, `missing_since`). `missing_since` can only be set once `missed_runs` reaches 3. The scraper fills them (not yet); the app shows plain-language labels. Applied; date not recorded. |
| `012_resolve_locked_fields.sql` | Revises the 006 trigger function so the client can answer "The website now says X — keep yours or use this?": accepting the website's value unlocks the field; "keep yours" is remembered until the website shows a different value. Applied; date not recorded. |
| `013_link_overrides.sql` | `website_override` and `staff_page_override` on schools: the client's own links, stored apart from the scraped `website` and never written by the scraper. Only http(s) links are accepted. The school page shows which link is in use. Applied; date not recorded. |
| `014_staff_scraper_score.sql` | `scraper_score` and `scraper_score_at` on staff, so the scraper's confidence score stops going into `notes`. The scores already in notes stay there; copying them over is a separate, approved step. Applied; date not recorded. |
| `015_restore_scraper_run_2026-09-30.sql` | Applied 2026-10-01: undid what the old scraper (from main) overwrote in its runs of 2026-09-30 19:48 UTC and 2026-10-01 03:13 UTC: 117 staff values and 22 event locations back to the 2026-09-29 snapshot. The values it replaced are in `backup.scraper_runs_20260930_20261001`. New rows were kept. |
| `016_reset_bulk_verified_flag.sql` | Applied 2026-10-01 with the scraper-fixes merge: cleared `is_verified` / `last_verified_at` on the 1,683 schools bulk-flagged on 2026-09-02 (saved in `backup.bulk_verified_20260902`). |
| `017_school_calendar_times_to_central.sql` | Applied 2026-10-01 with the scraper-fixes merge: the 121 school-calendar event times stored in UTC are now Central (old values in `backup.school_calendar_times_utc`). The app no longer converts them or locks their time. |
| `018_copy_scores_from_notes.sql` | Applied 2026-10-01: copied each staff score from `notes` into `scraper_score` (4,352). `notes` unchanged. |
| `019_merge_duplicate_staff.sql` | Applied 2026-10-01: merged 6 duplicate staff added by the old scraper's run #5 into the existing records (blanks filled with no lock; 4 conflicting values waiting in `pending_scraped` with that field locked, so the school page asks "keep yours or use this?") and archived the duplicates with a note. Rows saved in `backup.duplicate_merge_20261001`. |
| `020_clear_scores_from_notes.sql` | Applied 2026-10-01: cleared the 4,343 staff notes that were only the scraper's score (now in `scraper_score`); saved in `backup.notes_scores_20261001`. Notes with any other text were left (9). No lock added. |
| `021_tighten_grants_and_search_path.sql` | Applied 2026-10-23: signed-in users keep SELECT, INSERT and UPDATE on tables and SELECT on the two county views; TRUNCATE, TRIGGER, REFERENCES and DELETE are revoked, so a delete now fails with a permission error instead of silently removing 0 rows. Fixes `search_path` on four functions and removes the unused `restrict_signup_domain`. `anon` has no grants (checked 2026-10-20), so it isn't covered. |
| `022_activity_import_batches.sql` | Applied 2026-10-23: `import_batches` (one row per saved activity upload: file name and SHA-256, row count, the details applied, who and when; RLS, aal2, deny delete, bulk-delete guard, archive stamps, SELECT/INSERT/UPDATE only) and `activities.import_batch_id` / `attendee_count`. `create_import_batch` saves a batch and its activities in one transaction; `archive_import_batch` / `restore_import_batch` archive or restore a batch and exactly the activities archived with it. Activities saved before it in `backup.activities_before_022` (2 rows). |
| `023_user_roles.sql` | Applied 2026-10-27: roles admin / editor / viewer. `user_roles` (one row per account, keyed by account id; new accounts start as viewer via a trigger on `auth.users`) and the append-only `role_changes` log. `app_role()`, `is_admin()`, `can_edit()`; every data table gets restrictive "Editors add" / "Editors change" policies, so only editors and admins write. `guard_role_change`: only admins change roles, nobody raises their own, and the last active admin can't be demoted. Policies before it saved in `backup.policies_before_023`. TEST 5: 21 checks PASS. |
| `024_bug_reports.sql` | Applied 2026-10-27, after 023: `bug_reports` for the "Report a problem" button (page, description, browser, screen size, app version, who, when, open / resolved). Everyone files reports and reads their own; admins read and manage all. The reporter and status are stamped by a trigger. RLS, aal2, deny delete, bulk-delete guard, archive stamps. TEST 5: 11 checks PASS. |
| `025_mfa_for_editors_and_admins_only.sql` | Applied 2026-11-09 by sophie, no test results recorded. Sign-up opened to any email (the 004 hook switched off). The authenticator step (aal2) is now needed only by editors and admins: `app_role()` returns the assigned role only at aal2, else viewer; new `assigned_role()` gives the assigned role at any level. The restrictive "Require MFA (aal2)" policy dropped from schools, staff, contacts, events, programs, activities, import_batches and bug_reports (kept on user_roles and role_changes), so viewers read with a password session. Policies before it saved in `backup.policies_before_025`. |
| `026_activity_audit.sql` | `created_by`, `updated_at`, `updated_by` on `activities`, stamped by triggers from the signed-in email ('database' for the owner): who logged an activity, and who last edited its content and when. Archiving is not an edit. Existing rows not backfilled. Shown in the visit details panel on a school's Activity History. Applied 2026-11-11. |
| `027_last_updated_and_verified_stamps.sql` | Applied 2026-11-12: `updated_by` and `verified_by` on `schools` and `staff`. A trigger (`stamp_record_changes`) moves `updated_at` / `updated_by` only when the content really changes (the scraper's bookkeeping, edit locks, archiving and verification don't count), and stamps `last_verified_at` / `verified_by` only when Verified is switched on or off. The app shows "Last updated <date> by <who>" and flags records not updated in over 12 months. No backfill. |
| `028_other_details_and_event_type.sql` | Applied 2026-11-12: `programs.category_other`, `activities.activity_type_other`, `events.event_type` (six types, NULL = "Not set") and `events.event_type_other`. A trigger (`require_other_text`) requires the "Please specify" text when Other is being set, and lets every other update of an existing row through (archive, restore). |
| `029_import_rows.sql` | Applied 2026-11-12: `import_rows`, each saved row of an activity import (school as typed, matched school, activity, visitors, optional `visitor_name`). Editors and admins only, for reading too (RLS on `can_edit()`); viewers and anon get no rows. `create_import_batch` (9 arguments) saves rows with the batch; `attach_import_rows` adds an older batch's rows from its original file (same SHA-256, once); archiving a batch archives its rows. |
| `030_import_other_text.sql` | Applied 2026-11-13: `import_batches.activity_type_other` (with `require_other_text`), and one `create_import_batch` in place of the 022 and 029 forms: the same arguments plus optional `p_rows` and `p_activity_type_other`, the same checks and messages, the Other text saved on the batch and its activities. TEST A showed old and new give identical results. The next migration is 031. |
| `031_event_schools.sql` | Applied 2026-11-19: `event_schools`, an event's participating schools (one row per event and school, archived rather than removed), and `set_event_schools(event, schools)`, which adds, restores and archives them in one transaction. `events.schools_involved` stays the host school from the scraper (one school, its foreign key), and the app never writes it. Protections as on every data table. The next migration is 032. |
| `032_drop_legacy_all_policies.sql` | Applied 2026-12-02 (and `event_schools` tidied 2026-12-08): dropped leftover permissive `FOR ALL` policies across the 11 core/reference tables (`state`, `county`, `district`, `schools`, `staff`, `events`, `contacts`, `event_schools`, `programs`, `activities`, `import_batches`) and replaced them with explicit permissive `SELECT`, `INSERT`, and `UPDATE` policies paired with the restrictive `can_edit()` policies, keeping `editor`/`admin` writes working while enforcing read-only access for `viewer` accounts. The next migration is 033. |
| `033_siue_student_counts.sql` | Applied 2026-12-08 under its draft name `032_siue_student_counts.sql`, renamed to 033 the same day because `032_drop_legacy_all_policies.sql` had taken 032 (only the file name changed). SIUE student counts by high school, editors and admins only for reading too (RLS on `can_edit()`; viewers get no rows). `siue_student_batches` (one row per upload: term, file name and SHA-256, row count, who, when), `siue_student_counts` (per upload, school and student type: a count of at least 1, CEEB as typed) and `siue_student_other_sources` (colleges and schools not in our list, by name as typed). Counts only: no column can hold a student's name, ID, birth date or email. Saved uploads can't be edited. An upload is the term's complete snapshot: the views `siue_student_current_batches`, `siue_student_current` and `siue_student_current_other` give each term's newest non-archived upload, so a new upload replaces the old one (kept as history, never added in) and archiving it brings the old one back. `save_siue_student_batch` saves an upload in one transaction; `archive_siue_student_batch` / `restore_siue_student_batch`. TEST 3: 24 checks PASS. The next migration is 034. |
| `037_remove_mfa_requirement.sql` | Applied 2026-12-13. Removes the two-factor requirement (client decision: access is by role only). `app_role()` returns the assigned role at any sign-in level (its 023 body; security definer, `search_path = ''` and grants kept), and the restrictive "Require MFA (aal2)" policies on `user_roles` and `role_changes` are dropped. Nothing else checked aal. Problem reports already match the client's rule (viewers submit, only as themselves; only admins read other people's) and are unchanged. `auth.mfa_factors` and `assigned_role()` are left in place. Apply before deploying the app without the authenticator screens. Checks before applying, a rolled-back TEST and REVERSE are in the file. On production the first TEST run gave 129 PASS, 6 FAIL, 3 SKIP; every FAIL came from the TEST's school insert missing `state_code` (open item 11). With that fixed, the re-run gave 135 PASS, 0 FAIL, 3 SKIP (the SIUE current views, empty because the only upload is archived). Numbered 037 by the owner; 034 to 036 are not in the repo. |
| `038_import_audit_and_log.sql` | Applied 2026-12-14. One trigger, `stamp_import_record`, on `activities`, `import_batches` and `import_rows`, in place of `stamp_activity_insert`, `stamp_activity_update` and (there) `stamp_archive`: who and when for created, edited and archived always come from the sign-in, every content column counts as an edit (a changed "Please specify" text wasn't stamped, audit C04), and archiving alone doesn't. Adds `import_changes`, the log of every change to an import: everyone signed in reads it, only the database's functions write it, nobody edits it, and it never holds a visitor's name. Also `updated_at`/`updated_by` on imports and rows, and `created_event_id`, `replaces`, `link_skipped_at`/`_by` and a foreign key on `event_id` for imports. TEST: expect 25 PASS, 0 FAIL. |
| `039_year_2022_and_date_checks.sql` | Applied 2026-12-14. Needs 038. Corrects import `8a2048d3-…` and all its activities from 0022-08-15 to 2022-08-15 (client decision, Dec 14), logged as `corrected`, which the app can't undo. Put your CRM email in the marked place first. Then refuses dates before 2000-01-01: a check on `activities` and `import_batches`, a trigger on `events`. The trigger lets the scraper's run go on: a scraped event is saved without the bad date, which is listed in `scraper_skipped_dates` (editors read it). A check would have undone the whole run. TEST: expect 18 PASS, 0 FAIL. |
| `040_editable_imports.sql` | Applied 2026-12-14. Needs 038. Every change to an import goes through a function that checks the role, does it in one transaction and logs it: `create_import_batch` (now also makes the event, or replaces an import with a corrected file), `change_import_batch`, `undo_import_change`, `change_import_row`, `set_import_row_removed`, `change_import_activity`, `remove_visitor_name`, `attach_import_rows`, `skip_import_link`, `archive_import_batch` and `restore_import_batch` (both take the event the import created along). Editors lose direct INSERT and UPDATE on `import_batches` and `import_rows` (audit C06), except blanking a name until 045. A rule on `activities` and `import_batches` allows only the five activity types the app offers (`event_participation`, `visit`, `call`, `email`, `other`); production uses only these (Dec 14), so no row changes. The app on main keeps working. TEST: expect 67 PASS, 0 FAIL. |
| `041_one_live_import_per_file.sql` | Applied 2026-12-14. Needs 040. A partial unique index: one live import per file (SHA-256), so two people importing the same file at the same moment can't both save it (audit A13). Archived imports don't count. TEST: expect 5 PASS, 0 FAIL. |
| `042_school_and_contact_uploads.sql` | Applied 2026-12-14. `import_directory` saves a whole school or contact upload and records exactly what it created, updated (old and new values) and restored in `directory_imports` and `directory_import_items`. Schools match by name, city and state; contacts by email, or by name plus school when the file gives no email. `roll_back_directory_import` archives what the upload created and puts back the old values and school link of the contacts it updated, skipping and listing any edited since; `restore_directory_import` does the reverse; `directory_import_blockers` says what stands in the way. `all_imports` is the one list of activity lists and uploads. TEST: expect 40 PASS, 0 FAIL. |
| `043_resolve_website_update.sql` | Applied 2026-12-14. `resolve_website_update(table, id, column, choice, value seen)`: answers one "The website now says X" question by changing only that field's lock and pending entry, on a locked row. The fields are the ones the table's own lock trigger protects. The browser used to write the whole lock list and pending map back, so a colleague's lock or answer saved at the same moment was lost (audit C03). Refuses viewers, a question already answered, a value that has changed since it was shown, and archived records. Changes no existing row. Apply before deploying the app that calls it. TEST: expect 25 PASS, 0 FAIL. |
| `044_event_end_time_and_notes.sql` | Applied 2026-12-14. Adds two optional columns to `events`: `end_time` (the same day as the start, America/Chicago wall time like `time`, and after it; none on an all-day event) and `notes` (plain text, up to 2,000 characters). Existing rows keep NULL in both. Everyone signed in reads them; the existing editor policies cover who writes them. The scraper never writes either; if it moves a start past the end, the end time goes and its save doesn't fail. Apply before deploying the app that shows them. TEST: expect 22 PASS, 0 FAIL. REVERSE lifts the two rules and keeps the columns and what was typed. |
| `045_import_writes_only_through_functions.sql` | Applied 2026-12-14, after the Phase 4 app went live. Takes away the last direct write to `import_rows`, blanking a visitor's name, which the app then does through `remove_visitor_name`. TEST: expect 7 PASS, 0 FAIL. |
| `046_directory_fingerprint_content_only.sql` | Applied 2026-12-14. Needs 042. `directory_fingerprint` compares content only: it now also leaves out `updated_at`, `updated_by` and `created_at`, besides the archive stamps and scraper bookkeeping 042 left out. Fixes a rolled-back upload blocking the rollback of the upload before it (found on production Dec 14). Recomputes the stored fingerprints of the three TEST uploads and stops if any other upload exists. TEST: expect 16 PASS, 0 FAIL. |

How 038 to 044 go onto production, with every check's expected result and when to stop: `APPLY-phase4.md`.

## Open items (handoff, 2026-11-13)

Known, decided not to build yet. Each needs an owner or a client decision.

1. **Scraper: stop writing verification on existing schools.** `SCHOOL_SQL` in
   `Scraper/helpers.py` (the `ON CONFLICT … DO UPDATE` list) still sets `is_verified` and
   `last_verified_at`. Harmless since 027 (the trigger keeps both unless Verified is
   switched), but it should go: delete those two assignments, keep them in the INSERT, and
   add a check to `Scraper/tests/test_verified_rows_refresh.py` that a run leaves both
   unchanged. Owner: Sean. No PR yet.
2. **Closed 2026-12-13: what a viewer may read (open sign-up, 025).** Dr. Gordon decided
   that viewers may read everything that isn't restricted: school and contact names,
   titles, emails and phones. Visitor names, SIUE student counts, other people's problem
   reports and the role tables stay editor or admin only. A viewer reading contacts row
   by row is intended, not a leak. See "Client decisions" below.
3. **Closed 2026-12-13: `verify:reports-sql` runs in CI**, on a throwaway Postgres service
   in `.github/workflows/ci.yml`. CI still only runs on PRs into `main`.
4. **Event Type "Not set" on existing events.** Event Type is saved since 028; every earlier
   event (254 on 2026-11-12) shows "Not set" until edited. The client could set the IACAC
   college fairs to "Outreach Fair" in one update, if they want.
5. **PSAT events not marked as testing dates.** Two PSAT events ("PSAT NMSQT", "PSAT
   Testing", Oct 28, 2026) have no `category = 'school_testing_date'`, so they count as
   outreach and show in the event picker. Mark them (and teach the scraper's testing-dates
   list their names) if they're testing days.
6. **Priority tiers.** Every school is "standard", so tier orders nothing in Priorities
   yet. The client sets High or Low on the school form when they want it to.
7. **Large-chunk build warning.** `npm run build` warns that the main JavaScript chunk is
   over 500 kB. Loading the larger pages on demand (route-level `lazy()`) would speed up
   the first load. If that's done, add a "new version available, reload" notice for stale
   chunks after a deploy (item 1 of the Nov 12 round explains why there's none today).
8. **Old branches on GitHub.** Merged and safe to delete when convenient:
   `bulk-activity-import`, `ci-and-hardening`, `client-requests-nov`,
   `database-protections`, `demo-polish`, `reports-calculations`, `roles-and-bug-reports`,
   `round-nov-12`, `scraper-fixes`, `scraper-part3`, `verified-and-last-updated`, and
   `priorities-and-tables` (its work is in `main` through PR #11; only a later merge
   commit makes it look unmerged). **Not merged:** `50-states` (Sean, 2026-10-21: "Added
   50 states resolver and data integrity", "Stabilize scraper writes and event
   handling"); ask Sean before touching it.
9. **Closed 2026-12-14: Mar 22 and Oct 4, 2025 imported twice.** Client decision (Dec 14):
   kept as imported.
11. **Schema drift: production has rules no migration file makes (audit D02).** Found
   2026-12-13, when 037's TEST failed on production: `schools.state_code` is NOT NULL there
   (with a foreign key to `state`), but no file in `db/` says so. The core tables (`schools`,
   `staff`, `events`, `contacts`, `programs`, `activities` and the lookup tables) were made
   before 001, so their columns, NOT NULLs, keys and checks exist only on production and in
   section 2 of `Senior Project Architecture and Schema Doc 12.3.2026update.md`. A database
   built from the numbered files alone doesn't match production, and tests written against
   one can pass locally and fail there. Fix: take a reviewed schema-only baseline from
   production as the first file, and check it against the schema doc.
   Found again 2026-12-14, when 046's TEST stopped on production: the local test database
   lacked `schools_missing_after_three_runs` and `staff_missing_after_three_runs`
   (`missing_since` only once `missed_runs` reaches 3). Both come from 011, so here the gap was
   in the hand-built local base, not on production. The same base had seven more of
   production's CHECK rules under Postgres's default names instead of the names 011, 013, 014
   and 028 give them (`events_event_type_known`, `schools_missed_runs_not_negative`,
   `schools_source_status_values`, `schools_staff_page_override_is_a_link`,
   `schools_website_override_is_a_link`, `staff_missed_runs_not_negative`,
   `staff_scraper_score_not_negative`). The local base now matches production's list of 49
   CHECK rules exactly. The baseline above would catch this kind of gap too.
12. **Closed 2026-12-14: an import batch dated year 0022.** Client decision (Dec 14): the
   date is 2022-08-15. 039 corrects it, logs it, and makes the database refuse dates before
   2000-01-01. Not corrected on production until 039 is applied.
13. **Contact emails with typos a format check can't catch.** Generate Lists leaves out
   addresses that fail a basic format check (audit B11), but some typos look valid and
   have to be fixed by hand on the contact. Known: a `.ord` domain (for `.org`),
   `l12.mo.us` (for `k12.mo.us`), `coleriindian.org`, and `kennett@k12.mo.us` (no
   district in the domain). Search Contacts for each and correct it.
14. **Closed 2026-12-14: link attendance to its event.** The import screen asks for the event,
   and Imports → Lists not linked to an event goes through the old ones (040 and the Phase 4
   app). Each list is still linked by a person.
15. **Scraped event dates skipped by 039 are seen only in SQL.** Once 039 is applied, a
   scraped event with a date before 2000-01-01 is saved without it (a new event has no
   date; an existing one keeps the date it had), and the skipped date goes to
   `scraper_skipped_dates` (editors and admins can read it). No app screen lists that
   table, and the scraper never updates an event it already has, so a new event stays
   without a date until someone fills it in. Until there's a screen, check after each
   scraper run: `select * from public.scraper_skipped_dates order by skipped_at desc;`,
   then fix the date on the event (or on its source) by hand. Owner: not assigned.

## Client decisions (Dr. Gordon, 2026-12-13)

- **Attendance** means imported lists plus manually logged attendance: both are counted.
- **Follow-ups (confirmed by Dr. Gordon, Dec 14):** a follow-up after an event is a call,
  email, visit *or other* activity within 60 days (docs/numbers.md, decision 4).
- **Small counts:** a count of zero is shown as "fewer than 5", like every other count
  under 5.
- **Problem reports:** viewers may submit them, only as themselves, and can't read other
  people's (024, unchanged by 037).
- **What viewers read:** everything that isn't restricted: names, titles, emails and
  phones. Visitor names, SIUE student counts, other people's problem reports and the role
  tables stay editor or admin only. A viewer reading contacts row by row is intended.
  This closes open item 2.
- **Backups:** no paid backups. A manual backup procedure comes in Phase 6.

Dec 14, 2026 (Phase 4, migrations 038 to 045):

- **D1. The year-0022 import** is 2022-08-15. 039 corrects the batch and all its activities.
- **D2. The two dates imported twice** (2025-03-22, 2025-10-04) stay as imported. Nothing is
  archived.
- **E1. Imports are editable.** Editors fix the whole import, one row or one activity, undo an
  edit, replace the file, and roll back or restore. Editing the whole import overwrites
  activities that were edited one by one; the screen says how many, and Undo puts each back.
- **E2. School and contact uploads roll back too.** Contacts they updated get their old values
  and school back, unless someone edited the contact since; those are listed with the reason.
- **L1. The import screen asks which event an attendance list is from.** "No event" is an answer.
- **L2. Lists with no event are listed** with the events on their day, then within 3 days.
  Nothing is linked automatically. Skip is remembered, with who and when.
- **EV1. Events have an optional end time and notes.** An end time is the same day as the start.
- **One live import per file.** The same file can't be saved for two dates.

## Proposals (2026-11-19)

Written up for a decision. A isn't built; B was built in Phase 4.

**A. Show matched visitors and total attendees separately.** Today an event's "visitors"
is the sum of its activities' visitor counts, built from the rows (blank = 1) matched to a listed
school. Rows that matched no school, or were left out on the Import screen, are not saved:
the batch keeps only `import_batches.row_count`, so their visitor counts are lost. The
database already accepts them: `insert_import_rows` (029, unchanged by 030) saves a row
with `school_id` null and leaves its `activity_id` null (029 TEST 4, row 5). The Import
screen just doesn't send them: `ActivityImport.tsx` sends only the rows it turns into
activities (`isUsed`). Proposed:

- The Import screen sends every data row (not headers or blanks), the unmatched and
  left-out ones with `school_id` null. No new column, and no activity is created for
  them, so Reports, Priorities and the scores stay the same. Their Visitors value is
  sent only when it's valid (a bad value sends null rather than blocking the save, since
  the row isn't counted as a visit).
- Matched visitors = the sum over rows with an `activity_id`, as today. Total attendees =
  the sum over every row in the batch. Reports → Event impact and the event's details show
  both, e.g. "38 visitors from listed schools · 52 attendees in total".
- Batches saved before this have no unmatched rows, so they show "total not recorded"
  rather than a false equal number. `attach_import_rows` (029) can't fill them in, because
  the batch already has rows; a second, file-hash-checked form that adds only the
  missing row numbers would.
- Needs: no migration for new imports, only the app change on Import and the two
  display changes, plus a `verify:reports` check that matched ≤ total and that matched
  equals today's figure. A migration is needed only if old batches are to be filled in
  (the second `attach_import_rows` form above), and that part is optional.

**B. Built (Phase 4, 038 and 040): change an import after it's saved.** It went further than
the proposal: the date can change too, rows can be changed, removed and restored, and an edit
to the whole import can be undone. The log is `import_changes`. No reason is asked for.

## Removing a visitor's name (029)

Visitors' names in `import_rows.visitor_name` are student data. Nothing is ever deleted,
so a name is removed by blanking it on its row:

1. An editor or admin opens **Imports** and then the import.
2. On the row, **Remove name**, and confirm. The name is blanked (`visitor_name = null`);
   the row, its school and its visitor count stay, so the activity and Reports are
   unchanged. Without the app, the same from the SQL Editor:
   `update public.import_rows set visitor_name = null where row_id = <row id>;`
   (check it changed exactly one row).
3. If the name is also in the original spreadsheet, delete it there too: the app never
   kept the file.

Names never appear in Generate Lists, CSV or Excel exports, or Reports;
`npm run verify:no-names` fails the build if code would put them there.

## County views: not for counts

`county_school_summary` and `county_engagement_rate` (005, revised in 008 and 009;
SELECT granted in 021; mentioned in 001 and 003) give **different numbers from the
app** and shouldn't be used for counts:

- `total_contacts` counts staff only through the `contacts` link table, active or not.
  The app places a person by that link row, or by `staff.school_worked_at` when there
  is none, and counts active people. On 2026-11-12 the view counted 3,217 people and the
  app 4,625; 138 of 219 counties differed (Adair, MO: 2 against 5).
- `total_events` and `county_engagement_rate` count a school only when an event's
  school list names it. The app also counts imported attendance (activities of type
  `event_participation`), linked to an event or not.
- `county_engagement_rate` took 3–7 s per request (it matches keys with LIKE).

Since 2026-11-12 nothing reads them: the app works the same figures out from the data
it loads (`countySummaryFromData` and `engagementRateFromData` in
`src/services/analyticsService.ts`). Before that, the Counties page and county pages
read `county_school_summary` (prefetched in `AppLayout`), and `fetchCountyEngagementRate`
existed but was unused. The scraper and the SQL checks (`db/checks/`) never read either
view. The views are left in place, unchanged.

## Archive, never delete (009)

The app has no delete. Archiving sets `archived = true`; the row stays and is left out
of every list, count and county view. `archived_at` and `archived_by` (the signed-in
user's email, or `database` without sign-in claims) are stamped by a trigger and
cleared on restore.

- A school is archived with its staff and their school links in one call
  (`archive_school`), all with the same `archived_at`. `restore_school` brings back
  exactly the rows with that timestamp, so a contact archived separately earlier stays
  archived. `archive_contact` / `restore_contact` do the same for a person and their
  links.
- Moving a contact to another school archives the old link and adds (or reactivates)
  the new one, so the history of which schools they were at is kept.
- Archiving an event keeps its `event_schools` links (031) as they are; they're hidden
  because the event is, and restoring the event brings its schools back with it.
- To find archived rows by hand: `select * from schools where archived;` (same for the
  other five tables). To restore by hand, use the app, or
  `select restore_school('<facility_key>');` with claims set as in the unlock command
  below.
- Deletes are refused at the database. Since 021, signed-in users have no DELETE (or
  TRUNCATE) privilege on any table, so a delete sent with their token fails with
  `permission denied for table ...` (code 42501). Before 021 it was refused by the
  deny-delete policies (010) instead, which removed 0 rows silently (no error); those
  policies stay as a second layer. Only the owner connection (the scraper, the SQL
  Editor) can delete, and nothing in this project should. Archive and restore are
  updates, so they don't need DELETE.
- **`npm run verify:no-deletes`** fails if any code under `src/` calls a delete on the
  database (`.delete()` or `.delete({ ... })`), and says to archive instead. Run it with
  `verify:import` before merging; it is listed for CI under Epic 4 on the plan page.
- The app hides every contact whose school is archived, including staff the scraper
  adds to that school later (they aren't archived themselves). They come back when the
  school is restored.
- Imports never touch an archived record silently: the preview lists rows that match
  one, and the person restores the record or skips those rows (the default).
- The scraper doesn't know about archiving yet: it still updates archived rows (they
  stay archived, and hidden) and can add staff to an archived school (hidden, as
  above). Making it skip archived schools is on seandsw's list.

## Roles: admin, editor, viewer (023)

- **admin**: everything, including Settings → Team (changing roles) and reading every
  problem report (024). **editor**: read and change data. **viewer**: read only.
- New accounts start as **viewer** (a trigger on `auth.users` adds the row). An admin
  grants edit access in Settings → Team.
- Sign-in is email and password for every role (037). No authenticator is needed at any
  level; factors enrolled before 037 stay on the account but are never asked for.
- The database enforces it: every data table has restrictive "Editors add" and
  "Editors change" policies. A viewer's write fails with
  `new row violates row-level security policy` (42501). The app hiding buttons is only
  a convenience.
- An open tab follows a role change by itself: the app reads the role every 15 seconds
  and when the tab regains focus. On a demotion, visitors' names, SIUE counts, the role
  tables and other people's problem reports go from the screen without a reload; a failed
  check (no connection) changes nothing (audit C05).
- Roles are keyed by account id (`user_roles.user_id`); the email column is only for
  showing who it is.
- Rules (`guard_role_change`): only admins change roles; nobody raises their own role;
  the last active admin can't be demoted or archived, from the app or the SQL Editor.
  Only admins whose account still exists and isn't banned count, so a deleted admin's
  leftover row never lets the last real admin step down.
  Archived = taken off the team: the account counts as a viewer. To stop an account
  signing in at all, delete or ban it in Supabase → Authentication.
- Every change is in `role_changes` (who, whom, old and new role, when). It is
  append-only: updates, deletes and TRUNCATE are refused, even for the owner.
- The scraper and the SQL Editor connect as the owner, which RLS doesn't apply to, so
  roles never stop them.

**Handing over admin (e.g. to a new SIUE maintainer):**

1. The new person signs up with their email address. They start as a viewer.
2. An existing admin opens Settings → Team and makes them **admin**.
3. The new admin signs in, opens Settings → Team, and confirms they can see every
   account and change a role (try a viewer → editor → viewer and check the log).
4. Only then does the old admin step down: they set their own role to editor or
   viewer, or the new admin archives them. The database refuses this while they're the
   last admin, so the order can't go wrong.
5. Check the log on Settings → Team shows each step.

If every admin is ever locked out, the owner can set a role in the SQL Editor (no
claims needed):
`update public.user_roles set role = 'admin' where email = '...';`

## How the app and the scraper are told apart

Requests from the app carry sign-in claims (`request.jwt.claims`). The scraper connects
straight to the database with `DATABASE_URL` and carries none. 002 and 006 both use this
difference.

**Anything else without claims is treated like the scraper.** That includes queries you
type into the Supabase SQL Editor.

## Edit locks (006)

`schools` and `staff` each have two extra columns:

- `manual_fields`: the columns a person has changed on that row, e.g. `{phone,city}`.
- `pending_scraped`: what the scraper tried to write over a locked column, and when,
  e.g. `{"phone": {"value": "618-555-0199", "seen_at": "2026-09-29T04:09:53Z"}}`.

What happens on every update:

- **From the app:** each protected column the update changes is added to
  `manual_fields`. Setting a value back to what it was is still a change, so the column
  stays locked.
- **From the scraper (or anything without claims):** every column in `manual_fields`
  keeps the client's value. The update still succeeds; the scraper's value for that
  column is saved in `pending_scraped` instead. Columns that are not locked update as
  usual.

Protected columns:

- `schools`: name, phone, address, type_of_school, admin, city, zipcode, grades_served,
  website, county_name, is_active, notes, enrollment, grade_range, priority_tier,
  state_code
- `staff`: name, phone, email, job_name, school_worked_at, is_active, notes

### Things to know

- **Unlocking, for the client: in the app.** Where a field is locked and
  `pending_scraped` holds a newer value from the scraper, the app asks: "The website
  now says X — keep yours or use this?" (school page, "Updates from the website").
  *Use this* applies the scraper's value and removes the lock; *keep yours* keeps the
  value and the lock and marks the entry `dismissed` (with `dismissed_at` and
  `dismissed_by`), so it isn't asked again unless the website shows a different value.
  This is the client's way to unlock after handoff (012).
- How 012 tells them apart: an app update that sets a column to exactly the value in
  `pending_scraped` **and** removes that entry in the same update is accepting it, so
  the column is unlocked. Any other app edit locks the column, as in 006.
  Since 043 the app sends each answer through `resolve_website_update`, which makes that
  update itself, so one answer never touches another field's lock or pending entry.
- **SQL Editor edits cannot change a locked column.** They are treated like the
  scraper, so the change is kept aside in `pending_scraped` and the old value stays.
  **Maintainer fallback:** to change a locked column, use the app, or first remove
  the column from `manual_fields`. **The unlock itself must carry claims:** without them the trigger
  puts `manual_fields` back as it was, so a plain `update ... set manual_fields = ...`
  silently does nothing. In the SQL Editor, set claims for that one transaction:

  ```sql
  begin;
  select set_config('request.jwt.claims', '{"role":"maintainer"}', true);
  update schools set manual_fields = array_remove(manual_fields, 'phone')
  where facility_key = '...';
  commit;
  ```

  The `true` limits the setting to this transaction. Only `manual_fields` changes, so
  nothing new is locked. (Checked against the 006 trigger on 2026-09-29: the plain
  update left the lock in place; this one removed it.)
- **Imports run through the app**, so the columns an import fills in are locked too.
- **Bookkeeping columns are not protected:** `updated_at`, `is_verified`,
  `last_verified_at`, `data_source` and so on.
- **The scraper still matches people by job title when they have no email or phone**
  (until the scraper-fixes branch is merged). If a client corrects such a title, the
  next scraper run can insert a duplicate. Don't run the scraper until that fix is in.

### Undo

Drop the two triggers and the function (`protect_manual_edits`). The two columns can
stay, since they hold history, or be dropped after their contents are exported.
