\# Database Architecture & Schema Documentation

\*\*Database Engine:\*\* PostgreSQL (Hosted on Supabase)    
\*\*Scope:\*\* Multi-State School & Outreach Management (Illinois & Missouri)    
\*\*Total Tables:\*\* 14 (\`public\` schema)

\---

\#\# Important Note on Supabase Schema Exports  
If you export the SQL schema directly from the Supabase Table Editor UI, it will display two visual quirks:  
1\. \*\*Split Composite Keys:\*\* Supabase renders multi-column foreign keys (\`county\_name, state\_code\`) on \`district\` and \`schools\` as two separate, duplicate-named constraints.  
2\. \*\*Array Syntax:\*\* Supabase outputs \`ARRAY\` instead of standard PostgreSQL \`text\[\]\`.

\*\*Do not use raw UI dumps to rebuild the database.\*\* Always refer to the corrected SQL definitions in Section 2 of this document.

\---

\#\# 1\. Architecture & Entity Relationships

\`\`\`mermaid  
erDiagram  
    %% \==========================================  
    %% RELATIONSHIPS  
    %% \==========================================  
    state \|\|--o{ county : "contains"  
    state \|\|--o{ schools : "denormalized link"  
    county \|\|--o{ district : "contains (composite)"  
    county \|\|--o{ schools : "contains (composite)"  
    district \|\|--o{ schools : "manages"

    schools \|\|--o{ staff : "employs (primary)"  
    schools \|\|--o{ contacts : "has"  
    staff \|\|--o{ contacts : "linked via"

    schools \|\|--o{ events : "hosts"  
    schools \|\|--o{ programs : "offers"  
    schools \|\|--o{ activities : "tracks"  
    schools \|\|--o{ import\_rows : "matched in"

    events \|\|--o{ activities : "logged in"  
    import\_batches \|\|--o{ activities : "bulk creates"  
    import\_batches \|\|--o{ import\_rows : "contains raw"  
    activities \|\|--o{ import\_rows : "generated from"

    %% \==========================================  
    %% 1\. GEOGRAPHY & LOOKUP TABLES  
    %% \==========================================  
    state {  
        text state\_code PK  
        text state\_name  
    }

    county {  
        text county\_name PK  
        text state\_code PK, FK  
    }

    district {  
        int district\_id PK  
        text district\_name  
        text county\_name FK  
        text state\_code FK  
    }

    %% \==========================================  
    %% 2\. CORE ENTITIES  
    %% \==========================================  
    schools {  
        text facility\_key PK  
        text name  
        int district\_id FK  
        text county\_name FK  
        text state\_code FK  
        boolean is\_verified  
        text verified\_by  
        text updated\_by  
        boolean archived  
    }

    staff {  
        int staff\_id PK  
        text name  
        text email  
        text job\_name  
        text school\_worked\_at FK  
        boolean is\_verified  
        text verified\_by  
        text updated\_by  
        boolean archived  
    }

    events {  
        int event\_id PK  
        text fair\_name  
        text event\_type  
        text schools\_involved FK  
        date date  
        boolean archived  
    }

    %% \==========================================  
    %% 3\. RELATIONAL, BATCH & ACTIVITY TABLES  
    %% \==========================================  
    contacts {  
        text school\_id PK, FK  
        int staff\_id PK, FK  
        boolean archived  
    }

    programs {  
        uuid program\_id PK  
        text school\_id FK  
        text name  
        text category  
        boolean archived  
    }

    activities {  
        uuid activity\_id PK  
        text school\_id FK  
        int event\_id FK  
        uuid import\_batch\_id FK  
        text activity\_type  
        date date  
        boolean archived  
    }

    import\_batches {  
        uuid batch\_id PK  
        text file\_name  
        text file\_hash  
        int row\_count  
        text activity\_type  
        boolean archived  
    }

    import\_rows {  
        bigint row\_id PK  
        uuid batch\_id FK  
        int row\_number  
        text school\_id FK  
        uuid activity\_id FK  
        int visitors  
        boolean archived  
    }

    %% \==========================================  
    %% 4\. ADMIN & SYSTEM LOGS  
    %% \==========================================  
    user\_roles {  
        uuid user\_id PK  
        text email  
        text role  
        boolean archived  
    }

    role\_changes {  
        bigint change\_id PK  
        uuid user\_id  
        text old\_role  
        text new\_role  
    }

    bug\_reports {  
        uuid report\_id PK  
        text page  
        text status  
        boolean archived  
    }

    %% \==========================================  
    %% 5\. ANALYTICS VIEWS (READ-ONLY)  
    %% \==========================================  
    county\_engagement\_rate {  
        text county\_name  
        text state\_code  
        bigint total\_schools  
        bigint engaged\_schools  
        numeric engagement\_pct  
    }

    county\_school\_summary {  
        text county\_name  
        text state\_code  
        bigint total\_schools  
        bigint verified\_schools  
        bigint total\_contacts  
        bigint total\_events  
        bigint total\_programs  
    }  
\`\`\`

\#\#\# Key Design Decisions  
\* \*\*Composite County Keys:\*\* \`county\` uses \`(county\_name, state\_code)\` so shared county names (e.g., Jefferson County in IL and MO) never collide.  
\* \*\*Denormalized State Codes:\*\* \`state\_code\` is stored directly on \`schools\` to allow fast single-table state filtering without joins.  
\* \*\*Soft Deletes:\*\* Records use \`archived\` (\`boolean\`), \`archived\_at\`, and \`archived\_by\` instead of hard deletes.  
\* \*\*Scraper Protection:\*\* \`schools\` and \`staff\` track \`manual\_fields\` (\`text\[\]\`) and \`pending\_scraped\` (\`jsonb\`) so scrapers never overwrite human edits.

\---

\#\# 2\. Clean SQL Schema (Corrected & Ordered)

\`\`\`sql  
\-- \========================================================  
\-- 1\. GEOGRAPHY & LOOKUP TABLES  
\-- \========================================================

CREATE TABLE public.state (  
  state\_code text NOT NULL,  
  state\_name text NOT NULL,  
  CONSTRAINT state\_pkey PRIMARY KEY (state\_code)  
);

CREATE TABLE public.county (  
  county\_name text NOT NULL,  
  state\_code text NOT NULL,  
  CONSTRAINT county\_pkey PRIMARY KEY (county\_name, state\_code),  
  CONSTRAINT county\_state\_code\_fkey FOREIGN KEY (state\_code) REFERENCES public.state(state\_code)  
);

CREATE TABLE public.district (  
  district\_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,  
  district\_name text,  
  county\_name text,  
  state\_code text NOT NULL,  
  CONSTRAINT district\_pkey PRIMARY KEY (district\_id),  
  CONSTRAINT district\_county\_composite\_fkey FOREIGN KEY (county\_name, state\_code) REFERENCES public.county(county\_name, state\_code)  
);

\-- \========================================================  
\-- 2\. CORE ENTITIES & TRACKING  
\-- \========================================================

CREATE TABLE public.schools (  
  facility\_key text NOT NULL UNIQUE,  
  name text NOT NULL,  
  district\_id integer,  
  phone text,  
  address text,  
  class\_size integer,  
  rating numeric,  
  type\_of\_school text,  
  admin text,  
  city text,  
  zipcode text,  
  grades\_served text,  
  website text,  
  county\_name text,  
  state\_code text NOT NULL,  
  is\_scraped boolean DEFAULT false,  
  is\_active boolean DEFAULT true,  
  notes text,  
  created\_at timestamp with time zone DEFAULT now(),  
  updated\_at timestamp with time zone DEFAULT now(),  
  updated\_by text,  
  enrollment integer,  
  grade\_range text,  
  data\_source text DEFAULT 'manual'::text,  
  is\_verified boolean DEFAULT false,  
  verified\_by text,  
  last\_verified\_at timestamp with time zone,  
  priority\_tier text DEFAULT 'standard'::text,  
  manual\_fields text\[\] NOT NULL DEFAULT '{}'::text\[\],  
  pending\_scraped jsonb NOT NULL DEFAULT '{}'::jsonb,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  last\_scraped\_at timestamp with time zone,  
  source\_status text CHECK (source\_status IS NULL OR (source\_status \= ANY (ARRAY\['working'::text, 'broken'::text, 'not\_found'::text\]))),  
  source\_checked\_at timestamp with time zone,  
  missed\_runs integer NOT NULL DEFAULT 0 CHECK (missed\_runs \>= 0),  
  missing\_since timestamp with time zone,  
  website\_override text CHECK (website\_override IS NULL OR website\_override \~\* '^https?://\[^\[:space:\]\]+\\\$'::text),  
  staff\_page\_override text CHECK (staff\_page\_override IS NULL OR staff\_page\_override \~\* '^https?://\[^\[:space:\]\]+\\\$'::text),  
  CONSTRAINT schools\_pkey PRIMARY KEY (facility\_key),  
  CONSTRAINT schools\_district\_id\_fkey FOREIGN KEY (district\_id) REFERENCES public.district(district\_id),  
  CONSTRAINT schools\_state\_code\_fkey FOREIGN KEY (state\_code) REFERENCES public.state(state\_code),  
  CONSTRAINT schools\_county\_composite\_fkey FOREIGN KEY (county\_name, state\_code) REFERENCES public.county(county\_name, state\_code)  
);

CREATE TABLE public.staff (  
  staff\_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,  
  name text NOT NULL,  
  phone text,  
  email text,  
  job\_name text,  
  school\_worked\_at text,  
  is\_scraped boolean DEFAULT false,  
  is\_active boolean DEFAULT true,  
  notes text,  
  created\_at timestamp with time zone DEFAULT now(),  
  updated\_at timestamp with time zone DEFAULT now(),  
  updated\_by text,  
  data\_source text DEFAULT 'manual'::text,  
  is\_verified boolean DEFAULT false,  
  verified\_by text,  
  last\_verified\_at timestamp with time zone,  
  manual\_fields text\[\] NOT NULL DEFAULT '{}'::text\[\],  
  pending\_scraped jsonb NOT NULL DEFAULT '{}'::jsonb,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  last\_scraped\_at timestamp with time zone,  
  missed\_runs integer NOT NULL DEFAULT 0 CHECK (missed\_runs \>= 0),  
  missing\_since timestamp with time zone,  
  scraper\_score numeric CHECK (scraper\_score IS NULL OR scraper\_score \>= 0::numeric),  
  scraper\_score\_at timestamp with time zone,  
  CONSTRAINT staff\_pkey PRIMARY KEY (staff\_id),  
  CONSTRAINT staff\_info\_school\_worked\_at\_fkey FOREIGN KEY (school\_worked\_at) REFERENCES public.schools(facility\_key)  
);

CREATE TABLE public.events (  
  event\_id integer GENERATED ALWAYS AS IDENTITY NOT NULL,  
  schools\_involved text,  
  location text,  
  time time without time zone,  
  date date,  
  attendance integer,  
  is\_scraped boolean DEFAULT false,  
  external\_id text UNIQUE,  
  fair\_name text,  
  category text,  
  event\_type text CHECK (event\_type IS NULL OR (event\_type \= ANY (ARRAY\['outreach\_fair'::text, 'campus\_visit'::text, 'recruitment\_event'::text, 'summer\_camp'::text, 'workshop'::text, 'other'::text\]))),  
  event\_type\_other text,  
  created\_at timestamp with time zone DEFAULT now(),  
  updated\_at timestamp with time zone DEFAULT now(),  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT events\_pkey PRIMARY KEY (event\_id),  
  CONSTRAINT events\_schools\_involved\_fkey FOREIGN KEY (schools\_involved) REFERENCES public.schools(facility\_key)  
);

\-- \========================================================  
\-- 3\. RELATIONAL, BATCH & ACTIVITY TABLES  
\-- \========================================================

CREATE TABLE public.contacts (  
  school\_id text NOT NULL,  
  staff\_id integer NOT NULL,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT contacts\_pkey PRIMARY KEY (school\_id, staff\_id),  
  CONSTRAINT contacts\_staff\_id\_fkey FOREIGN KEY (staff\_id) REFERENCES public.staff(staff\_id),  
  CONSTRAINT contacts\_school\_id\_fkey FOREIGN KEY (school\_id) REFERENCES public.schools(facility\_key)  
);

CREATE TABLE public.import\_batches (  
  batch\_id uuid NOT NULL DEFAULT gen\_random\_uuid(),  
  file\_name text NOT NULL,  
  file\_hash text NOT NULL CHECK (file\_hash \~ '^\[0-9a-f\]{64}\\\$'::text),  
  row\_count integer NOT NULL CHECK (row\_count \>= 0),  
  activity\_type text NOT NULL,  
  activity\_type\_other text,  
  activity\_date date NOT NULL,  
  description text NOT NULL DEFAULT ''::text,  
  event\_id integer,  
  created\_at timestamp with time zone NOT NULL DEFAULT now(),  
  created\_by text DEFAULT (auth.jwt() \-\>\> 'email'::text),  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT import\_batches\_pkey PRIMARY KEY (batch\_id)  
);

CREATE TABLE public.activities (  
  activity\_id uuid NOT NULL DEFAULT gen\_random\_uuid(),  
  school\_id text,  
  contact\_id text,  
  event\_id integer,  
  activity\_type text NOT NULL,  
  activity\_type\_other text,  
  date date NOT NULL,  
  description text NOT NULL DEFAULT ''::text,  
  outcome text,  
  import\_batch\_id uuid,  
  attendee\_count integer CHECK (attendee\_count IS NULL OR attendee\_count \>= 1),  
  created\_at timestamp with time zone DEFAULT now(),  
  created\_by text,  
  updated\_at timestamp with time zone,  
  updated\_by text,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT activities\_pkey PRIMARY KEY (activity\_id),  
  CONSTRAINT activities\_school\_id\_fkey FOREIGN KEY (school\_id) REFERENCES public.schools(facility\_key),  
  CONSTRAINT activities\_event\_id\_fkey FOREIGN KEY (event\_id) REFERENCES public.events(event\_id),  
  CONSTRAINT activities\_import\_batch\_id\_fkey FOREIGN KEY (import\_batch\_id) REFERENCES public.import\_batches(batch\_id)  
);

CREATE TABLE public.import\_rows (  
  row\_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,  
  batch\_id uuid NOT NULL,  
  row\_number integer NOT NULL CHECK (row\_number \>= 1),  
  school\_as\_typed text NOT NULL DEFAULT ''::text,  
  city\_as\_typed text NOT NULL DEFAULT ''::text,  
  state\_as\_typed text NOT NULL DEFAULT ''::text,  
  school\_id text,  
  activity\_id uuid,  
  visitors integer CHECK (visitors IS NULL OR visitors \>= 1),  
  visitor\_name text,  
  created\_at timestamp with time zone NOT NULL DEFAULT now(),  
  created\_by text DEFAULT (auth.jwt() \-\>\> 'email'::text),  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT import\_rows\_pkey PRIMARY KEY (row\_id),  
  CONSTRAINT import\_rows\_activity\_id\_fkey FOREIGN KEY (activity\_id) REFERENCES public.activities(activity\_id),  
  CONSTRAINT import\_rows\_batch\_id\_fkey FOREIGN KEY (batch\_id) REFERENCES public.import\_batches(batch\_id),  
  CONSTRAINT import\_rows\_school\_id\_fkey FOREIGN KEY (school\_id) REFERENCES public.schools(facility\_key)  
);

CREATE TABLE public.programs (  
  program\_id uuid NOT NULL DEFAULT gen\_random\_uuid(),  
  school\_id text NOT NULL,  
  name text NOT NULL,  
  category text NOT NULL,  
  category\_other text,  
  description text,  
  is\_active boolean DEFAULT true,  
  created\_at timestamp with time zone DEFAULT now(),  
  updated\_at timestamp with time zone DEFAULT now(),  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT programs\_pkey PRIMARY KEY (program\_id),  
  CONSTRAINT programs\_school\_id\_fkey FOREIGN KEY (school\_id) REFERENCES public.schools(facility\_key)  
);

\-- \========================================================  
\-- 4\. ADMIN, ROLES & SYSTEM LOGS  
\-- \========================================================

CREATE TABLE public.user\_roles (  
  user\_id uuid NOT NULL,  
  email text,  
  role text NOT NULL DEFAULT 'viewer'::text CHECK (role \= ANY (ARRAY\['admin'::text, 'editor'::text, 'viewer'::text\])),  
  created\_at timestamp with time zone NOT NULL DEFAULT now(),  
  updated\_at timestamp with time zone,  
  updated\_by text,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT user\_roles\_pkey PRIMARY KEY (user\_id)  
);

CREATE TABLE public.role\_changes (  
  change\_id bigint GENERATED ALWAYS AS IDENTITY NOT NULL,  
  changed\_at timestamp with time zone NOT NULL DEFAULT now(),  
  changed\_by uuid,  
  changed\_by\_email text,  
  user\_id uuid NOT NULL,  
  email text,  
  old\_role text,  
  new\_role text NOT NULL,  
  old\_archived boolean,  
  new\_archived boolean NOT NULL,  
  CONSTRAINT role\_changes\_pkey PRIMARY KEY (change\_id)  
);

CREATE TABLE public.bug\_reports (  
  report\_id uuid NOT NULL DEFAULT gen\_random\_uuid(),  
  created\_at timestamp with time zone NOT NULL DEFAULT now(),  
  reporter\_id uuid,  
  reporter\_email text,  
  page text NOT NULL CHECK (length(page) \<= 500),  
  description text NOT NULL CHECK (length(btrim(description)) \>= 1 AND length(btrim(description)) \<= 5000),  
  user\_agent text CHECK (length(user\_agent) \<= 1000),  
  screen text CHECK (length(screen) \<= 50),  
  app\_version text CHECK (length(app\_version) \<= 100),  
  status text NOT NULL DEFAULT 'open'::text CHECK (status \= ANY (ARRAY\['open'::text, 'resolved'::text\])),  
  resolved\_at timestamp with time zone,  
  resolved\_by text,  
  archived boolean NOT NULL DEFAULT false,  
  archived\_at timestamp with time zone,  
  archived\_by text,  
  CONSTRAINT bug\_reports\_pkey PRIMARY KEY (report\_id)  
);  
\`\`\`  
\---

\#\# 3\. Data Dictionary

\#\#\# Geography & Lookup Tables

\#\#\#\# \`public.state\`

\| Column \| Type \| Constraints \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`state\_code\` \| \`text\` \| \*\*PK\*\*, \`NOT NULL\` \| Two-letter state abbreviation (\`'IL'\`, \`'MO'\`). \|  
\| \`state\_name\` \| \`text\` \| \`NOT NULL\` \| Full state name (\`'Illinois'\`, \`'Missouri'\`). \|

\#\#\#\# \`public.county\`

\| Column \| Type \| Constraints \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`county\_name\` \| \`text\` \| \*\*PK\*\*, \`NOT NULL\` \| Name of the county. \|  
\| \`state\_code\` \| \`text\` \| \*\*PK\*\*, \*\*FK\*\*, \`NOT NULL\` \| Links to \`state.state\_code\`. \|

\#\#\#\# \`public.district\`

\| Column \| Type \| Constraints \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`district\_id\` \| \`integer\` \| \*\*PK\*\*, \`IDENTITY\` \| Auto-incrementing unique ID. \|  
\| \`district\_name\` \| \`text\` \| \| Official name of the school district. \|  
\| \`county\_name\` \| \`text\` \| \*\*FK\*\* (Composite) \| Paired with \`state\_code\` to reference \`county\`. \|  
\| \`state\_code\` \| \`text\` \| \*\*FK\*\* (Composite), \`NOT NULL\` \| Paired with \`county\_name\` to reference \`county\`. \|

\---

\#\#\# Core Entities & Scraper Tracking

\#\#\#\# \`public.schools\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`facility\_key\` \| \`text\` \| \*\*PK\*\*, \`UNIQUE\`, \`NOT NULL\` \| Custom unique string identifier for the school. \|  
\| \`name\` \| \`text\` \| \`NOT NULL\` \| School name. \|  
\| \`district\_id\` \| \`integer\` \| \*\*FK\*\* \| Links to \`district.district\_id\`. \|  
\| \`county\_name\` \| \`text\` \| \*\*FK\*\* (Composite) \| Paired with \`state\_code\` to reference \`county\`. \|  
\| \`state\_code\` \| \`text\` \| \*\*FK\*\* (Direct & Composite), \`NOT NULL\` \| Links to \`state\` and \`county\`. \|  
\| \`address\`, \`city\`, \`zipcode\` \| \`text\` \| \| Physical location details. \|  
\| \`phone\`, \`website\` \| \`text\` \| \| Contact info and primary URL. \|  
\| \`type\_of\_school\`, \`admin\` \| \`text\` \| \| School classification and primary administrator. \|  
\| \`grades\_served\`, \`grade\_range\` \| \`text\` \| \| Grade levels offered. \|  
\| \`class\_size\`, \`enrollment\` \| \`integer\` \| \| Student population metrics. \|  
\| \`rating\` \| \`numeric\` \| \| School rating score. \|  
\| \`priority\_tier\` \| \`text\` \| \`'standard'\` \| Outreach priority ranking. \|  
\| \`data\_source\` \| \`text\` \| \`'manual'\` \| Origin of the record (\`'manual'\` or scraper name). \|  
\| \`is\_scraped\`, \`is\_verified\` \| \`boolean\` \| \`false\` \| Verification flags. \|  
\| \`is\_active\` \| \`boolean\` \| \`true\` \| Operational status of the school. \|  
\| \`manual\_fields\` \| \`text\[\]\` \| \`'{}'\` \| Columns locked from scraper overwrites. \|  
\| \`pending\_scraped\` \| \`jsonb\` \| \`'{}'\` \| Staged scraper updates awaiting human review. \|  
\| \`source\_status\` \| \`text\` \| \`CHECK\` (\`working\`, \`broken\`, \`not\_found\`) \| Health status of the school's scraped URL. \|  
\| \`missed\_runs\` \| \`integer\` \| \`0\` (\`\>= 0\`) \| Consecutive failed scraper runs. \|  
\| \`website\_override\`, \`staff\_page\_override\` \| \`text\` \| \`CHECK\` (Valid HTTP/HTTPS URL) \| Manual URLs used when auto-discovery fails. \|  
\| \`notes\` \| \`text\` \| \| General internal notes. \|  
\| \`created\_at\`, \`updated\_at\`, \`last\_verified\_at\`, \`last\_scraped\_at\`, \`source\_checked\_at\`, \`missing\_since\` \| \`timestamptz\` \| \`now()\` (on \`created\_at\`/\`updated\_at\`) \| Lifecycle and scraper audit timestamps. \|  
\| \`updated\_by\`, \`verified\_by\` \| \`text\` \| Auto-stamped \| Email of user who last edited or verified the record. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.staff\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`staff\_id\` \| \`integer\` \| \*\*PK\*\*, \`IDENTITY\` \| Auto-incrementing unique ID. \|  
\| \`name\` \| \`text\` \| \`NOT NULL\` \| Full name of the staff member. \|  
\| \`phone\`, \`email\`, \`job\_name\` \| \`text\` \| \| Contact info and job title. \|  
\| \`school\_worked\_at\` \| \`text\` \| \*\*FK\*\* \| Primary school (\`schools.facility\_key\`). \|  
\| \`data\_source\` \| \`text\` \| \`'manual'\` \| Origin of the record. \|  
\| \`is\_scraped\`, \`is\_verified\` \| \`boolean\` \| \`false\` \| Verification flags. \|  
\| \`is\_active\` \| \`boolean\` \| \`true\` \| Active employment status. \|  
\| \`manual\_fields\`, \`pending\_scraped\` \| \`text\[\]\`, \`jsonb\` \| \`'{}'\` \| Scraper lock and staging fields. \|  
\| \`missed\_runs\`, \`missing\_since\` \| \`integer\`, \`timestamptz\` \| \`0\` \| Tracks if staff disappears from school site. \|  
\| \`scraper\_score\`, \`scraper\_score\_at\` \| \`numeric\`, \`timestamptz\` \| \`\>= 0\` \| Confidence score from scraper parsing. \|  
\| \`notes\`, \`created\_at\`, \`updated\_at\`, \`last\_verified\_at\`, \`last\_scraped\_at\` \| \`text\`, \`timestamptz\` \| \| Notes and lifecycle timestamps. \|  
\| \`updated\_by\`, \`verified\_by\` \| \`text\` \| Auto-stamped \| Email of user who last edited or verified the record. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.events\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`event\_id\` \| \`integer\` \| \*\*PK\*\*, \`IDENTITY\` \| Auto-incrementing unique ID. \|  
\| \`fair\_name\`, \`category\` \| \`text\` \| \| Event title and legacy classification. \|  
\| \`event\_type\` \| \`text\` \| \`CHECK\` (\`outreach\_fair\`, \`campus\_visit\`, \`recruitment\_event\`, \`summer\_camp\`, \`workshop\`, \`other\`) \| Standardized event type. \|  
\| \`event\_type\_other\` \| \`text\` \| \| Custom label when \`event\_type \= 'other'\`. \|  
\| \`schools\_involved\` \| \`text\` \| \*\*FK\*\* \| Links to \`schools.facility\_key\`. \|  
\| \`location\` \| \`text\` \| \| Physical or virtual venue. \|  
\| \`date\`, \`time\` \| \`date\`, \`time\` \| \| Scheduled date and start time. \|  
\| \`attendance\` \| \`integer\` \| \| Headcount metric. \|  
\| \`external\_id\` \| \`text\` \| \`UNIQUE\` \| Deduplication key for external event feeds. \|  
\| \`is\_scraped\` \| \`boolean\` \| \`false\` \| Indicates if event was auto-ingested. \|  
\| \`created\_at\`, \`updated\_at\` \| \`timestamptz\` \| \`now()\` \| Lifecycle timestamps. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|  
\#\#\# Relational, Batch & Activity Tables

\#\#\#\# \`public.contacts\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`school\_id\` \| \`text\` \| \*\*PK\*\*, \*\*FK\*\*, \`NOT NULL\` \| Links to \`schools.facility\_key\`. \|  
\| \`staff\_id\` \| \`integer\` \| \*\*PK\*\*, \*\*FK\*\*, \`NOT NULL\` \| Links to \`staff.staff\_id\`. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.import\_batches\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`batch\_id\` \| \`uuid\` \| \*\*PK\*\*, \`gen\_random\_uuid()\` \| Unique batch identifier. \|  
\| \`file\_name\` \| \`text\` \| \`NOT NULL\` \| Original uploaded file name. \|  
\| \`file\_hash\` \| \`text\` \| \`NOT NULL\`, \`CHECK\` (64-char hex) \| SHA-256 hash to prevent duplicate uploads. \|  
\| \`row\_count\` \| \`integer\` \| \`NOT NULL\`, \`CHECK\` (\`\>= 0\`) \| Number of rows processed. \|  
\| \`activity\_type\`, \`activity\_type\_other\` \| \`text\` \| \`NOT NULL\` (on \`activity\_type\`) \| Outreach type (and custom text if \`'other'\`). \|  
\| \`activity\_date\`, \`description\` \| \`date\`, \`text\` \| \`NOT NULL\` \| Default date and notes applied to the batch. \|  
\| \`event\_id\` \| \`integer\` \| \| Associated event ID (if applicable). \|  
\| \`created\_at\`, \`created\_by\` \| \`timestamptz\`, \`text\` \| \`now()\`, JWT email \| Audit trail of uploader. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.import\_rows\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`row\_id\` \| \`bigint\` \| \*\*PK\*\*, \`IDENTITY\` \| Auto-incrementing unique line-item ID. \|  
\| \`batch\_id\` \| \`uuid\` \| \*\*FK\*\*, \`NOT NULL\` \| Links to \`import\_batches.batch\_id\`. \|  
\| \`row\_number\` \| \`integer\` \| \`NOT NULL\`, \`CHECK\` (\`\>= 1\`) \| Original 1-based line number from the CSV. \|  
\| \`school\_as\_typed\`, \`city\_as\_typed\`, \`state\_as\_typed\` \| \`text\` \| \`NOT NULL\`, \`''\` \| Raw text values as originally typed in the file. \|  
\| \`school\_id\` \| \`text\` \| \*\*FK\*\* \| Matched \`schools.facility\_key\` (nullable). \|  
\| \`activity\_id\` \| \`uuid\` \| \*\*FK\*\* \| Links to generated \`activities.activity\_id\`. \|  
\| \`visitors\`, \`visitor\_name\` \| \`integer\`, \`text\` \| \`CHECK\` (\`visitors \>= 1\`) \| Optional visitor count and name from the row. \|  
\| \`created\_at\`, \`created\_by\` \| \`timestamptz\`, \`text\` \| \`now()\`, JWT email \| Upload audit trail. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.activities\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`activity\_id\` \| \`uuid\` \| \*\*PK\*\*, \`gen\_random\_uuid()\` \| Unique activity identifier. \|  
\| \`school\_id\` \| \`text\` \| \*\*FK\*\* \| Links to \`schools.facility\_key\`. \|  
\| \`event\_id\` \| \`integer\` \| \*\*FK\*\* \| Links to \`events.event\_id\`. \|  
\| \`import\_batch\_id\` \| \`uuid\` \| \*\*FK\*\* \| Links to \`import\_batches.batch\_id\` if bulk-imported. \|  
\| \`contact\_id\` \| \`text\` \| \| Identifier for the specific contact reached. \|  
\| \`activity\_type\`, \`activity\_type\_other\` \| \`text\` \| \`NOT NULL\` (on \`activity\_type\`) \| Outreach type (and custom text if \`'other'\`). \|  
\| \`date\`, \`description\`, \`outcome\` \| \`date\`, \`text\`, \`text\` \| \`NOT NULL\` (on \`date\`, \`description\`) \| Log date, notes, and outcome. \|  
\| \`attendee\_count\` \| \`integer\` \| \`CHECK\` (\`\>= 1\`) \| Number of attendees (for group activities). \|  
\| \`created\_at\`, \`created\_by\`, \`updated\_at\`, \`updated\_by\` \| \`timestamptz\`, \`text\` \| \`now()\` \| User audit trail. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.programs\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`program\_id\` \| \`uuid\` \| \*\*PK\*\*, \`gen\_random\_uuid()\` \| Unique program identifier. \|  
\| \`school\_id\` \| \`text\` \| \*\*FK\*\*, \`NOT NULL\` \| Links to \`schools.facility\_key\`. \|  
\| \`name\`, \`category\`, \`category\_other\` \| \`text\` \| \`NOT NULL\` (on \`name\`, \`category\`) \| Program title, category, and custom \`'other'\` text. \|  
\| \`description\` \| \`text\` \| \| Program summary. \|  
\| \`is\_active\` \| \`boolean\` \| \`true\` \| Current availability status. \|  
\| \`created\_at\`, \`updated\_at\` \| \`timestamptz\` \| \`now()\` \| Lifecycle timestamps. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\---

\#\#\# Admin, Roles & System Logs

\#\#\#\# \`public.user\_roles\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`user\_id\` \| \`uuid\` \| \*\*PK\*\*, \`NOT NULL\` \| Matches \`auth.users.id\`. \|  
\| \`email\` \| \`text\` \| \| User email address. \|  
\| \`role\` \| \`text\` \| \`'viewer'\`, \`CHECK\` (\`admin\`, \`editor\`, \`viewer\`) \| Access control level. \|  
\| \`created\_at\`, \`updated\_at\`, \`updated\_by\` \| \`timestamptz\`, \`text\` \| \`now()\` \| Role assignment audit trail. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|

\#\#\#\# \`public.role\_changes\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`change\_id\` \| \`bigint\` \| \*\*PK\*\*, \`IDENTITY\` \| Auto-incrementing log ID. \|  
\| \`changed\_at\` \| \`timestamptz\` \| \`now()\`, \`NOT NULL\` \| Timestamp of the change. \|  
\| \`changed\_by\`, \`changed\_by\_email\` \| \`uuid\`, \`text\` \| \| Admin who performed the change. \|  
\| \`user\_id\`, \`email\` \| \`uuid\`, \`text\` \| \`NOT NULL\` (on \`user\_id\`) \| Target user whose role changed. \|  
\| \`old\_role\`, \`new\_role\` \| \`text\` \| \`NOT NULL\` (on \`new\_role\`) \| Previous and updated role values. \|  
\| \`old\_archived\`, \`new\_archived\` \| \`boolean\` \| \`NOT NULL\` (on \`new\_archived\`) \| Previous and updated archive status. \|

\#\#\#\# \`public.bug\_reports\`

\| Column \| Type \| Constraints / Default \| Description \|  
\| :--- \| :--- \| :--- \| :--- \|  
\| \`report\_id\` \| \`uuid\` \| \*\*PK\*\*, \`gen\_random\_uuid()\` \| Unique ticket ID. \|  
\| \`created\_at\` \| \`timestamptz\` \| \`now()\`, \`NOT NULL\` \| Submission timestamp. \|  
\| \`reporter\_id\`, \`reporter\_email\` \| \`uuid\`, \`text\` \| \| User who submitted the bug. \|  
\| \`page\`, \`description\` \| \`text\` \| \`NOT NULL\`, length checks \| Route URL and issue details (1–5000 chars). \|  
\| \`user\_agent\`, \`screen\`, \`app\_version\` \| \`text\` \| Length checks \| Client environment diagnostics. \|  
\| \`status\` \| \`text\` \| \`'open'\`, \`CHECK\` (\`open\`, \`resolved\`) \| Ticket resolution state. \|  
\| \`resolved\_at\`, \`resolved\_by\` \| \`timestamptz\`, \`text\` \| \| Resolution audit trail. \|  
\| \`archived\`, \`archived\_at\`, \`archived\_by\` \| \`boolean\`, \`timestamptz\`, \`text\` \| \`false\` \| Soft-delete metadata. \|  
\---

\#\# 4\. Developer Onboarding & System Rules

1\. \*\*Always Filter Out Archived Records:\*\* Every frontend query and API endpoint \*\*must\*\* include \`WHERE archived \= false\` unless building an admin recovery view.  
2\. \*\*Use Built-In RPCs for Archiving & Batches:\*\* Never write manual multi-table \`UPDATE\` queries to archive/restore schools, contacts, or import batches—call the RPC functions listed in Section 7\.  
3\. \*\*Negative IDs Are Intentional Legacy Artifacts:\*\* \`district\_id\`, \`staff\_id\`, and \`event\_id\` contain negative integers (e.g., \`-1042\`) from the Illinois/Missouri data merge to prevent key collisions. Do not reject IDs \`\< 1\`.  
4\. \*\*Dual Staff-to-School Links:\*\* Check both \`public.contacts\` (many-to-many join for shared staff) and \`staff.school\_worked\_at\` (primary assignment) when querying all personnel for a school.  
5\. \*\*Strictly Ordered Data Seeding:\*\* When inserting data from scratch, always load tables in exact dependency order:  
   1\. \`state\` (\`IL\`, \`MO\`)  
   2\. \`county\`  
   3\. \`district\`  
   4\. \`schools\`  
   5\. \`staff\`, \`events\`, \`import\_batches\`  
   6\. \`contacts\`, \`programs\`, \`activities\`  
   7\. \`import\_rows\`

\---

\#\# 5\. Local Setup Checklist

1\. \*\*Environment Variables:\*\* Install Docker Desktop and the \[Supabase CLI\](https\://supabase.com). Copy \`.env.example\` to \`.env.local\` and add your keys (\*\*Supabase Dashboard \> Project Settings \> API\*\*):  
   \`\`\`env  
   NEXT\_PUBLIC\_SUPABASE\_URL=your-project-url  
   NEXT\_PUBLIC\_SUPABASE\_ANON\_KEY=your-public-anon-key  
   SUPABASE\_SERVICE\_ROLE\_KEY=your-secret-service-role-key \# Server/scrapers only\!  
   \`\`\`  
2\. \*\*Start & Build Local DB:\*\* Run \`supabase start\`, then execute the corrected SQL schema from \*\*Section 2\*\* in your local SQL Editor (\`http\://localhost:54323\`).  
3\. \*\*Grant Local Admin Access:\*\* Sign up with an \`@siue.edu\` test email locally, copy your User UUID from \*\*Authentication \> Users\*\*, and run:  
   \`\`\`sql  
   INSERT INTO public.user\_roles (user\_id, email, role)  
   VALUES ('paste-your-user-uuid-here', 'dev@siue.edu', 'admin');  
   \`\`\`

\---

\#\# 6\. Row Level Security (RLS) & Access Control

\*\*RLS Status:\*\* Enabled (\`true\`) on all 14 \`public\` tables.    
\*\*Helper Functions:\*\* Policies rely on \`can\_edit()\` (\`editor\` or \`admin\`) and \`is\_admin()\` (\`admin\`), plus MFA enforcement (\`aal2\`) via \`app\_role()\`.

\|\| Table(s) \| Read (\`SELECT\`) \| Create / Edit (\`INSERT\` / \`UPDATE\`) \| Hard Delete (\`DELETE\`) \| Special Rules \|  
\| :--- \| :--- \| :--- \| :--- \| :--- \|  
\| \*\*Core Data\*\* (\`schools\`, \`staff\`, \`events\`, \`contacts\`, \`programs\`, \`activities\`, \`import\_batches\`, \`county\`, \`district\`, \`state\`) \| All \`{authenticated}\` users (\`USING (true)\`) \| Restricted to \`can\_edit()\` (\`editor\`/\`admin\` with MFA \`aal2\`) \| Blocked (\`false\`) \| Use \`archived \= true\` or RPCs instead of deleting rows. \|  
\| \*\*\`import\_rows\`\*\* \| Restricted to \`can\_edit()\` \| Restricted to \`can\_edit()\` \| Blocked (\`false\`) \| \`viewer\` accounts have zero access to raw CSV rows. \|  
\| \*\*\`bug\_reports\`\*\* \| Own reports (\`reporter\_id \= auth.uid()\`) or \`is\_admin()\` \| Any \`{authenticated}\` user (\`INSERT\`); \`is\_admin()\` (\`UPDATE\`) \| Blocked (\`false\`) \| Auto-stamped via \`stamp\_bug\_report\` trigger. \|  
\| \*\*\`user\_roles\`\*\* \| Own row or \`is\_admin()\` \| \`user\_id \= auth.uid()\` or \`is\_admin()\` \| Blocked (\`false\`) \| Requires \*\*MFA (\`aal2\`)\*\*; role edits strictly guarded by \`guard\_role\_change\` trigger. \|  
\| \*\*\`role\_changes\`\*\* \| Only \`is\_admin()\` \| System trigger only \| Blocked (\`false\`) \| Requires \*\*MFA (\`aal2\`)\*\*; immutable log (\`refuse\_log\_edit\`). \|

\---

\#\# 7\. Database Automation: Triggers, RPCs & Indexes

\#\#\# Transactional RPC Functions (\`supabase.rpc()\`)  
\* \*\*\`archive\_school(p\_facility\_key)\` / \`restore\_school(p\_facility\_key)\`\*\*: Soft-deletes or restores a school along with its linked \`contacts\` and primary \`staff\`.  
\* \*\*\`archive\_contact(p\_staff\_id)\` / \`restore\_contact(p\_staff\_id)\`\*\*: Soft-deletes or restores a staff member and their \`contacts\` links.  
\* \*\*\`create\_import\_batch(p\_file\_name, p\_file\_hash, p\_row\_count, p\_activity\_type, p\_activity\_date, p\_description, p\_event\_id, p\_schools, p\_activity\_type\_other, p\_rows)\`\*\*: Atomically creates an \`import\_batches\` header, bulk-inserts up to 2,000 \`activities\`, and populates \`import\_rows\` via \`insert\_import\_rows()\` if \`p\_rows\` is provided.  
\* \*\*\`archive\_import\_batch(p\_batch\_id)\` / \`restore\_import\_batch(p\_batch\_id)\`\*\*: Cascades soft-deletes or restores across \`import\_batches\`, \`activities\`, and \`import\_rows\`.

\#\#\# Active Triggers & Hooks  
\* \*\*\`protect\_manual\_edits\` (\`schools\`, \`staff\`):\*\* Automatically adds user-modified columns to \`manual\_fields\` (when JWT claims exist) and blocks scrapers from overwriting locked fields, staging new values in \`pending\_scraped\` instead.  
\* \*\*\`stamp\_record\_changes\` (\`schools\`, \`staff\`):\*\* Automatically stamps \`updated\_by\` and \`verified\_by\` from the user's JWT on update.  
\* \*\*\`stamp\_archive\` (all operational tables):\*\* Auto-fills \`archived\_at\` and \`archived\_by\` when \`archived\` flips to \`true\`, and clears them when restored.  
\* \*\*\`guard\_role\_change\` & \`log\_role\_change\` (\`user\_roles\`):\*\* Blocks non-admins from editing roles, blocks self-promotion, prevents removing the last active admin, and writes immutable logs to \`role\_changes\` (protected by \`refuse\_log\_edit\`).  
\* \*\*\`guard\_bulk\_delete\` (all operational tables):\*\* Blocks any app \`DELETE\` affecting \>100 rows.  
\* \*\*Auth Hooks (\`hook\_restrict\_signup\_to\_siue\` & \`add\_viewer\_role\`):\*\* Restricts signups strictly to \`@siue.edu\` emails and auto-inserts a \`'viewer'\` row into \`user\_roles\` on registration. \`app\_role()\` enforces \*\*MFA (\`aal2\`)\*\* for \`'editor'\` and \`'admin'\` privileges.

\#\#\# Custom Performance Indexes  
\* \`activities\_import\_batch\_id\` on \`activities (import\_batch\_id)\`  
\* \`bug\_reports\_created\_at\` on \`bug\_reports (created\_at DESC)\`  
\* \`unique\_event\_external\_id\` on \`events (external\_id)\`  
\* \`import\_batches\_file\_hash\` on \`import\_batches (file\_hash)\`  
\* \`idx\_programs\_school\_id\` on \`programs (school\_id)\`  
\* \`role\_changes\_user\_id\` on \`role\_changes (user\_id, changed\_at DESC)\`  
\* \`idx\_staff\_email\_not\_null\` on \`staff (email) WHERE email IS NOT NULL\`

\---

\#\# 8\. Analytics Views (\`public\` Schema)

Both reporting views live in \`public\`, automatically filter out \`archived \= true\` records, and are exposed as read-only endpoints via the Supabase REST API (\`supabase.from('view\_name').select('\*')\`).

\* \*\*Verified Security Configuration:\*\* Both views run with \`WITH (security\_invoker \= true)\` (enforcing underlying table RLS for the logged-in user) and have \`SELECT\` granted \*\*only\*\* to the \`authenticated\` role (\`anon\` access is revoked).

\#\#\# 1\. \`public.county\_engagement\_rate\`  
Calculates county-level school engagement percentages per state.  
\* \*\*Columns Returned:\*\* \`county\_name\`, \`total\_schools\`, \`engaged\_schools\`, \`engagement\_pct\` (numeric rounded to 1 decimal), \`state\_code\`.  
\* \*\*Calculation Logic:\*\* Counts active (\`archived \= false\`) \`schools\` grouped by \`(county\_name, state\_code)\`. A school counts as engaged if it appears in at least one non-archived \`events\` row where \`category IS DISTINCT FROM 'school\_testing\_date'\`. \*(Note: Outreach logged only in \`public.activities\` is not included in this percentage).\*

\#\#\# 2\. \`public.county\_school\_summary\`  
Provides high-level directory and activity totals per county and state.  
\* \*\*Columns Returned:\*\* \`county\_name\`, \`total\_schools\`, \`verified\_schools\`, \`total\_contacts\`, \`total\_events\`, \`total\_programs\`, \`state\_code\`.  
\* \*\*Calculation Logic:\*\* Aggregates distinct counts per \`(county\_name, state\_code)\` across non-archived \`schools\`, verified schools (\`is\_verified \= true\`), active \`contacts\`, non-archived \`events\` (excluding \`category \= 'school\_testing\_date'\`), and active, non-archived \`programs\` (\`is\_active \= true\`).

\#\#\# Rebuild SQL (If Spinning Up From Scratch)  
Run these definitions \*\*after\*\* creating \`schools\`, \`contacts\`, \`events\`, and \`programs\`:

\`\`\`sql  
CREATE OR REPLACE VIEW public.county\_engagement\_rate  
WITH (security\_invoker \= true) AS  
SELECT   
    county\_name,  
    total\_schools,  
    engaged\_schools,  
    CASE  
        WHEN total\_schools \> 0 THEN round((engaged\_schools::numeric / total\_schools::numeric) \* 100::numeric, 1\)  
        ELSE 0::numeric  
    END AS engagement\_pct,  
    state\_code  
FROM (  
    SELECT   
        s.county\_name,  
        s.state\_code,  
        count(\*) AS total\_schools,  
        count(\*) FILTER (  
            WHERE EXISTS (  
                SELECT 1  
                FROM public.events e  
                WHERE e.schools\_involved LIKE ('%' \|\| s.facility\_key \|\| '%')  
                  AND e.category IS DISTINCT FROM 'school\_testing\_date'  
                  AND NOT e.archived  
            )  
        ) AS engaged\_schools  
    FROM public.schools s  
    WHERE NOT s.archived  
    GROUP BY s.county\_name, s.state\_code  
) sub  
ORDER BY  
    CASE  
        WHEN total\_schools \> 0 THEN round((engaged\_schools::numeric / total\_schools::numeric) \* 100::numeric, 1\)  
        ELSE 0::numeric  
    END;

CREATE OR REPLACE VIEW public.county\_school\_summary  
WITH (security\_invoker \= true) AS  
SELECT   
    s.county\_name,  
    count(DISTINCT s.facility\_key) AS total\_schools,  
    count(DISTINCT s.facility\_key) FILTER (WHERE s.is\_verified \= true) AS verified\_schools,  
    count(DISTINCT c.staff\_id) AS total\_contacts,  
    count(DISTINCT e.event\_id) AS total\_events,  
    count(DISTINCT p.program\_id) AS total\_programs,  
    s.state\_code  
FROM public.schools s  
LEFT JOIN public.contacts c   
    ON c.school\_id \= s.facility\_key   
    AND NOT c.archived  
LEFT JOIN public.events e   
    ON e.schools\_involved LIKE ('%' \|\| s.facility\_key \|\| '%')  
    AND e.category IS DISTINCT FROM 'school\_testing\_date'  
    AND NOT e.archived  
LEFT JOIN public.programs p   
    ON p.school\_id \= s.facility\_key   
    AND p.is\_active \= true   
    AND NOT p.archived  
WHERE NOT s.archived  
GROUP BY s.county\_name, s.state\_code  
ORDER BY s.county\_name, s.state\_code;

REVOKE ALL ON public.county\_engagement\_rate FROM anon;  
REVOKE ALL ON public.county\_school\_summary FROM anon;  
GRANT SELECT ON public.county\_engagement\_rate TO authenticated;  
GRANT SELECT ON public.county\_school\_summary TO authenticated;  
\`\`\`

\#\#\# Maintenance Rules for Views  
\* \*\*Updating Views:\*\* Use \`CREATE OR REPLACE VIEW\` only if keeping the exact same column names, types, and order. To rename, reorder, or remove an existing column, run \`DROP VIEW public.view\_name;\` first, recreate it, and re-apply the \`REVOKE\`/\`GRANT\` statements above.  
\* \*\*Modifying Base Columns:\*\* Postgres blocks dropping or changing types on \`schools.facility\_key\`, \`schools.county\_name\`, \`schools.state\_code\`, \`schools.is\_verified\`, \`events.schools\_involved\`, or \`events.category\` while these views exist. Drop the views first, alter the table, and recreate them.  
\* \*\*Substring Join Caveat:\*\* Both views match schools to events using \`LIKE '%' \|\| s.facility\_key \|\| '%'\` because \`events.schools\_involved\` can contain multiple keys. Keep \`facility\_key\` values distinct so one key cannot appear as a substring inside another.  
\---

\#\# Troubleshooting & Maintenance

\#\#\# 1\. Collation Version Mismatch Warning (Log Spam)  
\* \*\*Symptom:\*\* Supabase Postgres logs rapidly fill up with \`WARNING: database "postgres" has a collation version mismatch\` (e.g., created with \`153.120\`, OS provides \`153.121\`).  
\* \*\*Why It Happens:\*\* Supabase updated the underlying server OS (\`glibc\`), and PostgreSQL emits this warning on every new connection startup. It does not fail API requests, though text indexes can fall out of sync with OS sorting rules.  
\* \*\*Fix:\*\* Run these two commands sequentially in the \*\*Supabase SQL Editor\*\*:  
  \`\`\`sql  
  REINDEX DATABASE postgres;  
  ALTER DATABASE postgres REFRESH COLLATION VERSION;  
  \`\`\`  
\* \*\*Verify:\*\* Confirm \`datcollversion\` matches \`pg\_database\_collation\_actual\_version(oid)\` in \`pg\_database\`.

\#\#\# 2\. Queries Return Empty Arrays (\`\[\]\`) With No Error  
\* \*\*Symptom:\*\* A frontend query returns \`\[\]\` even though rows exist in the Supabase Table Editor.  
\* \*\*Why It Happens:\*\* Row Level Security (RLS) silently filters out rows that fail policy checks instead of throwing an error. Common causes in this codebase:  
  \* Querying \`import\_rows\` as a \`viewer\` (restricted strictly to \`can\_edit()\`).  
  \* Missing \*\*MFA (\`aal2\`)\*\* in the user's session—\`app\_role()\` downgrades non-\`aal2\` sessions to \`'viewer'\` privileges.  
  \* Forgetting \`WHERE archived \= false\` or inspecting a user whose \`user\_roles\` row is archived.

\#\#\# 3\. Scraper Updates Keep Reverting to Old Values  
\* \*\*Symptom:\*\* A scraper runs without errors, \`last\_scraped\_at\` updates, yet column values remain unchanged.  
\* \*\*Why It Happens:\*\* The \`protect\_manual\_edits\` trigger blocks scrapers (connections without JWT claims) from overwriting any column listed in \`manual\_fields\`.  
\* \*\*Fix:\*\* Do not force-overwrite \`manual\_fields\` from scrapers. Check \`pending\_scraped\` (\`jsonb\`)—the new value is staged there awaiting human approval in the UI.

\#\#\# 4\. "Permission Denied" or Blocked Role/Audit Edits  
\* \*\*Symptom:\*\* An \`UPDATE\` or \`DELETE\` fails with SQL error \`42501\`.  
\* \*\*Why It Happens:\*\* Database triggers actively block unsafe operations:  
  \* Editing or deleting rows in \`role\_changes\` (\`refuse\_log\_edit\`).  
  \* Non-admins changing roles, admins promoting themselves, or removing the last active admin (\`guard\_role\_change\`).  
  \* Deleting more than 100 rows in a single app query (\`guard\_bulk\_delete\`).

\#\#\# 5\. Duplicate Key Errors After Manual Seed Imports  
\* \*\*Symptom:\*\* Inserting a new \`district\`, \`staff\`, or \`event\` via the app fails with \`duplicate key value violates unique constraint\`.  
\* \*\*Why It Happens:\*\* Bulk-inserting explicit IDs bypassed the \`IDENTITY\` sequence counter.  
\* \*\*Fix:\*\* Resync the sequence to the highest existing ID:  
  \`\`\`sql  
  SELECT setval(pg\_get\_serial\_sequence('public.district', 'district\_id'), COALESCE(MAX(district\_id), 1)) FROM public.district;  
  SELECT setval(pg\_get\_serial\_sequence('public.staff', 'staff\_id'), COALESCE(MAX(staff\_id), 1)) FROM public.staff;  
  SELECT setval(pg\_get\_serial\_sequence('public.events', 'event\_id'), COALESCE(MAX(event\_id), 1)) FROM public.events;  
  \`\`\`