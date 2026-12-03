# Adding to a vault without the earlier originals

2 December 2026. Step 1 of six toward a vault with no hand-made dependencies (the others: scans through the flow, labs, a stronger
reader, written judgement, migrating the first record). Each gets its own design.

## Why

On 2 December 2026 the first vault's originals left the Mac: one verified zip in iCloud Drive holds every original once, and only the
scan folders (DICOM) stay on disk. The pipeline still assumes every original is on disk. A new CPAP card copy or a new Apple Health
export cannot be loaded today, because every loader drops its tables and reads the whole source again, and the summary scripts stop
when the source folder is not there.

The owner's words: the rebuild "should be intelligent enough to append more information instead of needing all the originals". The vault
becomes the base. An original is read once, when it is given, and after that it is only a backup.

## Goals

1. Giving the pipeline one new file (a CPAP card copy, an Apple Health export, a Google Takeout with Fit) adds what is new to the
   vault. Nothing else needs to be on disk: no earlier card copy, no earlier export.
2. The summaries the record is built from (`pipeline/ah/all.json`, `ah/ecg.json`, `ah/routes.json`, `cpap/str.json`,
   `cpap/nights2.json`, `spo2/agg.json`) are worked out from the vault, not from the originals.
3. A given original ends up inside the single zip, with its entry in the zip's manifest, and is then removed from the Mac.
4. Loading a few new CPAP nights takes well under the four minutes a full rebuild takes today.

## Non-goals

- Reading documents, lab reports and scans. They already enter one at a time (documents) or get their own step (scans).
- The hand-made record (`record/*.json`). It stays as it is until the migration step.
- A button in the app for updating an existing vault. This step is the pipeline; the command is `loaders/intake.py` given a person's
  folder that already holds a vault. The app's button follows.
- A general framework for changing the shape of old tables. A change of shape is written as its own small step when one is needed, as
  `merge_duplicates()` in `build_db.py` already does.

## Anti-goals

- A load must never remove a row from the vault without keeping it somewhere in the vault. Appending only adds; where a newer file
  disagrees with a row, the older row is kept apart, not lost.
- A load that fails must leave the vault exactly as it was.
- No second copy of the data: no per-night or per-day extract files kept beside the vault.

## Approaches considered

- **A. The vault is the base (chosen by the owner).** Loaders add what is new; summaries are computed from the vault. An original is read
  once. The largest change, and correcting how something old was read later needs the zip or a correction written against the vault.
- **B. Extracts per file.** Each original is reduced once to a compact extract and the vault is still rebuilt from scratch, from the
  extracts. Less code changes, but the extracts are a second copy of nearly everything, to be stored and backed up.
- **C. Fetch the zip when needed.** The pipeline stays as it is and downloads and unpacks 3 GB before each load. Does not do what was
  asked.

## How it works

### The order changes

Today: summary scripts read the originals, `build2.py` reads the summaries, `build_db.py` loads the originals and the record.
After: the loaders put the given file into the vault first; the summary scripts read the vault; `build2.py` and the record stages of
`build_db.py` run as today.

### CPAP card

A card copy is a folder (or zip) with `STR.edf`, `DATALOG/<yyyymmdd>/*.edf`, `SETTINGS/` and the identification files.

- **Session files** (`DATALOG`): the key is the file's name, which `cpap_sessions.file` and `cpap_events.session_file` already hold.
  A file whose name the vault has, with the same size, is skipped. A file the vault does not have is loaded. A file whose name the
  vault has with a different size replaces that file's rows (sessions, detail, waveforms, events), and the load's report says so.
  This needs the size of each loaded file kept in the vault; add the column.
- **Daily summary** (`STR.edf`): one record per day. For each day in the incoming file, its rows replace the vault's rows for that day
  when the incoming copy is newer than the copy those rows came from, since a copy's last day was still in progress when it was read.
  Days the incoming file no longer holds stay in the vault. This replaces `load_cpap_earlier()` and the need to keep earlier `STR`
  copies as files: the vault's `cpap_str.file` column says which copy a day came from.
- **Settings and identification files**: by path. A file that differs from the vault's copy is stored as the current one, and the
  previous content is kept under the path the vault uses today for earlier settings (`cpap-earlier/SETTINGS-<date>/…`), with the date
  of the copy it came from.
