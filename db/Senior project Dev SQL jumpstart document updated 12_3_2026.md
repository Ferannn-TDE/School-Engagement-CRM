\# Developer Jumpstart Guide: Schools & Outreach Database

Welcome to the project\! This guide gives you the high-level mental model, local setup steps, and critical guardrails you need to start working with our \*\*Supabase (PostgreSQL)\*\* database without breaking production data.

\---

\#\# 1\. What This Database Does (In 30 Seconds)  
This database powers a multi-state school directory and outreach tracker covering \*\*Illinois (\`IL\`)\*\* and \*\*Missouri (\`MO\`)\*\* across \*\*14 \`public\` tables\*\*.

\* \*\*Geography Hierarchy:\*\* \`state\` ➔ \`county\` ➔ \`district\` ➔ \`schools\`  
\* \*\*People & Events:\*\* \`schools\` link to \`staff\` (via \`contacts\`), \`events\` (fairs/visits), \`programs\`, and outreach \`activities\`.  
\* \*\*Automation & Imports:\*\* Database triggers automatically protect human edits from scrapers and stamp audit columns (\`updated\_by\`, \`verified\_by\`, \`archived\_by\`), while CSV uploads create batch headers (\`import\_batches\`), generated \`activities\`, and raw line items (\`import\_rows\`).

\---

\#\# 2\. Your 10-Minute Local Setup

1\. \*\*Prerequisites:\*\* Install \*\*Docker Desktop\*\* and the \*\*Supabase CLI\*\*.  
2\. \*\*Environment Keys:\*\* Copy \`.env.example\` to \`.env.local\` and grab your keys from \*\*Supabase Dashboard \> Project Settings \> API\*\*:  
   \`\`\`env  
   NEXT\_PUBLIC\_SUPABASE\_URL=your-project-url  
   NEXT\_PUBLIC\_SUPABASE\_ANON\_KEY=your-anon-key  
   SUPABASE\_SERVICE\_ROLE\_KEY=your-service-role-key \# Backend/scrapers only\!  
   \`\`\`  
3\. \*\*Start Local Supabase:\*\*  
   \`\`\`bash  
   supabase start  
   \`\`\`  
4\. \*\*Build the Schema:\*\* Open your local SQL Editor (\`http\://localhost:54323\`) and run the corrected SQL script from \*\*Section 2 of \`DATABASE\_README.md\`\*\*. \*(Never use raw schema exports from the Supabase UI—see Rule \#1 below).\*  
5\. \*\*Make Yourself an Admin:\*\* Sign up locally using an \*\*\`@siue.edu\`\*\* email address (other domains are blocked by \`hook\_restrict\_signup\_to\_siue\`), copy your User UUID from \*\*Authentication \> Users\*\*, and run:  
   \`\`\`sql  
   INSERT INTO public.user\_roles (user\_id, email, role)  
   VALUES ('your-user-uuid', 'you@siue.edu', 'admin')  
   ON CONFLICT (user\_id) DO UPDATE SET role \= 'admin';  
   \`\`\`  
   \*(Note: \`editor\` and \`admin\` permissions require \*\*MFA (\`aal2\`)\*\* in your session; without MFA, \`app\_role()\` treats you as a \`'viewer'\`)\*.

\---

\#\# 3\. Six Rules That Will Save You From Breaking Things

Read these six rules before writing your first query or script:

\#\#\# 1\. Don't Trust Supabase's UI Schema Export  
Supabase's visual Table Editor has a known display bug with multi-column keys. Exporting SQL from the UI splits our composite county keys (\`county\_name, state\_code\`) into broken duplicate lines and outputs invalid \`ARRAY\` syntax. \*\*Always use the clean SQL in \`DATABASE\_README.md\` as your source of truth.\*\*

\#\#\# 2\. Always Filter by \`archived \= false\` & Use Built-In RPCs  
We do \*\*not\*\* hard-delete records (\`deny delete\` policies and a 100-row bulk-delete guard block them).  
\* Every standard query \*\*must\*\* include \`WHERE archived \= false\`.  
\* Do not write manual multi-table \`UPDATE\` queries to archive or restore records—call the built-in transactional RPCs (\`archive\_school\`, \`restore\_school\`, \`archive\_contact\`, \`restore\_contact\`, \`archive\_import\_batch\`, \`restore\_import\_batch\`). Single-row archive updates automatically stamp \`archived\_at\` and \`archived\_by\` via trigger.

\#\#\# 3\. Let Triggers Handle Scraper Locks & Audit Stamps  
\* When a human edits a column on \`schools\` or \`staff\`, the \`protect\_manual\_edits\` trigger automatically locks that column in \`manual\_fields\` (\`text\[\]\`), and \`stamp\_record\_changes\` auto-populates \`updated\_by\` and \`verified\_by\`.  
\* When a scraper updates a locked column, Postgres blocks the overwrite and parks the scraped value in \`pending\_scraped\` (\`jsonb\`) for human review.

\#\#\# 4\. Populate \`\*\_other\` Fields Only When Type Is \`'other'\`  
When inserting or updating \`events\` (\`event\_type \= 'other'\`), \`activities\`/\`import\_batches\` (\`activity\_type \= 'other'\`), or \`programs\` (\`category \= 'other'\`), populate the matching \`\*\_other\` text column.

\#\#\# 5\. Negative IDs Are Normal  
You will see negative numbers (e.g., \`-1042\`) in \`district\_id\`, \`staff\_id\`, and \`event\_id\`. These are intentional legacy IDs created during the Illinois/Missouri data merge to prevent key collisions. Do not write validation that rejects IDs \`\< 1\`.

\#\#\# 6\. Follow Strict Insertion Order When Seeding  
If you are loading test data from scratch, insert records in exact dependency order:  
1\. \`state\` (\`IL\`, \`MO\`)  
2\. \`county\` (requires \`state\_code\`)  
3\. \`district\` (requires \`county\_name\` \+ \`state\_code\`)  
4\. \`schools\` (requires \`district\_id\`, \`county\_name\`, \`state\_code\`)  
5\. \`staff\`, \`events\`, \`import\_batches\`  
6\. \`contacts\`, \`programs\`, \`activities\`  
7\. \`import\_rows\` (requires \`batch\_id\`, \`school\_id\`, \`activity\_id\`)

\---

\#\# 4\. Common Query Patterns (Copy-Paste Ready)

\*\*Get all active Illinois schools with their district name:\*\*  
\`\`\`sql  
SELECT s.facility\_key, s.name, s.city, d.district\_name  
FROM public.schools s  
LEFT JOIN public.district d ON s.district\_id \= d.district\_id  
WHERE s.state\_code \= 'IL'   
  AND s.archived \= false  
ORDER BY s.name;  
\`\`\`

\*\*Get all active staff linked to a specific school (checks both primary and shared links):\*\*  
\`\`\`sql  
SELECT st.staff\_id, st.name, st.job\_name, st.email  
FROM public.staff st  
LEFT JOIN public.contacts c ON st.staff\_id \= c.staff\_id  
WHERE (st.school\_worked\_at \= 'TARGET\_FACILITY\_KEY' OR c.school\_id \= 'TARGET\_FACILITY\_KEY')  
  AND st.archived \= false  
  AND (c.archived IS NULL OR c.archived \= false);  
\`\`\`

\---

\#\# 5\. Current Security Status  
\* \*\*RLS is ON & Locked Down:\*\* All 14 \`public\` tables have Row Level Security enabled, governed by \`public.user\_roles\`, helper functions \`can\_edit()\` and \`is\_admin()\`, and database triggers (\`guard\_role\_change\`, \`refuse\_log\_edit\`, \`guard\_bulk\_delete\`).  
\* \*\*Role Permissions:\*\*  
  \* \*\*\`viewer\`:\*\* Strictly read-only (\`SELECT\`) on core directory and analytics data (\`county\_engagement\_rate\`, \`county\_school\_summary\`), plus ability to submit/view their own \`bug\_reports\`. Zero access to \`import\_rows\`.  
  \* \*\*\`editor\` & \`admin\` (with MFA \`aal2\`):\*\* Full \`SELECT\`, \`INSERT\`, and \`UPDATE\` access across all operational tables via \`can\_edit()\`.  
  \* \*\*Hard Deletes:\*\* Blocked (\`false\`) across all tables; use \`archived \= true\` or built-in RPCs instead.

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
If you need help, reach out\!  
[chbruce@siue.edu](mailto:chbruce@siue.edu)  
[brucec22180+SeniorProject@gmail.com](mailto:brucec22180+SeniorProject@gmail.com)

