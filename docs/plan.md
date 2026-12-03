# Plan

Recorded on 17 November 2026. This replaces the phase table in the older product plan, whose phases 0 to 4 are mostly built.

## Where this is going

Bitácora becomes a product other people can use.

1. A person signs up.
2. The app sees they have no data and walks them through giving it some.
3. Their data arrives through four lanes:

| Lane | Examples | How it is read |
|---|---|---|
| Structured exports | Apple Health, Google Fit, a CPAP card, scan files | Scripts, with nothing lost |
| Documents | Lab reports, clinical notes, prescriptions | A model proposes, code checks each quote against the text, the person confirms |
| What only the person knows | Treatments, history, symptoms | A guided flow, stored as "You said" |
| Anything else | A file dropped in | Sorted into one of the lanes above and confirmed, or kept as an unread file |

4. The database is generic enough to hold anyone's data.

## Decisions so far

| Topic | Decision |
|---|---|
| Apple Health | The person uploads the export, or an iPhone app sends it. Treated as easy |
| Hosting health data, consent, legal duties | Deferred. Needs a lawyer before any real user |
| Storage cost | Deferred |
| Users | Not built yet. Direction: one vault file per person |
| Tables specific to the first vault | Make them generic |
| Duplicate tables | Consolidate |
| One home for measurements | Not urgent. Proposal below |
| Needs attention | Becomes computed. Not now |
| Setup by hand, macOS only | Acceptable for now. Tests exist since step 5 |
| Hosting | The product will be hosted. Not worked on yet |
| A device the person doesn't have | Hide its parts, and say the app supports that data. A CPAP is optional like any other |
| How screens are organised | Around the body, as now |
| The same measure from two devices | Ask the person, with merging as the likely default |
| How each thing is known | One standard on every screen: from a record, from a lab, calculated, or reported by the person |
| Lab panels | One standard set of names, from a catalogue. Special panels fold into ordinary results |
| Automatic walks | Kept in the vault, and separated from workouts a person chose to record |
| All data | For developers only |

Answers to each screen's questions are in `screen-review.md`, with what is still open.

## Where things stand

Built and working for the first vault:
- **Pipeline**, in its own private repository (`vault-pipeline`): loaders for Apple Health, a ResMed CPAP card and Google Fit; lab and document reading; scan previews; an archive with checksums.
- **The record is data, not code.** Everything about the person lives in `record/`. Both builders run with any mix of sources, or none.
- **Times** are stored twice, local and universal, and trips are put on the local clock.
- **Bitácora:** 18 screens on a shared design kit (`vault-kit`).

Known gaps:
- **Second vault:** a made-up person and an empty person are built and tested on every screen (step 5). No real second person's data has been run yet.
- **Database:** 88 tables before step 2, five fewer since. About 40 are generic, 13 are shaped by one device, and about 23 exist only because of the first vault.
- **Screens:** eight of 18 work for anyone with device data. Eight are generic in design but need hand-written content. Sleep is built around one machine, and Mind on one person's data. Fixed lists of measures sit in the code of Trends, Replay and Insights.
- **Pipeline leftovers:** one table's columns are still written into `build_db.py`. The scripts that read the originals find them through `sources.json` since 20 November 2026; two older ones (`spo2`, `watch`) still work from the retired dashboard's files.

## The generic model

Everything in a vault is one of five kinds of thing:

| Kind | What it is | Today |
|---|---|---|
| Measurement | A number over time, from a device or worked out | Spread over `records`, `fit_samples`, `cpap_*`. Unified only in the app's cache |
| Result | A lab value with its unit, range and report | `results`, with `labs` as a subset |
| Event | Something dated: a visit, a diagnosis, a treatment starting | `events`, `treatments`, `appointments`, `doctoralia_appointments`, `therapy_sessions` |
| Fact | A statement with its source and how it is known | `doc_facts`, `profile_facts`, `profile`, `me`, `conditions` |
| File | A document or scan, with its text and where it came from | `documents`, `doc_meta`, `dicom_files`, `studies`, `imaging_studies` |

Raw source tables stay as they are. They are the lossless copy, and detail screens need them. The generic layer sits on top.

Anything that fits none of the five becomes an optional module that generic screens ignore. Insurance claims are the likely first one.

## Work, in order

Each step leaves the first vault working. Where a table changes, a view keeps its old name, because two apps read the vault. Before each step, every API response is saved; after it, they are compared.

### 1. Survive an empty or partial vault (done, 18 November 2026)
- Fix the six problems in `screen-review.md`.
- Catch a crash inside one screen so the rest of the app keeps working.
- Hide a device's panels when the person doesn't have that device.

