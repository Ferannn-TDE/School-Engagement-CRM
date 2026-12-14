# The numbers contract

What every number in the app means, which records it counts, and the one function that
computes it. If a page and this file disagree, one of them is a bug.

**Status: approved and built, 2026-12-13**, except decision 4, which is to be confirmed with
Dr. Gordon.

- **current**: unchanged by Phase 3.
- **built (B0x)**: changed in Phase 3, for that audit finding. "Before" gives the old rule.
- `npm run verify:numbers` tests every rule; `npm run verify:reports-sql` compares the app with
  `db/checks/reports_checks.sql`, in CI too.
- `db/investigate-phase3.sql` works out each changed number both ways (blocks P00 to P18).

## 1. Shared rules

Every number below uses these. Each has an id, so a test can name the rule it covers.

| Id | Rule | Status |
|---|---|---|
| R1 Today | The calendar day in America/Chicago, whatever the browser's time zone. An open page moves to the new day at Chicago midnight or when you return to it. One function: `todayDay`. | built (B01). Before: the browser's own day, fixed when the page loads |
| R2 Listed school | A school that isn't archived. "Active schools" means this in every count. The school's own active switch is only used by the Dashboard's "Active Schools" card. | current |
| R3 Activity that counts | Not archived, at a listed school, dated today or earlier. Any type. A future-dated activity counts from its day. One function: `countedActivities`. | built (B03). Before: under All, the Dashboard and the Reports setup box also count activities at archived schools |
| R4 Person | Not archived. Belongs to the school on their contacts row, else `staff.school_worked_at`. Not counted when that school is archived. "Active" = their active switch is on or blank. | current |
| R5 "Has a contact" | At least one active person at the school. | current |
| R6 Outreach event | Not archived and not a testing date (SAT, ACT, PSAT, AP). | current |
| R7 Upcoming / past | Upcoming: dated today or later. Past: dated before today. Start time doesn't matter. One function: `eventTiming`. | built (B02). Before: the Dashboard and Events list use the start time, so today's event is already "past"; Reports and Priorities use the day |
| R8 No date | An event without a date is neither upcoming nor past, and shows "No date", after dated events. It still counts in event totals. | built (B02). Before: it loads as if dated today |
| R9 Schools on an event | The host school plus the live `event_schools` rows, each once, listed schools only. An archived school is hidden, and back when restored. One function: `eventSchoolIds`. | built (A16). Before: archived schools still count |
| R10 Attendance | An activity of type "Event attendance", from an imported list or logged by hand. One function: `isAttendance`. | built (B08). Before: Event impact counts any imported activity linked to the event, and none logged by hand |
| R11 Schools at an event | R9 plus the schools with attendance (R10) linked to it. One function: `schoolsAtEvent`. | current, with R9 and R10 |
| R12 Event's state | Every state with a school at the event (R11). If no school is listed, also the state named in its location. Otherwise "no state", shown only under All. One event can be in both states. | built (B07). Before: listed schools or location only, so attendance from the other state is lost |
| R13 Last 6 / last 12 months | From the same day 6 or 12 months ago through today, both included. Short months use their last day (Aug 31 → Feb 28). Saved times are read as their Chicago day. One function: `monthsBack`. | built (B04). Before: four versions; the Dashboard's drops the first day at noon |
| R14 County | A county name together with its state. The two Illinois state-run labels are one group, "State-run schools". A blank county is "(no county)". Functions: `countyKey`, and `countyOf` in Reports. | built for Reports and SIUE (decision 6). Before: the Counties pages group them, Reports doesn't |
| R15 Blank count | Not recorded shows "—", never 0. Sums skip blanks. The event form's minimum stays 1. | built (display). Before: the Events list shows 0 |
| R16 Small student counts | A SIUE student count under 5 reads "fewer than 5", zero included (Dr. Gordon, 2026-12-13). | current, except where zero shows as "none" or is left out; audit B14, not part of this phase |

The All / IL / MO choice: schools, people, activities and programs follow the school's state;
events follow R12.

## 2. Dashboard

| Number | Meaning | Rules | Function | Status |
|---|---|---|---|---|
| Active Schools; "total" | Listed schools with the active switch on; all listed schools | R2 | `DashboardPage` → `dashboardFigures` | current |
| Active Contacts; "total" | Active people; everyone on file | R4 | `dashboardFigures` | current |
| Upcoming Events | Outreach events dated today or later | R6, R7, R8 | `eventSummary` | built (B02) |
| Upcoming Events "total" | All outreach events, any date or none | R6 | `eventSummary` | current |
| Next eight events | The soonest upcoming events | R6, R7, R8 | `eventSummary` | built (B02) |
| Activities (12 mo) | Activities in the last 12 months | R1, R3, R13 | `dashboardFigures` | built (B03, B04) |
| Activities "all time" | Activities up to today | R1, R3 | `dashboardFigures` | built (B03) |
| Schools with an Active Contact | Listed schools with an active person, of all listed | R2, R5 | `contactCoverage` | current |
| With Recent Activity (6 mo) | Listed schools whose last activity is in the last 6 months | R3, R13 | `gaps` (schools − never − quiet) | built (B04) |
| Avg Active Contacts / School | Active people ÷ listed schools, one decimal | R2, R4 | `dashboardFigures` | current |

