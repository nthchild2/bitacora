# Computed "Needs attention" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Home's "Needs attention" and Visit prep's "To raise" show lab notes worked out from the vault's results by fixed rules, merged with the remaining hand-written notes, each tagged and explained.

**Architecture:** The pipeline gives the vault two facts the rules need (a `lab_tests` table with each test's read flag and an index's inputs; `about` and `as_of` on hand-written notes) and lets a record edit remove a note. Bitácora gets a pure rules module (lab tests in, notes and per-test decisions out) and a server adapter that feeds it from the vault, merges the hand-written notes, and serves the result to Home, Visit prep and `/api/attention`.

**Tech Stack:** Python 3.14 (pipeline, `-I`, `unittest`), Node 26 running TypeScript directly (server), React 19 + Vite (web), `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-23-computed-attention-design.md`

## Global Constraints

- The API server stays read-only; vault-kit is not changed.
- Server code is erasable TypeScript: no enums, namespaces or parameter properties. App text is English.
- Pipeline scripts run with `python3 -I`. Neither repo may hold personal data: tests and fixtures use made-up values only.
- Tests and subagents never touch ports 4317, 4318 or 5173, nor `HealthDatabase/health-data/record/`, `health.sqlite` or any file of the person's.
- First = streak ≥ 2 **and** distance ≥ 0.25. Back in range = previous result out, latest in, latest ≤ 90 days before today. Not rechecked = latest out result > 365 days before today. "Today" = `runningSince(v).latest`.
- Index inputs (catalogue keys): `homa`, `c_homa` ← insulin, glucose · `nonhdl`, `c_nonhdl`, `athero` ← chol, hdl · `ldlhdl` ← ldl, hdl · `tghdlr`, `c_tghdl` ← tg, hdl · `astalt` ← ast, alt · `ag` ← alb, glob · `c_fib4` ← ast, alt, plt · `buncr` ← bun, creat · `egfr`, `c_egfr` ← creat · `iron_sat` ← fe, tibc. LDL and VLDL are not indexes.
- Branches: pipeline `computed-attention` off its `main`; Bitácora `computed-attention` off its `main`. Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- A vault built before this change (no `lab_tests`, no `about`/`as_of` columns) must still answer `/api/overview`, `/api/visit` and `/api/attention`: rules 1 and 4 and "newer since" are skipped, nothing throws. Test in Task 3.
- A test whose latest result has no range (no flag, no limits) must fall back to its latest ranged result, not count as in range. Test in Task 2.
- A test with a single result is never "back in range". Test in Task 2.
- A limit of 0 must not divide by zero; it counts as distance 0. Test in Task 2.
- An index whose inputs the vault doesn't have at all is not skipped. Test in Task 2.

---

### Task 1: The vault carries what the rules need (pipeline)

**Files:**
- Modify: `HealthDatabase/health-data/catalogue/labs.json` (an `"inputs"` list on each index in Global Constraints)
- Modify: `HealthDatabase/health-data/loaders/build_db.py` (`catalogue_results()` beside `lab_panels`; the `followups` table and its insert)
- Modify: `HealthDatabase/health-data/pipeline/build2.py` (`apply()`)
- Modify: `HealthDatabase/health-data/testvault/make.py` (`record()`)
- Test: `HealthDatabase/health-data/testvault/test_build.py` (class `Vaults`)

**Interfaces:**
- Produces: vault table `lab_tests (key TEXT PRIMARY KEY, panel TEXT, name TEXT, read INTEGER, inputs TEXT)`: one row per catalogue test; `read` 0 only where the catalogue says `"read": false`; `inputs` a JSON list of catalogue keys, or NULL.
- Produces: `followups` gains `about TEXT` (JSON list of metric ids, or NULL) and `as_of TEXT` (ISO date, or NULL), filled from a note's `about` and `as_of`.
- Produces: a record edit `{"section": …, "match": {…}, "remove": true, "why": "…"}` removes the matched item.

