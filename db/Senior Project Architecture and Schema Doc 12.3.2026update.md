# Database Architecture & Schema Documentation

**Database Engine:** PostgreSQL (Hosted on Supabase)  
**Scope:** Multi-State School & Outreach Management (Illinois & Missouri)  
**Total Tables:** 18 (`public` schema)

---

## Important Note on Supabase Schema Exports
If you export the SQL schema directly from the Supabase Table Editor UI, it will display two visual quirks:
1. **Split Composite Keys:** Supabase renders multi-column foreign keys (`county_name, state_code`) on `district` and `schools` as two separate, duplicate-named constraints.
2. **Array Syntax:** Supabase outputs `ARRAY` instead of standard PostgreSQL `text[]`.

**Do not use raw UI dumps to rebuild the database.** Always refer to the corrected SQL definitions in Section 2 of this document.

---

> **Phase 4 (Dec 14, 2026):** this file describes the database after migrations 038 to 045. Until
> they are applied (see the table in `db/README.md`), production doesn't have them.

## 1. Architecture & Entity Relationships

```mermaid
erDiagram
    %% ==========================================
    %% RELATIONSHIPS
    %% ==========================================
    state ||--o{ county : "contains"
    state ||--o{ schools : "denormalized link"
    county ||--o{ district : "contains (composite)"
    county ||--o{ schools : "contains (composite)"
    district ||--o{ schools : "manages"

    schools ||--o{ staff : "employs (primary)"
    schools ||--o{ contacts : "has"
    staff ||--o{ contacts : "linked via"

    schools ||--o{ events : "hosts"
    schools ||--o{ programs : "offers"
    schools ||--o{ activities : "tracks"
    schools ||--o{ import_rows : "matched in"

    events ||--o{ activities : "logged in"
    import_batches ||--o{ activities : "bulk creates"
    import_batches ||--o{ import_rows : "contains raw"
    activities ||--o{ import_rows : "generated from"
    events ||--o{ import_batches : "attendance list of"
    import_batches ||--o{ import_changes : "logged in"
    directory_imports ||--o{ directory_import_items : "contains"
    schools ||--o{ directory_import_items : "added by"
    staff ||--o{ directory_import_items : "added or updated by"
    events ||--o{ event_schools : "includes"
    schools ||--o{ event_schools : "participates in"
    schools ||--o{ siue_student_counts : "feeds SIUE"
    siue_student_batches ||--o{ siue_student_counts : "contains counts"
    siue_student_batches ||--o{ siue_student_other_sources : "contains other"



    %% ==========================================
    %% 1. GEOGRAPHY & LOOKUP TABLES
    %% ==========================================
    state {
        text state_code PK
        text state_name
    }

    county {
        text county_name PK
        text state_code PK, FK
    }

    district {
        int district_id PK
        text district_name
        text county_name FK
        text state_code FK
    }

    %% ==========================================
    %% 2. CORE ENTITIES
    %% ==========================================
    schools {
        text facility_key PK
        text name
        int district_id FK
        text county_name FK
        text state_code FK
        boolean is_verified
        text verified_by
        text updated_by
        boolean archived
    }

    staff {
        int staff_id PK
        text name
        text email
        text job_name
        text school_worked_at FK
        boolean is_verified
        text verified_by
        text updated_by
        boolean archived
    }

    events {
        int event_id PK
        text fair_name
        text event_type
        text schools_involved FK
        date date
        boolean archived
    }

    %% ==========================================
    %% 3. RELATIONAL, BATCH & ACTIVITY TABLES
    %% ==========================================
    contacts {
        text school_id PK, FK
        int staff_id PK, FK
        boolean archived
    }

    programs {
        uuid program_id PK
        text school_id FK
        text name
        text category
        boolean archived
    }

    event_schools {
        bigint event_school_id PK
        int event_id FK
        text school_id FK
        boolean archived
    }

    activities {
        uuid activity_id PK
        text school_id FK
        int event_id FK
        uuid import_batch_id FK
        text activity_type
        date date
        boolean archived
    }

    import_batches {
        uuid batch_id PK
        text file_name
        text file_hash
        int row_count
        text activity_type
        boolean archived
    }

    import_rows {
        bigint row_id PK
        uuid batch_id FK
        int row_number
        text school_id FK
        uuid activity_id FK
        int visitors
        boolean archived
    }
    
    import_changes {
        bigint change_id PK
        uuid batch_id FK
        text action
        jsonb old_values
        jsonb new_values
    }

    directory_imports {
        uuid import_id PK
        text kind
        text file_name
        boolean archived
    }

    directory_import_items {
        bigint item_id PK
        uuid import_id FK
        text school_id FK
        int staff_id FK
        text outcome
    }

    siue_student_batches {
        uuid batch_id PK
        text term
        text file_name
        int row_count
        boolean archived
    }

    siue_student_counts {
        bigint count_id PK
        uuid batch_id FK
        text school_id FK
        text student_type
        int student_count
        boolean archived
    }

    siue_student_other_sources {
        bigint source_id PK
        uuid batch_id FK
        text name_as_typed
        text kind
        int student_count
        boolean archived
    }


    %% ==========================================
    %% 4. ADMIN & SYSTEM LOGS
    %% ==========================================
    user_roles {
        uuid user_id PK
        text email
        text role
        boolean archived
    }

    role_changes {
        bigint change_id PK
        uuid user_id
        text old_role
        text new_role
    }

    bug_reports {
        uuid report_id PK
        text page
        text status
        boolean archived
    }

    %% ==========================================
    %% 5. ANALYTICS VIEWS (READ-ONLY)
    %% ==========================================
    county_engagement_rate {
        text county_name
        text state_code
        bigint total_schools
        bigint engaged_schools
        numeric engagement_pct
    }

    county_school_summary {
        text county_name
        text state_code
        bigint total_schools
        bigint verified_schools
        bigint total_contacts
        bigint total_events
        bigint total_programs
    }
```

### Key Design Decisions
* **Composite County Keys:** `county` uses `(county_name, state_code)` so shared county names (e.g., Jefferson County in IL and MO) never collide.
* **Denormalized State Codes:** `state_code` is stored directly on `schools` to allow fast single-table state filtering without joins.
* **Soft Deletes:** Records use `archived` (`boolean`), `archived_at`, and `archived_by` instead of hard deletes.
* **Scraper Protection:** `schools` and `staff` track `manual_fields` (`text[]`) and `pending_scraped` (`jsonb`) so scrapers never overwrite human edits.

---

## 2. Clean SQL Schema (Corrected & Ordered)
> **Local Setup Note:** Section 2 defines the table structures only. For a full local environment with all triggers, RPCs, RLS policies, and views, apply the numbered migration files in `db/` (`001`–`033`) in order rather than running Section 2 + `033` together (since `033` creates the three `siue_student_*` tables without `IF NOT EXISTS`).

