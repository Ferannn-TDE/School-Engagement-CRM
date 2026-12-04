\# AI System Context: Schools & Outreach Database (Supabase / PostgreSQL)

You are working with a \*\*PostgreSQL database hosted on Supabase\*\* managing multi-state school directories and outreach tracking for \*\*Illinois (\`IL\`)\*\* and \*\*Missouri (\`MO\`)\*\* across \*\*14 \`public\` tables\*\*. Follow these rules strictly when generating SQL, migrations, RPC calls, or frontend queries.

\---

\#\# 1\. Critical Guardrails (DO & DO NOT)

1\. \*\*NEVER Trust Raw Supabase UI Schema Dumps:\*\*  
   \* Supabase's UI export splits composite keys (\`county\_name, state\_code\`) on \`district\` and \`schools\` into duplicate single-column lines and outputs \`ARRAY\` instead of \`text\[\]\`.  
   \* \*\*ALWAYS\*\* treat composite keys as a single constraint: \`FOREIGN KEY (county\_name, state\_code) REFERENCES public.county(county\_name, state\_code)\`.  
2\. \*\*USE Built-In RPCs for Archiving, Restoring & Batch Imports:\*\*  
   \* \*\*NEVER\*\* write manual multi-table \`UPDATE\` queries to archive/restore schools, contacts, or batches. Call the database's transactional RPC functions instead:  
     \* \`archive\_school(p\_facility\_key)\` / \`restore\_school(p\_facility\_key)\`  
     \* \`archive\_contact(p\_staff\_id)\` / \`restore\_contact(p\_staff\_id)\`  
     \* \`archive\_import\_batch(p\_batch\_id)\` / \`restore\_import\_batch(p\_batch\_id)\` \*(automatically cascades across \`import\_batches\`, \`activities\`, and \`import\_rows\`)\*  
     \* \`create\_import\_batch(p\_file\_name, p\_file\_hash, p\_row\_count, p\_activity\_type, p\_activity\_date, p\_description, p\_event\_id, p\_schools, p\_activity\_type\_other, p\_rows)\` \*(max 2,000 schools; automatically populates \`import\_rows\` via \`insert\_import\_rows\` when \`p\_rows\` is provided)\*.  
   \* Setting \`archived \= true\` on single rows automatically triggers \`stamp\_archive()\`, which populates \`archived\_at\` and \`archived\_by\`.  
   \* \*\*ALWAYS\*\* filter standard queries with \`WHERE archived \= false\`.  
3\. \*\*DO NOT Manually Manage Scraper Locks or Audit Stamps:\*\*  
   \* \`protect\_manual\_edits()\` on \`schools\` and \`staff\` automatically locks user-edited columns into \`manual\_fields\` (when JWT claims exist) and stages conflicting scraper updates into \`pending\_scraped\` (when no JWT claims exist).  
   \* \`stamp\_record\_changes()\` on \`schools\` and \`staff\` automatically stamps \`updated\_by\` and \`verified\_by\` from the user's JWT.  
4\. \*\*ENFORCE \`"other"\` Custom Text Fields:\*\*  
   \* When \`activity\_type \= 'other'\` (\`activities\`, \`import\_batches\`), \`event\_type \= 'other'\` (\`events\`), or \`category \= 'other'\` (\`programs\`), populate the corresponding \`\*\_other\` text column; clear/null it otherwise.  
5\. \*\*ALLOW Negative Integer IDs:\*\*  
   \* \`district\_id\`, \`staff\_id\`, and \`event\_id\` contain negative integers (e.g., \`-1042\`) from legacy IL/MO data merges. Never add validation requiring \`id \> 0\`.  
6\. \*\*QUERY Both Staff-to-School Relationships:\*\*  
   \* Staff link to schools via \*\*both\*\* \`staff.school\_worked\_at\` (primary school FK) \*\*and\*\* \`public.contacts\` (many-to-many join table). Include both when querying all staff for a school.  
7\. \*\*RESPECT RLS, Triggers & Signup Rules:\*\*  
   \* All 14 \`public\` tables have RLS enabled: \`viewer\` accounts are strictly read-only (\`SELECT\`) on core tables and have zero access to \`import\_rows\`; all \`INSERT\`/\`UPDATE\` writes require \`can\_edit()\` (\`editor\` or \`admin\` with MFA \`aal2\`).  
   \* \`guard\_bulk\_delete()\` blocks app \`DELETE\` statements affecting \>100 rows; \`refuse\_log\_edit()\` makes \`role\_changes\` immutable; \`guard\_role\_change()\` blocks non-admins and self-promotion.  
   \* \`hook\_restrict\_signup\_to\_siue()\` restricts signups to \`@siue.edu\` emails; \`app\_role()\` requires MFA (\`aal2\`) for \`'editor'\` and \`'admin'\` privileges.

\---

\#\# 2\. Authoritative Schema Reference (14 Tables)

\#\#\# Geography & Lookup  
\* \*\*\`public.state\`\*\*: \`state\_code text PK\` (\`'IL'\`, \`'MO'\`), \`state\_name text NOT NULL\`  
\* \*\*\`public.county\`\*\*: \`county\_name text\`, \`state\_code text FK \-\> state\`, \*\*\`PK (county\_name, state\_code)\`\*\*  
\* \*\*\`public.district\`\*\*: \`district\_id int IDENTITY PK\`, \`district\_name text\`, \`county\_name text\`, \`state\_code text NOT NULL\`, \*\*\`FK (county\_name, state\_code) \-\> county\`\*\*

\#\#\# Core Entities  
\* \*\*\`public.schools\`\*\*: \`facility\_key text PK UNIQUE\`, \`name text NOT NULL\`, \`district\_id int FK \-\> district\`, \`state\_code text NOT NULL FK \-\> state\` (denormalized), \`(county\_name, state\_code) FK \-\> county\`, \`phone\`, \`address\`, \`city\`, \`zipcode\`, \`type\_of\_school\`, \`admin\`, \`grades\_served\`, \`grade\_range\`, \`website\`, \`notes\`, \`class\_size int\`, \`enrollment int\`, \`rating numeric\`, \`priority\_tier text DEFAULT 'standard'\`, \`data\_source\`, \`is\_scraped bool\`, \`is\_verified bool\`, \`verified\_by text\`, \`last\_verified\_at\`, \`is\_active bool\`, \`manual\_fields text\[\]\`, \`pending\_scraped jsonb\`, \`source\_status\` (\`'working'\|'broken'\|'not\_found'\`), \`source\_checked\_at\`, \`missed\_runs int\`, \`missing\_since\`, \`website\_override\`, \`staff\_page\_override\`, \`created\_at\`, \`updated\_at\`, \`updated\_by text\`, \`archived bool\`, \`archived\_at\`, \`archived\_by\`. \*(Triggers: \`protect\_manual\_edits\`, \`stamp\_record\_changes\`, \`stamp\_archive\`, \`guard\_bulk\_delete\`)\*.  
\* \*\*\`public.staff\`\*\*: \`staff\_id int IDENTITY PK\`, \`name text NOT NULL\`, \`school\_worked\_at text FK \-\> schools\`, \`phone\`, \`email\` (partial index \`idx\_staff\_email\_not\_null\`), \`job\_name\`, \`notes\`, \`data\_source\`, \`is\_scraped bool\`, \`is\_verified bool\`, \`verified\_by text\`, \`last\_verified\_at\`, \`is\_active bool\`, \`manual\_fields text\[\]\`, \`pending\_scraped jsonb\`, \`missed\_runs int\`, \`missing\_since\`, \`scraper\_score numeric\`, \`scraper\_score\_at\`, \`created\_at\`, \`updated\_at\`, \`updated\_by text\`, \`last\_scraped\_at\`, \`archived bool\`, \`archived\_at\`, \`archived\_by\`. \*(Triggers: \`protect\_manual\_edits\`, \`stamp\_record\_changes\`, \`stamp\_archive\`, \`guard\_bulk\_delete\`)\*.  
\* \*\*\`public.events\`\*\*: \`event\_id int IDENTITY PK\`, \`schools\_involved text FK \-\> schools\`, \`external\_id text UNIQUE\`, \`fair\_name\`, \`category\`, \`event\_type\` (\`'outreach\_fair'\|'campus\_visit'\|'recruitment\_event'\|'summer\_camp'\|'workshop'\|'other'\`), \`event\_type\_other text\`, \`location\`, \`date date\`, \`time time\`, \`attendance int\`, \`is\_scraped bool\`, \`created\_at\`, \`updated\_at\`, \`archived bool\`, \`archived\_at\`, \`archived\_by\`.

\#\#\# Relational, Batch & Activities  
\* \*\*\`public.contacts\`\*\*: \`school\_id text FK \-\> schools\`, \`staff\_id int FK \-\> staff\`, \*\*\`PK (school\_id, staff\_id)\`\*\*, \`archived\`, \`archived\_at\`, \`archived\_by\`.  
\* \*\*\`public.import\_batches\`\*\*: \`batch\_id uuid PK\`, \`file\_name text\`, \`file\_hash text\` (indexed), \`row\_count int\`, \`activity\_type text\`, \`activity\_type\_other text\`, \`activity\_date date\`, \`description text\`, \`event\_id int\`, \`created\_at\`, \`created\_by\`, \`archived\`, \`archived\_at\`, \`archived\_by\`.  
\* \*\*\`public.import\_rows\`\*\*: \`row\_id bigint IDENTITY PK\`, \`batch\_id uuid NOT NULL FK \-\> import\_batches\`, \`row\_number int NOT NULL\`, \`school\_as\_typed text\`, \`city\_as\_typed text\`, \`state\_as\_typed text\`, \`school\_id text FK \-\> schools\`, \`activity\_id uuid FK \-\> activities\`, \`visitors int\`, \`visitor\_name text\`, \`created\_at\`, \`created\_by\`, \`archived\`, \`archived\_at\`, \`archived\_by\`. \*(Triggers: \`stamp\_archive\`, \`guard\_bulk\_delete\`; RLS: \`can\_edit()\` only)\*.  
\* \*\*\`public.activities\`\*\*: \`activity\_id uuid PK\`, \`school\_id text FK \-\> schools\`, \`event\_id int FK \-\> events\`, \`import\_batch\_id uuid FK \-\> import\_batches\` (indexed), \`contact\_id text\`, \`activity\_type text\`, \`activity\_type\_other text\`, \`date date\`, \`description text\`, \`outcome text\`, \`attendee\_count int\`, \`created\_at\`, \`created\_by\`, \`updated\_at\`, \`updated\_by\`, \`archived\`, \`archived\_at\`, \`archived\_by\`.  
\* \*\*\`public.programs\`\*\*: \`program\_id uuid PK\`, \`school\_id text NOT NULL FK \-\> schools\` (indexed), \`name text\`, \`category text\`, \`category\_other text\`, \`description text\`, \`is\_active bool\`, \`created\_at\`, \`updated\_at\`, \`archived\`, \`archived\_at\`, \`archived\_by\`.

\#\#\# Admin & System Logs  
\* \*\*\`public.user\_roles\`\*\*: \`user\_id uuid PK\`, \`email\`, \`role\` (\`'admin'\|'editor'\|'viewer'\`), \`created\_at\`, \`updated\_at\`, \`updated\_by\`, \`archived\`, \`archived\_at\`, \`archived\_by\`.  
\* \*\*\`public.role\_changes\`\*\*: \`change\_id bigint IDENTITY PK\`, \`changed\_at\`, \`changed\_by\`, \`changed\_by\_email\`, \`user\_id\`, \`email\`, \`old\_role\`, \`new\_role\`, \`old\_archived\`, \`new\_archived\`. \*(Immutable via \`refuse\_log\_edit\`)\*.  
\* \*\*\`public.bug\_reports\`\*\*: \`report\_id uuid PK\`, \`created\_at\` (indexed \`DESC\`), \`reporter\_id\`, \`reporter\_email\`, \`page\`, \`description\`, \`user\_agent\`, \`screen\`, \`app\_version\`, \`status\` (\`'open'\|'resolved'\`), \`resolved\_at\`, \`resolved\_by\`, \`archived\`, \`archived\_at\`, \`archived\_by\`.

\#\#\# Analytics Views (\`public\` Schema)  
\* \*\*Security:\*\* Both views have \`WITH (security\_invoker \= true)\` enabled and \`SELECT\` granted exclusively to \`{authenticated}\` (\`anon\` has no access). Always include \`WITH (security\_invoker \= true)\` and revoke \`anon\` access if creating or replacing views.  
\* \*\*\`public.county\_engagement\_rate\` (\`VIEW\`)\*\*:  
  \* \*\*Columns:\*\* \`county\_name text\`, \`total\_schools bigint\`, \`engaged\_schools bigint\`, \`engagement\_pct numeric\` (1 decimal place), \`state\_code text\`.  
  \* \*\*Logic:\*\* Groups non-archived \`schools\` by \`(county\_name, state\_code)\`. Marks a school as \`engaged\_schools\` if it matches any non-archived \`events\` row where \`e.schools\_involved LIKE '%' \|\| s.facility\_key \|\| '%'\` and \`e.category IS DISTINCT FROM 'school\_testing\_date'\`. \*(Note: Does not count \`public.activities\`)\*.  
\* \*\*\`public.county\_school\_summary\` (\`VIEW\`)\*\*:  
  \* \*\*Columns:\*\* \`county\_name text\`, \`total\_schools bigint\`, \`verified\_schools bigint\` (\`is\_verified \= true\`), \`total\_contacts bigint\`, \`total\_events bigint\`, \`total\_programs bigint\` (\`is\_active \= true\`), \`state\_code text\`.  
  \* \*\*Logic:\*\* Aggregates distinct counts across non-archived \`schools\`, \`contacts\`, \`events\` (excluding \`'school\_testing\_date'\`), and active \`programs\` grouped by \`(county\_name, state\_code)\`.  
\* \*\*View Guardrails:\*\*  
  \* Do \*\*not\*\* drop or alter types on \`schools.facility\_key\`, \`schools.county\_name\`, \`schools.state\_code\`, \`schools.is\_verified\`, \`events.schools\_involved\`, or \`events.category\` without dropping and recreating both views first.  
  \* Because both views join \`events\` via substring match (\`LIKE '%' \|\| facility\_key \|\| '%'\`), ensure new \`facility\_key\` values cannot appear as substrings inside longer keys.