- [ ] **Step 1: Write the failing tests** in `Vaults`:
  - `test_lab_tests_follow_the_catalogue`: `count(*)` of `lab_tests` equals the number of tests in `catalogue/labs.json`; `json.loads(inputs)` for `homa` is `["insulin", "glucose"]` and for `iron_sat` is `["fe", "tibc"]`; `inputs` is NULL for `ldl`; `read` is 0 for `band` and 1 for `hdl`.
  - `test_followups_carry_about_and_as_of`: for title `Repeat TSH and free T4`, `json.loads(about) == ["lab:tsh", "lab:ft4"]` and `as_of == "2026-10-20"`; for `Thyroid nodule, 4 mm`, both are NULL.
  - `test_a_record_edit_removes_a_note`: `count(*)` of `followups` is 2 and none has title `An old lab note`.
  - In `test_an_empty_vault_builds_with_nothing_in_it`, the empty vault has a `lab_tests` table (the catalogue ships with the code).
- [ ] **Step 2: Make the made-up record use them.** In `make.py` `record()`: the `Repeat TSH and free T4` note gets `about=['lab:tsh', 'lab:ft4'], as_of='2026-10-20'`; the same `add` gets a third note `dict(level='track', title='An old lab note', found='Made up, to be removed')`; a later edit `dict(section='followup', match={'title^': 'An old lab note'}, remove=True, why='The rules cover it now')`.
- [ ] **Step 3: Run** `QUIET=1 python3 -I testvault/test_build.py Vaults -v` — expected: the three new tests FAIL (no table, no columns, and `apply()` ignores `remove`, so 3 notes).
- [ ] **Step 4: Implement.** `apply()`: after the match, `remove` drops the matched item and returns. `build_db.py`: `lab_tests` is dropped and rebuilt wherever `lab_panels` is, from the same catalogue loop; the `followups` columns and insert as in Interfaces. `labs.json`: the `inputs` lists exactly as in Global Constraints.
- [ ] **Step 5: Run** the whole suite `QUIET=1 python3 -I testvault/test_build.py` — expected: all tests OK.
- [ ] **Step 6: Commit** on pipeline `computed-attention`: "Give the vault each lab test's inputs and read flag, and notes their measures".

### Task 2: The rules (Bitácora, pure)

**Files:**
- Create: `server/src/attention-rules.ts` (no vault-kit import other than `import type`)
- Test: `test/attention.test.mjs` (imports `../server/src/attention-rules.ts` directly)

**Interfaces:**
- Produces, from `server/src/attention-rules.ts`:
  ```ts
  export type Level = 'priority' | 'follow' | 'track';
  export interface LabPoint { date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string | null }
  export interface LabTest { id: string; label: string; group: string; unit: string; decimals: number; read: boolean; inputs: string[]; points: LabPoint[] }   // inputs are metric ids
  export interface NoteLine { id: string; label: string; unit: string; decimals: number; kind: 'out' | 'back'; level: Level; date: string; value: number;
    dir: 'high' | 'low' | null; limit: number | null; streak: number; distance: number | null; months: number | null; outs: number; index: boolean }
  export interface CalcNote { kind: 'calculated'; level: Level; group: string; title: string; date: string; lines: NoteLine[] }
  export interface Decision { id: string; label: string; date: string | null; value: number | null; streak: number; distance: number | null; level: Level | null; skipped: string | null }
  export function labNotes(tests: LabTest[], today: string): { notes: CalcNote[]; decisions: Decision[] }
  ```
- `Level` uses the vault's existing words: `priority` is shown as First.
- `months` is set only on an out line older than 365 days: `Math.floor(days / 30.4375)`. `outs` counts every out result the test ever had. `index` is true when `inputs` is non-empty.
- A note's `title` is `"<group>: <phrase>"` or `"<group>: <phrase>, <phrase>"`, from the note's first two lines, where a line's phrase is `"<label> high"` / `"<label> low"`, plus `" on the last N results"` when the streak is 2 or more, or `"<label> back in range"`. Lines are ordered: out before back; then level; then not-an-index before index; then distance, largest first.
- Notes are ordered by level, then `date` newest first. A test's `Decision.skipped` is one of `'not read'`, `'no ranged result'`, `'an input is newer'`, or null; `level` is null when the test gives no line.