Done when every screen opens on an empty vault and says something useful.

All three are in place. Sleep and Home hide the CPAP's parts when there is no machine. Other devices have not been checked the same way: a vault with Google Fit and no Apple Health, for example.

### 2. Consolidate duplicates (done, 19 November 2026)

| Tables | What is there | Becomes |
|---|---|---|
| `labs`, `results` | Every `labs` row is in `results`, which has 231 more | `results`, with `labs` as a view |
| `profile`, `profile_facts`, `me` | 18 display rows, 9 keyed facts, 5 Apple characteristics | One facts table |
| `studies`, `imaging_studies` | 24 studies of all kinds, 13 with images | One `studies` table, with image series attached |
| `appointments`, `doctoralia_appointments` | 63 and 67 rows | One table with a source column |

`timeline` is a view over `events` and lab reports. It is not a duplicate and stays.

Done when each pair is one table and both apps show the same as before.

All four are merged. Each old name is a view, and the builder moves an older vault into the new shape by itself. On the first vault, every other table came out identical. 72 of 83 saved API responses are identical. The rest are the data browser showing the new columns, the vault listing one table fewer, and the overview returning the person's name in place of an 18-row profile list the app only read the name from. An empty vault builds and every screen answers. Two things changed on purpose: `labs` now also shows 71 results read by hand that it lacked, and appointments carry a `source` column (`record` or `doctoralia`). The old `profile` table's display rows are gone. Every doctor, surgery and device in it already had its own table.

### 3. Make the first vault's tables generic (done, 20 November 2026)
- `catecholamines` and `serology` become results with a panel name.
- `therapy_sessions` and the appointment tables become events.
- `dental` and `own_words` become facts.
- `worry_` and `online_` tables become daily measures and events, or an optional module.
- The scan entries and panel columns still in `build_db.py` move to the record.

Done when the only tables specific to one person belong to a named optional module.

Done, with two changes to the list above:
- **Catecholamines and serology** were summaries of results already in `results`. A lab catalogue, `catalogue/labs.json` in the pipeline, maps each name a report prints to a standard test and panel. The Labs screen builds both panels from `results`, and the two tables are gone. This is the start of the catalogue of panels decided earlier. The hand-written remarks in the old summaries, such as a cutoff or "recent infection", are not shown; the values are in the full results list.
- **Therapy session dates** went into `appointments` with their own source, since step 2 made that table general. This puts 47 more entries in the Records appointment list. They did not become events.
- **Teeth, your own words, health searches and time online** are general in shape, so they stayed as tables and are registered as named optional modules in a `modules` table. A module is listed only when its tables hold rows.

On the first vault, the only API responses that changed are the appointment list (the session dates), the Labs panels, and the developer data browser. Mind and Profile are identical. An empty vault builds, lists no modules, and every screen answers.

### The full lab catalogue (done, 20 November 2026)
The catalogue in the pipeline (`catalogue/labs.json`) now covers every result in the first vault: 13 panels and 148 tests, each with a stable key and the names reports print for it. A result matches by its key, or else by its printed name. A panel can limit its names to the report headings they appear under, since "Glucosa" in a urine exam is urine glucose. Trends and Labs group, name and chart lab results by the catalogue's key, test and panel. Labs draws a table of its own only for the panels the catalogue marks: urinalysis, urine catecholamines and infection tests. 18 lab measures changed their ids to the catalogue's keys, so a saved link to one of them no longer opens it. A second person's labs will need their printed names added.

### Every table on a screen (done, 20 November 2026)
All data listed 11 tables that no screen read. Two were read through queries the detector could not see, and now name their tables in full. The other nine now have a place:
- **Mind:** medicines searched for, with each one's courses in the record and a count by year, and activity online by hour of the day.
- **Trends:** health searches per day, as four daily measures (all searches, health searches, at night, naming a serious illness). They also appear in Insights and in the overview's coverage.
- **Sleep:** each night's view has an Online lane with every moment of activity, and the night's last and first moments online. The chart widens to take them in.
- **Profile:** the stays whose readings were moved onto local time, and the optional parts of the record.
- **Imaging:** pictures kept with the record that belong to no study.

All data now lists no table that no screen reads. Views were never in that list.

### 4. Put the measures layer in the vault
The app builds a catalogue of measures, one value per measure per day, and individual points for labs. Move that into the pipeline so the vault holds it.
- Every reader gets one shape.
- A new device becomes a loader plus a mapping file. The Apple mapping lives in the app's code today.

Do this when a second app needs the data, or when a third device is added.