- Card time is clock time in the home time zone, as today.

### Apple Health export

Every export holds the whole history, so a new export is loaded whole. What changes is that the earlier export is not needed:

1. Load the given export into new tables beside the current ones.
2. Records the vault has and the new export does not (Apple replaces dense workout heart-rate samples with averages after some months,
   and a person can delete records) are added to `records_earlier`, which already exists for exactly this, with the date of the export
   that last held them. Identity of a record: type, source, start, end and value. `records_earlier` keeps its present rows.
3. The new tables replace the current ones. Record ids may change; the builder checks nothing outside the Apple tables refers to them.

The hand comparison of two exports described in the notes for a new export goes away, and so does `originals/apple-health/earlier/`.
Its present content is already in `records_earlier` in the first vault (2,673 rows).

### Google Fit

A Takeout also holds everything. Same rule as Apple, with less at stake since Fit is historical for the first vault: load the given
Takeout, keep rows only the vault had, replace. If the Fit tables have no place for rows kept from an earlier Takeout, the simplest
correct thing is to add rows the vault lacks and never delete; the builder chooses.

### Summaries from the vault

The six scripts read the vault's tables instead of files:

| Summary | Reads today | Reads after |
|---|---|---|
| `cpap/str.json` | `STR.edf` | `cpap_str` |
| `cpap/nights2.json` | `DATALOG` | `cpap_sessions`, `cpap_pld`, `cpap_events` (and `cpap_waveforms` if it uses flow) |
| `ah/all.json` | `export.xml` | `records`, `workouts` and their tables, `activity_summaries` |
| `ah/ecg.json` | the export's ECG files | `ecg` |
| `ah/routes.json` | the export's route files | `route_points`, `workouts` |
| `spo2/agg.json` | `export.xml` and `nights2.json` | `records` and the CPAP tables |

Where a summary needs something the vault does not hold, the loader is changed to store it; the summary must not go back to the
original. `spo2/agg.py` and `build2.py` today check that the oxygen summary and `ah/all.json` come from the same export; with one
source of truth that check becomes "both were worked out after the vault's last Apple load", or goes if it can no longer fail.

### What was loaded, and where the originals are

- The vault gets a table of loads: what kind of file, its name, size and SHA-256, when it was loaded, and the range of dates it added.
  This replaces the paths in `_about` (`apple_export`, `cpap_card`, `fit_export`) and the source keys in `record/sources.json`
  (`apple_health`, `apple_health_zip`, `apple_health_earlier`, `cpap`, `cpap_earlier`, `google_fit_zip`). `sources.json` keeps the home
  time zone, the scan folders and the place of the single zip.
- `loaders/archive.py` changes from thirteen zips in `originals/archive/` to the single zip: `add` appends the given files as members,
  updates the `manifest.json` inside, reads the new members back against their SHA-256, and only then is the local file removed
  (to the Trash, not deleted). `verify` checks the whole zip. The manifest's present shape, made by hand on 2 December 2026, is the
  one to keep: a list of entries with path, bytes, sha256, modified and collection.
- The vault's `archives` and `archive_files` tables are filled from that manifest. A copy of the manifest is kept in the person's
  folder so that the vault can be rebuilt without downloading the zip.
- A cost to know about: iCloud may keep the zip in the cloud only. Appending to it then downloads all of it first and uploads all of it
  again (3 GB, about two minutes each way on the present connection). The owner chose one file over several smaller ones knowing this.
  A person with no single zip configured keeps today's behaviour: the given files stay in their `originals/` folder.

### Failing safely

A load runs inside one transaction on the vault, or on a copy that replaces the vault at the end; the builder picks whichever keeps
the app's readers working (`build_state` in `_about` already tells the app to wait). The original is added to the zip only after the
vault has it.

### Building from nothing

Still possible, and now the exception: unpack the zip and give the files to `intake.py` in the order they were first loaded. The
load table gives that order.

## How we will know it works

1. **Same summaries.** On the first vault, the six summaries worked out from the vault equal the ones on disk today, which were worked
   out from the originals on 29 November 2026. Any difference is explained before going on. This runs on the Mac against the real
   vault, read-only, and is not a test in the repository.