- [ ] **Step 1: Write the failing tests** in `test/attention.test.mjs`, one `test()` each, building `LabTest`s inline with made-up values (helper `lab(id, group, points, extra)`; `today = '2026-11-01'`):
  - `first needs two results out and 25% past the limit`: HDL low at 30 then 29 (limit 40, ref_low) → line level `priority`, streak 2, distance ≈ 0.275. Same with the earlier result 41 (in range) → `follow`, streak 1. Same with 32 then 31 → `follow` (distance 0.225).
  - `a change of direction ends the streak`: values high then low → streak 1.
  - `back in range only right after an out result`: [high, in] within 90 days → one `back` line, level `track`, `outs` 1. [high, in, in] → no line. [in] alone → no line. [high, in] with the latest 91 days before today → no line.
  - `a result with no range is ignored`: [high (2026-09-01), unranged (2026-10-01)] → the out line's date is `2026-09-01`.
  - `not rechecked after a year`: an out result on `2025-09-14` with today `2026-11-22` → `months` 14; one on `2026-01-01` → `months` null.
  - `an index is left out when an input is newer`: `lab:homa` out on `2025-09-14` with inputs `['lab:insulin', 'lab:glucose']` and an insulin point on `2026-10-01` → no line, decision `skipped: 'an input is newer'`; the panel has no note when that was its only line. Inputs absent from `tests` → not skipped.
  - `a test marked not read is skipped`: `read: false` and out → no line, decision `skipped: 'not read'`.
  - `a limit of 0 is not far`: high against `ref_high` 0 → distance 0, level `follow`.
  - `one note per panel, at its highest level`: Lipids with one `priority` and one `follow` line → one note, level `priority`, `title` `'Lipids: HDL cholesterol low on the last 2 results, LDL cholesterol high'`.
  - `two results on one date count once`: two out points on the same date and one earlier in-range point → streak 1.
- [ ] **Step 2: Run** `node --test test/attention.test.mjs` — expected FAIL (module not found).
- [ ] **Step 3: Implement** `labNotes` in `server/src/attention-rules.ts`. Per test: drop points without a range (`flag` null and both limits null); keep the last point per date; then rules 1–5 of the spec in that order; then group lines by `group`.
- [ ] **Step 4: Run** `node --test test/attention.test.mjs` and `npm run typecheck` — expected PASS, no type errors.
- [ ] **Step 5: Commit** on Bitácora `computed-attention`: "Work out lab notes from results with fixed rules".

### Task 3: Notes from the vault, merged and served (Bitácora server)

