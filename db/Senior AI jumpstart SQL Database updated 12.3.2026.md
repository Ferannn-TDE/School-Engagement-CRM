# AI System Context: Schools & Outreach Database (Supabase / PostgreSQL)

You are working with a **PostgreSQL database hosted on Supabase** managing multi-state school directories and outreach tracking for **Illinois (`IL`)** and **Missouri (`MO`)** across **18 `public` tables**. Follow these rules strictly when generating SQL, migrations, RPC calls, or frontend queries.

---

## 1. Critical Guardrails (DO & DO NOT)

1. **NEVER Trust Raw Supabase UI Schema Dumps:**
   * Supabase's UI export splits composite keys (`county_name, state_code`) on `district` and `schools` into duplicate single-column lines and outputs `ARRAY` instead of `text[]`.
   * **ALWAYS** treat composite keys as a single constraint: `FOREIGN KEY (county_name, state_code) REFERENCES public.county(county_name, state_code)`.
2. **USE Built-In RPCs for Archiving, Restoring & Batch Imports:**
   * **NEVER** write manual multi-table `UPDATE` queries to archive/restore schools, contacts, or batches. Call the database's transactional RPC functions instead:
     * `archive_school(p_facility_key)` / `restore_school(p_facility_key)`
     * `archive_contact(p_staff_id)` / `restore_contact(p_staff_id)`
     * `archive_import_batch(p_batch_id)` / `restore_import_batch(p_batch_id)` *(automatically cascades across `import_batches`, `activities`, and `import_rows`)*
     * `create_import_batch(p_file_name, p_file_hash, p_row_count, p_activity_type, p_activity_date, p_description, p_event_id, p_schools, p_activity_type_other, p_rows)` *(max 2,000 schools; automatically populates `import_rows` via `insert_import_rows` when `p_rows` is provided)*.
     * `set_event_schools(p_event_id, p_school_ids)` *(atomically manages participating schools in `public.event_schools`; never write to `events.schools_involved` from the app)*.
     * `attach_import_rows(p_batch_id, p_file_hash, p_rows)` *(one-time SHA-256-verified backfill of `import_rows` for pre-`029` batches)*.
     * `save_siue_student_batch(p_term, p_file_name, p_file_hash, p_row_count, p_counts, p_other)` *(saves a term snapshot of SIUE student counts; newest non-archived upload supersedes older ones)*.
     * `archive_siue_student_batch(p_batch_id)` / `restore_siue_student_batch(p_batch_id)` *(cascades across `siue_student_batches`, `siue_student_counts`, and `siue_student_other_sources`)*.

   * Setting `archived = true` on single rows automatically triggers `stamp_archive()`, which populates `archived_at` and `archived_by`.
   * **ALWAYS** filter standard base-table queries with `WHERE archived = false` *(exception: pre-filtered views `siue_student_current_batches`, `siue_student_current`, and `siue_student_current_other` already exclude archived rows and have no `archived` column)*.
3. **DO NOT Manually Manage Scraper Locks or Audit Stamps:**
   * `protect_manual_edits()` on `schools` and `staff` automatically locks user-edited columns into `manual_fields` (when JWT claims exist) and stages conflicting scraper updates into `pending_scraped` (when no JWT claims exist).
   * `stamp_record_changes()` on `schools` and `staff` automatically stamps `updated_by` and `verified_by` from the user's JWT.
4. **ENFORCE `"other"` Custom Text Fields (`require_other_text` Trigger):**
   * A `BEFORE INSERT OR UPDATE` trigger (`require_other_text`) on `activities`, `import_batches`, `events`, and `programs` throws a `check_violation` if type/category is set to `'other'` without non-blank text in the corresponding `*_other` column. Always populate `*_other` when `'other'` is chosen, and clear/null it otherwise.

5. **ALLOW Negative Integer IDs:**
   * `district_id`, `staff_id`, and `event_id` contain negative integers (e.g., `-1042`) from legacy IL/MO data merges. Never add validation requiring `id > 0`.