2. **Two loads equal one.** In the test vault: a card copy with nights 1 to N, loaded, then deleted; then a card copy with nights 1 to
   N+3. The vault equals the one built from the second copy alone. The test vault has no CPAP card today, so a small made-up card is
   part of the work.
3. **Apple thinning.** Export 1, then export 2 in which some dense samples of export 1 are replaced by averages and a few new days are
   added, with export 1 deleted before export 2 is loaded. `records` equals export 2; `records_earlier` holds exactly the samples
   only export 1 had.
4. **A failed load changes nothing.** A card copy with a truncated session file: the load reports the file and the vault is
   byte-for-byte what it was.
5. **Nothing on disk is needed.** Every test above runs with the earlier original removed before the next load.
6. The existing suites stay green: `python3 -I testvault/test_build.py`, and Bitácora's `npm test` and `npm run typecheck`.

## Settled after a builder read the design

These complete or correct the sections above; where they differ, these hold. They are calls made while writing, for the owner to check.

1. **Every Apple table is covered by "nothing is lost", not only `records`.** A record kept in `records_earlier` keeps its metadata
   (the `meta` column it has) and its beat-to-beat rows, in a table beside it. Workouts with their four tables, correlations, ECGs,
   route points and activity summaries that the vault has and a new export does not are kept in place, not moved: the new export's
   rows are added and the old ones stay, matched by what identifies them (a workout by activity, start and end; an ECG and a route by
   its file; a summary by its date). `records_earlier` gains a column for the date of the export that last held the row.
2. **Records are compared by universal time** (`start_utc`, `end_utc`), since `load_times()` rewrites the clock columns for trips.
3. **The summaries keep today's clock.** `ah/all.py` and `spo2/agg.py` group by the home clock of the export, and reading the
   vault's rewritten clock would move days around trips. The summaries rebuild the home clock from the universal time, so this step
   changes no number in the record. Grouping by the local clock is a separate decision, not taken here.
4. **`build_db.py` runs in two parts:** the loaders, then the summaries and `build2.py`, then the record stages.
5. **Sizes of files already loaded** come from the zip's manifest, which lists every `DATALOG` file with its bytes (8,298 entries).
   They are kept in a table of loaded files, one row per file, since event files have no row in `cpap_sessions`. The first vault's
   table is filled once from the manifest, and its load table from the manifest and the dates in `_about`, so the first new card
   skips what is there.
6. **A short session file is not a failure.** `edf_digital()` reads as many records as the file holds, on purpose, and a file that
   has grown by the next copy is reloaded by the size rule. A load fails only on a file whose header cannot be read. Check 4 uses
   such a file.
7. **`cpap/str.json` holds the days of the most recent copy only, in order,** as today, because `build2.py` reads the settings by
   position (`cpap_settings_row`). Reading them by date belongs to the migration of the record.
8. **Check 1 compares values, not bytes:** numbers within float rounding, ECG samples as the float32 the vault stores, and without
   the `Crc` signals that `cpap_str` leaves out.
9. **A file that changes between copies is kept once per version in the zip.** A given file whose path the zip already holds with
   other content (`STR.edf`, a settings file) is stored under a path that carries the copy's date, as `cpap/earlier/STR-<date>.edf`
   already does, and the manifest says which load each member belongs to, so a load can be put back together in order.
10. **Google Fit adds and never deletes,** since its tables have no place for rows kept from an earlier Takeout.
11. The oxygen check in `build2.py` compares the date spans of two summaries and stays as it is.

## Left to the builder

- Whether a load works in place inside a transaction or on a copy of the vault.
- How a summary script that today walks files is best rewritten against tables, including whether `nights2.json` needs the 25 Hz
  flow or only the 2-second detail.
- The names of the new table and columns.
- Whether `pipeline/cpap/datalog.py`, `cpap/nights.json`, `cpap/detail.json`, `spo2/raw.json`, `spo2/rows.json` and
  `watch/bystage.json`, which nothing appears to read, are removed in passing.
- Updating the two notes that describe the old steps (the person folder's `README.md` and the pipeline's `README.md`).
