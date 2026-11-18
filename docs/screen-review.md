# Screen review

Reviewed on 17 November 2026. Every screen was opened twice: on the first vault, which is full, and on an empty vault built by the pipeline with no record and no data. The second pass shows what a new person would see before they add anything.

The question for each screen: would this work for someone else?

## Summary

| Verdict | Screens |
|---|---|
| Works for anyone who has the device data | Trends, Replay, Insights, Workouts, Activity, Body, Heart, All data |
| The idea is generic, but the content was written by hand | Home (Needs attention), Timeline, Labs, Medications, Imaging, Documents, Profile, Visit prep |
| Tied to one device | Sleep, where half the screen is about a CPAP machine |
| Built on data only the first vault has | Mind, and the Insurance and import-check parts of Documents |

## What broke on the empty vault

The server held up: 29 of 30 endpoints answered with empty results. The screens did less well. All six problems were fixed on 18 November 2026, and checked on an empty vault, on a copy of the first vault with its CPAP data removed, and on the first vault itself.

| Problem | Was | Now |
|---|---|---|
| Labs crashed with no results | The whole app went blank until it was reloaded | "No lab results in this record." A crash inside any screen now stays in that screen |
| Timeline never finished loading | "Loading…" for good | "Nothing dated in this record." Lanes appear only for kinds of entry the record has |
| One night's detail returned a server error | Error for a night with no data | Answers with an empty night |
| A scan appeared that the person doesn't have | The pipeline wrote two entries into every vault | The entries moved to the record. "No scans in this record." |
| Heart showed only its controls | No message | "No heart data in this record." |
| Sleep showed a CPAP panel full of zeros | "0 of 0 nights with the mask" | "No sleep in this record." With sleep and no machine, the screen leads with nights recorded, nights of 7 hours or more and the shortest night, and says a CPAP card can be added |

The entries below describe each screen as it was reviewed, before these fixes.

## Screen by screen

Each entry lists what the screen shows, where the data comes from, and what stands between it and a second person.

### Home
- **Shows:** last night's sleep, pinned measures for a week, month or year, Needs attention, the latest labs outside their range, and what is being taken now.
- **Data:** the measures cache, `followups`, `profile`, sleep records, treatments.
- **Empty vault:** fine. "No sleep recorded", "Nothing flagged".
- **For someone else:** the layout carries over. Needs attention does not: see below. The sleep block mentions the mask.

**Needs attention is written by hand.** It reads the `followups` table, which comes from the record. The first vault has 17 items: 12 from the first reading of the records, and 5 added later. Each has a level (first, follow or track), a title, what was found, what is missing, and what to ask a doctor. Five carry numbers that update at build time, such as how much of the night a treatment covers. The judgment in all 17 was written in a working session, not computed. A new person would have an empty section. The plan is to compute it: see `plan.md`.

### Trends
- **Shows:** a strip of treatments, single doses and visits across the top, then one lane per chosen measure: daily values, a running average, and a low to high band. A shared hover readout, drag to zoom, a table view, and up to 8 measures at once.
- **Data:** the measures cache (`metrics`, `daily`, `points`), plus `treatments`, `events` and `conditions` for the strip.
- **Empty vault:** fine. "0 measures", "No measures selected".
- **For someone else:** the lanes and the picker work as they are. This is the most generic screen in the app. Five things are shaped by the first vault:
  - **The six views are fixed in the code.** `Compare.tsx` lists them by measure id, and they include CPAP and insulin. They are presets, not saved views: nothing a person builds is kept, apart from the address of the page.
  - **The treatment strip is hand-written content.** On the first vault it fills more than half the first screen in a one-year view, so the measures start below it.
  - **The same thing from two devices is two measures.** Steps from Apple and steps from Google Fit sit side by side, the second marked "· Google Fit". Nothing merges them or prefers one.
  - **Measure groups are uneven.** The first vault has 28 groups for 208 measures. Some are broad ("Heart"), some are one report's heading in Spanish, and some are single panels.
  - **Thin measures crowd the picker.** 60 of the 208 have fewer than 5 values.
- **Where the measure names come from:** a table in the app's code maps about 40 Apple Health types to a readable name, a group and how a day is summed. A type that isn't in the table still appears, under a name made from its type.

