# Adding to a Vault Without the Earlier Originals: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Giving the pipeline one new file (a CPAP card copy, an Apple Health export, a Google Takeout) adds what is new to the vault, with no earlier original on disk.

**Architecture:** The vault becomes the base. Loaders in `loaders/build_db.py` add rows instead of dropping and reloading; the six summary scripts in `pipeline/` read the vault's tables instead of original files; `loaders/archive.py` appends each given file to one zip and keeps a local copy of its manifest. `loaders/intake.py` given a folder that already holds a vault runs the same steps as an append.

**Tech Stack:** Python 3 standard library only (sqlite3, zipfile, struct, unittest). No new dependency.

**Spec:** `bitacora/docs/superpowers/specs/2026-12-02-append-without-originals-design.md`. Its section "Settled after a builder read the design" overrides the sections above it.

## Global Constraints

- All code changes are in `~/Claude/Projects/HealthDatabase/vault-pipeline` on a branch `append-without-originals`; docs in `bitacora` on a branch of the same name. Commit on the branch per task; merge and push only when the owner says so.
- Everything runs on the owner's Mac. Tests: `python3 -I testvault/test_build.py` (from `vault-pipeline`); in `bitacora`, `eval "$(fnm env)"; fnm use 26; npm test; npm run typecheck`.
- Python that reads files is run with `-I`. Standard library only.
- No test and no script under development writes to `~/Claude/Projects/HealthDatabase/health.sqlite`. Tests build their own person in a temporary folder (`testvault/make.py`). The real vault is opened read-only (`file:…?immutable=1`) until Task 9, which works on a copy.
- A load never removes a row from the vault without keeping it in the vault. A load that fails leaves the vault as it was.
- No per-night or per-day extract files beside the vault.
- No personal data in the repository: fixtures are made up, from a fixed seed.
- Test first: each test is written and watched failing before the code that passes it.
- This step changes no number in the record: `pipeline/core_built.json` built for the test person is the same before and after.

## Review Focus

1. A card copied while a session was still being written: its last session file is shorter than in the next copy. Expected: the next copy replaces that file's rows; no night is counted twice. (Task 4)
2. A card that is older than the one already loaded (given out of order). Expected: its session files the vault lacks are added; its daily-summary days do not replace days that came from a newer copy. (Task 4)
3. An Apple export smaller than the vault's (a new phone with less history, or records deleted). Expected: every record the vault had and the export lacks is in `records_earlier`; workouts, ECGs and routes stay. (Task 5)
4. The same file given twice. Expected: nothing changes, the load table gets no second row for it, and the zip gets no second member. (Tasks 4, 5, 8)
5. A person with no CPAP, or no Apple export, or no single zip configured. Expected: every summary writes its empty form as today, and given files stay in `originals/`. (Tasks 2, 3, 8)

## File Structure

| File | Responsibility after this plan |
|---|---|
| `pipeline/vault.py` (new) | Opening a person's vault read-only for the summary scripts; `home_clock(utc)`; `has(table)`. |
| `pipeline/cpap/str.py`, `cpap/full.py` | Summaries from `cpap_str`, `cpap_sessions`, `cpap_pld`, `cpap_events`. |
| `pipeline/ah/all.py`, `ah/ecg.py`, `ah/routes.py`, `pipeline/spo2/agg.py` | Summaries from the Apple tables. |
| `loaders/build_db.py` | Stages `apple`, `cpap`, `fit` add instead of reload; new tables `loads`, `loaded_files`, `records_earlier_beats`; `backfill_loads()`. Run as `build_db.py load …` then `build_db.py record …`. |
| `loaders/intake.py` | New vault or existing vault: reads the given files from where they are, runs load, summaries, `build2.py`, record stages, then hands the files to the archive. |
| `loaders/archive.py` | One zip: `add`, `verify`; manifest inside the zip and a copy at `record/originals-manifest.json`. |
| `testvault/card.py` (new) | A made-up ResMed card as real EDF files, for tests. |
| `testvault/make.py` | Can write two Apple exports of the same person, the second thinned and longer. |
| `testvault/test_build.py` | New classes `CpapAppend`, `AppleAppend`, `FitAppend`, `SummariesFromVault`, `SingleZip`, `IntakeAppend`. |