```sql
-- ========================================================
-- 1. GEOGRAPHY & LOOKUP TABLES
-- ========================================================

CREATE TABLE public.state (
  state_code text NOT NULL,
  state_name text NOT NULL,
  CONSTRAINT state_pkey PRIMARY KEY (state_code)
);

CREATE TABLE public.county (
  county_name text NOT NULL,
  state_code text NOT NULL,
  CONSTRAINT county_pkey PRIMARY KEY (county_name, state_code),
  CONSTRAINT county_state_code_fkey FOREIGN KEY (state_code) REFERENCES public.state(state_code)
);

CREATE TABLE public.district (
  district_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  district_name text,
  county_name text,
  state_code text NOT NULL,
  CONSTRAINT district_pkey PRIMARY KEY (district_id),
  CONSTRAINT district_county_composite_fkey FOREIGN KEY (county_name, state_code) REFERENCES public.county(county_name, state_code)
);

-- ========================================================
-- 2. CORE ENTITIES & TRACKING
-- ========================================================

CREATE TABLE public.schools (
  facility_key text NOT NULL UNIQUE,
  name text NOT NULL,
  district_id integer,
  phone text,
  address text,
  class_size integer,
  rating numeric,
  type_of_school text,
  admin text,
  city text,
  zipcode text,
  grades_served text,
  website text,
  county_name text,
  state_code text NOT NULL,
  is_scraped boolean DEFAULT false,
  is_active boolean DEFAULT true,
  notes text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  updated_by text,
  enrollment integer,
  grade_range text,
  data_source text DEFAULT 'manual'::text,
  is_verified boolean DEFAULT false,
  verified_by text,
  last_verified_at timestamp with time zone,
  priority_tier text DEFAULT 'standard'::text,
  manual_fields text[] NOT NULL DEFAULT '{}'::text[],
  pending_scraped jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  last_scraped_at timestamp with time zone,
  source_status text CHECK (source_status IS NULL OR (source_status = ANY (ARRAY['working'::text, 'broken'::text, 'not_found'::text]))),
  source_checked_at timestamp with time zone,
  missed_runs integer NOT NULL DEFAULT 0 CHECK (missed_runs >= 0),
  missing_since timestamp with time zone,
  website_override text CHECK (website_override IS NULL OR website_override ~* '^https?://[^[:space:]]+\$'::text),
  staff_page_override text CHECK (staff_page_override IS NULL OR staff_page_override ~* '^https?://[^[:space:]]+\$'::text),
  CONSTRAINT schools_pkey PRIMARY KEY (facility_key),
  CONSTRAINT schools_district_id_fkey FOREIGN KEY (district_id) REFERENCES public.district(district_id),
  CONSTRAINT schools_state_code_fkey FOREIGN KEY (state_code) REFERENCES public.state(state_code),
  CONSTRAINT schools_county_composite_fkey FOREIGN KEY (county_name, state_code) REFERENCES public.county(county_name, state_code)
);

CREATE TABLE public.staff (
  staff_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  name text NOT NULL,
  phone text,
  email text,
  job_name text,
  school_worked_at text,
  is_scraped boolean DEFAULT false,
  is_active boolean DEFAULT true,
  notes text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  updated_by text,
  data_source text DEFAULT 'manual'::text,
  is_verified boolean DEFAULT false,
  verified_by text,
  last_verified_at timestamp with time zone,
  manual_fields text[] NOT NULL DEFAULT '{}'::text[],
  pending_scraped jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  last_scraped_at timestamp with time zone,
  missed_runs integer NOT NULL DEFAULT 0 CHECK (missed_runs >= 0),
  missing_since timestamp with time zone,
  scraper_score numeric CHECK (scraper_score IS NULL OR scraper_score >= 0::numeric),
  scraper_score_at timestamp with time zone,
  CONSTRAINT staff_pkey PRIMARY KEY (staff_id),
  CONSTRAINT staff_info_school_worked_at_fkey FOREIGN KEY (school_worked_at) REFERENCES public.schools(facility_key)
);

CREATE TABLE public.events (
  event_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,
  schools_involved text,
  location text,
  time time without time zone,
  date date,
  attendance integer,
  is_scraped boolean DEFAULT false,
  external_id text UNIQUE,
  fair_name text,
  category text,
  event_type text CHECK (event_type IS NULL OR (event_type = ANY (ARRAY['outreach_fair'::text, 'campus_visit'::text, 'recruitment_event'::text, 'summer_camp'::text, 'workshop'::text, 'other'::text]))),
  event_type_other text,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  end_time time without time zone,
  notes text,
  CONSTRAINT events_pkey PRIMARY KEY (event_id),
  CONSTRAINT events_schools_involved_fkey FOREIGN KEY (schools_involved) REFERENCES public.schools(facility_key)
);

-- ========================================================
-- 3. RELATIONAL, BATCH & ACTIVITY TABLES
-- ========================================================

CREATE TABLE public.contacts (
  school_id text NOT NULL,
  staff_id integer NOT NULL,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT contacts_pkey PRIMARY KEY (school_id, staff_id),
  CONSTRAINT contacts_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(staff_id),
  CONSTRAINT contacts_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key)
);

CREATE TABLE public.event_schools (
  event_school_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  event_id integer NOT NULL,
  school_id text NOT NULL,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT event_schools_pkey PRIMARY KEY (event_school_id),
  CONSTRAINT event_schools_event_id_school_id_key UNIQUE (event_id, school_id),
  CONSTRAINT event_schools_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(event_id),
  CONSTRAINT event_schools_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key)
);


CREATE TABLE public.import_batches (
  batch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  file_name text NOT NULL,
  file_hash text NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}\$'::text),
  row_count integer NOT NULL CHECK (row_count >= 0),
  activity_type text NOT NULL,
  activity_type_other text,
  activity_date date NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  event_id integer,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  updated_at timestamp with time zone,
  updated_by text,
  created_event_id integer,
  replaces uuid,
  link_skipped_at timestamp with time zone,
  link_skipped_by text,
  CONSTRAINT import_batches_pkey PRIMARY KEY (batch_id),
  CONSTRAINT import_batches_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(event_id),
  CONSTRAINT import_batches_created_event_id_fkey FOREIGN KEY (created_event_id) REFERENCES public.events(event_id),
  CONSTRAINT import_batches_replaces_fkey FOREIGN KEY (replaces) REFERENCES public.import_batches(batch_id),
  CONSTRAINT import_batches_date_from_2000 CHECK (activity_date >= '2000-01-01'::date),
  CONSTRAINT import_batches_activity_type_check CHECK (activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text]))
);

CREATE TABLE public.activities (
  activity_id uuid NOT NULL DEFAULT gen_random_uuid(),
  school_id text,
  contact_id text,
  event_id integer,
  activity_type text NOT NULL,
  activity_type_other text,
  date date NOT NULL,
  description text NOT NULL DEFAULT ''::text,
  outcome text,
  import_batch_id uuid,
  attendee_count integer CHECK (attendee_count IS NULL OR attendee_count >= 1),
  created_at timestamp with time zone DEFAULT now(),
  created_by text,
  updated_at timestamp with time zone,
  updated_by text,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT activities_pkey PRIMARY KEY (activity_id),
  CONSTRAINT activities_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key),
  CONSTRAINT activities_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(event_id),
  CONSTRAINT activities_import_batch_id_fkey FOREIGN KEY (import_batch_id) REFERENCES public.import_batches(batch_id),
  CONSTRAINT activities_date_from_2000 CHECK (date >= '2000-01-01'::date),
  CONSTRAINT activities_activity_type_check CHECK (activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text]))
);

CREATE TABLE public.import_rows (
  row_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  batch_id uuid NOT NULL,
  row_number integer NOT NULL CHECK (row_number >= 1),
  school_as_typed text NOT NULL DEFAULT ''::text,
  city_as_typed text NOT NULL DEFAULT ''::text,
  state_as_typed text NOT NULL DEFAULT ''::text,
  school_id text,
  activity_id uuid,
  visitors integer CHECK (visitors IS NULL OR visitors >= 1),
  visitor_name text,
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  updated_at timestamp with time zone,
  updated_by text,
  CONSTRAINT import_rows_pkey PRIMARY KEY (row_id),
  CONSTRAINT import_rows_activity_id_fkey FOREIGN KEY (activity_id) REFERENCES public.activities(activity_id),
  CONSTRAINT import_rows_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.import_batches(batch_id),
  CONSTRAINT import_rows_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key)
);

-- Migration 038
CREATE TABLE public.import_changes (
  change_id       bigint generated always as identity primary key,
  batch_id        uuid not null references public.import_batches (batch_id),
  row_id          bigint references public.import_rows (row_id),
  activity_id     uuid references public.activities (activity_id),
  action          text not null check (action in ('created', 'changed', 'undone', 'row_changed', 'row_removed',
                    'row_restored', 'name_removed', 'activity_changed', 'archived', 'restored', 'replaced',
                    'rows_attached', 'link_skipped', 'link_unskipped',
                    -- A fix made by the database owner (039). The app can't undo it.
                    'corrected')),
  old_values      jsonb not null default '{}',
  new_values      jsonb not null default '{}',
  -- Activities whose old value wasn't the batch's, so an undo puts each one back exactly.
  old_activities  jsonb not null default '{}',
  activities      integer,
  undoes          bigint unique references public.import_changes (change_id),
  changed_at      timestamptz not null default now(),
  changed_by_id   uuid default auth.uid(),
  changed_by      text not null default coalesce(auth.jwt() ->> 'email', 'database')
);

-- Migration 039
CREATE TABLE public.scraper_skipped_dates (
  skip_id       bigint generated always as identity primary key,
  external_id   text not null default '',
  event_name    text,
  skipped_date  date not null,
  kept_date     date,
  skipped_at    timestamptz not null default now(),
  unique (external_id, skipped_date)
);

-- Migration 042
CREATE TABLE public.directory_imports (
  import_id    uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('schools', 'contacts', 'schools_and_contacts')),
  file_name    text not null check (char_length(file_name) between 1 and 300),
  file_hash    text not null check (file_hash ~ '^[0-9a-f]{64}$'),
  row_count    integer not null check (row_count >= 0),
  created_at   timestamptz not null default now(),
  created_by   text not null default coalesce(auth.jwt() ->> 'email', 'database'),
  archived     boolean not null default false,
  archived_at  timestamptz,
  archived_by  text,
  restored_at  timestamptz,
  restored_by  text
);

CREATE TABLE public.directory_import_items (
  item_id        bigint generated always as identity primary key,
  import_id      uuid not null references public.directory_imports (import_id),
  school_id      text references public.schools (facility_key),
  staff_id       integer references public.staff (staff_id),
  outcome        text not null check (outcome in ('created', 'updated', 'restored')),
  -- An updated contact before and after: name, phone, job_name, school_worked_at,
  -- manual_fields, and links (the schools it is linked to).
  old_values     jsonb,
  new_values     jsonb,
  -- The record as the upload (or its rollback) left it: different later means edited since.
  fingerprint    text,
  -- An updated contact whose old values are back.
  reverted       boolean not null default false,
  -- Why the last rollback or restore left this contact alone.
  skipped_reason text,
  check ((school_id is null) <> (staff_id is null)),
  check ((outcome = 'updated') = (old_values is not null))
);

CREATE TABLE public.programs (
  program_id uuid NOT NULL DEFAULT gen_random_uuid(),
  school_id text NOT NULL,
  name text NOT NULL,
  category text NOT NULL,
  category_other text,
  description text,
  is_active boolean DEFAULT true,
  created_at timestamp with time zone DEFAULT now(),
  updated_at timestamp with time zone DEFAULT now(),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT programs_pkey PRIMARY KEY (program_id),
  CONSTRAINT programs_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key)
);
CREATE TABLE public.siue_student_batches (
  batch_id uuid NOT NULL DEFAULT gen_random_uuid(),
  term text NOT NULL CHECK (term ~ '^(Spring|Summer|Fall) [0-9]{4}$'::text),
  file_name text NOT NULL CHECK (char_length(file_name) >= 1 AND char_length(file_name) <= 300),
  file_hash text NOT NULL CHECK (file_hash ~ '^[0-9a-f]{64}$'::text),
  row_count integer NOT NULL CHECK (row_count >= 0),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT siue_student_batches_pkey PRIMARY KEY (batch_id)
);

CREATE TABLE public.siue_student_counts (
  count_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  batch_id uuid NOT NULL,
  school_id text NOT NULL,
  student_type text NOT NULL CHECK (student_type = ANY (ARRAY['freshman'::text, 'transfer'::text, 'other'::text, 'unspecified'::text])),
  student_count integer NOT NULL CHECK (student_count >= 1),
  ceeb_as_typed text NOT NULL DEFAULT ''::text CHECK (char_length(ceeb_as_typed) <= 100),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT siue_student_counts_pkey PRIMARY KEY (count_id),
  CONSTRAINT siue_student_counts_batch_id_school_id_student_type_key UNIQUE (batch_id, school_id, student_type),
  CONSTRAINT siue_student_counts_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.siue_student_batches(batch_id),
  CONSTRAINT siue_student_counts_school_id_fkey FOREIGN KEY (school_id) REFERENCES public.schools(facility_key)
);

CREATE TABLE public.siue_student_other_sources (
  source_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  batch_id uuid NOT NULL,
  name_as_typed text NOT NULL CHECK (char_length(btrim(name_as_typed)) >= 1 AND char_length(btrim(name_as_typed)) <= 200),
  city_as_typed text NOT NULL DEFAULT ''::text CHECK (char_length(city_as_typed) <= 100),
  state_as_typed text NOT NULL DEFAULT ''::text CHECK (char_length(state_as_typed) <= 50),
  ceeb_as_typed text NOT NULL DEFAULT ''::text CHECK (char_length(ceeb_as_typed) <= 100),
  kind text NOT NULL CHECK (kind = ANY (ARRAY['college'::text, 'not_in_list'::text, 'placeholder'::text])),
  student_type text NOT NULL CHECK (student_type = ANY (ARRAY['freshman'::text, 'transfer'::text, 'other'::text, 'unspecified'::text])),
  student_count integer NOT NULL CHECK (student_count >= 1),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  created_by text DEFAULT (auth.jwt() ->> 'email'::text),
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT siue_student_other_sources_pkey PRIMARY KEY (source_id),
  CONSTRAINT siue_student_other_sources_batch_id_name_as_typed_city_as_t_key UNIQUE (batch_id, name_as_typed, city_as_typed, state_as_typed, ceeb_as_typed, student_type),
  CONSTRAINT siue_student_other_sources_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.siue_student_batches(batch_id)
);


-- ========================================================
-- 4. ADMIN, ROLES & SYSTEM LOGS
-- ========================================================

CREATE TABLE public.user_roles (
  user_id uuid NOT NULL,
  email text,
  role text NOT NULL DEFAULT 'viewer'::text CHECK (role = ANY (ARRAY['admin'::text, 'editor'::text, 'viewer'::text])),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  updated_at timestamp with time zone,
  updated_by text,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT user_roles_pkey PRIMARY KEY (user_id)
);

CREATE TABLE public.role_changes (
  change_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  changed_at timestamp with time zone NOT NULL DEFAULT now(),
  changed_by uuid,
  changed_by_email text,
  user_id uuid NOT NULL,
  email text,
  old_role text,
  new_role text NOT NULL,
  old_archived boolean,
  new_archived boolean NOT NULL,
  CONSTRAINT role_changes_pkey PRIMARY KEY (change_id)
);

CREATE TABLE public.bug_reports (
  report_id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamp with time zone NOT NULL DEFAULT now(),
  reporter_id uuid,
  reporter_email text,
  page text NOT NULL CHECK (length(page) <= 500),
  description text NOT NULL CHECK (length(btrim(description)) >= 1 AND length(btrim(description)) <= 5000),
  user_agent text CHECK (length(user_agent) <= 1000),
  screen text CHECK (length(screen) <= 50),
  app_version text CHECK (length(app_version) <= 100),
  status text NOT NULL DEFAULT 'open'::text CHECK (status = ANY (ARRAY['open'::text, 'resolved'::text])),
  resolved_at timestamp with time zone,
  resolved_by text,
  archived boolean NOT NULL DEFAULT false,
  archived_at timestamp with time zone,
  archived_by text,
  CONSTRAINT bug_reports_pkey PRIMARY KEY (report_id)
);
```
---