6. **QUERY Both Staff-to-School Relationships:**
   * Staff link to schools via **both** `staff.school_worked_at` (primary school FK) **and** `public.contacts` (many-to-many join table). Include both when querying all staff for a school.
7. **RESPECT RLS, Triggers & Signup Rules:**
   * All 18 `public` tables have RLS enabled: `viewer` accounts (and `aal1` editors without 2FA) are strictly read-only (`SELECT`) on core tables and have **zero access** to `import_rows`, `siue_student_batches`, `siue_student_counts`, `siue_student_other_sources`, and their 3 current views (`siue_student_current_batches`, `siue_student_current`, `siue_student_current_other`); all `INSERT`/`UPDATE` writes require `can_edit()` (`editor` or `admin` with MFA `aal2`).
   * `guard_bulk_delete()` blocks app `DELETE` statements affecting >100 rows; `refuse_log_edit()` makes `role_changes` immutable; `guard_role_change()` blocks non-admins and self-promotion.
   * Sign-up is open to any confirmed email (`hook_restrict_signup_to_siue()` exists in Postgres but is disabled in Auth Hooks); `add_viewer_role()` auto-assigns new users as `'viewer'`, and `app_role()` requires MFA (`aal2`) for `'editor'` and `'admin'` privileges.
   * `TRUNCATE`, `TRIGGER`, `REFERENCES`, and `DELETE` grants are revoked from `{authenticated}` (`021`); `assigned_role()` returns the raw role at any `aal` level (`025`), while `app_role()` enforces `aal2`. An internal `backup` schema holds pre-migration snapshots with zero API exposure.



---

## 2. Authoritative Schema Reference (18 Tables)

### Geography & Lookup
* **`public.state`**: `state_code text PK` (`'IL'`, `'MO'`), `state_name text NOT NULL`
* **`public.county`**: `county_name text`, `state_code text FK -> state`, **`PK (county_name, state_code)`**
* **`public.district`**: `district_id int IDENTITY PK`, `district_name text`, `county_name text`, `state_code text NOT NULL`, **`FK (county_name, state_code) -> county`**

### Core Entities
* **`public.schools`**: `facility_key text PK UNIQUE`, `name text NOT NULL`, `district_id int FK -> district`, `state_code text NOT NULL FK -> state` (denormalized), `(county_name, state_code) FK -> county`, `phone`, `address`, `city`, `zipcode`, `type_of_school`, `admin`, `grades_served`, `grade_range`, `website`, `notes`, `class_size int`, `enrollment int`, `rating numeric`, `priority_tier text DEFAULT 'standard'`, `data_source`, `is_scraped bool`, `is_verified bool`, `verified_by text`, `last_verified_at`, `is_active bool`, `manual_fields text[]`, `pending_scraped jsonb`, `source_status` (`'working'|'broken'|'not_found'`), `source_checked_at`, `missed_runs int`, `missing_since`*(CHECK: missing_since IS NULL OR missed_runs >= 3)*, `website_override`, `staff_page_override`, `created_at`, `updated_at`, `updated_by text`, `archived bool`, `archived_at`, `archived_by`. *(Triggers: `protect_manual_edits`, `stamp_record_changes`, `stamp_archive`, `guard_bulk_delete`)*.
* **`public.staff`**: `staff_id int IDENTITY PK`, `name text NOT NULL`, `school_worked_at text FK -> schools`, `phone`, `email` (partial index `idx_staff_email_not_null`), `job_name`, `notes`, `data_source`, `is_scraped bool`, `is_verified bool`, `verified_by text`, `last_verified_at`, `is_active bool`, `manual_fields text[]`, `pending_scraped jsonb`, `missed_runs int`, `missing_since`*(CHECK: missing_since IS NULL OR missed_runs >= 3)*, `scraper_score numeric`, `scraper_score_at`, `created_at`, `updated_at`, `updated_by text`, `last_scraped_at`, `archived bool`, `archived_at`, `archived_by`. *(Triggers: `protect_manual_edits`, `stamp_record_changes`, `stamp_archive`, `guard_bulk_delete`)*.
* **`public.events`**: `event_id int IDENTITY PK`, `schools_involved text FK -> schools`, `external_id text UNIQUE`, `fair_name`, `category`, `event_type` (`'outreach_fair'|'campus_visit'|'recruitment_event'|'summer_camp'|'workshop'|'other'`), `event_type_other text`, `location`, `date date`, `time time`, `attendance int`, `is_scraped bool`, `created_at`, `updated_at`, `archived bool`, `archived_at`, `archived_by`.*(Triggers: require_other_text, stamp_archive, guard_bulk_delete)*

