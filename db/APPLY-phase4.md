# Applying Phase 4 to production (038 to 044)

How 038 to 045 went onto production, what each check had to return, and when to stop.
045 went on separately, once the Phase 4 app was live. All eight were applied on Dec 14, 2026.

## Order

1. Apply 038, 039, 040, 041, 042, 043, 044, in that order, one at a time, with a report and
   a "continue" between each.
2. Deploy the Phase 4 app. It needs all seven.
3. Apply 045, only once the new app is live (separate instruction).

The app on main keeps working between steps 1 and 2. From 041 on, it refuses a second live
import of the same file.

## Rules

- Only the Supabase SQL Editor, project School-Engagement-CRM, in a new tab. Never open
  Settings, API keys, Database (password), Auth, Billing or another project. Never read,
  copy or type a key, password or connection string.
- Only SQL from `db/038_*.sql` to `db/044_*.sql`, exactly as committed. Nobody writes or
  changes SQL during the apply. One exception: in 039, the editor copy of line 48 has
  `YOUR-CRM-EMAIL` replaced with the CRM email the owner gives. The email is never
  committed.
- Never run a REVERSE section, and never run 045. No deploy, merge or push during this.
- One block per query: each BEFORE check alone, then the migration block, then the TEST
  block, then each after-check. A fresh, empty query each time.
- Each block is pasted, never typed (the editor would add closing quotes and brackets to
  typed text). Before Run, the editor's text must equal the block taken from the file:
  the same number of lines and the same first two and last two non-blank lines (listed
  below), and if the editor's text can be read back, the whole text.

### What a block is

- **BEFORE check:** the lines given below from the file's header, with the leading `--   `
  taken off each line and nothing else changed. The `--   -- N.` lines are notes, not SQL.
  Check 1 of 038 is two queries (1a and 1b), run one after the other.
- **Migration block:** the lines given below, from `begin;` to the last line before the
  AFTER APPLYING note (`notify pgrst, 'reload schema';`, or `commit;` in 041).
- **TEST block:** from `do $test$` to `$test$;`, without the `/*` and `*/` around it. Every
  one starts `do $test$` / `declare` and ends `end` / `$test$;`, so its line count matters.
- **After-check:** the queries named under each file, taken the same way as BEFORE checks.

A copy for the editor: `sed -n 'A,Bp' db/NNN_*.sql` for a block, and
`sed -n 'A,Bp' db/NNN_*.sql | sed 's/^--   //'` for a check.

## When to stop

- A BEFORE check differs from what is expected below: don't run the migration.
- The migration block shows any error.
- The TEST does not end with its expected message, shows any FAIL line, or the counts
  differ. The TEST always ends in an error: that is the rollback, and it is expected.
- An after-check differs.

On a stop: fix nothing, run no REVERSE, leave the SQL Editor as it is, and report which
block, what was expected and what came back.

"Record" below means any value is fine: write it down, because an after-check compares
with it.

The editor may ask for confirmation before running a query that drops something. Confirm
it only for the 038 and 040 migration blocks, and only if every object the warning names
is one that file drops: in 038 the triggers `stamp_activity_insert`, `stamp_activity_update`
and `stamp_archive` (on `activities`, `import_batches` and `import_rows`); in 040 the
function `create_import_batch` (the 10-argument form). Any other warning, or one that
names anything else: stop.

## After each migration

Paste every result into that file's "Checked before applying" section, inside its comment,
in this shape, and commit it locally (no email in it):

```
Applied to production on <date> (SQL Editor, by <who>).
BEFORE 1: <result>          expected: <expected>
...
Migration: no error.
TEST: <the message>          expected: <n> PASS, 0 FAIL
AFTER 1: <result>           expected: <expected>
```

Then report each check with expected against actual, the TEST counts, and anything
unexpected, and wait for "continue".

---