## 3. Data Dictionary

### Geography & Lookup Tables

#### `public.state`

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `state_code` | `text` | **PK**, `NOT NULL` | Two-letter state abbreviation (`'IL'`, `'MO'`). |
| `state_name` | `text` | `NOT NULL` | Full state name (`'Illinois'`, `'Missouri'`). |

#### `public.county`

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `county_name` | `text` | **PK**, `NOT NULL` | Name of the county. |
| `state_code` | `text` | **PK**, **FK**, `NOT NULL` | Links to `state.state_code`. |

#### `public.district`

| Column | Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `district_id` | `integer` | **PK**, `IDENTITY` | Auto-incrementing unique ID. |
| `district_name` | `text` | | Official name of the school district. |
| `county_name` | `text` | **FK** (Composite) | Paired with `state_code` to reference `county`. |
| `state_code` | `text` | **FK** (Composite), `NOT NULL` | Paired with `county_name` to reference `county`. |

---

### Core Entities & Scraper Tracking

#### `public.schools`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `facility_key` | `text` | **PK**, `UNIQUE`, `NOT NULL` | Custom unique string identifier for the school. |
| `name` | `text` | `NOT NULL` | School name. |
| `district_id` | `integer` | **FK** | Links to `district.district_id`. |
| `county_name` | `text` | **FK** (Composite) | Paired with `state_code` to reference `county`. |
| `state_code` | `text` | **FK** (Direct & Composite), `NOT NULL` | Links to `state` and `county`. |
| `address`, `city`, `zipcode` | `text` | | Physical location details. |
| `phone`, `website` | `text` | | Contact info and primary URL. |
| `type_of_school`, `admin` | `text` | | School classification and primary administrator. |
| `grades_served`, `grade_range` | `text` | | Grade levels offered. |
| `class_size`, `enrollment` | `integer` | | Student population metrics. |
| `rating` | `numeric` | | School rating score. |
| `priority_tier` | `text` | `'standard'` | Outreach priority ranking. |
| `data_source` | `text` | `'manual'` | Origin of the record (`'manual'` or scraper name). |
| `is_scraped`, `is_verified` | `boolean` | `false` | Verification flags. |
| `is_active` | `boolean` | `true` | Operational status of the school. |
| `manual_fields` | `text[]` | `'{}'` | Columns locked from scraper overwrites. |
| `pending_scraped` | `jsonb` | `'{}'` | Staged scraper updates awaiting human review. |
| `source_status` | `text` | `CHECK` (`working`, `broken`, `not_found`) | Health status of the school's scraped URL. |
| `missed_runs`, `missing_since` | `integer`, `timestamptz` | `0` (`>= 0`), `CHECK` (`missing_since IS NULL OR missed_runs >= 3`) |Consecutive failed scraper runs; `missing_since` is set once `missed_runs` reaches 3. |
| `website_override`, `staff_page_override` | `text` | `CHECK` (Valid HTTP/HTTPS URL) | Manual URLs used when auto-discovery fails. |
| `notes` | `text` | | General internal notes. |
| `created_at`, `updated_at`, `last_verified_at`, `last_scraped_at`, `source_checked_at`, `missing_since` | `timestamptz` | `now()` (on `created_at`/`updated_at`) | Lifecycle and scraper audit timestamps. |
| `updated_by`, `verified_by` | `text` | Auto-stamped | Email of user who last edited or verified the record. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.staff`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `staff_id` | `integer` | **PK**, `IDENTITY` | Auto-incrementing unique ID. |
| `name` | `text` | `NOT NULL` | Full name of the staff member. |
| `phone`, `email`, `job_name` | `text` | | Contact info and job title. |
| `school_worked_at` | `text` | **FK** | Primary school (`schools.facility_key`). |
| `data_source` | `text` | `'manual'` | Origin of the record. |
| `is_scraped`, `is_verified` | `boolean` | `false` | Verification flags. |
| `is_active` | `boolean` | `true` | Active employment status. |
| `manual_fields`, `pending_scraped` | `text[]`, `jsonb` | `'{}'` | Scraper lock and staging fields. |
| `missed_runs`, `missing_since` | `integer`, `timestamptz` | `0` (`>= 0`), `CHECK` (`missing_since IS NULL OR missed_runs >= 3`) | Tracks if staff disappears from school site (`missing_since` set after 3 missed runs). |
| `scraper_score`, `scraper_score_at` | `numeric`, `timestamptz` | `>= 0` | Confidence score from scraper parsing. |
| `notes`, `created_at`, `updated_at`, `last_verified_at`, `last_scraped_at` | `text`, `timestamptz` | | Notes and lifecycle timestamps. |
| `updated_by`, `verified_by` | `text` | Auto-stamped | Email of user who last edited or verified the record. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.events`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `event_id` | `integer` | **PK**, `IDENTITY` | Auto-incrementing unique ID. |
| `fair_name`, `category` | `text` | | Event title and legacy classification. |
| `event_type` | `text` | `CHECK` (`outreach_fair`, `campus_visit`, `recruitment_event`, `summer_camp`, `workshop`, `other`) | Standardized event type. |
| `event_type_other` | `text` | | Custom label when `event_type = 'other'`. |
| `schools_involved` | `text` | **FK** | Links to `schools.facility_key`. |
| `location` | `text` | | Physical or virtual venue. |
| `date`, `time` | `date`, `time` | | Scheduled date and start time. |
| `attendance` | `integer` | | Headcount metric. |
| `external_id` | `text` | `UNIQUE` | Deduplication key for external event feeds. |
| `is_scraped` | `boolean` | `false` | Indicates if event was auto-ingested. |
| `created_at`, `updated_at` | `timestamptz` | `now()` | Lifecycle timestamps. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |
| `end_time`, `notes` | `time`, `text` | `end_time` after `time` | Optional, typed in the app (044). The scraper never writes them. |