---

### Task 1: A made-up CPAP card

**Files:**
- Create: `testvault/card.py`
- Test: `testvault/test_build.py` (class `Card`)

**Interfaces:**
- Produces: `card.write(folder, nights, *, copied=None, short_last=False, bad_header=None) -> dict`. `nights` is a list of `'YYYY-MM-DD'`. Writes `STR.edf` (one record a day from 30 days before the first night to `copied` or the last night, with the signals `Duration`, `AHI`, `MaskPres.50`, `MaskPres.95`, `Leak.50`, `S.AS.MinPress`, `S.AS.MaxPress`, `Crc16`), `DATALOG/<yyyymmdd>/<yyyymmdd>_230000_{PLD,BRP,EVE,CSL}.edf` for each night, `SETTINGS/RGL.tgt`, `Identification.tgt`, `Journal.dat`. Values come from `random.Random(night)` so a night is the same in every copy. `short_last=True` writes the last night's PLD and BRP with half their records. `bad_header='<file name>'` writes that file with a header that cannot be parsed. Returns `{'nights': [...], 'files': {relative path: bytes}}`.
- Consumes: the EDF layout `build_db.edf_head` and `pipeline/cpap/full.py:head` parse (256-byte header, `ns` at 252, `nrec` at 236, `drec` at 244, start at 168 as `dd.mm.yyhh.mm.ss`), and the annotation pattern `TAL`.

- [ ] **Step 1: Write the failing tests** in class `Card`: `test_card_is_recognised` (`intake.recognise(folder) == ('cpap', '')` and `intake.card_nights(folder, '')[1] == nights[-1]`); `test_card_loads_with_todays_loader` (build a person with `intake.intake(person, [apple_zip, folder])`, then `SELECT count(DISTINCT night) FROM cpap_sessions == len(nights)`, `cpap_events` has at least one `Obstructive Apnea`, and `pipeline/cpap/nights2.json` has every night with `mins > 0`).
- [ ] **Step 2: Run** `python3 -I testvault/test_build.py Card` — Expected: FAIL, `No module named 'card'`.
- [ ] **Step 3: Implement `card.write`.** One helper `edf(start, drec, signals, records, annotations=None) -> bytes`; PLD at 0.5 Hz with the nine `PLDCOLS`, BRP at 25 Hz with `Flow.40ms` and `Press.40ms`, EVE as an annotation file with two to six events per night drawn from `Obstructive Apnea`, `Central Apnea`, `Hypopnea`. Sessions last 3 to 7 hours.
- [ ] **Step 4: Run the class** — Expected: PASS. Run the whole suite — Expected: PASS.
- [ ] **Step 5: Commit** `test: a made-up CPAP card for the test vault`.

### Task 2: CPAP summaries from the vault

**Files:**
- Create: `pipeline/vault.py`
- Modify: `pipeline/cpap/str.py`, `pipeline/cpap/full.py`
- Test: `testvault/test_build.py` (class `SummariesFromVault`)

**Interfaces:**
- Produces: `vault.open() -> sqlite3.Connection | None` (the person's `health.sqlite` under `VAULT_HOME`, opened read-only; `None` when there is no vault yet); `vault.has(con, table) -> bool`; `vault.home_clock(utc_seconds) -> str` (`'YYYY-MM-DD HH:MM:SS'` in `sources.json`'s `home_time_zone`).
- `cpap/str.py` writes `cpap/str.json` with the same shape as today: a list of days `{signal: [values], '_d': date}` for the days whose `cpap_str.file` is the most recent copy, in date order. The `Crc16` signal is absent (the vault does not hold it).
- `cpap/full.py` writes `cpap/nights2.json` with the same keys per night as today, from `cpap_sessions` where `kind='PLD'` and `duration_s >= 60`, `cpap_pld`, and `cpap_events` whose `session_file` ends in `_EVE.edf` and whose type does not start with `Recording`.