The page only shows what `dashboardFigures` returns, so tests reach every figure.

## 3. Reports and Meeting summary

Range: This month, This semester (the SIUE term holding today, else the last one to end),
This year (from Aug 1), or Custom. Presets stop at today. All from `utils/reports.ts`;
`reportSnapshot` returns every figure and the Meeting summary reuses it. All use R1.

| Number | Meaning | Rules and cutoffs | Function | Status |
|---|---|---|---|---|
| Schools engaged (reached) | Listed schools with an activity in the range. Being listed on an event isn't enough | R3 | `reach` | current |
| Reached for the first time | Of those, the ones whose first activity ever is in the range | R3 | `reach` | current |
| First time, by month | The same schools, in the month of their first activity ever | R3; the first day must be inside the range | `monthly` | built (B06). Before: any first activity in that calendar month, even before the range |
| Activities; by type; by month | Activities in the range | R3 | `activitySummary`, `monthly` | current |
| Visitors | Sum of visitor counts on those activities | R3, R15 | `activitySummary` | current |
| Contact coverage (with, without, by state, by county, by size) | Listed schools by their active people. Not limited by the range | R2, R5, R14 | `contactCoverage` | current (county: R14) |
| Upcoming events; by month; next month; listing a school | Outreach events from today on, no end. "Next month" = through the same day next month | R6 to R9, R12 | `eventSummary` | built (B02, B07, A16) |
| Past outreach events | Outreach events in the range and before today | R6, R7, R12 | `eventSummary` | built (B07), IL and MO only |
| Events with attendance | Past outreach events in the range with attendance from a listed school. The label no longer says "imported" | R10, R12 | `eventImpact` | built (B07, B08) |
| Schools and visitors at an event | The attending schools and their visitor counts. Under IL or MO, that state's schools only | R10, R15 | `eventImpact` | built (B07, B08) |
| Followed up | Attending schools with a call, email, visit or other activity 1 to 60 days after, not linked to the same event. The rate counts an event once its 60 days are over | R3 | `eventImpact` | label built (decision 4, confirmed by Dr. Gordon Dec 14); the count is unchanged. Before: "Other" counted, but the page said call, email or visit |
| Never contacted | Listed schools with no activity up to the range's end | R3 | `gaps` | current |
| Went quiet (6+ months) | Listed schools whose last activity is before the 6-month line, counted back from the range's end | R3, R13 | `gaps` | current |
| Counties with no contact; per county | Counties where no listed school has an activity | R3, R14 | `gaps` | current (grouping: R14) |
| Updated in the last 12 months / older / no date | People by when their record last changed, counted back from the range's end. The amber flag uses the same line, from today | R4, R13 | `dataHealth`, `staleUpdate` | built (B04) |
| Seen by the scraper; websites checked, broken, missing; no county | As named | R2, R4 | `dataHealth` | current |
| Compared with | The same dates last year if logging covers them, else the same number of days before, else nothing | R3 | `comparisonFor`, `loggingStatus` | built (B03): logging start ignores archived schools |

Setup box (admins), built (B03, B10), from a new `setupStatus`:

| Before | Now |
|---|---|
| "N logged so far, since …" (archived schools included) | The same, under R3 |
| "N imported rows so far." (it counts activities, future ones too) | "N activities from M imported lists count in the reports.", under R3. On the Imports page since Phase 4: the setup box hides this step once anything is imported, so it was never shown there |
| "The scraper has run by hand: the newest school-website data is from …" (it is the newest contact or event not marked manual, so an import moves it) | "The newest contact or event not typed in by hand was added …" |

## 4. Priorities

All from `priorityLists`. Every listed school is in exactly one of four groups, checked in
this order, so the groups always add up to all listed schools.

| Group | Meaning | Status |
|---|---|---|
| 1. Recently in touch | Last activity in the last 60 days (from today − 60, included). R3 | current |
| 2. Never reached | An active person, and no activity ever. R3, R5 | current |
| 3. No contact person | No active person, and not in group 1 | current |
| 4. Contacted before, not lately | An active person, and a last activity more than 60 days ago. Longest wait first | built (B05). Before: on no list |