### Relational, Batch & Activity Tables

#### `public.contacts`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `school_id` | `text` | **PK**, **FK**, `NOT NULL` | Links to `schools.facility_key`. |
| `staff_id` | `integer` | **PK**, **FK**, `NOT NULL` | Links to `staff.staff_id`. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.event_schools`
Many-to-many join table tracking participating schools per event (managed via the `set_event_schools` RPC).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `event_school_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique join ID. |
| `event_id` | `integer` | **FK**, `UNIQUE` (with `school_id`), `NOT NULL` | Links to `events.event_id`. |
| `school_id` | `text` | **FK**, `UNIQUE` (with `event_id`), `NOT NULL` | Links to `schools.facility_key`. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Audit trail of who added the school. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |


#### `public.import_batches`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `batch_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique batch identifier. |
| `file_name` | `text` | `NOT NULL` | Original uploaded file name. |
| `file_hash` | `text` | `NOT NULL`, `CHECK` (64-char hex) | SHA-256 hash to prevent duplicate uploads. |
| `row_count` | `integer` | `NOT NULL`, `CHECK` (`>= 0`) | Number of rows processed. |
| `activity_type`, `activity_type_other` | `text` | `NOT NULL`, `CHECK` (on `activity_type`: `event_participation`, `visit`, `call`, `email` or `other`, since 040) | Outreach type (and custom text if `'other'`). |
| `activity_date`, `description` | `date`, `text` | `NOT NULL` | Default date and notes applied to the batch. |
| `event_id` | `integer` | **FK** | The event the list is from (if any). |
| `created_event_id` | `integer` | **FK** | The event this import created; archived and restored with it. |
| `replaces` | `uuid` | **FK** | The import this one replaced with a corrected file. |
| `link_skipped_at`, `link_skipped_by` | `timestamptz`, `text` | | Who skipped it on "Lists not linked to an event", and when. |
| `updated_at`, `updated_by` | `timestamptz`, `text` | | Last edit. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Audit trail of uploader. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.import_rows`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `row_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique line-item ID. |
| `batch_id` | `uuid` | **FK**, `NOT NULL` | Links to `import_batches.batch_id`. |
| `row_number` | `integer` | `NOT NULL`, `CHECK` (`>= 1`) | Original 1-based line number from the CSV. |
| `school_as_typed`, `city_as_typed`, `state_as_typed` | `text` | `NOT NULL`, `''` | Raw text values as originally typed in the file. |
| `school_id` | `text` | **FK** | Matched `schools.facility_key` (nullable). |
| `activity_id` | `uuid` | **FK** | Links to generated `activities.activity_id`. |
| `visitors`, `visitor_name` | `integer`, `text` | `CHECK` (`visitors >= 1`) | Optional visitor count and name from the row. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Upload audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |
| `updated_at`, `updated_by` | `timestamptz`, `text` | | Last edit. |