- [ ] **Step 1: Capture today's output as the expectation.** In `SummariesFromVault.setUpClass`, build a person with the Task 1 card using today's code path and keep copies of `cpap/str.json` and `cpap/nights2.json` as written by the file-reading scripts (call them the reference). Write `test_str_from_vault` and `test_nights_from_vault`: delete the card folder from the person's `originals`, run the script, and compare to the reference with `close(a, b)`: same keys, same structure, numbers equal within `1e-6` relative, `Crc16` ignored. Add `test_no_cpap_writes_empty` (a person with no card: `[]` and `{}`).
- [ ] **Step 2: Run** — Expected: FAIL with `cpap: … is not here` from `originals.need`.
- [ ] **Step 3: Implement `pipeline/vault.py`, then rewrite both scripts to read the vault.** Percentiles in `full.py` keep the function `q` as it is, over the `cpap_pld` columns in `session_id, t` order. To keep the reference available to the test after this step, move today's file-reading bodies into `testvault/reference.py` (`reference.cpap_str(card)`, `reference.cpap_nights(card)`), test code only.
- [ ] **Step 4: Run the class and the suite** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: CPAP summaries are worked out from the vault`.

### Task 3: Apple and oxygen summaries from the vault

**Files:**
- Modify: `pipeline/ah/all.py`, `pipeline/ah/ecg.py`, `pipeline/ah/routes.py`, `pipeline/spo2/agg.py`, `testvault/reference.py`
- Test: `testvault/test_build.py` (class `SummariesFromVault`, existing class `BloodOxygen`)

**Interfaces:**
- Consumes: `vault.open`, `vault.home_clock` (Task 2).
- Produces: the four JSON files with today's shapes. Every date and time a summary groups by is `vault.home_clock(start_utc)`, not the `start` column, which `load_times()` rewrites for trips.
- `ah/ecg.py` reads `ecg.samples` (float32, `sample_rate_hz`); `ah/routes.py` reads `route_points` grouped by `route_file` in `time` order, and takes the date from the file name as today.
- `spo2/agg.py` reads `records` where `type='OxygenSaturation'`; it still reads `ah/all.json` and `cpap/nights2.json`.

- [ ] **Step 1: Write the failing tests:** `test_all_from_vault`, `test_ecg_from_vault`, `test_routes_from_vault`, `test_oxygen_from_vault`, each comparing with `close` to `reference.*` run on the test person's export (the test person travels to Madrid, so a wrong clock fails `test_all_from_vault`); `test_no_apple_writes_empty`. For ECG, strips are compared after rounding the reference's samples to float32. Move `BloodOxygen`'s fixtures from an export file to rows in a small vault.
- [ ] **Step 2: Run** — Expected: FAIL (the scripts still read the export; with the export removed they stop).
- [ ] **Step 3: Rewrite the four scripts.** If a summary needs a value the Apple tables do not hold, add it to `load_apple()` and say so in the commit; do not read the export. `ah/all.py` is the long one: keep its aggregation code and replace only the loop that feeds it, yielding the same `(type, attributes)` it parses today from rows.
- [ ] **Step 4: Run the suite** — Expected: PASS, and `pipeline/core_built.json` of the test person is unchanged against a copy taken before Task 2 (add `test_record_numbers_unchanged`, comparing with `close`).
- [ ] **Step 5: Commit** `feat: Apple Health and oxygen summaries are worked out from the vault`.

### Task 4: The CPAP loader adds

**Files:**
- Modify: `loaders/build_db.py` (`load_cpap`, `load_cpap_earlier`, new `loads`, `loaded_files`)
- Test: `testvault/test_build.py` (class `CpapAppend`)

**Interfaces:**
- Produces tables: `loads (id INTEGER PRIMARY KEY, kind TEXT, name TEXT, bytes INTEGER, sha256 TEXT, loaded TEXT, first TEXT, last TEXT, added INTEGER)`; `loaded_files (kind TEXT, path TEXT, bytes INTEGER, load_id INTEGER, PRIMARY KEY (kind, path))`.
- Produces: `record_load(kind, name, bytes, sha256, first, last, added) -> load id`; `seen(kind, path) -> bytes | None`.
- `load_cpap()` reads the card at the path given in the environment as `VAULT_GIVEN_CPAP` (set by `intake.py`, Task 7); with none given it does nothing and keeps its tables. Rules: a session file whose `(path, bytes)` is in `loaded_files` is skipped; a new path is loaded; a known path with other bytes has its rows deleted (`cpap_sessions`, `cpap_pld`, `cpap_waveforms` by `session_id`; `cpap_events` by `session_file`) and is loaded again. `cpap_sessions.id` for new files continues from `max(id)`.
- `cpap_str`: `file` holds the copy's name as `STR-<last night of the copy>.edf`. For each day of the given copy, replace the vault's rows for that day when the given copy's last night is later than that of the copy the rows came from; add days the vault lacks, except that an older copy never adds its own last day (it was in progress). The newest copy's last day is kept.
- `cpap_files`: a settings or identification file equal to the vault's is skipped; one that differs replaces it, and the previous row moves to `cpap-earlier/SETTINGS-<last night of the copy it came from>/<name>`.
- `cpap_nights` view and the three indexes are created if missing.

- [ ] **Step 1: Write the failing tests:** `test_two_loads_equal_one` (card A with nights 1–10 loaded, its folder deleted, card B with nights 1–13 loaded; a second person loads B alone; `fingerprint` of every `cpap_*` table and of `cpap/nights2.json` is equal, ignoring `session_id` values and `loads`); `test_grown_file_is_reloaded` (A written with `short_last=True`, then B: night 10 has one PLD session with B's duration); `test_older_card_after_newer` (B then A: nothing of B changes, `added == 0`); `test_same_card_twice` (one row in `loads`); `test_settings_change_keeps_the_old_file`; `test_older_summary_fills_days` (replaces `test_intake_keeps_earlier_cpap_summaries`' build half: a copy reaching further back adds only days the vault lacks).
- [ ] **Step 2: Run** `python3 -I testvault/test_build.py CpapAppend` — Expected: FAIL (second load finds `cpap_sessions` already there, or the vault equals B only by accident of reload: `test_older_card_after_newer` fails).
- [ ] **Step 3: Implement.** Keep `edf_head`, `edf_digital`, `gain`, `str_rows`. `load_cpap_earlier()` is folded into the day rule and removed; standalone STR copies (`kind == 'cpap_earlier'` in intake) go through the same day rule.
- [ ] **Step 4: Run the class and the suite** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: a CPAP card copy adds to the vault what it lacks`.