## 038: import audit and log

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1a | 34 | one row, `null` |
| BEFORE 1b | 35–37 | no rows |
| BEFORE 2 | 41–44 | activities 7 `archived, archived_at, archived_by, created_at, created_by, updated_at, updated_by`; import_batches 5 `archived, archived_at, archived_by, created_at, created_by`; import_rows 5, the same five |
| BEFORE 3 | 47–48 | no rows |
| BEFORE 4 | 50–51 | `0` |
| BEFORE 5 | 56–57 | exactly 10 rows, in any order: import_batches `guard_bulk_delete`, `require_other_text`, `stamp_archive`; activities `guard_bulk_delete`, `require_other_text`, `stamp_activity_insert`, `stamp_activity_update`, `stamp_archive`; import_rows `guard_bulk_delete`, `stamp_archive` |
| BEFORE 6 | 59–60 | activities `1106` and batches `41` (the totals of the Dec 14 type counts below); import_rows and newest_edit: record |

- **Migration:** lines 62–199 (138 lines). Starts `begin;` / `alter table public.import_batches`;
  ends `commit;` / `notify pgrst, 'reload schema';`.
- **TEST:** lines 212–318 (107 lines). Expect
  `TEST 038 finished: 25 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** BEFORE 2 again (lines 41–44): all three tables 7, each with the seven names
  listed for activities. Then BEFORE 6 again (lines 59–60): the same four values as before.

## 039: year 2022 and date checks

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 25–26 | one row: batch `8a2048d3-5a93-4f18-b3c9-90a26a4861d7`, activity_date `0022-08-15`, row_count `176`, archived `false`; the other columns: record |
| BEFORE 2 | 29–30 | `0022-08-15`, archived `false`, count `93`; possibly a second row `0022-08-15`, archived `true` (record its count); no other date; visitors: record |
| BEFORE 3 | 32–36 | no rows |
| BEFORE 4 | 38–40 | no rows |
| BEFORE 5 | 42 | exactly `guard_bulk_delete`, `require_other_text`, `stamp_archive` |

- **Migration:** lines 44–146 (103 lines), with `YOUR-CRM-EMAIL` on line 48 replaced in the
  editor only. Starts `begin;` / `-- Put your CRM sign-in email here: the correction is
  stamped with it. …`; ends `commit;` / `notify pgrst, 'reload schema';`. Before Run, line 5
  of the editor (line 48 of the file) must read
  `select set_config('crm.actor', '<email>', true);` and no `YOUR-CRM-EMAIL` may be left.
- **TEST:** lines 162–238 (77 lines). Expect
  `TEST 039 finished: 18 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** the query on lines 150–152: `2022-08-15`, `2022-08-15`, `false`, `93`, plus
  `2022-08-15`, `2022-08-15`, `true`, and BEFORE 2's archived count if it had one. Nothing
  on 0022. Then BEFORE 3 again (lines 32–36): no rows.

## 040: editable imports and the activity-type rule

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 39 | `import_changes` |
| BEFORE 2 | 48–49 | exactly these five rows, all prosecdef `false`. Each row shows `md5` and `md5_no_cr` (the body with `\r` taken out; production bodies can hold `\r\n`, as `app_role()` did). A row passes if either matches its fingerprint; STOP only if neither does: `archive_import_batch(uuid)` `72e8b903ecb7eb06a6fd195f18e4e5ed`; `attach_import_rows(uuid,text,jsonb)` `a8b01f2a03fb8a4e754178395aa21440`; `create_import_batch(text,text,integer,text,date,text,integer,jsonb,jsonb,text)` `da4e5b16934cba8b1fc82fc5917719d1`; `insert_import_rows(uuid,jsonb)` `7446c13871aede12a1359b66fe065830`; `restore_import_batch(uuid)` `3ef9e3def69feec09197e68717726f9b` |
| BEFORE 3 | 53–56 | exactly two rows: `activities`, `activity_type`, `text`, `b`, empty rule; `import_batches`, the same |
| BEFORE 4 | 59–60 | no rows |
| BEFORE 5 | 038's lines 59–60 | activities `1106`, batches `41`, import_rows as after 038; newest_edit: record (039 moved it) |
| BEFORE 6 | 73–76 | exactly these eight rows: activities `call` 3, `email` 1, `event_participation` 420, `other` 2, `visit` 680; import_batches `event_participation` 16, `other` 1, `visit` 24 |