### 5. Prove it on a second vault (made-up person done, 20 November 2026)
- A made-up person with realistic data, checked into the repository as a test vault.
- One real second person's Apple Health export.
- Tests that build both and open every screen.

Done when a change that breaks either vault fails a test.

The made-up person and the tests are in place. A real second person's export is still to come.
- **The made-up person** is Elena Prueba Sanz, written by `testvault/make.py` in the pipeline from a fixed seed, so every run builds the same vault. She has six months of Apple Watch and iPhone data, a trip to Madrid, three lab reports in Spanish, a clinical note, an ultrasound report, treatments, conditions and follow-ups. She has no CPAP, no Google Fit, no scans and no appointment lists. The script copies the pipeline's code into a temporary folder and builds there, so the first vault is never touched.
- **The pipeline's tests** (`testvault/test_build.py`, 11 tests, about 3 seconds) build her and an empty person, and check what is in each: her Apple data, the trip on Madrid's clock, every lab result catalogued and quoted, the old names, and that a second build changes nothing.
- **Bitácora's tests** (`npm test`, about 30 seconds) start the server on both vaults, ask every request the screens make and open every screen in headless Chrome. A planted crash in one screen and a planted error in one request both failed them. `npm run test:own` adds the first vault; it passes.

Building her found five faults that only a new person would hit, all fixed:
- The record builder stopped at a timeline event or study with no document.
- The Apple Health stage stopped for anyone with no ECG, no workout routes or no earlier export.
- At the edge of a trip, a row could start on one clock and end on another. A night that ended as the trip's stretch began came out seven hours longer. The first vault had 16 such rows around its March 2024 trip. A row's end now moves with its start. Rebuilt and checked: the first vault's only changes are those 16 end times, which correct two nights (20 and 24 March 2024) on Sleep.

Two more, found while looking at her screens:
- On Medications, the rows under "Taking now" overflowed at widths under 1000 pixels. Fixed.
- The old `labs` view lists only results that carry the lab's own test key, so a new person's results, matched by printed name, do not appear in it. No screen reads it, so it is left as it is.