#### `public.import_changes`
The log of every change to an import (038). Only the database's functions write it; entries can't be edited or removed. It never holds a visitor's name.

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `change_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique ID. |
| `batch_id`, `row_id`, `activity_id` | `uuid`, `bigint`, `uuid` | **FK**, `NOT NULL` (on `batch_id`) | The import, and the row or activity when only one changed. |
| `action` | `text` | `NOT NULL`, `CHECK` | `created`, `changed`, `undone`, `row_changed`, `archived`, `restored`, `replaced`, `corrected` and others. |
| `old_values`, `new_values` | `jsonb` | `NOT NULL`, `'{}'` | What changed. |
| `old_activities`, `activities` | `jsonb`, `integer` | | Activities whose old value differed from the import's, for Undo; how many changed. |
| `undoes` | `bigint` | **FK**, `UNIQUE` | The change this one undid. |
| `changed_at`, `changed_by_id`, `changed_by` | `timestamptz`, `uuid`, `text` | `now()`, signed-in user | Who and when. |

#### `public.scraper_skipped_dates`
Dates before 2000 that the scraper found and the database didn't save (039). Editors read it; only the `check_event_date` trigger writes it. Columns as in section 2.

#### `public.directory_imports`
One row per school or contact upload (042).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `import_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique upload identifier. |
| `kind` | `text` | `NOT NULL`, `CHECK` (`schools`, `contacts`, `schools_and_contacts`) | What the file held. |
| `file_name`, `file_hash`, `row_count` | `text`, `text`, `integer` | `NOT NULL` | The uploaded file. |
| `created_at`, `created_by`, `restored_at`, `restored_by` | `timestamptz`, `text` | | Upload and restore audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Set when the upload is rolled back. |

