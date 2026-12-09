# Developer Jumpstart Guide: Schools & Outreach Database

Welcome to the project! This guide gives you the high-level mental model, local setup steps, and critical guardrails you need to start working with our **Supabase (PostgreSQL)** database without breaking production data.

---

## 1. What This Database Does (In 30 Seconds)
This database powers a multi-state school directory and outreach tracker covering **Illinois (`IL`)** and **Missouri (`MO`)** across **18 `public` tables**.

* **Geography Hierarchy:** `state` ➔ `county` ➔ `district` ➔ `schools`
* **People & Events:** `schools` link to `staff` (via `contacts`), `events` (fairs/visits), `programs`, and outreach `activities`.
* **Automation & Imports:** Database triggers automatically protect human edits from scrapers and stamp audit columns (`updated_by`, `verified_by`, `archived_by`), while CSV uploads create batch headers (`import_batches`), generated `activities`, and raw line items (`import_rows`).

---

## 2. Your 10-Minute Local Setup

1. **Prerequisites:** Install **Docker Desktop** and the **Supabase CLI**.
2. **Environment Keys:** Copy `.env.example` to `.env.local` and grab your keys from **Supabase Dashboard > Project Settings > API**:
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your-project-url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-service-role-key # Backend/scrapers only!
   ```
3. **Start Local Supabase:**
   ```bash
   supabase start
   ```
4. **Build the Schema:** Open your local SQL Editor (`http://localhost:54323`) and run the corrected SQL script from **Section 2 of `Senior Project Architecture and Schema Doc.md`** (for the core 15 tables), followed by migrations **`001`–`033`** in `db/` (or run **`db/033_siue_student_counts.sql`** directly after Section 2 if skipping the three `siue_student_*` `CREATE TABLE` blocks in Section 2) so all triggers, RPCs, views, and RLS policies are created without duplicate table errors. *(Never use raw schema exports from the Supabase UI—see Rule #1 below).*
5. **Make Yourself an Admin:** Sign up locally using any confirmed email address (the `@siue.edu` signup hook was disabled in migration `025`; new accounts start as `'viewer'`), copy your User UUID from **Authentication > Users**, and run:
   ```sql
   INSERT INTO public.user_roles (user_id, email, role)
   VALUES ('your-user-uuid', 'you@example.com', 'admin')
   ON CONFLICT (user_id) DO UPDATE SET role = 'admin';
   ```
   *(Note: `editor` and `admin` permissions require **MFA (`aal2`)** in your session; without MFA, `app_role()` treats you as a `'viewer'`)*.


---

## 3. Seven Rules That Will Save You From Breaking Things

Read these seven rules before writing your first query or script:

### 1. Don't Trust Supabase's UI Schema Export
Supabase's visual Table Editor has a known display bug with multi-column keys. Exporting SQL from the UI splits our composite county keys (`county_name, state_code`) into broken duplicate lines and outputs invalid `ARRAY` syntax. **Always use the clean SQL in `Senior Project Architecture and Schema Doc.md` as your source of truth.**

### 2. Always Filter by `archived = false` & Use Built-In RPCs
We do **not** hard-delete records (`deny delete` policies and a 100-row bulk-delete guard block them).
* Every standard query **must** include `WHERE archived = false`.
* Do not write manual multi-table `UPDATE` queries to archive or restore records—call the built-in transactional RPCs (`archive_school`, `restore_school`, `archive_contact`, `restore_contact`, `archive_import_batch`, `restore_import_batch`). Single-row archive updates automatically stamp `archived_at` and `archived_by` via trigger.

### 3. Let Triggers Handle Scraper Locks & Audit Stamps
* When a human edits a column on `schools` or `staff`, the `protect_manual_edits` trigger automatically locks that column in `manual_fields` (`text[]`), and `stamp_record_changes` auto-populates `updated_by` and `verified_by`.
* When a scraper updates a locked column, Postgres blocks the overwrite and parks the scraped value in `pending_scraped` (`jsonb`) for human review.

### 4. Populate `*_other` Fields Only When Type Is `'other'`
When inserting or updating `events` (`event_type = 'other'`), `activities`/`import_batches` (`activity_type = 'other'`), or `programs` (`category = 'other'`), populate the matching `*_other` text column.

### 5. Negative IDs Are Normal
You will see negative numbers (e.g., `-1042`) in `district_id`, `staff_id`, and `event_id`. These are intentional legacy IDs created during the Illinois/Missouri data merge to prevent key collisions. Do not write validation that rejects IDs `< 1`.

### 6. Follow Strict Insertion Order When Seeding
If you are loading test data from scratch, insert records in exact dependency order:
1. `state` (`IL`, `MO`)
2. `county` (requires `state_code`)
3. `district` (requires `county_name` + `state_code`)
4. `schools` (requires `district_id`, `county_name`, `state_code`)
5. `staff`, `events`, `import_batches`, `siue_student_batches`
6. `contacts`, `event_schools`, `programs`, `activities`, `siue_student_counts`, `siue_student_other_sources`
7. `import_rows` (requires `batch_id`, `school_id`, `activity_id`)
### 7. Do Not Query the County Views for Counts
`county_engagement_rate` and `county_school_summary` are deprecated legacy views that produce inaccurate counts compared to the app (and `county_engagement_rate` is slow). The frontend calculates county totals in `src/services/analyticsService.ts` instead. Also use `event_schools` (via `set_event_schools` RPC) for participating schools rather than editing `events.schools_involved`.