### Task 5: The Apple loader keeps what an export no longer holds

**Files:**
- Modify: `loaders/build_db.py` (`load_apple`, `load_apple_routes`, `load_apple_earlier`), `testvault/make.py`
- Test: `testvault/test_build.py` (class `AppleAppend`)

**Interfaces:**
- `make.py`: `write_export(folder, *, until, thin_before=None) -> zip path`. `thin_before='YYYY-MM-DD'` replaces workout heart-rate samples before that date with one average per five minutes, as Apple does, and drops one workout's route and one ECG.
- `load_apple()` reads the export given as `VAULT_GIVEN_APPLE`; with none it does nothing. It loads into tables with the suffix `_new`, then: rows of `records` with no match in `records_new` on `(type, source, start_utc, end_utc, value, value_text)` are inserted into `records_earlier` with their metadata as JSON in `meta`, and their `hrv_beats` into `records_earlier_beats (earlier_id, time, bpm)`; `records_earlier` gains `last_export TEXT`. Rows already in `records_earlier` that the new export holds again are removed from it. Then the `_new` tables replace the current ones.
- Workouts (with stats, events, meta, zones), correlations, ECGs, route points and activity summaries present in the vault and absent from the export are copied into the `_new` tables before the swap, with fresh ids, matched by: workout `(activity, start_utc, duration_min)`; correlation `(type, start_utc)`; ECG `file`; route `route_file`; activity summary `date`.
- `load_apple_earlier()` stops reading `originals/apple-health/earlier/*.xml`; `records_earlier` rows are never dropped.
- `profile_facts` rows with the `apple_health.` prefix are replaced as today.