### Timeline
- **Shows:** every dated entry in the record on eight lanes (visits, tests and labs, imaging, medications, diagnoses and events, sleep, other documents, insurance and invoices), with a filter for Documented or You said, and the entries listed below.
- **Data:** `events`, `lab_reports`, `treatments`, `doc_meta`.
- **Empty vault:** stuck on "Loading…". The screen waits for a time window that is only set when there is at least one entry.
- **For someone else:** better than it first looks. Of the 367 entries on the first vault, 243 are worked out by the server, not written:
  - 102 medication starts and stops, made from treatment courses
  - 104 documents, from the document list, with invoices and insurance forms on a lane that starts switched off
  - 37 lab reports
- **What is hand-written:** the 124 events. 29 of them rest only on the person's word, and 61 point at a file.
- **Shaped by the first vault:** the eight lanes are fixed in the code, and "Sleep" is a lane of its own for six entries. A lab draw can appear twice, once as an event and once as its report.

### Replay
- **Shows:** the record played forward week by week: lab results, body measures and devices, and results outside their range at each visit.
- **Data:** the measures cache, `events`, and the date of birth from `profile_facts`.
- **Empty vault:** fine. "Nothing dated in this record to play through."
- **For someone else:** works. One list is fixed in the server: which measures sit under Body, Heart, Sleep and breathing, and Movement. It names 18 measures and includes three CPAP ones. A measure the person doesn't have is skipped.

### Insights
- **Shows:** what moved in the last 90 days against the 90 before and against a year ago, measures that move together, year against year, the latest results outside their range, and tests last done over a year ago.
- **Data:** the measures cache only. Every figure on this screen is computed.
- **Empty vault:** fine.
- **For someone else:** works. The rules are plain and could be shown: a measure needs at least 120 days of data, and a change is sized by that measure's own day-to-day spread. One list is fixed: the 14 measures compared for "move together", which includes two CPAP ones.
- **Why it matters:** this is the model for a computed Needs attention. It already produces three kinds of finding without any hand-written text.

### Sleep
- **Shows:** stages per night, every night on a clock or a calendar, one night breath by breath, blood oxygen by month, the sleep test, and the machine with its settings and their changes.
- **Data:** sleep records from Apple Health, and six `cpap_` tables.
- **Empty vault:** shows the machine's panel with zeros, and asking for one night returns a server error.
- **For someone else:** two halves.
  - **The watch half is generic.** Where several apps recorded the same night, it uses the one that recorded the most sleep. No app or device is named in the code.
  - **The machine half assumes a ResMed CPAP.** The two sleep files mention the mask or the machine 23 times. The hero block leads with mask coverage. Blood oxygen is split into "before the machine", "with the mask on" and "with the mask off".
- **Shaped by the first vault:** the screen is organised around one condition. For a person without sleep apnea, most of it should not appear.

### Heart
- **Shows:** blood pressure, heart rate by hour and month, heart rate still and moving, readings taken at visits and from photos, what the watch flagged, ECG recordings, one day beat by beat, and workouts by month.
- **Data:** Apple Health records, `ecg`, `workouts`, and `vital_signs` for readings written on documents.
- **Empty vault:** only the range buttons show, with no message.
- **For someone else:** works with an Apple Watch. Nothing is tied to the first vault. No blood pressure thresholds are written into the screen. "Readings from visits and photos" depends on documents having been read.

### Body
- **Shows:** body composition, glucose by meter, sound around you, and loud sound alerts.
- **Data:** Apple Health records, and weight from Google Fit where it exists.
- **Empty vault:** fine. "No body measurements in this record."
- **For someone else:** works. It is a short screen: four blocks, all from a phone, a watch or a scale.

### Mind
- **Shows:** treatment and sessions over time, runs of heavy health searching, searches by theme, searches naming a serious illness, the quiet stretch at night against measured sleep, the person's own words, and what an insurer excluded.
- **Data:** ten tables. Six came from one import that only the first vault has: `worry_monthly`, `worry_episodes`, `online_monthly`, `online_vs_measured`, `own_words` and `doctoralia_appointments`. Therapy session dates came from chats that were read once and then removed. The insurer's exclusions are facts read from documents.
- **Empty vault:** fine. "Nothing about mental health in this record."
- **For someone else:** always empty. No intake lane produces search history, online activity or a person's own posts.
- **Shaped by the first vault:** entirely. It is also the most sensitive screen: it puts searches and private messages beside clinical data.

### Workouts
- **Shows:** every workout by kind and source, and one workout with its route, optionally over a street map.
- **Data:** Apple Health workouts and routes, Google Fit sessions and track points.
- **Empty vault:** fine.
- **For someone else:** works. On the first vault, 2,486 of 2,644 workouts are Google Fit sessions, and 2,212 are walks, most of them recorded automatically. Real workouts are hard to find among them. The names for Google Fit's apps and activities are a short table in the server.