- **Migration:** lines 78–745 (668 lines). Starts `begin;` /
  `-- ── Activity types ───…`, and its first statement is
  `alter table public.activities add constraint activities_activity_type_check`; ends
  `commit;` / `notify pgrst, 'reload schema';`. If any existing row had another type, the
  migration stops with "is violated by some row" and changes nothing: that is a stop.
- **TEST:** lines 765–984 (220 lines). Expect
  `TEST 040 finished: 67 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** 038's lines 59–60: the same values as BEFORE 5. Lines 73–76: the same eight
  rows as BEFORE 6. Lines 754–755: exactly two rows, both convalidated `true`:
  `activities`, `activities_activity_type_check`; `import_batches`,
  `import_batches_activity_type_check`; each
  `CHECK ((activity_type = ANY (ARRAY['event_participation'::text, 'visit'::text, 'call'::text, 'email'::text, 'other'::text])))`.

## 041: one live import per file

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 16–18 | no rows. STOP if any: nothing may be archived to make room |

- **Migration:** lines 20–22 (3 lines): `begin;` /
  `create unique index import_batches_one_live_per_file on public.import_batches (file_hash) where not archived;` /
  `commit;`.
- **TEST:** lines 43–84 (42 lines). Expect
  `TEST 041 finished: 5 PASS, 0 FAIL. Everything above was rolled back.`
- **After 1:** lines 28–30. One row: `import_batches_one_live_per_file`, is_unique `true`,
  is_valid `true`, only_where `(NOT archived)`, definition
  `CREATE UNIQUE INDEX import_batches_one_live_per_file ON public.import_batches USING btree (file_hash) WHERE (NOT archived)`.
- **After 2:** lines 32–33. `0`.

## 042: school and contact uploads

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 35 | three `null`s, in columns `directory_imports`, `directory_import_items`, `all_imports` (each column is named: unnamed, all three were `to_regclass` and the editor showed only one) |
| BEFORE 2 | 38–39 | any rows: record |
| BEFORE 3 | 41 | any number: record |
| BEFORE 4 | 44–46 | any numbers: record |

- **Migration:** lines 48–490 (443 lines). Starts `begin;` /
  `create table public.directory_imports (`; ends `commit;` /
  `notify pgrst, 'reload schema';`.
- **TEST:** lines 528–669 (142 lines). Expect
  `TEST 042 finished: 40 PASS, 0 FAIL. Everything above was rolled back.`
- **After 1:** lines 503–518. Exactly these seven rows (name, kind, found, rls_on,
  signed_in, anon; rls_on is empty for the view and the functions):

  | name | kind | found | rls_on | signed_in | anon |
  |---|---|---|---|---|---|
  | all_imports | view | true | | true | false |
  | directory_import_blockers | function | true | | true | false |
  | directory_import_items | table | true | true | true | false |
  | directory_imports | table | true | true | true | false |
  | import_directory | function | true | | true | false |
  | restore_directory_import | function | true | | true | false |
  | roll_back_directory_import | function | true | | true | false |

## 043: website-update answers

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 33 | no rows |
| BEFORE 2 | 35 | exactly two rows: `schools` `protect_manual_edits`; `staff` `protect_manual_edits` |
| BEFORE 3 | 38–40 | schools `16`, staff `7`; the field lists: record |
| BEFORE 4 | 43–44 | a primary or unique key on exactly `(school_id, staff_id)` |
| BEFORE 5 | 47–48 | `56ba06597b96e0b0ea46b76ff2d12312` |
| BEFORE 6 | 50–51 | schools and staff counts: record |

- **Migration:** lines 53–113 (61 lines). Starts `begin;` /
  `create function public.resolve_website_update(p_table text, p_id text, …`; ends
  `commit;` / `notify pgrst, 'reload schema';`.
- **TEST:** lines 123–288 (166 lines). Expect
  `TEST 043 finished: 25 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** BEFORE 6 again (lines 50–51): the same counts.

## 044: event end time and notes

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 33–34 | no rows |
| BEFORE 2 | 37–38 | `date` `date`; `time` `time without time zone` |
| BEFORE 3 | 41–42 | `Editors add` `RESTRICTIVE` `INSERT`; `Editors change` `RESTRICTIVE` `UPDATE` |
| BEFORE 4 | 45–49 | no rows |
| BEFORE 5 | 51–52 | events, scraped, newest_change: record |

- **Migration:** lines 54–88 (35 lines). Starts `begin;` / `alter table public.events`;
  ends `commit;` / `notify pgrst, 'reload schema';`.
- **TEST:** lines 102–208 (107 lines). Expect
  `TEST 044 finished: 22 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** lines 91–92: BEFORE 5's three values unchanged, with_end `0`, with_notes `0`.

After 044: a summary report, then stop. The app is deployed next, and 045 waits for its
own instruction.

## 045: the last direct write to import rows

Applied on its own instruction, after the Phase 4 app was live.

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | — | On the live app: import a TEST list with one visitor name, Remove name, the name is gone and the change log says "Removed a visitor's name"; roll the TEST list back |
| BEFORE 2 | 14–15 | one row: `visitor_name` `UPDATE` |

- **Migration:** lines 17–19 (3 lines). Starts `begin;` / `revoke update (visitor_name)`;
  ends `revoke update (visitor_name) …` / `commit;`.
- **TEST:** lines 31–74 (44 lines). Expect
  `TEST 045 finished: 7 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** lines 22–23, BEFORE 2 again: no rows.

## 046: rollback compares content only (fix-directory-rollback)

Applied 2026-12-14. Follows the same rules as 038 to 045.

| Check | Lines | Expected |
|---|---|---|
| BEFORE 1 | 29 | exactly three rows: `5aff3e75-…` `TEST-p4-directory.xlsx` `false`; `85e78e3d-…` `TEST-p4-contacts-edit.xlsx` `true`; `671fa543-…` `TEST-p5-school.xlsx` `true` |
| BEFORE 2 | 32–33 | md5 and md5_no_cr both `3b9c59e5a105e3942eb483c3c9f73196`; `true`; `{search_path=""}` |
| BEFORE 3 | 36 | `5aff3e75-…` 4; `671fa543-…` 1; `85e78e3d-…` 1 |

- **Migration:** lines 38–67 (30 lines). Starts `begin;` / `do $only_test_uploads$`; ends
  ` where import_id in (…);` / `commit;`. If any other upload exists it stops with
  `046 stopped, nothing changed: …`: that is a stop.
- **TEST:** lines 85–209 (125 lines). Expect
  `TEST 046 finished: 16 PASS, 0 FAIL. Everything above was rolled back.`
- **After:** lines 71–72: total `6`, stale `0`. Lines 74–75: `true`, `{search_path=""}`, md5 recorded
  (locally `78dd80a2faab3120e7c7f70b52ab84d5`).
- **Then, in the app:** roll back D1 (`5aff3e75-…`, TEST-p4-directory.xlsx) so it shows as rolled back.

## Rehearsed

On Dec 14, 2026 the whole procedure ran on a local Postgres with production's columns,
NOT NULLs, foreign keys and trigger bodies, using exactly these line ranges: every check
ran, every migration applied, the TESTs gave 25, 18, 67, 5, 40, 25 and 22 PASS with 0 FAIL,
and every after-check matched. The local data is not production's, so the counts there
differ from the ones expected above.
