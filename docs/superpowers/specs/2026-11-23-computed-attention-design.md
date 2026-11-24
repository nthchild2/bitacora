# Computed "Needs attention" — design

Draft, 23 November 2026. Plan step 7.

## Intent

"Needs attention" on Home (and "To raise" on Visit prep) lists hand-written notes, written once and never checked again. They go stale: a note can still say a test is "high and rising" after a newer report shows it back in range, and that note is the first thing the person reads. The person wants this section worked out from their data, so it updates itself each time a report is added, and so every note can show the rule and the numbers behind it.

Not everything can be a rule. Notes that are judgments drawn from documents (an imaging finding, a diagnosis whose records are missing) stay, marked as written by hand. The person chose this mix.

## Goals

- Lab findings are calculated from the vault's results with the rules below, on every request, so a report added from the Labs screen changes the list as soon as the API reopens the vault.
- One note per lab panel (Lipids, Liver, Hormones…), listing the tests in it that triggered a rule, each with its value, limit and date.
- Each note says whether it was calculated or written by hand. A calculated note shows the rule that produced it.
- A hand-written note that is about measures says "newer results since …" when one of those measures has data after the date the note was written from.
- The first vault's hand-written notes that only restate lab results are retired, since the rules now cover them.
- Works for any vault: a vault without the new pipeline tables or columns still gets calculated lab notes, just without those refinements.

## Non-goals (for now)

- "What to ask your doctor" for calculated notes. The plan has a model write it later, marked Generated, for the person to confirm.
- Rules over daily measures (resting heart rate, weight…). Tried on the first vault: with a strict threshold only one measure moved, and it was not a health measure. Hand-written notes about daily measures stay.
- Rules over documents (a test ordered with no result after it, a recommendation with nothing following it).
- Search: the search index keeps only hand-written notes.
- Hosting, accounts.

## Anti-goals

- A note that contradicts newer data and doesn't say so.
- A list too long to read. The first version of the rules, tried on the first vault, gave about 50 notes with 14 marked First. That is a failure even though every note was true.
- A calculated note that can't show which rule and which numbers produced it.
- Personal data in either repo. Examples, fixtures and tests use made-up values.

## Constraints

- The API server stays read-only; vault-kit is not changed.
- Bitácora server code is erasable TypeScript (Node runs `src/*.ts` directly: no enums, namespaces or parameter properties). App text is English.
- Pipeline scripts run with `python3 -I`. The pipeline repo holds code and the generic catalogue only; a person's record (`record/`) is not in git.
- The rules use the same "today" as Insights: the latest date with data in the vault (`runningSince(v).latest`), not the calendar date.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | Bitácora's server calculates the notes on each request, like Insights does, and merges them with the hand-written notes read from the vault | Reuses Insights' out-of-range logic, so there is one copy of it. Notes change as soon as the vault is reopened after an add. Works for any vault. The search index doesn't see calculated notes |
| B | The pipeline writes calculated notes into the `followups` table at build time | One table, searchable. But the rules would be rewritten in Python beside the TypeScript ones in Insights, and kept in step by hand |

The person chose A.

How a calculated note replaces a hand-written one was settled too: the hand-written notes that only restate lab results are retired in the record, once, rather than hidden at request time when a rule fires. Hiding them at request time would bring the stale text back whenever the rule stopped firing (a test back in range for over 90 days).

## The rules

Over every lab test with numeric results (metric ids `lab:…`). "Out" means the result's flag is high or low against the range printed on its report. "Today" is as in Constraints.

0. **Which results count.** One result per test per date (the app's lab points already are). A result with no printed range (no flag and no limits) is ignored by every rule, as if it weren't there: it neither breaks nor extends a streak, and it is never "the latest".
1. **Skipped tests.** Tests the catalogue marks `read: false` (band neutrophils, the PT/PTT control values) are never considered.
2. **Out of range now.** The latest result is out.
   - Its *streak* is the number of consecutive results ending with the latest that are out **in the same direction** (all high, or all low). A result in range, or out the other way, ends it.
   - Its *distance* is how far past the limit it is: |value − limit| ÷ |limit|, the limit being the high one for a high result and the low one for a low result.
   - **First** when the streak is 2 or more **and** the distance is 25% or more. Otherwise **Follow**.
3. **Not rechecked.** When the latest out result is more than 365 days before today, its line says "not rechecked in N months". This is part of the line, not a note of its own.
4. **Index out of date.** An index (a test worked out from other tests; the list is below) is left out entirely, with no out line, no back-in-range line and no "not rechecked", when any of its inputs has a result dated after the index's latest result. If that leaves a panel with no lines, the panel has no note. This applies whether the lab printed the index or the pipeline calculated it.
   - The indexes and their inputs: HOMA-IR (insulin, glucose); eGFR (creatinine); FIB-4 (AST, ALT, platelets); AST/ALT ratio (AST, ALT); triglyceride/HDL ratio (triglycerides, HDL); atherogenic index (total cholesterol, HDL); LDL/HDL ratio (LDL, HDL); non-HDL cholesterol (total cholesterol, HDL); albumin/globulin ratio (albumin, globulin); BUN/creatinine ratio (BUN, creatinine); iron saturation (iron, iron binding capacity).
   - LDL and VLDL are not indexes here, even when a lab calculates them: people read them as tests, and they come on the same report as their inputs.
   - The inputs live in the catalogue only, on the index's entry. A calculated test in a record's `derived` list carries the key of the catalogue test it stands for, so it takes that entry's inputs.
5. **Back in range.** The latest result is in range, the result before it was out, and the latest is at most 90 days before today: **Track**, with "back in range: V on DATE, after N out of range" (N counts every out result the test ever had).
6. **One note per panel.** Lines are grouped by the test's panel (the metric's group). The note's level is the highest of its lines (First > Follow > Track). Its date is the newest result among its lines.