| Number | Meaning | Function | Status |
|---|---|---|---|
| Counties with the widest gaps | Counties (R14, blank left out) with 2 or more listed schools and at least one without a contact person | `countyGaps` | current |
| Sends students, never reached | Listed schools with students in the newest SIUE term and no activity ever. Can overlap the groups | `sendsNeverReached` | current |

## 5. Counties and county pages

| Number | Meaning | Rules | Function | Status |
|---|---|---|---|---|
| Schools; verified; contacts; on file; programs | Listed schools; those verified; active people; everyone; programs not archived | R2, R4, R14 | `countySummaryFromData` | current |
| Events | Distinct outreach events, any date, with a school from the county at them (R11), plus attendance with no event linked, one per import | R6, R9 to R11, R14 | `countySummaryFromData` | built (B09). Before: attendance linked to an archived event or testing date also counts, and an event with schools under both state-run labels counts twice on the Counties page |
| Schools at events; % engaged | Listed schools with at least one such event ÷ listed schools, one decimal | same | `engagementRateFromData` | built (B09), same change |
| Program coverage (county page and Counties chart) | Schools with at least one active program of that type | R2 | `programCoverage` | built (B15). Before: the county page counts programs and says "schools"; the chart counts every program, inactive too |

"At events" includes schools only *listed* on an event, upcoming ones included: that is
the rule before Phase 3, and no finding changed it. Reports' "engaged" is stricter (a logged activity).

## 6. Schools, Events, Contacts

| Number | Meaning | Rules | Function | Status |
|---|---|---|---|---|
| Schools in directory; unverified; contacts per school | Listed schools; those not verified; active (and on file) people | R2, R4 | `contactCountsBySchool`, `SchoolsPage` | current |
| Activity column; last contact | Activities up to today, and the latest day | R1, R3 | `happenedActivities` | current |
| School page: events | Outreach events the school was at (R11), plus its attendance with no event linked | R6, R11 | `getEventsBySchool`, `unlinkedAttendance` | current |
| School page: activities, upcoming | Activities up to today; future-dated ones beside them | R1, R3 | `happenedActivities` | current |
| Engagement score (0 to 100) | Active people up to 3 × 10, activities in the last 6 months up to 3 × 10, events up to 2 × 10, active programs up to 2 × 10. High from 60, medium from 30 | R3, R11, R13 | `computeEngagementScore` | built (B04), the 6-month line |
| Events list: Past badge | Dated before today; no badge without a date | R7, R8 | `eventTiming` | built (B02) |
| Events list: Schools | Schools on the event | R9 | `eventSchoolIds` | built (A16) |
| Events list: Attendees | The number typed on the event, "—" when blank. Not the visitors in Reports | R15 | `countText` | built (display) |
| Events: outreach and testing totals | Events not archived, split by R6 | R6 | `outreachEvents` | current |
| Contacts in database | Everyone on file | R4 | `fetchContacts` | current |

## 7. Generate Lists

| Number | Meaning | Function | Status |
|---|---|---|---|
| Contacts in the selection | People matching every filter. By event: the schools at it (R11) | `buildContactList` | current, with R9 and R10 |
| Addresses | Distinct, well-formed emails, ignoring case and outer spaces | `buildEmailList` | current |
| Without email; duplicates; invalid | Blank; a repeat of an address already seen; a malformed address, once | `buildEmailList` | current |

Addresses + without email + duplicates + **invalid** = contacts in the selection.

## 8. SIUE totals (editors and admins)

| Number | Meaning | Function | Status |
|---|---|---|---|
| Students; from our list; elsewhere; by type; by county; by term | The term's current upload only. Listed schools, plus other institutions under All only | `studentsBySchool`, `otherInstitutions`, `studentsByCounty`, `studentTrend` | current (county: R14) |
| Which upload is read | Every row comes from the one upload the page names for that term. If an upload is replaced while the page loads, it reads again; if it still doesn't match, it shows an error, never a mixed total | `readStudentParts` | built (B12). Before: three separate reads, not checked against each other |
| Visited / not visited, with or without students | Listed schools by any activity ever (R3) and any students that term; four groups holding every listed school once | `outreachGroups` | current |

## 9. Checks that must hold

In `verify:numbers` and `verify:reports-sql`, for All, IL and MO:

1. **IL + MO = All** for every count of schools, people, activities and visitors. Events can be
   in both states or neither, so for them: **IL + MO − in both + no state = All** (decision 1).
   Not meant to add up: percentages, averages, months with data, distinct email addresses, and
   students from other institutions (All only).