### Relational, Batch & Activities
* **`public.contacts`**: `school_id text FK -> schools`, `staff_id int FK -> staff`, **`PK (school_id, staff_id)`**, `archived`, `archived_at`, `archived_by`.
* **`public.event_schools`**: `event_school_id bigint IDENTITY PK`, `event_id int NOT NULL FK -> events`, `school_id text NOT NULL FK -> schools` (indexed `event_schools_school_id`), **`UNIQUE (event_id, school_id)`**, `created_at`, `created_by`, `archived`, `archived_at`, `archived_by`. *(Managed via `set_event_schools` RPC; tracks participating schools while `events.schools_involved` holds the scraper's single host school)*.
* **`public.import_batches`**: `batch_id uuid PK`, `file_name text`, `file_hash text` (indexed), `row_count int`, `activity_type text`, `activity_type_other text`, `activity_date date`, `description text`, `event_id int`, `created_at`, `created_by`, `archived`, `archived_at`, `archived_by`.*(Triggers: require_other_text, stamp_archive, guard_bulk_delete)*
* **`public.import_rows`**: `row_id bigint IDENTITY PK`, `batch_id uuid NOT NULL FK -> import_batches`, `row_number int NOT NULL`, `school_as_typed text`, `city_as_typed text`, `state_as_typed text`, `school_id text FK -> schools`, `activity_id uuid FK -> activities`, `visitors int`, `visitor_name text`, `created_at`, `created_by`, `archived`, `archived_at`, `archived_by`. *(Triggers: `stamp_archive`, `guard_bulk_delete`; RLS: `can_edit()` only)*.
* **`public.activities`**: `activity_id uuid PK`, `school_id text FK -> schools`, `event_id int FK -> events`, `import_batch_id uuid FK -> import_batches` (indexed), `contact_id text`, `activity_type text`, `activity_type_other text`, `date date`, `description text`, `outcome text`, `attendee_count int`, `created_at`, `created_by`, `updated_at`, `updated_by`, `archived`, `archived_at`, `archived_by`.*(Triggers: require_other_text, stamp_archive, guard_bulk_delete)*
* **`public.programs`**: `program_id uuid PK`, `school_id text NOT NULL FK -> schools` (indexed), `name text`, `category text`, `category_other text`, `description text`, `is_active bool`, `created_at`, `updated_at`, `archived`, `archived_at`, `archived_by`.
* **`public.siue_student_batches`**: `batch_id uuid PK`, `term text NOT NULL` (`^(Spring|Summer|Fall) [0-9]{4}$`), `file_name text`, `file_hash text`, `row_count int`, `created_at`, `created_by`, `archived`, `archived_at`, `archived_by`. *(Triggers: `refuse_siue_student_edit`, `stamp_archive`, `guard_bulk_delete`; RLS: `can_edit()` only)*.
* **`public.siue_student_counts`**: `count_id bigint IDENTITY PK`, `batch_id uuid FK -> siue_student_batches`, `school_id text FK -> schools`, `student_type text` (`'freshman'|'transfer'|'other'|'unspecified'`), `student_count int` (`>= 1`), `ceeb_as_typed text`, `UNIQUE (batch_id, school_id, student_type)`, timestamps, `archived`. *(No student PII columns; immutable via `refuse_siue_student_edit`; RLS: `can_edit()` only)*.
* **`public.siue_student_other_sources`**: `source_id bigint IDENTITY PK`, `batch_id uuid FK -> siue_student_batches`, `name_as_typed text`, `city_as_typed text`, `state_as_typed text`, `ceeb_as_typed text`, `kind text` (`'college'|'not_in_list'|'placeholder'`), `student_type text`, `student_count int` (`>= 1`), timestamps, `archived`. *(Immutable via `refuse_siue_student_edit`; RLS: `can_edit()` only)*.

### Admin & System Logs
* **`public.user_roles`**: `user_id uuid PK`, `email`, `role` (`'admin'|'editor'|'viewer'`), `created_at`, `updated_at`, `updated_by`, `archived`, `archived_at`, `archived_by`.
* **`public.role_changes`**: `change_id bigint IDENTITY PK`, `changed_at`, `changed_by`, `changed_by_email`, `user_id`, `email`, `old_role`, `new_role`, `old_archived`, `new_archived`. *(Immutable via `refuse_log_edit`)*.
* **`public.bug_reports`**: `report_id uuid PK`, `created_at` (indexed `DESC`), `reporter_id`, `reporter_email`, `page`, `description`, `user_agent`, `screen`, `app_version`, `status` (`'open'|'resolved'`), `resolved_at`, `resolved_by`, `archived`, `archived_at`, `archived_by`.

### Analytics Views (`public` Schema)
* **Active SIUE Student Views (`security_invoker = true`, `can_edit()` gated):** `public.siue_student_current_batches`, `public.siue_student_current`, and `public.siue_student_current_other` automatically return only each term's newest non-archived batch and rows. Always read these views for current term counts rather than summing historical batches.

* **⚠️ DEPRECATED — DO NOT USE FOR COUNTS:** Both views are kept only for backward compatibility and are no longer queried by the app (their totals differ from `src/services/analyticsService.ts`). Always compute county metrics from base tables instead.

* **Security:** Both views have `WITH (security_invoker = true)` enabled and `SELECT` granted exclusively to `{authenticated}` (`anon` has no access). Always include `WITH (security_invoker = true)` and revoke `anon` access if creating or replacing views.
* **`public.county_engagement_rate` (`VIEW`)**:
  * **Columns:** `county_name text`, `total_schools bigint`, `engaged_schools bigint`, `engagement_pct numeric` (1 decimal place), `state_code text`.
  * **Logic:** Groups non-archived `schools` by `(county_name, state_code)`. Marks a school as `engaged_schools` if it matches any non-archived `events` row where `e.schools_involved LIKE '%' || s.facility_key || '%'` and `e.category IS DISTINCT FROM 'school_testing_date'`. *(Note: Does not count `public.activities`)*.
* **`public.county_school_summary` (`VIEW`)**:
  * **Columns:** `county_name text`, `total_schools bigint`, `verified_schools bigint` (`is_verified = true`), `total_contacts bigint`, `total_events bigint`, `total_programs bigint` (`is_active = true`), `state_code text`.
  * **Logic:** Aggregates distinct counts across non-archived `schools`, `contacts`, `events` (excluding `'school_testing_date'`), and active `programs` grouped by `(county_name, state_code)`.
* **View Guardrails:**
  * Do **not** drop or alter types on `schools.facility_key`, `schools.county_name`, `schools.state_code`, `schools.is_verified`, `events.schools_involved`, or `events.category` without dropping and recreating both views first.
  * Because both views join `events` via substring match (`LIKE '%' || facility_key || '%'`), ensure new `facility_key` values cannot appear as substrings inside longer keys.
* Updated 2026.12.8