#### `public.directory_import_items`
One row per school or contact an upload created, updated or restored (042).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `item_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique ID. |
| `import_id` | `uuid` | **FK**, `NOT NULL` | Links to `directory_imports.import_id`. |
| `school_id`, `staff_id` | `text`, `integer` | **FK**, exactly one | The school or the contact. |
| `outcome` | `text` | `NOT NULL`, `CHECK` (`created`, `updated`, `restored`) | What the upload did to it. |
| `old_values`, `new_values` | `jsonb` | | An updated contact before and after. |
| `fingerprint` | `text` | | The record as the upload left it: different later means it was edited since. |
| `reverted`, `skipped_reason` | `boolean`, `text` | `false` | Whether the old values are back, or why the contact was left alone. |

#### `public.activities`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `activity_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique activity identifier. |
| `school_id` | `text` | **FK** | Links to `schools.facility_key`. |
| `event_id` | `integer` | **FK** | Links to `events.event_id`. |
| `import_batch_id` | `uuid` | **FK** | Links to `import_batches.batch_id` if bulk-imported. |
| `contact_id` | `text` | | Identifier for the specific contact reached. |
| `activity_type`, `activity_type_other` | `text` | `NOT NULL`, `CHECK` (on `activity_type`: `event_participation`, `visit`, `call`, `email` or `other`, since 040) | Outreach type (and custom text if `'other'`). |
| `date`, `description`, `outcome` | `date`, `text`, `text` | `NOT NULL` (on `date`, `description`) | Log date, notes, and outcome. |
| `attendee_count` | `integer` | `CHECK` (`>= 1`) | Number of attendees (for group activities). |
| `created_at`, `created_by`, `updated_at`, `updated_by` | `timestamptz`, `text` | `now()` | User audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.programs`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `program_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique program identifier. |
| `school_id` | `text` | **FK**, `NOT NULL` | Links to `schools.facility_key`. |
| `name`, `category`, `category_other` | `text` | `NOT NULL` (on `name`, `category`) | Program title, category, and custom `'other'` text. |
| `description` | `text` | | Program summary. |
| `is_active` | `boolean` | `true` | Current availability status. |
| `created_at`, `updated_at` | `timestamptz` | `now()` | Lifecycle timestamps. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.siue_student_batches`
Term snapshot header for SIUE student feeder uploads (newest non-archived batch supersedes earlier uploads for the same term).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `batch_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique upload batch ID. |
| `term` | `text` | `NOT NULL`, `CHECK` (`Spring/Summer/Fall YYYY`) | Academic term covered by the snapshot (e.g., `'Fall 2026'`). |
| `file_name` | `text` | `NOT NULL`, `CHECK` (length 1–300) | Original uploaded spreadsheet file name. |
| `file_hash` | `text` | `NOT NULL`, `CHECK` (64-char hex) | SHA-256 hash of the uploaded file. |
| `row_count` | `integer` | `NOT NULL`, `CHECK` (`>= 0`) | Total rows parsed from the file. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Upload audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.siue_student_counts`
Aggregate SIUE student counts per high school and student type (contains no student-level PII).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `count_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique count ID. |
| `batch_id` | `uuid` | **FK**, `UNIQUE` (with `school_id`, `student_type`), `NOT NULL` | Links to `siue_student_batches.batch_id`. |
| `school_id` | `text` | **FK**, `UNIQUE` (with `batch_id`, `student_type`), `NOT NULL` | Matched `schools.facility_key`. |
| `student_type` | `text` | `NOT NULL`, `CHECK` (`freshman`, `transfer`, `other`, `unspecified`) | Enrollment classification. |
| `student_count` | `integer` | `NOT NULL`, `CHECK` (`>= 1`) | Number of enrolled SIUE students. |
| `ceeb_as_typed` | `text` | `NOT NULL`, `''` | Raw CEEB code from the uploaded file. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Upload audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.siue_student_other_sources`
Aggregate SIUE student counts from institutions not in `public.schools` (e.g., community colleges, out-of-list schools, or `'Homeschool'`).

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `source_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing unique row ID. |
| `batch_id` | `uuid` | **FK**, `NOT NULL` | Links to `siue_student_batches.batch_id`. |
| `name_as_typed`, `city_as_typed`, `state_as_typed`, `ceeb_as_typed` | `text` | `NOT NULL`, `UNIQUE` (with `batch_id`, `student_type`) | Raw institution details as typed in the spreadsheet. |
| `kind` | `text` | `NOT NULL`, `CHECK` (`college`, `not_in_list`, `placeholder`) | Source category. |
| `student_type` | `text` | `NOT NULL`, `CHECK` (`freshman`, `transfer`, `other`, `unspecified`) | Enrollment classification. |
| `student_count` | `integer` | `NOT NULL`, `CHECK` (`>= 1`) | Number of enrolled SIUE students. |
| `created_at`, `created_by` | `timestamptz`, `text` | `now()`, JWT email | Upload audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

---

### Admin, Roles & System Logs

#### `public.user_roles`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `user_id` | `uuid` | **PK**, `NOT NULL` | Matches `auth.users.id`. |
| `email` | `text` | | User email address. |
| `role` | `text` | `'viewer'`, `CHECK` (`admin`, `editor`, `viewer`) | Access control level. |
| `created_at`, `updated_at`, `updated_by` | `timestamptz`, `text` | `now()` | Role assignment audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |

#### `public.role_changes`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `change_id` | `bigint` | **PK**, `IDENTITY` | Auto-incrementing log ID. |
| `changed_at` | `timestamptz` | `now()`, `NOT NULL` | Timestamp of the change. |
| `changed_by`, `changed_by_email` | `uuid`, `text` | | Admin who performed the change. |
| `user_id`, `email` | `uuid`, `text` | `NOT NULL` (on `user_id`) | Target user whose role changed. |
| `old_role`, `new_role` | `text` | `NOT NULL` (on `new_role`) | Previous and updated role values. |
| `old_archived`, `new_archived` | `boolean` | `NOT NULL` (on `new_archived`) | Previous and updated archive status. |

#### `public.bug_reports`

| Column | Type | Constraints / Default | Description |
| :--- | :--- | :--- | :--- |
| `report_id` | `uuid` | **PK**, `gen_random_uuid()` | Unique ticket ID. |
| `created_at` | `timestamptz` | `now()`, `NOT NULL` | Submission timestamp. |
| `reporter_id`, `reporter_email` | `uuid`, `text` | | User who submitted the bug. |
| `page`, `description` | `text` | `NOT NULL`, length checks | Route URL and issue details (1–5000 chars). |
| `user_agent`, `screen`, `app_version` | `text` | Length checks | Client environment diagnostics. |
| `status` | `text` | `'open'`, `CHECK` (`open`, `resolved`) | Ticket resolution state. |
| `resolved_at`, `resolved_by` | `timestamptz`, `text` | | Resolution audit trail. |
| `archived`, `archived_at`, `archived_by` | `boolean`, `timestamptz`, `text` | `false` | Soft-delete metadata. |
---

## 4. Developer Onboarding & System Rules

1. **Always Filter Out Archived Records:** Every frontend query on base tables **must** include WHERE archived = false unless building an admin recovery view (exception: pre-filtered views such as `siue_student_current_batches`, `siue_student_current`, and `siue_student_current_other` already exclude archived rows and do not expose an archived column).
2. **Use Built-In RPCs for Archiving & Batches:** Never write manual multi-table `UPDATE` queries to archive/restore schools, contacts, or import batches—call the RPC functions listed in Section 7.
3. **Negative IDs Are Intentional Legacy Artifacts:** `district_id`, `staff_id`, and `event_id` contain negative integers (e.g., `-1042`) from the Illinois/Missouri data merge to prevent key collisions. Do not reject IDs `< 1`.
4. **Dual Staff-to-School Links:** Check both `public.contacts` (many-to-many join for shared staff) and `staff.school_worked_at` (primary assignment) when querying all personnel for a school.
5. **Strictly Ordered Data Seeding:** When inserting data from scratch, always load tables in exact dependency order:
   1. `state` (`IL`, `MO`)
   2. `county`
   3. `district`
   4. `schools`
   5. `staff`, `events`, `import_batches`, `siue_student_batches`
   6. `contacts`, `event_schools`, `programs`, `activities`, `siue_student_counts`, `siue_student_other_sources`
   7. `import_rows`

---

## 5. Local Setup Checklist