2. The four Priorities groups add up to the listed schools.
3. Addresses + without email + duplicates + invalid = contacts in the selection.
4. Dashboard = Reports, as of today: upcoming events, schools with a contact, schools with
   activity in 6 months, and activities over the same 12-month range.
5. Monthly first-time schools add up to the range's first-time schools.
6. Every rule id in section 1 is named by at least one test; a script fails if one isn't.

CI runs both scripts, `verify:reports-sql` on a throwaway Postgres, so a rule changed on one
side fails the pull request. The reference SQL reads `event_schools` since Phase 3; before, it
knew only the host school, which is why it never caught B07.

## 10. Decisions

Approved 2026-12-13, and written into the rules above. Decision 4 was confirmed on Dec 14.

1. **Events in IL + MO = All.** The plain sum can't hold when one event has schools from both
   states. The corrected sum in section 9.
2. **An event's state (R12).** Count attending schools as well as listed ones, as
   the county pages already do.
3. **Attendance (R10).** The type "Event attendance" decides, not how it was
   saved. An imported list saved as "Visit" stays an activity with visitors, but not attendance.
4. **Follow-ups. Confirmed by Dr. Gordon (Dec 14).** "Other" keeps counting as a follow-up, and the label
   says "call, email, visit or other".
5. **Generate Lists sum.** It includes invalid addresses; without them it doesn't add up.
6. **State-run schools in Reports.** One group, as on the Counties pages.

## 11. Known, not changed here

- **Backup:** Export database (Settings) keeps every loaded activity and event link, those of
  archived schools included. Only counts leave them out.
- **Archived participants:** an archived school's link to an event is hidden, never removed.
  Editing the participant list saves only the schools added or taken off, so a restored school is
  back on its events. Nothing deletes `event_schools` rows; a school taken off is archived there.
- **Event impact is empty today** (P11): no activity and no import batch has an event, though 397
  activities are event attendance. The import screen offers "Linked event (optional)", set to "No
  event" until someone chooses one. The page says "No attendance lists are linked to events yet"
  instead of zeros. Linking them is a Phase 4 item (db/README.md, open item 14).
- The import batch dated year **0022** (db/README.md open item 12) makes "logging since" start
  in the year 22 (0022-08-15), so every comparison with last year counts as covered. Correcting the dates fixes it.
- Mar 22 and Oct 4, 2025 were each imported twice (open item 9), so those activities and
  visitors are doubled until one batch of each pair is archived.

## 12. What changed on production

`db/investigate-phase3.sql` on production, 2026-12-13 at 23:42 Central. Two things change on that
day's data. Every other figure is **no change today**: the old rules gave the same answer because
the cases that tell them apart (undated events, archived schools with activities or events, dates
on the 6 or 12 month line, linked attendance, programs) aren't in the data. The rules matter when
they appear.

| Block | Finding | Before | After | Change |
|---|---|---|---|---|
| P08 | B05 Priorities, fourth group | on no list | 286 (IL 218, MO 68) | **new**; the four groups add up to 1,796 (IL 994, MO 802) |
| P03 | Blank attendee counts, Events list | "0" on 260 events | "—" on 260 events | **all 260**; none has a real 0 |
| P01 | B01 activities up to today | 1,077 | 1,077 | no change today |
| P02 | B02 upcoming events | 42 (IL 38, MO 4) | the same | no change today: none undated, none already started |
| P04 | B03, B04 activities, last 12 months | 132 | 132 | no change today: 0 at archived schools, 0 on the boundary day |
| P05 | B04 schools active in 6 months | 61 | 61 | no change today |
| P06 | B04 engagement high / medium / low | 14 / 573 / 1,209 | the same | no change today |
| P07 | B04 updated in the last 12 months | | | no change today |
| P09 | B06 first-time schools by month | 1 + 7 + 7 = 15 | the same | no change today: already matched the semester |
| P10 | B07 outreach events | 233 (IL 147, MO 85, both 0, no state 1) | the same | no change today; 191 past this fall |
| P11 | B08 Event impact | 0 | 0, shown as a sentence | no linked attendance to count |
| P12 | B09 county events; schools at events | 365; 271 | the same | no change today |
| P13 | A16 archived schools on events | 0 | 0 | no change today |
| P14 | B10 imported activities and lists | 1,073 "imported rows" | 1,073 activities from 33 lists | the wording only; shown on the Imports page since Phase 4, not in the setup box |
| P15 | B12 SIUE totals | no rows | no rows | nothing uploaded yet |
| P16 | B15 program coverage | no programs | no programs | no change today |
| P17 | Generate Lists | 2,692 + 1,896 + 55 + 1 = 4,644 | the same | no change; the sum holds |
| P18 | State-run schools as one group, Reports | 218 counties, 109 with no contact | the same | no change today |
