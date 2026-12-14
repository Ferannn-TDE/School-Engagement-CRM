-- Phase 1 investigations: read-only.
-- Every statement below is a SELECT (or WITH ... SELECT). Nothing writes.
-- Run one block at a time in the Supabase SQL Editor and send back the results.
-- No visitor names, student data or staff names/emails are selected.
-- "Today" is the Chicago calendar day, as Reports uses.


-- ============================================================================
-- a. Year 0022 batch (8a2048d3-5a93-4f18-b3c9-90a26a4861d7)
-- ============================================================================

-- a1. The batch itself: what was typed, when it was saved, by whom, and how many
--     rows it has saved. Answers "is this one upload, and when did it happen?"
SELECT b.batch_id, b.file_name, b.row_count, b.activity_type, b.activity_type_other,
       b.activity_date, b.description, b.event_id,
       b.created_at AT TIME ZONE 'America/Chicago' AS created_chicago, b.created_by,
       b.archived, b.archived_at, b.archived_by,
       (SELECT count(*) FROM public.import_rows r WHERE r.batch_id = b.batch_id) AS saved_rows,
       (SELECT count(*) FROM public.import_rows r WHERE r.batch_id = b.batch_id AND NOT r.archived) AS live_saved_rows
FROM public.import_batches b
WHERE b.batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7';

-- a2. Its activities' dates. Answers "are all 93 live activities dated 0022-08-15,
--     or were some corrected by hand?" Grouped by date and archived state.
SELECT a.date, a.archived, count(*) AS activities, sum(a.attendee_count) AS visitors,
       min(a.created_at) AT TIME ZONE 'America/Chicago' AS first_created_chicago,
       max(a.updated_at) AT TIME ZONE 'America/Chicago' AS last_edited_chicago
FROM public.activities a
WHERE a.import_batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7'
GROUP BY a.date, a.archived
ORDER BY a.date, a.archived;