- [ ] **Step 1: Write the failing tests:** `test_thinned_samples_are_kept` (export 1 loaded and deleted; export 2 with `thin_before` and two more weeks loaded; `records` fingerprint equals a person built from export 2 alone; `records_earlier` holds exactly the dense samples of export 1 before the date, each with `last_export` = export 1's date); `test_dropped_workout_ecg_route_stay`; `test_same_export_twice` (no change, one `loads` row); `test_smaller_export` (export 2 then export 1: every record only export 2 had is in `records_earlier`, none lost: `count(records) + count(records_earlier)` covers the union); `test_no_reference_to_record_ids_outside_apple` (no table outside the Apple set has a column named `record_id`, `workout_id` or `corr_id`).
- [ ] **Step 2: Run** — Expected: FAIL (`records_earlier` empty after the second load).
- [ ] **Step 3: Implement.** The comparison is one SQL statement over an index on `(type, start_utc)` in both tables; the export of the first vault has 2.2 million records, so no Python loop over rows.
- [ ] **Step 4: Run the class and the suite** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: a new Apple Health export keeps what the vault had and it no longer holds`.

### Task 6: Google Fit adds

**Files:**
- Modify: `loaders/build_db.py` (`load_fit`)
- Test: `testvault/test_build.py` (class `FitAppend`)

**Interfaces:**
- `load_fit()` reads the Takeout given as `VAULT_GIVEN_FIT`; with none it does nothing. Rows are inserted when the vault has no equal row (all columns except rowid); nothing is deleted.

- [ ] **Step 1: Write the failing tests:** a small made-up Takeout zip (`Takeout/Fit/…`, using the fixture helpers the suite already has for Fit if any, otherwise three files: one daily aggregation CSV, one session JSON, one raw dataset JSON): `test_second_takeout_adds_only_new_rows`, `test_same_takeout_twice`.
- [ ] **Step 2: Run** — Expected: FAIL (row counts double, or tables are replaced).
- [ ] **Step 3: Implement** with `INSERT … SELECT … EXCEPT` from temporary tables, per Fit table.
- [ ] **Step 4: Run the suite** — Expected: PASS.
- [ ] **Step 5: Commit** `feat: a Google Takeout adds to the vault and never deletes`.

### Task 7: Intake on a vault that exists, in the new order, failing safely

**Files:**
- Modify: `loaders/intake.py`, `loaders/build_db.py` (stage groups), `pipeline/originals.py`
- Test: `testvault/test_build.py` (class `IntakeAppend`)

**Interfaces:**
- `build_db.py load [apple] [cpap] [fit]` runs the loaders and `load_times`; `build_db.py record` runs `record docfacts kept imported archive sources fts`, `merge_duplicates`, `old_names`, `name_modules`. `build_db.py` with no argument runs both, with the summaries not in between (kept for the record-only rebuilds other loaders do).
- `intake.intake(person, paths, …)` order: recognise; work on a copy of the vault (`health.sqlite.loading`, made with SQLite's backup; a new person starts empty); `build_db.py load` with `VAULT_GIVEN_*` and `VAULT_DB` pointing at the copy; the six summary scripts; `pipeline/img/us2jpg.py`; `build2.py`; `build_db.py record`; then the copy replaces the vault with `os.replace`. Any step failing removes the copy and re-raises: the vault file is untouched. For this, `build_db.py`, `pipeline/vault.py` and `build2.py` take the vault's path from `VAULT_DB` when it is set (today `build_db.py` always uses `<person>/health.sqlite` and `intake.py` clears `VAULT_DB` from the environment).
- Given files are read from where they are. They are no longer copied into `originals/` here; `archive.add` (Task 8) takes them after the vault is replaced. `sources.json` keeps `originals`, `home_time_zone` and what the person's own record put there; the keys `apple_health`, `apple_health_zip`, `apple_health_earlier`, `cpap`, `cpap_earlier`, `google_fit_zip` are no longer written or read.
- Returns today's dict plus `added: {kind: {'first': date, 'last': date, 'rows': n}}`.
- `_about` keys `apple_export`, `cpap_card`, `fit_export` are replaced by the latest `loads` row of each kind; `load_sources()` reads the export date from there.

- [ ] **Step 1: Write the failing tests:** `test_append_card_to_existing_vault` (person built from an export and card A; `intake(person, [card B])`; new nights are in `cpap_sessions`, in `nights2.json` and in `core_built.json`; Apple tables' fingerprint unchanged); `test_append_runs_with_no_originals_on_disk` (the person's `originals/` emptied before the second intake); `test_failed_load_changes_nothing` (card with `bad_header`: `intake` raises, the vault's bytes are identical, no `.loading` file left); `test_json_error_names_the_file`; `test_new_person_still_builds` (today's `Vaults` tests stay green unchanged except where they assert `sources.json` keys or `originals/` copies).
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** `take_cpap` reduces to ordering the given cards oldest first and passing each to the loader. `originals.Files`, `originals.need` and `originals.source` lose their callers in `pipeline/`; remove what nothing uses, keep `scan_folders`, `out`, `HOME`, `PIPE`, `REC`.
- [ ] **Step 4: Run the suite** — Expected: PASS. Run Bitácora's `npm test` and `npm run typecheck` (its intake helper calls `intake.py --json` and `--check`) — Expected: PASS; if a test asserts a `sources.json` key or `_about` path that is gone, change the server to read the `loads` table and note it for Task 10.
- [ ] **Step 5: Commit** `feat: intake adds to an existing vault and leaves it untouched when a load fails`.

### Task 8: One zip of originals

**Files:**
- Modify: `loaders/archive.py`, `loaders/build_db.py` (`load_archive`), `loaders/intake.py` (last step), `loaders/read_document.py` and `loaders/add_lab_report.py` (where they read `archive/manifest.json`)
- Test: `testvault/test_build.py` (class `SingleZip`, existing class `Archive`)

**Interfaces:**
- `sources.json` key `originals_zip`: the path of the single zip. Absent: given files are copied into `originals/` as today and nothing else in this task applies.
- Manifest (inside the zip as `manifest.json`, and copied to `record/originals-manifest.json`): `{created, what, files, bytes, collections: {name: what}, removed: [...], loads: [{id, kind, name, loaded}], entries: [{path, bytes, sha256, modified, collection, load}]}`, the shape written by hand on 2 December 2026 plus `loads` and `entries[].load`.
- `archive.add(given_path, kind, load_id, label) -> list of entries`: appends every file of the given folder or zip (an Apple export zip is unpacked into `apple_health_export_<date>/`; a card into `cpap/card/`). Content already in the zip under the same path is skipped. When the zip already holds that path with other content, the incoming file is stored under a dated path beside it, `<dir>/earlier/<stem>-<last date the incoming copy covers><ext>` (the naming `cpap/earlier/STR-<date>.edf` already uses), and its manifest entry records `as: <original path>` so a load can be restored with its own paths. After writing, every new member is read back and compared with its SHA-256; then the manifest is rewritten inside the zip and copied to the record. Only then is the given file moved to the Trash (`~/.Trash/`), and only when it is inside the person's folder; a file given from elsewhere (a mounted card) is left where it is.
- `archive.verify() -> list of problems`: reads every member against the manifest.
- `load_archive()` fills `archives` (one row per collection, `archive` = the zip's name) and `archive_files` from `record/originals-manifest.json`.

- [ ] **Step 1: Write the failing tests:** `test_add_appends_and_verifies`; `test_same_file_twice_adds_nothing`; `test_changed_file_gets_a_dated_path` (two cards whose `STR.edf` differ: both in the zip, the manifest says which load each belongs to, and `archive.restore(load_id, folder)` puts a load back with its original paths); `test_given_file_inside_the_person_folder_goes_to_trash` (with `HOME` pointed at a temporary folder so the test's Trash is not the real one); `test_mounted_card_is_left_alone`; `test_no_zip_configured_keeps_originals_folder`; `test_archive_tables_come_from_the_record_copy`; `test_verify_reports_a_damaged_member`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement.** The zip is opened in append mode; the old `manifest.json` member is superseded by writing a new one and, at the end, the zip is rewritten without the stale member only if more than 20 stale manifests have accumulated. `archive.restore` is the function "Building from nothing" in the spec needs.
- [ ] **Step 4: Run the suite, then Bitácora's tests** (the Sources screen reads `archives`) — Expected: PASS.
- [ ] **Step 5: Commit** `feat: originals go into one zip, with its manifest kept beside the record`.

### Task 9: The first vault

Runs on the Mac against a copy of the real vault. Nothing here is a repository test, and nothing is committed except the function in Step 1.

**Files:**
- Modify: `loaders/build_db.py` (`backfill_loads`)
- Test: `testvault/test_build.py` (class `IntakeAppend`, one test)

**Interfaces:**
- `backfill_loads()` runs at the start of `build_db.py load` when `loads` is empty and the vault has rows: one `loads` row per source the vault holds, dated from `_about` (`built`, and the paths in `apple_export`, `cpap_card`, `fit_export`), and `loaded_files` filled from `record/originals-manifest.json` for the CPAP paths (`cpap/card/DATALOG/…`, with bytes). `cpap_str.file = 'STR.edf'` becomes `STR-<last day in cpap_str>.edf`.

- [ ] **Step 1:** Write `test_vault_built_before_loads_is_backfilled` (a test person built at the commit before Task 4, kept as a small fixture made by dropping `loads` and `loaded_files` and renaming `cpap_str.file`), watch it fail, implement, pass, commit `feat: a vault built before loads were recorded is given its load table`.
- [ ] **Step 2: Copy the manifest.** Extract `manifest.json` from `~/Library/Mobile Documents/com~apple~CloudDocs/HealthDatabase/HealthDatabase-originals.zip` to `record/originals-manifest.json`, and set `originals_zip` in `record/sources.json`. Back up `record/sources.json` first.
- [ ] **Step 3: Same summaries (the spec's check 1).** Copy `health.sqlite` to the scratchpad with SQLite's backup. Copy `pipeline/` there too. With `VAULT_HOME` pointing at that copy of the person's folder, run the six summary scripts and compare each output with the file in the real `pipeline/` using the suite's `close`, with the allowances of the spec (float rounding, ECG as float32, no `Crc16`). Expected: equal. Every difference is listed and explained to the owner before going on; none is waved through.
- [ ] **Step 4: A real card, on the copy.** When the owner next connects the card (`/Volumes/NO NAME`): run `intake.py` on the copied person folder with the card. Expected: only nights after 2026-11-29 are added, in under a minute for the load step; `cpap_*` counts for earlier nights unchanged; Apple tables' fingerprint unchanged.
- [ ] **Step 5: With the owner's go-ahead,** run the same intake on the real folder (it works on `health.sqlite.loading` and replaces the vault at the end), check the app opens, and report what was added.

### Task 10: Notes and documents

**Files:**
- Modify: `vault-pipeline/README.md`, `~/Claude/Projects/HealthDatabase/README.md`, `bitacora/docs/plan.md`, `record/README.md` (its `sources.json` row)
- Modify if Task 7 found it necessary: `bitacora/server/src/*.ts` where `_about.apple_export`, `cpap_card` or `fit_export` is read

- [ ] **Step 1:** In `bitacora/docs/plan.md`, mark 6.2 and 6.3 done with their dates, replace "Not done here: updating an existing vault with a newer export" with what this plan did and what is left (the app's button), and add the six steps toward no hand-made dependencies.
- [ ] **Step 2:** Rewrite the two READMEs' sections on originals, rebuilding and the CPAP card to the new steps: connect the card, run `intake.py <person folder> "/Volumes/NO NAME"`.
- [ ] **Step 3:** Remove the scripts nothing reads if a search confirms it: `pipeline/cpap/datalog.py`; say in the commit which worked-out files (`cpap/nights.json`, `cpap/detail.json`, `spo2/raw.json`, `spo2/rows.json`, `watch/bystage.json`) can go from a person's `pipeline/` folder.
- [ ] **Step 4:** Run both suites — Expected: PASS. Commit `docs: adding to a vault without the earlier originals`.
- [ ] **Step 5:** Update the assistant's notes for this project (`cpap-card-intake`, `vault-setup`, `originals-in-icloud`) to the new steps.