### Activity
- **Shows:** goals met per day and by month, every day on a calendar, hours stood by time of day, and one day from the fitness band.
- **Data:** Apple Health activity summaries, and Google Fit intervals.
- **Empty vault:** fine. "No activity rings in this record."
- **For someone else:** works for an Apple Watch. The three goals are Apple's rings, so a person with another watch gets only the last block.

### Labs
- **Shows:** the results furthest outside their range, then every test on every draw, grouped by panel and coloured against the range on its report. Results given in words, and each result linked to its report.
- **Data:** `results`, the measures cache, and two one-off tables, `catecholamines` and `serology`.
- **Empty vault:** crashes the whole app.
- **For someone else:** the table of tests is generic once results exist. Three things are not:
  - **Panel order is fixed in the code:** ten groups in a set order. Anything else falls after them under the heading printed on its report, in the report's language.
  - **`catecholamines` has columns named for two months.** The screen turns the column names into headings. It cannot hold another person's panel.
  - **`serology` is a table of its own** with its dates written as text, when these are lab results like any other.
- **Getting results in is the hard part.** Lab reading matches 89 test names as the first vault's laboratories print them.

### Medications
- **Shows:** what is being taken now, every treatment on a shared time axis, equipment, effects the person reported, what documents say, and what was bought.
- **Data:** `treatments`, `treatment_effects`, `doc_medications`, `profile_devices`, `purchases`.
- **Empty vault:** fine.
- **For someone else:** the time axis is generic, and it marks how each course is known: documented or device, You said, one-off, start unknown.
  - **The effects table is hand-built.** It has 15 treatments against 8 areas, and the areas are the first vault's own concerns.
  - **"Bought" comes from the one import.**
  - **"In documents" is generic:** 77 mentions of a medicine read from documents.

### Imaging
- **Shows:** every scan with what its report says, slice by slice, and a 3D view for series fine enough to build one. The teeth are one more study, with a chart.
- **Data:** `dicom_files`, `imaging_studies`, `imaging_series`, `imaging_extras`, `studies`, `dental`.
- **Empty vault:** shows a scan the person doesn't have, because the pipeline writes it into every vault.
- **For someone else:** reading scan files and the 3D view are generic. The rest is hand-made per study: titles, summaries, series names, and which series to show. The dental chart is built for one quote from one dentist.

### Documents
- **Shows:** six tabs.
  - **Documents:** every document with its facts and full text.
  - **Studies:** each study and what it found.
  - **Appointments:** every visit, with how sure each one is.
  - **Insurance:** each claim and how every line was settled.
  - **Your notes:** the person's notes, a check of their history against the record, and what an import changed.
  - **Sources:** every source of the record and what is archived.
- **Data:** `doc_meta`, `documents`, `doc_facts`, `studies`, `appointments`, `doctoralia_appointments`, `insurance_claims`, `notes`, `history_check`, `import_items`, `record_conflicts`.
- **Empty vault:** fine.
- **For someone else:** Documents, Studies and Sources carry over. Three parts don't:
  - **Insurance** exists because of ten claims in the first vault.
  - **The history check and the import check** compare two specific things the first person supplied. They are one-off audits, shown as permanent parts of the app.
  - **Appointments** merges two tables into 130 rows, with a label for how sure each one is.
- **Shaped by the first vault:** the screen is called Documents but holds six different things. "Your notes" is the least clear.

### Profile
- **Shows:** who the person is, what they take now, conditions as active, being looked into or past, background, surgeries, what their devices hold, care team, and contacts.
- **Data:** `profile_facts`, `me`, `care_team`, `contacts`, `surgeries`, `conditions`, and where the devices recorded from.
- **Empty vault:** fine.
- **For someone else:** the screen is generic, and every fact is marked with how it is known. Its content is what a guided flow would collect. The care team is worked out from documents and appointments, which only happens once those are read.

### All data
- **Shows:** every table and view in the vault, any page of any one, and which tables no screen shows.
- **Empty vault:** fine.
- **For someone else:** works. It is a developer's view. It shows table names and raw rows, which most people would not want.

### Visit prep
- **Shows:** one page for an appointment, with sections to switch on and off: conditions, current treatment, recent changes, basics, surgeries, results outside range, follow-ups, symptoms, studies, and lists.
- **Data:** `followups`, `symptoms`, `reported_lists`, `studies`, `treatments`, `conditions`, profile facts.
- **Empty vault:** fine, and empty.
- **For someone else:** the page and its print layout are generic. Most of what fills it is hand-written: the 17 follow-ups, 8 symptom areas, and five lists (things discussed, goals, ideas, tests wanted, unknowns) that record one person's own framing of their case.