---

## 4. Common Query Patterns (Copy-Paste Ready)

**Get all active Illinois schools with their district name:**
```sql
SELECT s.facility_key, s.name, s.city, d.district_name
FROM public.schools s
LEFT JOIN public.district d ON s.district_id = d.district_id
WHERE s.state_code = 'IL' 
  AND s.archived = false
ORDER BY s.name;
```

**Get all active staff linked to a specific school (checks both primary and shared links):**
```sql
SELECT st.staff_id, st.name, st.job_name, st.email
FROM public.staff st
LEFT JOIN public.contacts c ON st.staff_id = c.staff_id
WHERE (st.school_worked_at = 'TARGET_FACILITY_KEY' OR c.school_id = 'TARGET_FACILITY_KEY')
  AND st.archived = false
  AND (c.archived IS NULL OR c.archived = false);
```

---

## 5. Current Security Status
* **RLS is ON & Locked Down:** All 18 `public` tables have Row Level Security enabled, governed by `public.user_roles`, helper functions `can_edit()` and `is_admin()`, and database triggers (`guard_role_change`, `refuse_log_edit`, `guard_bulk_delete`).
* **Role Permissions:**
  * **`viewer`:** Strictly read-only (`SELECT`) on core directory and analytics data (`county_engagement_rate`, `county_school_summary`), plus ability to submit/view their own `bug_reports`. Zero access to `import_rows` and the `siue_student_*` tables/views.
  * **`editor` & `admin` (with MFA `aal2`):** Full `SELECT`, `INSERT`, and `UPDATE` access across standard operational tables via `can_edit()` (on `siue_student_*` tables, `UPDATE` is restricted to archiving/restoring—data corrections require a new term upload).
  * **Hard Deletes:** Blocked (`false`) across all tables; use `archived = true` or built-in RPCs instead.


---

## Troubleshooting & Maintenance

### 1. Collation Version Mismatch Warning (Log Spam)
* **Symptom:** Supabase Postgres logs rapidly fill up with `WARNING: database "postgres" has a collation version mismatch` (e.g., created with `153.120`, OS provides `153.121`).
* **Why It Happens:** Supabase updated the underlying server OS (`glibc`), and PostgreSQL emits this warning on every new connection startup. It does not fail API requests, though text indexes can fall out of sync with OS sorting rules.
* **Fix:** Run these two commands sequentially in the **Supabase SQL Editor**:
  ```sql
  REINDEX DATABASE postgres;
  ALTER DATABASE postgres REFRESH COLLATION VERSION;
  ```
* **Verify:** Confirm `datcollversion` matches `pg_database_collation_actual_version(oid)` in `pg_database`.

### 2. Queries Return Empty Arrays (`[]`) With No Error
* **Symptom:** A frontend query returns `[]` even though rows exist in the Supabase Table Editor.
* **Why It Happens:** Row Level Security (RLS) silently filters out rows that fail policy checks instead of throwing an error. Common causes in this codebase:
  * Querying `import_rows` as a `viewer` (restricted strictly to `can_edit()`).
  * Missing **MFA (`aal2`)** in the user's session—`app_role()` downgrades non-`aal2` sessions to `'viewer'` privileges.
  * Forgetting `WHERE archived = false` or inspecting a user whose `user_roles` row is archived.

### 3. Scraper Updates Keep Reverting to Old Values
* **Symptom:** A scraper runs without errors, `last_scraped_at` updates, yet column values remain unchanged.
* **Why It Happens:** The `protect_manual_edits` trigger blocks scrapers (connections without JWT claims) from overwriting any column listed in `manual_fields`.
* **Fix:** Do not force-overwrite `manual_fields` from scrapers. Check `pending_scraped` (`jsonb`)—the new value is staged there awaiting human approval in the UI.

### 4. "Permission Denied" or Blocked Role/Audit Edits
* **Symptom:** An `UPDATE` or `DELETE` fails with SQL error `42501`.
* **Why It Happens:** Database triggers actively block unsafe operations:
  * Editing or deleting rows in `role_changes` (`refuse_log_edit`).
  * Non-admins changing roles, admins promoting themselves, or removing the last active admin (`guard_role_change`).
  * Deleting more than 100 rows in a single app query (`guard_bulk_delete`).

### 5. Duplicate Key Errors After Manual Seed Imports
* **Symptom:** Inserting a new `district`, `staff`, or `event` via the app fails with `duplicate key value violates unique constraint`.
* **Why It Happens:** Bulk-inserting explicit IDs bypassed the `IDENTITY` sequence counter.
* **Fix:** Resync the sequence to the highest existing ID:
  ```sql
  SELECT setval(pg_get_serial_sequence('public.district', 'district_id'), COALESCE(MAX(district_id), 1)) FROM public.district;
  SELECT setval(pg_get_serial_sequence('public.staff', 'staff_id'), COALESCE(MAX(staff_id), 1)) FROM public.staff;
  SELECT setval(pg_get_serial_sequence('public.events', 'event_id'), COALESCE(MAX(event_id), 1)) FROM public.events;
```
---
# If you need help, reach out!
* chbruce@siue.edu
* brucec22180+SeniorProject@gmail.com
* Updated 2026.12.8
