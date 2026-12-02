# Cougar Connection Scraper

The scraper collects school, staff and outreach-event information for the Cougar Connection CRM. It starts with Illinois and Missouri school directories, resolves school websites, extracts contacts and calendars, and submits accepted results to PostgreSQL.

This README covers installation, architecture, configuration, operation, testing and extending the scraper.

## Contents

- [Architecture](#architecture)
- [Installation](#installation)
- [Configuration](#configuration)
- [Running the scraper](#running-the-scraper)
- [Troubleshooting](#troubleshooting)
- [Development and new features](#development-and-new-features)
- [Integration testing and releases](#integration-testing-and-releases)

## Architecture

The scheduled workflow runs a Python 3.11 batch process. Collection uses `requests` and Beautiful Soup, workbook parsing uses `openpyxl` and `xlrd`, ICS parsing uses `icalendar`, and database access uses Psycopg 3. Fuzzy comparisons use Python's `difflib.SequenceMatcher`. Optional browser rendering uses Playwright and is disabled by default; it is not installed by the standard requirements file.

1. **Load the roster.** `StateRoster` reads Illinois directory workbooks and Missouri DESE records. MSHSAA supplies additional private-school profiles; it is not an exhaustive private-school census. Source IDs become stable, state-prefixed facility keys.
2. **Resolve each school.** The resolver scores candidate pages using school identity, location and link evidence. A heap chooses the highest-scoring candidate next. Visited sets avoid repeated traversal. The default search allows 12 candidate visits to depth 2 per seed, with up to three seeds. Sitemap and platform discovery can make additional requests, so 12 is not a total HTTP-request limit.
3. **Extract contacts and events.** Contact and calendar discovery uses ranked candidates, with limits of eight successful contact pages and five calendar pages. It is not another unrestricted breadth-first traversal. The district fallback has its own bounded best-first search. Parsers handle supported HTML, JSON and ICS representations; IACAC events enter through a separate source adapter.
4. **Normalize and review.** Results retain school identity, provenance and extraction evidence. Contact quality checks reject weak or misleading records. Events are filtered to the configured window, normally today through the next 365 days. Recurring ICS families are held for review rather than expanded. Cancelled events are skipped.
5. **Export results.** The pipeline produces JSON reports and, when enabled, passes accepted results to the PostgreSQL writer.

Six workers process schools in windows of 48. Shared page-cache access is synchronized, while request sessions are thread-local. The page cache is cleared between windows; robots and host-timing state last for the process. 

### Source map

| File | Responsibility |
| --- | --- |
| [main.py](main.py) | Orchestration, dependency injection, checkpoints and exports. |
| [sources.py](sources.py) | Directory adapters, paging and roster assembly. |
| [resolver.py](resolver.py) | Candidate scoring, school identity and best-first website search. |
| [scraper.py](scraper.py) | Contact/calendar discovery and parsing. |
| [district_contacts.py](district_contacts.py) | Bounded district fallback for unresolved schools. |
| [contact_quality.py](contact_quality.py) | Contact evidence scoring and filtering. |
| [iacac_events.py](iacac_events.py) | External IACAC event collection. |
| [models.py](models.py) | Shared data objects and contracts. |
| [helpers.py](helpers.py) | Configuration, HTTP utilities, normalization and SQL constants. |
| [database.py](database.py) | Row conversion, identity matching and transactional writes. |
| [data_integrity.py](data_integrity.py) | Fail-closed checks of database edit protection. |
| [run_audit.py](run_audit.py) | Before-run snapshots and after-run comparisons. |
| [tests/](tests/) | Parser, pipeline, identity and database regression tests. |
| [Monthly workflow](../.github/workflows/monthly-scraper.yml) | Scheduled/manual collection and artifact handling. |
| [Test workflow](../.github/workflows/scraper-tests.yml) | Dedicated scraper test execution. |
| [Database documentation](../db/README.md) | Database-side migration context. |

### Output files

`output/results.json` contains pipeline results and resolution evidence. `schools.json`, `contacts.json`, `events.json` and `iacac_events.json` contain collected proposals. `review.json`, `contact_quality.json` and `calendar_review.json` explain collection issues. `database_integrity_review.json` records writer holds after a successful write. `checkpoint.json` supports validated resumption when explicitly enabled. The `raw/` directory retains source captures where implemented.

Files are generated in `output/`. For scheduled runs, consult the workflow artifact paths to see which files are retained for download.

## Installation

Use a separate checkout and Python 3.11 to match the workflow. Run the following commands from the repository root on Linux or the GitHub runner. The virtual environment isolates dependencies from other applications; activation makes python and pip refer to that environment.

```bash
python3.11 -m venv .venv
source .venv/bin/activate
python -m pip install -r Scraper/requirements.txt
python -m pip check
```

The -m option runs a module using the selected interpreter. The -r option installs the pinned dependency file. pip check reports incompatible or missing installed dependencies. On Windows PowerShell, activate with .\.venv\Scripts\Activate.ps1 after creating the environment with your installed Python 3.11 launcher.

### Run tests without a database

```bash
cd Scraper
env -u DATABASE_URL -u SCRAPER_TEST_DATABASE_URL \
  python -m unittest discover -s tests -p 'test_*.py' -v
```

env -u removes both database variables for this process. unittest discover searches tests for files matching test_*.py; -v prints individual results. Running from Scraper makes the project’s plain module imports resolve. From the repository root, the equivalent discovery command is python -m unittest discover -s Scraper/tests -t Scraper -p "test_*.py" -v, with the same environment isolation.

Some tests require a PostgreSQL test database and are skipped when its connection variable is absent. Use the database-test instructions below when validating integration changes.

### Keep credentials scoped

DATABASE_URL is a direct PostgreSQL URI supplied through the runtime environment or GitHub repository secret. Do not put it in source files, reports or shell transcripts. Use a disposable database for integration tests. A missing production secret stops main.py because UPLOAD_DATABASE defaults to True.

## Configuration

| Setting in helpers.py | Default | What it changes |
| --- | --- | --- |
| UPLOAD_DATABASE | True | Constructs the writer; requires DATABASE_URL. |
| DATABASE_MODE | upsert | The only accepted writer mode. |
| WORKERS / RESOLVE_WINDOW | 6 / 48 | Concurrent school tasks and batch size. |
| MAX_PAGES / MAX_DEPTH | 12 / 2 | Homepage candidate visits and depth per seed. |
| MAX_DISTRICT_CONTACT_PAGES / MAX_DISTRICT_DEPTH | 8 / 2 | Unresolved-school district fallback. |
| USE_BROWSER | False | Optional Playwright rendering in resolution. |
| RESUME_CHECKPOINT / SKIP | False / 0 | Reuse validated checkpoint results; skip an initial roster slice. |

These are Python constants, not a general command-line interface or environment-variable configuration. Exporting UPLOAD_DATABASE=false does not disable upload. Contact and calendar successful-page limits of eight and five are literals in SchoolScraper.scrape. IACAC endpoint and Knack identifiers do have environment overrides; see helpers.py near its top.

### Run collection without writing the database

From Scraper, this process-local invocation sets the imported main-module flag before calling main. It does not edit the repository. Use it in a disposable working copy because collection rewrites output files.

```bash
env -u DATABASE_URL python -c \
  'import main; main.UPLOAD_DATABASE = False; main.main()'
```

This downloads public source data and exports proposed results without creating DatabaseWriter. It also means the run does not read production archive settings or client URL overrides. To compare behavior with those settings, supply an explicit settings fixture or a staging connection in a controlled harness. Do not assume an export-only run is identical to production.

### Scope a diagnostic run deliberately

SKIP removes the first N source records; it is not a limit and not a state filter. For one-school debugging, build a fixture or inject a roster exposing load() and returning only the intended schools. SchoolReach accepts a roster, resolver, scraper, database_writer and external_event_sources. Passing database_writer=None provides a clear upload boundary. Before raising crawl limits, measure runtime, host load and incorrect school assignments as well as successful matches.

Changing website_override changes the school’s initial seed list. It does not turn off all traversal inside search_seed. staff_page_override is prioritized as a contact candidate. Overrides are read once near run start, so client changes during collection generally affect the next run. Never disable validation just to force an override to be accepted.

## Running the scraper

### Before dispatch

Confirm the deployed revision and whether Monthly School Scraper is enabled. The checked-in workflow declares a monthly cron of 17 2 2 * * with America/Chicago, manual dispatch, a 360-minute job timeout and a concurrency group that does not cancel a running job. Verify the next scheduled execution in GitHub. Local processes or other workflows are not covered by that concurrency group.

Provide `DATABASE_URL` through the runtime environment or repository secret. The target database must have the application schema and migrations required by the scraper.

### Snapshot and execute

The workflow generates a unique label from its run ID and attempt, then executes these commands from Scraper with DATABASE_URL already supplied securely. For a supervised manual run, substitute a unique lowercase label containing only letters, digits and underscores, with a maximum of 40 characters.

```bash
python run_audit.py snapshot --label run_example_1
python main.py
python run_audit.py changes --label run_example_1 --out output
```

snapshot copies all seven affected tables into backup and refuses to reuse an existing label. main collects and uploads. changes compares the live rows with that snapshot and writes changes.csv and changes_summary.json. --out selects the report folder. Run changes even after a failed scraper process if the snapshot completed; the workflow already attempts this through its always condition.

### Review run results

Check both the process outcome and the reports. An ordinary extraction failure can become an authority-only result, and an external IACAC error can be logged without failing the whole run. A green job therefore does not prove full source coverage. Conversely, a failed upload can leave complete collection JSON files because exports precede the write transaction.

Review source coverage, unresolved schools, extraction diagnostics and the workflow logs after each run.

## Troubleshooting

| Symptom | First evidence | Likely next action |
| --- | --- | --- |
| Whole run stops before crawl | Source exception and output/raw captures. | Check directory schema, paging and IDs. Do not substitute an empty roster. |
| School unresolved | review.json and results.json resolution trace. | Check seed, redirects, page identity and rejected route evidence. |
| Contact missing or rejected | contact_pages, contact_quality.json and extraction method. | Separate discovery failure from parser rejection or assignment mismatch. |
| Event absent | Calendar page list and calendar_review.json. | Check the date window, category, recurrence hold and timezone parsing. |
| Upload stopped by protection check | Exception from verify_protection. | Inspect deployed triggers and connection context; retain protection. |
| Export contains rows absent from DB | database_integrity_review.json, then actual rows. | Check manual/archived school filters and identity holds. |
| Transaction aborted or lock timeout | Database exception and changes report. | Identify conflicting DDL, uniqueness, FK or concurrent writes before rerunning. |

### Follow a record through the pipeline

Start with facility_key, then locate the roster School, its Resolution trace, the SchoolResult and the DatabaseRows conversion. This shows whether the problem is the source identity, the selected website, extraction, quality filtering or database acceptance. Counts at these stages have different meanings. A parsed contact is not necessarily an inserted staff member.

## Development and new features

### Choose the narrowest extension point

| Change | Main code | Required evidence |
| --- | --- | --- |
| New roster or state | sources.py, models.py, STATE_NAMES | Stable IDs, full paging, scope rules and failure behavior. |
| New school platform | resolver.py PageJudge and candidate discovery | Correct school accepted; district and sibling schools rejected. |
| New contact layout | scraper.py ContactParser; contact_quality.py | Real person, title and contact details remain associated. |
| New calendar format | scraper.py EventParser; helpers.py time utilities | Timezone, identity, recurrence and cancellation semantics. |
| External event provider | iacac_events.py pattern; main.py source injection | Stable source identity, bounded paging and duplicate handling. |
| New database field | models.py, DatabaseRows, SQL and migration | Ownership, locks, defaults and backwards compatibility. |

A source adapter should return School objects with stable facility keys, state, provenance and available identity/location evidence. Keep official identifiers when they are reliable. Do not derive a replacement key merely because a website name or address changed. Add the adapter to StateRoster and update the accepted state map when expanding beyond Illinois and Missouri.

Capture a small sanitized fixture for the new source or layout, then test the parser against that fixture. Include a malformed record, missing page, duplicate ID and another school with a similar name. For paged sources, prove the termination condition and what happens when a later page fails. An empty result must not silently mean that every school disappeared.

### Preserve event identity across improvements

School event IDs combine school key, title and a historical start representation; IACAC IDs combine source URL, title and historical start. The identity_start field preserves previous timestamp semantics while local display time is corrected. Before changing these ingredients, produce old/new ID comparisons from fixtures and define how existing records will be reconciled.

Current events store a Central local date and time without a timezone. School calendar events use start_local when available. The database does not store the full source description or end time from the Event model. A new feature needing those values requires a schema and app contract change, not just parser output.

Recurrence expansion is not currently implemented; recurring ICS families are held. If adding it, use occurrence identities, bounded expansion, exception handling and cancellation rules.

## Integration testing and releases

### Run SQL tests only on a disposable database

The real-SQL harness creates and drops scraper_test for each test. It rejects URLs containing supabase, but this string check is not a complete safety boundary: a custom production hostname could still pass. Provision an isolated database with disposable credentials and verify its target before setting SCRAPER_TEST_DATABASE_URL. Do not run these tests concurrently against the same database.

```bash
env -u DATABASE_URL python -m unittest discover \
  -s tests -p 'test_*.py' -v
```

Run that command from Scraper after securely setting SCRAPER_TEST_DATABASE_URL to the disposable instance. Removing DATABASE_URL isolates the production setting while retaining the test setting. The harness installs its own test schema and reviewed edit trigger. A full pass here still does not verify every production grant, policy, index or migration; run staging checks with the real schema as well.

### Release procedure

Run the relevant fixture and integration tests, then compare collection results on a representative sample. Check school resolution, contact association, event times and source coverage. Validate the revision in staging before deploying it to the scheduled workflow. Update this README whenever configuration, dependencies, outputs or extension points change.

The dedicated scraper test workflow covers changes under `Scraper/**` and its own workflow file. Run the suite explicitly when changing a dependency outside those paths. The monthly workflow performs syntax/import checks; use the test workflow for the full unit suite.

Do not execute every numbered SQL file as a fresh deployment script. The repository includes historical data repairs and restore migrations, including db/015, 016, 018, 019 and 020. Have the database owner distinguish current schema requirements from one-time data interventions.