**Files:**
- Create: `server/src/attention.ts`; `scripts/attention-report.mjs`
- Modify: `server/src/api.ts` (`/api/overview`'s `followups`; new `/api/attention`), `server/src/visit.ts` (`followups`)
- Test: `test/vaults.test.mjs`

**Interfaces:**
- Consumes: Task 1's `lab_tests`, `followups.about`, `followups.as_of`; Task 2's `labNotes`, `CalcNote`, `Decision`.
- Produces, from `server/src/attention.ts`:
  ```ts
  export interface HandNote { kind: 'hand'; level: Level; title: string; found: string | null; gap: string | null; ask: string | null; date: string | null; file: string | null; reported: number; newer_since: string | null }
  export type AttentionNote = CalcNote | HandNote;
  export function attention(v: Vault): { today: string; notes: AttentionNote[]; decisions: Decision[] }
  ```
- `/api/overview` returns `followups: AttentionNote[]` (same key, so Home keeps working until Task 4); `/api/visit` the same under `followups`; `GET /api/attention` returns the whole `attention(v)`.
- Order of `notes`: by level; within a level, calculated notes in `labNotes`' order, then hand-written ones in table order.
- `newer_since` is the note's `as_of` when any metric in `about` has a point (`points.date`) or daily value (`daily.day`) strictly after it; otherwise null.

- [ ] **Step 1: Write the failing tests** in `test/vaults.test.mjs`: add `'attention'` to `PLAIN`. For the made-up person, `GET /api/attention`:
  - has a `calculated` note with `group === 'Hormones'`, `level === 'follow'`, and a line with `id === 'lab:tsh'`, `kind === 'out'`, `streak === 2`;
  - has a `calculated` note with `group === 'Lipids'` whose lines include `lab:ldl` (`out`, streak 3) and `lab:chol` (`back`);
  - has a `hand` note titled `Thyroid nodule, 4 mm` and one titled `Repeat TSH and free T4`, both `newer_since === null`;
  - `/api/overview`'s `followups` equals `/api/attention`'s `notes`.

  And for a vault built before Task 1: copy the made-up vault in the test's temporary folder, `ALTER TABLE followups DROP COLUMN about`, the same for `as_of`, `DROP TABLE lab_tests`, start a server on it, and expect `/api/attention` 200 with at least one `calculated` note.
- [ ] **Step 2: Run** `npm test` — expected FAIL (`/api/attention` 404).
- [ ] **Step 3: Implement** `attention(v)` with `cached(v, 'attention', …)`: lab tests from `v.cache` (`metrics` where `kind = 'points'` and `id LIKE 'lab:%'`, label, `grp`, unit, decimals; `points` by metric in date order); `read` and `inputs` from `lab_tests` by the key after `lab:` (inputs mapped to `lab:<key>`) when the table exists, else `read: true, inputs: []`; `today` from `runningSince(v)`; hand-written notes from `followups`, reading `about`/`as_of` only when the columns exist. Wire `/api/overview`, `/api/visit` and `/api/attention`.
- [ ] **Step 4: Write** `scripts/attention-report.mjs [base-url]`: fetches `<base-url, default http://127.0.0.1:4317>/api/attention` and prints one line per decision (label, date, value, streak, distance as a percentage, level or skip reason), then the notes' titles. Read-only.
- [ ] **Step 5: Run** `npm test` — expected all pass.
- [ ] **Step 6: Commit** on Bitácora `computed-attention`: "Serve calculated and hand-written notes together".

### Task 4: Show them (Bitácora web)

**Files:**
- Create: `web/src/components/AttentionNote.tsx`
- Modify: `web/src/lib/api.ts` (replace `Followup` with `AttentionNote`, `CalcNote`, `HandNote`, `NoteLine` mirroring Task 3), `web/src/screens/Home.tsx` (`Attention`), `web/src/screens/Visit.tsx` ("To raise"), `web/src/screens.css` if the kit's classes don't cover it, `README.md` (Home and Visit rows), `docs/plan.md` (step 7: done, what is calculated)

**Interfaces:**
- Consumes: Task 3's `followups: AttentionNote[]` in `/api/overview` and `/api/visit`.
- Produces: `export function AttentionNote({ note, open, onToggle }: { note: AttentionNote; open: boolean; onToggle: () => void }): JSX.Element`, used by both screens.

- [ ] **Step 1: Implement** the component and both screens. Collapsed: the First tag when `level === 'priority'`, the title, and one line of detail (calculated: the first line's text; hand: `found`), plus a small tag `Calculated` or `Written by hand`, and `Newer results since <date>` when `newer_since` is set. Expanded, calculated: every line as `"<label> <value> <unit> (limit <limit>) · <date>"` with `", <dir> on the last N results"`, `", not rechecked in N months"` or `"back in range, after N out of range"`, each label linking to `href('/compare', { m: id, r: 'all' })`; then the rule in plain words: "Calculated from your lab results. First when a test is out of range on its last two results and at least 25% past the limit; back in range shows for 90 days." Expanded, hand-written: today's `gap`, `ask`, date and Source link. Home keeps "N first · M in all" and the first three.
- [ ] **Step 2: Run** `npm test` — expected: the web build typechecks and every screen opens on both test vaults.
- [ ] **Step 3: Commit** on Bitácora `computed-attention`: "Show calculated and hand-written notes on Home and Visit prep".

### Task 5: The first vault (controller only, never a subagent)

- [ ] **Step 1:** Run the pipeline's and Bitácora's suites on both branches; review the whole of both branches.
- [ ] **Step 2:** In the person's `record/record.json`: remove, with `remove` edits and a reason, the hand-written notes that only restate lab results now covered by the rules; rewrite the one that also holds a judgment about an in-range test so only that judgment stays; give `about` and `as_of` to the remaining notes about measures. List each change in the ledger (git-ignored), not in either repo.
- [ ] **Step 3:** Rebuild the person's vault from the pipeline's `computed-attention` branch, start Bitácora from its branch, run `node scripts/attention-report.mjs`, and check every decision by hand against the person's results. Screenshot Home and Visit prep.
- [ ] **Step 4:** `npm run test:own` — expected pass.