1. **Environment Variables:** Install Docker Desktop and the [Supabase CLI](https://supabase.com). Copy `.env.example` to `.env.local` and add your keys (**Supabase Dashboard > Project Settings > API**):
   ```env
   NEXT_PUBLIC_SUPABASE_URL=your-project-url
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-public-anon-key
   SUPABASE_SERVICE_ROLE_KEY=your-secret-service-role-key # Server/scrapers only!
   ```
2. **Start & Build Local DB:** Run `supabase start`, then execute the corrected SQL schema from **Section 2** in your local SQL Editor (`http://localhost:54323`).
3. **Grant Local Admin Access:** Sign up with any confirmed email locally (the `@siue.edu` signup hook is disabled; new accounts default to `'viewer'`), copy your User UUID from **Authentication > Users**, and run:
   ```sql
   INSERT INTO public.user_roles (user_id, email, role)
   VALUES ('paste-your-user-uuid-here', 'dev@example.com', 'admin');
   ```


---

## 6. Row Level Security (RLS) & Access Control

**RLS Status:** Enabled (`true`) on all 22 `public` tables.  
**Helper Functions:** Policies rely on `can_edit()` (`editor` or `admin`) and `is_admin()` (`admin`), plus MFA enforcement (`aal2`) via `app_role()`.
* **Table Privilege Hardening (Migration `021`):** Beyond RLS policies, `TRUNCATE`, `TRIGGER`, `REFERENCES`, and `DELETE` privileges are revoked from `authenticated` across all `public` tables (and default privileges for future tables), so deletes fail immediately with `42501 permission denied`. An internal `backup` schema holds 8 pre-migration snapshot tables (`015`–`025`) with zero API access.


| Table(s) | Read (`SELECT`) | Create / Edit (`INSERT` / `UPDATE`) | Hard Delete (`DELETE`) | Special Rules |
| :--- | :--- | :--- | :--- | :--- |
| **Core Data** (`schools`, `staff`, `events`, `contacts`, `event_schools`, `programs`, `activities`, `import_batches`, `county`, `district`, `state`) | All `{authenticated}` users (`USING (true)`) | Restricted to `can_edit()` (`editor`/`admin` with MFA `aal2`) | Blocked (`false`) | Use `archived = true` or RPCs instead of deleting rows. |
| **`import_rows`, `siue_student_batches`, `siue_student_counts`, `siue_student_other_sources`** | Restricted to `can_edit()` | Restricted to `can_edit()` | Blocked (`false`) | `viewer` accounts (and `aal1` editors) have zero access. |
| **`import_changes`, `directory_imports`, `directory_import_items`** | All `{authenticated}` users | Database functions only | Blocked | `import_batches` and `import_rows` are also written only through functions since 040 and 045. |
| **`bug_reports`** | Own reports (`reporter_id = auth.uid()`) or `is_admin()` | Any `{authenticated}` user (`INSERT`); `is_admin()` (`UPDATE`) | Blocked (`false`) | Auto-stamped via `stamp_bug_report` trigger. |
| **`user_roles`** | Own row or `is_admin()` | `user_id = auth.uid()` or `is_admin()` | Blocked (`false`) | Requires **MFA (`aal2`)**; role edits strictly guarded by `guard_role_change` trigger. |
| **`role_changes`** | Only `is_admin()` | System trigger only | Blocked (`false`) | Requires **MFA (`aal2`)**; immutable log (`refuse_log_edit`). |

---

## 7. Database Automation: Triggers, RPCs & Indexes

### Transactional RPC Functions (`supabase.rpc()`)
* **`archive_school(p_facility_key)` / `restore_school(p_facility_key)`**: Soft-deletes or restores a school along with its linked `contacts` and primary `staff`.
* **`archive_contact(p_staff_id)` / `restore_contact(p_staff_id)`**: Soft-deletes or restores a staff member and their `contacts` links.
* **`create_import_batch(…, p_new_event_name, p_replaces)`**: Atomically saves an attendance list: the `import_batches` header, up to 2,000 `activities`, its `import_rows`, the event typed on the screen, and (for a corrected file) the rollback of the import it replaces.
* **`change_import_batch`, `undo_import_change`, `change_import_row`, `set_import_row_removed`, `change_import_activity`, `remove_visitor_name`, `skip_import_link`** (040): Every edit to an import, each in one transaction and logged in `import_changes`.
* **`import_directory(…)`, `directory_import_blockers`, `roll_back_directory_import`, `restore_directory_import`** (042): Save, check, roll back and restore a school or contact upload.
* **`resolve_website_update(…)`** (043): Answers one value found by the scraper.
* **`archive_import_batch(p_batch_id)` / `restore_import_batch(p_batch_id)`**: Cascades soft-deletes or restores across `import_batches`, `activities`, `import_rows`, and the event the import created.
* **`set_event_schools(p_event_id, p_school_ids)`**: Atomically adds, restores, and soft-deletes participating schools for an event in `public.event_schools` (leaving `events.schools_involved` solely for the scraper's host school).
* **`attach_import_rows(p_batch_id, p_file_hash, p_rows)`**: Backfills line-item rows into `import_rows` (once) for batches created prior to migration `029` if the uploaded file's SHA-256 matches `import_batches.file_hash`.
* **`assigned_role()`**: Security-definer helper returning the caller's raw assigned role regardless of MFA (`aal1` vs. `aal2`), used by the frontend to route users to the 2FA screen.
* **`save_siue_student_batch(p_term, p_file_name, p_file_hash, p_row_count, p_counts, p_other)`**: Atomically saves a term snapshot of SIUE student counts (`siue_student_batches`, `siue_student_counts`, `siue_student_other_sources`), superseding older uploads for that term.
* **`archive_siue_student_batch(p_batch_id)` / `restore_siue_student_batch(p_batch_id)`**: Cascades soft-deletes or restores across `siue_student_batches`, `siue_student_counts`, and `siue_student_other_sources`.


### Active Triggers & Hooks
* **`stamp_import_record` (`activities`, `import_batches`, `import_rows`):** Stamps who and when from the sign-in, whatever the app sends (038; replaces `stamp_archive` and the two `stamp_activity_*` triggers there).
* **`guard_import_activity` & `follow_import_activity` (`activities`):** Keep an imported activity and its import in step (040).
* **`check_event_date` (`events`):** Refuses dates before 2000-01-01; a scraped event is saved without the bad date, which is listed in `scraper_skipped_dates` (039).
* **`protect_manual_edits` (`schools`, `staff`):** Automatically adds user-modified columns to `manual_fields` (when JWT claims exist) and blocks scrapers from overwriting locked fields, staging new values in `pending_scraped` instead.
* **`stamp_record_changes` (`schools`, `staff`):** Automatically stamps `updated_by` and `verified_by` from the user's JWT on update.
* **`stamp_archive` (all operational tables):** Auto-fills `archived_at` and `archived_by` when `archived` flips to `true`, and clears them when restored.
* **`guard_role_change` & `log_role_change` (`user_roles`):** Blocks non-admins from editing roles, blocks self-promotion, prevents removing the last active admin, and writes immutable logs to `role_changes` (protected by `refuse_log_edit`).
* **`guard_bulk_delete` (all operational tables):** Blocks any app `DELETE` affecting >100 rows.
* **Auth Hooks & Triggers (`add_viewer_role` & `app_role`):** Sign-up is open to any confirmed email (`hook_restrict_signup_to_siue` is disabled in Supabase Auth Hooks). `add_viewer_role` auto-inserts a `'viewer'` row into `user_roles` on registration, and `app_role()` enforces **MFA (`aal2`)** for `'editor'` and `'admin'` privileges.
* **`require_other_text` (`programs`, `activities`, `events`, `import_batches`):** Enforces non-blank text in `category_other`, `activity_type_other`, or `event_type_other` whenever type/category is inserted or updated to `'other'`, while letting archive/restore edits on older rows pass through.
* **`refuse_siue_student_edit` (`siue_student_batches`, `siue_student_counts`, `siue_student_other_sources`):** Blocks any `UPDATE` on saved SIUE student upload records except changing `archived`, `archived_at`, or `archived_by`.


### Custom Performance Indexes
* `activities_import_batch_id` on `activities (import_batch_id)`
* `bug_reports_created_at` on `bug_reports (created_at DESC)`
* `unique_event_external_id` on `events (external_id)`
* `import_batches_file_hash` on `import_batches (file_hash)`
* `import_batches_one_live_per_file` on `import_batches (file_hash) WHERE NOT archived` (unique, 041)
* `import_changes_batch_id` on `import_changes (batch_id, change_id DESC)`
* `directory_import_items_import_id` on `directory_import_items (import_id)`
* `idx_programs_school_id` on `programs (school_id)`
* `role_changes_user_id` on `role_changes (user_id, changed_at DESC)`
* `idx_staff_email_not_null` on `staff (email) WHERE email IS NOT NULL`
* `import_rows_batch_id` on `import_rows (batch_id)`
* `import_rows_activity_id` on `import_rows (activity_id)`
* `event_schools_school_id` on `event_schools (school_id)`
* `siue_student_batches_term` on `siue_student_batches (term, created_at DESC)`
* `siue_student_batches_file_hash` on `siue_student_batches (file_hash)`
* `siue_student_counts_school_id` on `siue_student_counts (school_id)`
* `siue_student_other_sources_batch_id` on `siue_student_other_sources (batch_id)`


---

## 8. Analytics Views (`public` Schema)

### Active Views: SIUE Student Counts (`security_invoker = true`)
Unlike the deprecated county views below, these three views are **actively queried by the app and Reports** to resolve each term's newest non-archived upload ("replace, don't add" snapshot model):
* **`public.siue_student_current_batches`**: Returns the newest non-archived batch per `term`.
* **`public.siue_student_current`**: Returns active school counts (`term`, `batch_id`, `school_id`, `student_type`, `student_count`) for each term's current batch.
* **`public.siue_student_current_other`**: Returns active counts for non-directory institutions (`college`, `not_in_list`, `placeholder`) for each term's current batch.
* **No `archived` Column:** These three views already filter out archived rows internally and do not expose an `archived` column—do **not** append `WHERE archived = false` when querying them.

> ** Deprecated — Do Not Use for App Counts:** Both views are kept in `public` for backward compatibility, **but nothing reads them anymore**. Their counts differ from the app's logic (e.g., `county_school_summary` ignores `staff.school_worked_at` when no `contacts` link exists, and `county_engagement_rate` misses `activities` and runs slowly due to `LIKE` matching). The frontend computes county metrics directly in `src/services/analyticsService.ts`.

Both reporting views live in `public`, automatically filter out `archived = true` records, and are exposed as read-only endpoints via the Supabase REST API (`supabase.from('view_name').select('*')`).

* **Verified Security Configuration:** Both views run with `WITH (security_invoker = true)` (enforcing underlying table RLS for the logged-in user) and have `SELECT` granted **only** to the `authenticated` role (`anon` access is revoked).

### 1. `public.county_engagement_rate`
Calculates county-level school engagement percentages per state.
* **Columns Returned:** `county_name`, `total_schools`, `engaged_schools`, `engagement_pct` (numeric rounded to 1 decimal), `state_code`.
* **Calculation Logic:** Counts active (`archived = false`) `schools` grouped by `(county_name, state_code)`. A school counts as engaged if it appears in at least one non-archived `events` row where `category IS DISTINCT FROM 'school_testing_date'`. *(Note: Outreach logged only in `public.activities` is not included in this percentage).*

### 2. `public.county_school_summary`
Provides high-level directory and activity totals per county and state.
* **Columns Returned:** `county_name`, `total_schools`, `verified_schools`, `total_contacts`, `total_events`, `total_programs`, `state_code`.
* **Calculation Logic:** Aggregates distinct counts per `(county_name, state_code)` across non-archived `schools`, verified schools (`is_verified = true`), active `contacts`, non-archived `events` (excluding `category = 'school_testing_date'`), and active, non-archived `programs` (`is_active = true`).

### Rebuild SQL (If Spinning Up From Scratch)
Run these definitions **after** creating `schools`, `contacts`, `events`, and `programs`:

```sql
CREATE OR REPLACE VIEW public.county_engagement_rate
WITH (security_invoker = true) AS
SELECT 
    county_name,
    total_schools,
    engaged_schools,
    CASE
        WHEN total_schools > 0 THEN round((engaged_schools::numeric / total_schools::numeric) * 100::numeric, 1)
        ELSE 0::numeric
    END AS engagement_pct,
    state_code
FROM (
    SELECT 
        s.county_name,
        s.state_code,
        count(*) AS total_schools,
        count(*) FILTER (
            WHERE EXISTS (
                SELECT 1
                FROM public.events e
                WHERE e.schools_involved LIKE ('%' || s.facility_key || '%')
                  AND e.category IS DISTINCT FROM 'school_testing_date'
                  AND NOT e.archived
            )
        ) AS engaged_schools
    FROM public.schools s
    WHERE NOT s.archived
    GROUP BY s.county_name, s.state_code
) sub
ORDER BY
    CASE
        WHEN total_schools > 0 THEN round((engaged_schools::numeric / total_schools::numeric) * 100::numeric, 1)
        ELSE 0::numeric
    END;

CREATE OR REPLACE VIEW public.county_school_summary
WITH (security_invoker = true) AS
SELECT 
    s.county_name,
    count(DISTINCT s.facility_key) AS total_schools,
    count(DISTINCT s.facility_key) FILTER (WHERE s.is_verified = true) AS verified_schools,
    count(DISTINCT c.staff_id) AS total_contacts,
    count(DISTINCT e.event_id) AS total_events,
    count(DISTINCT p.program_id) AS total_programs,
    s.state_code
FROM public.schools s
LEFT JOIN public.contacts c 
    ON c.school_id = s.facility_key 
    AND NOT c.archived
LEFT JOIN public.events e 
    ON e.schools_involved LIKE ('%' || s.facility_key || '%')
    AND e.category IS DISTINCT FROM 'school_testing_date'
    AND NOT e.archived
LEFT JOIN public.programs p 
    ON p.school_id = s.facility_key 
    AND p.is_active = true 
    AND NOT p.archived
WHERE NOT s.archived
GROUP BY s.county_name, s.state_code
ORDER BY s.county_name, s.state_code;

REVOKE ALL ON public.county_engagement_rate FROM anon;
REVOKE ALL ON public.county_school_summary FROM anon;
GRANT SELECT ON public.county_engagement_rate TO authenticated;
GRANT SELECT ON public.county_school_summary TO authenticated;
```

### Maintenance Rules for Views
* **Updating Views:** Use `CREATE OR REPLACE VIEW` only if keeping the exact same column names, types, and order. To rename, reorder, or remove an existing column, run `DROP VIEW public.view_name;` first, recreate it, and re-apply the `REVOKE`/`GRANT` statements above.
* **Modifying Base Columns:** Postgres blocks dropping or changing types on `schools.facility_key`, `schools.county_name`, `schools.state_code`, `schools.is_verified`, `events.schools_involved`, or `events.category` while these views exist. Drop the views first, alter the table, and recreate them.
* **Substring Join Caveat:** Both views match schools to events using `LIKE '%' || s.facility_key || '%'` because `events.schools_involved` can contain multiple keys. Keep `facility_key` values distinct so one key cannot appear as a substring inside another.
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
* Updated 2026.12.8