-- a3. The event it links to, if any. Answers "does the linked event say 2022?",
--     which would confirm the intended year.
SELECT e.event_id, e.fair_name, e.date, e.time, e.archived, e.category
FROM public.events e
WHERE e.event_id = (SELECT event_id FROM public.import_batches
                    WHERE batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7');

-- a4. Every other record dated before 2000, in all tables with a date. Answers
--     "is this the only bad year, or are there more?"
SELECT 'activities' AS tbl, archived, count(*) AS n, min(date) AS earliest, max(date) AS latest
FROM public.activities WHERE date < DATE '2000-01-01' GROUP BY archived
UNION ALL
SELECT 'import_batches', archived, count(*), min(activity_date), max(activity_date)
FROM public.import_batches WHERE activity_date < DATE '2000-01-01' GROUP BY archived
UNION ALL
SELECT 'events', archived, count(*), min(date), max(date)
FROM public.events WHERE date < DATE '2000-01-01' GROUP BY archived
ORDER BY 1, 2;

-- a5. Batches near the intended date (Aug 2022) or with the same file. Answers
--     "was the same list also imported correctly as 2022-08-15?" A match here means
--     archiving, not re-dating, is the fix.
SELECT b.batch_id, b.file_name, b.activity_date, b.row_count, b.archived,
       b.created_at AT TIME ZONE 'America/Chicago' AS created_chicago, b.created_by,
       b.file_hash = (SELECT file_hash FROM public.import_batches
                      WHERE batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7') AS same_file
FROM public.import_batches b
WHERE b.activity_date BETWEEN DATE '2022-07-01' AND DATE '2022-09-30'
   OR b.file_hash = (SELECT file_hash FROM public.import_batches
                     WHERE batch_id = '8a2048d3-5a93-4f18-b3c9-90a26a4861d7')
ORDER BY b.created_at;


-- ============================================================================
-- b. Batches with no saved rows
--    4626e08c-d8aa-45b9-8fbd-d5817d2d971b (2026-10-24) and
--    c6463744-9a63-4cb3-9784-7cad9319fc15 (2026-11-06)
-- ============================================================================

-- b1. Who created them and when, plus row and visitor totals side by side.
--     Answers "who, when", and where the visitor totals differ (row_count vs live
--     activities, visitors on all vs live activities). saved_before_029 is true when
--     the batch predates import_rows (029 applied 2026-11-12), the expected reason for
--     saved_rows = 0.
SELECT b.batch_id, b.file_name, b.activity_type, b.activity_type_other, b.activity_date,
       b.description, b.event_id, e.fair_name AS event_name,
       b.created_at AT TIME ZONE 'America/Chicago' AS created_chicago, b.created_by,
       b.created_at < TIMESTAMPTZ '2026-11-12 00:00 America/Chicago' AS saved_before_029,
       b.archived, b.row_count,
       (SELECT count(*) FROM public.import_rows r WHERE r.batch_id = b.batch_id) AS saved_rows,
       count(a.activity_id) AS activities_all,
       count(a.activity_id) FILTER (WHERE NOT a.archived) AS activities_live,
       sum(a.attendee_count) AS visitors_all,
       sum(a.attendee_count) FILTER (WHERE NOT a.archived) AS visitors_live,
       count(a.activity_id) FILTER (WHERE a.attendee_count IS NULL) AS activities_no_count
FROM public.import_batches b
LEFT JOIN public.activities a ON a.import_batch_id = b.batch_id
LEFT JOIN public.events e ON e.event_id = b.event_id
WHERE b.batch_id IN ('4626e08c-d8aa-45b9-8fbd-d5817d2d971b', 'c6463744-9a63-4cb3-9784-7cad9319fc15')
GROUP BY b.batch_id, e.fair_name
ORDER BY b.created_at;

-- b2. Which code path. The app has always saved through create_import_batch (one
--     transaction), which stamps the batch's created_by from the signed-in email; a
--     SQL Editor insert leaves created_by NULL (or 'database' on activities after 026).
--     Answers "app or SQL?" from the stamps on the batch's activities, and whether any
--     activity was archived or edited later by someone else.
SELECT a.import_batch_id, a.created_by AS activity_created_by, a.updated_by, a.archived_by,
       count(*) AS activities,
       min(a.created_at) AT TIME ZONE 'America/Chicago' AS first_created_chicago,
       max(a.created_at) AT TIME ZONE 'America/Chicago' AS last_created_chicago,
       max(a.archived_at) AT TIME ZONE 'America/Chicago' AS last_archived_chicago
FROM public.activities a
WHERE a.import_batch_id IN ('4626e08c-d8aa-45b9-8fbd-d5817d2d971b', 'c6463744-9a63-4cb3-9784-7cad9319fc15')
GROUP BY 1, 2, 3, 4
ORDER BY 1, 2, 3, 4;

-- b3. Every batch with no saved rows, in creation order. Answers "are these two just
--     part of the pre-029 group (expected), or are they the only ones (suspicious)?"
SELECT b.batch_id, b.file_name, b.activity_date, b.row_count, b.archived,
       b.created_at AT TIME ZONE 'America/Chicago' AS created_chicago, b.created_by
FROM public.import_batches b
WHERE NOT EXISTS (SELECT 1 FROM public.import_rows r WHERE r.batch_id = b.batch_id)
ORDER BY b.created_at;

-- b4. Test or demo signals. Answers "are they test data?": test-looking file names or
--     descriptions, the same file saved more than once, and schools that look made up
--     (names containing test/demo/sample/example, or schools added by hand).
SELECT b.batch_id,
       b.file_name ~* '(test|demo|sample|example|template|fake|dummy)' AS test_like_file_name,
       b.description ~* '(test|demo|sample|example|fake|dummy)' AS test_like_description,
       (SELECT count(*) FROM public.import_batches o WHERE o.file_hash = b.file_hash) AS batches_with_same_file,
       count(*) FILTER (WHERE s.name ~* '(test|demo|sample|example|fake|dummy)') AS test_like_schools,
       count(*) FILTER (WHERE s.data_source = 'manual') AS schools_added_by_hand,
       count(*) FILTER (WHERE s.archived) AS schools_now_archived,
       count(*) AS activities
FROM public.import_batches b
JOIN public.activities a ON a.import_batch_id = b.batch_id
LEFT JOIN public.schools s ON s.facility_key = a.school_id
WHERE b.batch_id IN ('4626e08c-d8aa-45b9-8fbd-d5817d2d971b', 'c6463744-9a63-4cb3-9784-7cad9319fc15')
GROUP BY b.batch_id, b.file_name, b.description, b.file_hash;

-- b5. Their share of this semester on Reports (Fall 2026: 2026-08-24 to today, Chicago).
--     Same rules as the page: live activities on listed (non-archived) schools, dated
--     today or earlier; visitors = sum of attendee_count. The first row should match
--     Reports (61 reached, 82 activities, 104 visitors); the others show what is left
--     without one batch or both. Answers "how much do they contribute?"
WITH params AS (
  SELECT DATE '2026-08-24' AS lo, (now() AT TIME ZONE 'America/Chicago')::date AS today
), term AS (
  SELECT a.school_id, a.attendee_count, a.import_batch_id::text AS batch
  FROM public.activities a
  JOIN public.schools s ON s.facility_key = a.school_id AND NOT s.archived
  CROSS JOIN params p
  WHERE NOT a.archived AND a.date BETWEEN p.lo AND p.today
), scenarios(label, excluded) AS (
  VALUES ('1 all activities (should match Reports)', ARRAY[]::text[]),
         ('2 without 4626e08c', ARRAY['4626e08c-d8aa-45b9-8fbd-d5817d2d971b']),
         ('3 without c6463744', ARRAY['c6463744-9a63-4cb3-9784-7cad9319fc15']),
         ('4 without both', ARRAY['4626e08c-d8aa-45b9-8fbd-d5817d2d971b', 'c6463744-9a63-4cb3-9784-7cad9319fc15'])
)
SELECT sc.label,
       count(DISTINCT t.school_id) AS reached,
       count(*) AS activities,
       coalesce(sum(t.attendee_count), 0) AS visitors
FROM scenarios sc
JOIN term t ON t.batch IS NULL OR NOT (t.batch = ANY (sc.excluded))
GROUP BY sc.label
ORDER BY sc.label;


-- ============================================================================
-- c. Double imports: 2025-10-04 (67424423-… and 522f954f-…)
--                   2025-03-22 (c82a3e91-… and 8b53c06a-…)
-- ============================================================================

-- c1. The four batches side by side: file, same file or not, who and when, totals.
--     Answers "which upload is which, and is one an exact repeat of the other?"
SELECT CASE WHEN b.activity_date = DATE '2025-10-04' THEN '2025-10-04' ELSE '2025-03-22' END AS pair,
       b.batch_id, b.file_name, left(b.file_hash, 12) AS file_hash_start, b.row_count,
       b.activity_type, b.activity_type_other, b.description, b.event_id, e.fair_name AS event_name,
       b.created_at AT TIME ZONE 'America/Chicago' AS created_chicago, b.created_by, b.archived,
       (SELECT count(*) FROM public.import_rows r WHERE r.batch_id = b.batch_id) AS saved_rows,
       count(a.activity_id) FILTER (WHERE NOT a.archived) AS live_activities,
       sum(a.attendee_count) FILTER (WHERE NOT a.archived) AS live_visitors
FROM public.import_batches b
LEFT JOIN public.activities a ON a.import_batch_id = b.batch_id
LEFT JOIN public.events e ON e.event_id = b.event_id
WHERE b.batch_id::text LIKE ANY (ARRAY['67424423-%', '522f954f-%', 'c82a3e91-%', '8b53c06a-%'])
GROUP BY b.batch_id, e.fair_name
ORDER BY pair, b.created_at;

-- c2. School by school for each pair: in which upload, and with how many visitors.
--     Answers "what would archiving one of them change?" Rows with in_both = false are
--     schools that only one upload has, which archiving that one would lose.
WITH pairs(pair, first_prefix, second_prefix) AS (
  VALUES ('2025-10-04', '67424423-%', '522f954f-%'),
         ('2025-03-22', 'c82a3e91-%', '8b53c06a-%')
), live AS (
  SELECT p.pair,
         CASE WHEN a.import_batch_id::text LIKE p.first_prefix THEN 'first' ELSE 'second' END AS side,
         a.school_id, a.attendee_count
  FROM pairs p
  JOIN public.activities a
    ON (a.import_batch_id::text LIKE p.first_prefix OR a.import_batch_id::text LIKE p.second_prefix)
  WHERE NOT a.archived
), per_school AS (
  SELECT pair, school_id,
         count(*) FILTER (WHERE side = 'first') AS first_activities,
         sum(attendee_count) FILTER (WHERE side = 'first') AS first_visitors,
         count(*) FILTER (WHERE side = 'second') AS second_activities,
         sum(attendee_count) FILTER (WHERE side = 'second') AS second_visitors
  FROM live GROUP BY pair, school_id
)
SELECT ps.pair, s.name AS school, s.city, s.state_code, s.archived AS school_archived,
       ps.first_activities > 0 AND ps.second_activities > 0 AS in_both,
       ps.first_activities, ps.first_visitors, ps.second_activities, ps.second_visitors,
       ps.first_visitors IS DISTINCT FROM ps.second_visitors AS visitors_differ
FROM per_school ps
LEFT JOIN public.schools s ON s.facility_key = ps.school_id
ORDER BY ps.pair, in_both DESC, s.name;

-- c3. One line per pair: overlap and what is unique to each side. Answers "how big is
--     the double count?" (expected overlaps: 49 for 2025-10-04, 33 for 2025-03-22).
WITH pairs(pair, first_prefix, second_prefix) AS (
  VALUES ('2025-10-04', '67424423-%', '522f954f-%'),
         ('2025-03-22', 'c82a3e91-%', '8b53c06a-%')
), sides AS (
  SELECT p.pair, a.school_id,
         bool_or(a.import_batch_id::text LIKE p.first_prefix) AS in_first,
         bool_or(a.import_batch_id::text LIKE p.second_prefix) AS in_second,
         sum(a.attendee_count) FILTER (WHERE a.import_batch_id::text LIKE p.first_prefix) AS v1,
         sum(a.attendee_count) FILTER (WHERE a.import_batch_id::text LIKE p.second_prefix) AS v2
  FROM pairs p
  JOIN public.activities a
    ON (a.import_batch_id::text LIKE p.first_prefix OR a.import_batch_id::text LIKE p.second_prefix)
  WHERE NOT a.archived
  GROUP BY p.pair, a.school_id
)
SELECT pair,
       count(*) FILTER (WHERE in_first AND in_second) AS schools_in_both,
       count(*) FILTER (WHERE in_first AND NOT in_second) AS only_first,
       count(*) FILTER (WHERE in_second AND NOT in_first) AS only_second,
       sum(v1) FILTER (WHERE in_first AND in_second) AS overlap_visitors_first,
       sum(v2) FILTER (WHERE in_first AND in_second) AS overlap_visitors_second
FROM sides GROUP BY pair ORDER BY pair;


-- ============================================================================
-- d. Link conflicts (Q08 link_conflicts = 2)
-- ============================================================================

-- d1. The two people whose live school link disagrees with staff.school_worked_at.
--     Q08's rule: the highest live linked school_id differs from school_worked_at.
--     The app shows the link (contactsService reads the last junction row), so
--     shown_school is what the app displays. Staff names and emails are left out;
--     look the staff_id up in the dashboard if needed.
WITH links AS (
  SELECT staff_id, max(school_id) AS linked_school, count(*) AS live_links,
         array_agg(school_id ORDER BY school_id) AS all_live_links
  FROM public.contacts WHERE NOT archived GROUP BY staff_id
)
SELECT t.staff_id, t.is_active, t.data_source,
       t.updated_at AT TIME ZONE 'America/Chicago' AS staff_updated_chicago, t.updated_by,
       t.school_worked_at, w.name AS worked_at_name, w.state_code AS worked_at_state, w.archived AS worked_at_archived,
       l.linked_school AS shown_school, k.name AS shown_name, k.state_code AS shown_state, k.archived AS shown_archived,
       l.live_links, l.all_live_links
FROM public.staff t
JOIN links l USING (staff_id)
LEFT JOIN public.schools w ON w.facility_key = t.school_worked_at
LEFT JOIN public.schools k ON k.facility_key = l.linked_school
WHERE NOT t.archived AND l.linked_school IS DISTINCT FROM t.school_worked_at
ORDER BY t.staff_id;

-- d2. Every junction row for those people, archived ones included. Answers "was the
--     person moved (old link archived, new one added) or linked twice?"
WITH conflicted AS (
  SELECT t.staff_id
  FROM public.staff t
  JOIN (SELECT staff_id, max(school_id) AS linked_school FROM public.contacts
        WHERE NOT archived GROUP BY staff_id) l USING (staff_id)
  WHERE NOT t.archived AND l.linked_school IS DISTINCT FROM t.school_worked_at
)
SELECT c.staff_id, c.school_id, s.name AS school_name, s.state_code, c.archived,
       c.archived_at AT TIME ZONE 'America/Chicago' AS archived_chicago, c.archived_by
FROM public.contacts c
JOIN conflicted USING (staff_id)
LEFT JOIN public.schools s ON s.facility_key = c.school_id
ORDER BY c.staff_id, c.archived, c.school_id;