### Pipeline leftovers (done, 20 November 2026)
- **The scripts that read the originals** (Apple Health daily values, ECGs and routes, the CPAP card's daily and nightly summaries, ultrasound previews) named the first vault's folders. They now read `sources.json` through one small helper, as the builders do. The Apple export is read from its folder or, when that is gone, from its archive. A person without a source gets an empty file. The made-up person's build runs them, so her record now quotes live numbers, and a test reads her export from a zip.
- **The old dashboard's night files** are no longer written.
- **The CPAP pressure in the record.** The line comparing the reported pressure with the card quoted the median pressure at the mask, 4.5. It now quotes the median pressure delivered, 5.9, worked out at build time.

On the first vault, each script's output came out identical from the archives, apart from the two new delivered-pressure fields. The vault's only change is that one line.

### 6. Intake
In the order that makes each usable on its own:
1. **Upload and parse** the structured exports. The pipeline side is done (20 November 2026); the app side is not.
2. **Document reading with review** (done, 26 November 2026). A model proposes lab values and facts with their quotes. The check that already exists verifies them. The person approves each row.
3. **The guided flow** for treatments, history and symptoms (done, 1 December 2026, as "About you"; a long pasted history needs a stronger reader than the one on the Mac).
4. **Drop anything.**

The review step decides whether this works. The first record took days of judgment. The product needs that to feel like minutes of confirming.

**6.1, the pipeline side (done, 20 November 2026).** `loaders/intake.py` in the pipeline takes the files a person gives and builds their vault in a folder of their own, with nothing set up by hand:
- It recognises each file by what is inside: the zip the Health app makes, a ResMed CPAP card (folder or zip) and a Google Takeout with Fit. Anything else is reported and left out.
- Each file is kept as given. The Apple export is read straight from its zip, so nothing is unpacked; only a zipped CPAP card is unpacked, because its files are read in place.
- The home time zone is the one the person's watch or phone named most often.
- Every script now takes the person's folder (record, worked-out files, previews, vault) from `VAULT_HOME`, so many people can be built from one copy of the code. Without it, the folder is the code's own, as for the first vault.

Checked three ways:
- The made-up person is now built through intake, from the zip an iPhone makes. The tests check that her zip is kept as given and never unpacked, that her time zone is read as Bogotá, and that nothing is written beside the code.
- The first vault's own exports (Apple Health, the CPAP card and the Google Takeout) went through intake into a new folder. 23 of its 28 device tables are identical to the first vault's, 2.1 million Apple records among them. The other five hold what intake was not given: older copies of the CPAP card, an earlier Apple export and the hand-made record. Every screen opens on it.
- The first vault now reads Apple Health from its archive, since its export folder is gone. Reloading it that way left every table identical.

This found one more fault that only a new person would hit: the CPAP stage stopped for a card with no older copies beside it. Fixed.

**6.1, the app side (done, 25 November 2026).** Lab reports can be added from the Labs screen. A local intake helper, a separate server from the read-only API, takes the PDF, shows what was read, and on confirmation runs the pipeline's `add_lab_report.py`. The API reopens the vault by itself afterwards.

Exports go through the Vaults screen (25 November 2026). Each file is streamed to disk as it uploads and checked with `intake.py --check`; a file intake can't read is refused at once, and so is a second file of the same kind. The build runs `intake.py --json` in the background, one at a time, and the page shows which of its eight steps is running. A new vault goes into its own folder under `~/.bitacora/vaults/`; a failed build leaves nothing there and keeps the uploads for another try. When no Apple export names a home time zone the page asks for one, offering the computer's. The server can switch to any of these vaults and back; the person's own vault (`VAULT_DB`) opens at every start.

Updating an existing vault (pipeline side done, December 2026, branch `append-without-originals`): `intake.py` given a folder that already holds a vault adds what is new, with no earlier original on disk. The design is in `docs/superpowers/specs/2026-12-02-append-without-originals-design.md`. Not done: a button in the app for it, and connecting the first vault's folder to its zip of originals.

**Toward no hand-made dependencies** (agreed 2 December 2026). The first vault still leans on files written by hand in its `record/` folder. Everything in them should come out of the same flow anyone would use. In order:
1. Adding to a vault without the earlier originals (the paragraph above).
2. Scans through the flow: a DICOM folder given to intake yields the study, its previews and its rows, replacing `imaging.json`.
3. Labs: the calculated values move into the code, and corrections are made on the review screen instead of in `labs.json`.
4. A stronger reader for long or dense documents, which decides whether a document may leave the device.
5. Written judgement (notes on what needs attention, the comparison of a history with its documents): a model drafts, the person confirms.
6. Migrating the first vault's `record/` into what the person confirmed, and deleting the hand-made files. What was confirmed by hand is kept as if confirmed in the app.
Left for later, by the owner's choice: the table of treatment effects and the hypotheses, which are too tied to one person to generalise yet.

### 7. Computed attention (done, 24 November 2026)
Done: the notes are now worked out from the lab results by fixed rules and shown on Home and Visit prep beside the hand-written ones. A test is flagged when its latest result is out of range, first when its last two results were and it is at least 25% past the limit; a test back in range shows for 90 days; a test out of range and not repeated for over a year is marked as not rechecked. Indexes worked out from other tests are ranked after the tests themselves. Each note opens to the lines behind it and the rule in plain words. Left for later: a test ordered with no result, a recommendation with nothing after it, and the model-written explanation.

The original plan:

Replace the hand-written follow-ups with ones worked out from the data. Insights already computes three candidates: a measure that changed against the 90 days before, a latest result outside its range, and a test not repeated in over a year. Two more come from documents: a test that was ordered with no result after it, and a recommendation with nothing following it.

A model can write the explanation for each, marked Generated, and the person confirms it. The finding itself should come from a rule that can be shown.

### 8. Accounts and hosting
Deferred with the legal questions.

## What it would cost to run

Reading documents with a model is the only real per-person cost. The first vault has 205 documents and 434 pages. Reading all of it once is estimated at about $12 on the largest model, $6 on the middle one and $0.30 on the smallest, at prices listed on 3 November 2026. The token counts behind those figures are estimates, not measurements. After onboarding, a few new documents a month cost cents.

Storage is small per person: the first vault is 1.8 GB, and its originals are 4.4 GB.

The larger costs are the ones deferred: hosting sensitive data safely, and what it means to give health guidance to strangers.

## Open questions

These are about the product. `screen-review.md` ends with every screen's questions and their answers.

1. **Hosted,** decided on 18 November 2026. Open: what stays on the person's device, if anything.
2. **Who is the first other user?** A friend with an iPhone settles more than any amount of planning.
3. **Which model reads documents,** and may a person's documents leave their device for it?
4. **Mind:** generic measures that anyone can have, or an optional module? Still open.
7. **Timeline and Trends** overlap. One screen, or two that share a band of lanes?
8. **Effects of treatments:** how to record and show them, if at all.
9. **Visit prep and Needs attention as generated content:** what is computed, what a model writes, and what the person confirms.
5. **How much guidance?** Needs attention tells a person what to ask their doctor. For strangers, that carries responsibility.
6. **Other devices:** which come after Apple Health, Google Fit and a ResMed CPAP?