What this gave on the first vault (values left out here): 5 notes, one First and four Follow, against the 50 of the first attempt. That trial was a rough script, so it illustrates; it is not the acceptance check. Where the trial and the rules written here differ, the rules win. The builder adds a small read-only script that prints, for a vault, every lab test's decision (latest result, streak, distance, level, or the reason it was skipped), so the controller can check the first vault by hand at the end.

## The note, as shown

Same list and order on Home ("Needs attention", first three) and on Visit prep ("To raise"): by level, then calculated notes (newest result first), then hand-written ones in the record's order.

A calculated note:

- **Title:** the panel and its one or two most telling lines, measured tests before calculated indexes, then by distance. For example, with made-up values: "Lipids: HDL low on the last 4 results, LDL high on the last 2".
- **Found:** one line per test, for example "HDL 31 mg/dL (limit 40 and above), low on the last 4 results · 2 Mar 2026".
- **Expanded:** the rule in plain words ("Calculated from your lab results. First when a test is out of range on its last two results and at least 25% past the limit."), and each test linked to its chart.
- **Tag:** "Calculated".

A hand-written note keeps today's fields (found, gap, ask, date, source), tagged "Written by hand", plus "Newer results since DATE" when rule 7 applies.

7. **Newer results since.** A hand-written note may list the measures it is about (`about`, metric ids) and the date of the newest data it took into account (`as_of`). When any of those measures has a result or daily value dated strictly after `as_of`, the note shows "Newer results since" that date. It needs both fields; with either one missing, it never shows. A metric id in `about` that the vault doesn't have counts as having no data. Notes whose text is filled with live numbers at build time leave `about` empty.

## What changes where

**Pipeline (`HealthDatabase/health-data`, in git):**

- The catalogue (`catalogue/labs.json`) gains, on each index listed in rule 4, the keys of its inputs.
- `build_db.py` writes a `lab_tests` table (key, panel, read flag, inputs) so the app can apply rules 1 and 4. A vault without it skips those two rules; that is accepted for other vaults, and the first vault will have it. Being in the `record` stage, the table is rebuilt by every add from the Labs screen.
- The `followups` table gains `about` (JSON list of metric ids) and `as_of` (ISO date), filled from the record's notes when given.
- `build2.py`'s record edits gain a way to remove a note, keeping the edit (and its reason) in the record.

**Bitácora (in git):**

- A server module that works out the calculated notes and merges them with the hand-written ones, used by both `/api/overview` and `/api/visit`.
- Home's "Needs attention" and Visit prep's "To raise" show the tag, the rule, the per-test lines and "Newer results since".
- The README's screen table and `docs/plan.md` (step 7) say what is calculated.

**The first vault's record (not in git; done by hand by the controller after the code, never by a subagent):**

- Retire the hand-written notes that only restate lab results the rules now cover. One of them also holds a judgment about a test that is in range; that judgment stays as a hand-written note, with the rest of its text removed.
- Give `about` and `as_of` to the remaining notes that are about measures.
- Rebuild the vault, and check Home and Visit prep against what the rules gave in the trial above.

## Calls made while writing this (the person can overrule them)

- Same-direction streaks; results without a printed range ignored.
- The list of indexes in rule 4, with LDL and VLDL left out of it.
- A skipped index disappears entirely, even when that empties its panel.
- The trial on the first vault illustrates; the written rules win.
- "Newer results since" needs both `about` and `as_of`, and means strictly after.

## Left to the builder

- Module names, the shape of the merged note object, caching (Insights uses `cached`).
- Exact wording of titles and lines, within the examples above.
- What distance means when the limit is 0 (treat it as not far).
- How the rules are tested. They must cover: First vs Follow at both thresholds; back in range only when the previous result was out; an index skipped when an input is newer; a `read: false` test skipped; one note per panel with the highest level; "not rechecked"; "newer results since". Tests use made-up data and never touch the person's vault or ports 4317, 4318 and 5173.