## What this says about the app

- **The measures cache is what makes a screen generic.** Every screen in the first row of the summary reads it, or reads Apple records directly.
- **Hand-written content is the gap, not the screens.** Eight screens are generic in design and empty for a new person because nothing produces their content yet.
- **Empty and partial vaults had never been tested.** The six problems above are fixed, and a crash in one screen no longer takes down the app.
- **Personal content is still written into the pipeline.** The `catecholamines` columns are in `build_db.py`, not in the record. The two scan entries have moved.

## Questions and answers

Asked on 17 November 2026, answered on 18 November. "Open" means no decision yet.

### Across the app
| # | Question | Answer |
|---|---|---|
| 1 | A device the person doesn't have | Hide those parts, and say the app supports that data |
| 2 | Screens built around conditions, devices, or the body | The body, as now |
| 3 | The same measure from two devices | Ask the person. The likely default is to merge |
| 4 | Hand-written content | Decided screen by screen, below |
| 5 | How each thing is known | Standardise it on every screen: from a record, from a lab, calculated, or reported by the person. This is how clinicians already think about sources |
| – | A CPAP | Optional. Used when the data is there, absent otherwise |
| – | Hosting | The product will be hosted. Not worked on yet |

### By screen
| # | Screen | Question | Answer |
|---|---|---|---|
| 6 | Home | Can a person add their own item to a computed Needs attention | Open. Proposal: yes, marked as reported by the person |
| 7 | Trends | Presets from what a person has, and saved views | Open. Proposal: one preset per group that has data, and views a person names and keeps |
| 8 | Trends | The treatment strip | Needs a better design. One idea: group items by type |
| 9 | Trends | Measures with few values | Keep them in the picker, shown differently |
| – | Timeline | Overlap with Trends | Open. Proposal: the two share one band of lanes |
| 10 | Timeline | Lanes | Only those a person has entries for |
| 11 | Timeline | A lab draw shown twice | Merge |
| 12 | Sleep | Without a machine | Lead with what the watch gives: time asleep, stages, and blood oxygen, heart rate and breathing overnight |
| 13, 14 | Mind | Keep it, and in what form | Open |
| 15 | Workouts | Automatic walks | Separate them from workouts a person chose to record |
| 16 | Labs | Panel names | One standard set. Build a catalogue |
| 17 | Labs | Special panels | Fold them into ordinary results |
| 18 | Medications | Effects | Open. May be too specific to the first vault. Rethink how this is recorded and shown, if at all |
| 19 | Medications | Substances beside prescriptions | Keep |
| 20 | Imaging | A scan with no hand-written summary | Show the report's own text |
| 21 | Imaging | The dental chart | A general feature |
| 22 | Documents | Six tabs | Don't split. Keep Documents and Studies. Appointments becomes its own screen or part of Timeline. Insurance becomes a section of Profile |
| 24 | Documents | The history and import checks | Too specific as they are. Turn them into a feature where a person settles disagreements. Open questions need the same rethink |
| 25 | All data | Who it is for | Developers only. Tables no screen shows should become screens, sections or findings |
| 26 | Visit prep | The five lists | A feature for everyone |
| – | Visit prep | Hand-written content | May become generated. How is open |

## Tables no screen shows

24 tables and views on the first vault, in four groups.

| Group | Tables | Proposal |
|---|---|---|
| Facts from documents, by type | `doc_recommendations` (60), `doc_findings` (103), `doc_diagnoses` (65), `doc_procedures` (12), `doc_vitals` (14), `doc_purchases` (53), `doc_claims` (25) | The largest unused asset. Recommendations feed a computed Needs attention. Diagnoses back Conditions on Profile. Findings sit with Studies. Vitals join Heart. Procedures join surgeries |
| Google Fit detail | `fit_heart_rate` (298,053), `fit_sleep_segments` (6,143), `fit_location` (225,812) | Heart rate and sleep reach back to 2020, before the watch. Add them to Heart and Sleep. Location could find trips in those years; low priority and sensitive |
| Search and online detail | Five `worry_` tables, `online_moments`, `online_nights`, `online_hourly` | Part of the decision on Mind |
| Views and small tables | `timeline`, `doc_timeline`, `sleep_stages`, `daily_quantity`, `time_zones`, `images` | `time_zones` holds trips: show them on Timeline and mark them on charts. The rest are convenience views to use or remove |
