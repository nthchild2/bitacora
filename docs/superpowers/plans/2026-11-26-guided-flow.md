# Tell Us About You: the Guided Flow, Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A person who has just built a vault from their exports goes through a new screen, "About you". It asks about what only they know, section by section. Each answer is read into proposals with the words they came from, and the person confirms them. Rules then ask what is still missing. What they confirm shows on Profile, Medications, Visit prep and Timeline as "You said".

**Architecture:**
- **Pipeline.**
  - A new command, `loaders/tell.py`, keeps the flow's answers in `record/confirmed.json`, beside 6.2's documents.
  - Pure modules under `pipeline/read/` hold the logic:
    - `said.py` reads dates said in words;
    - `answers.py` holds the kinds, the fold of the answers, and the comparison with the record;
    - `followups.py` holds the follow-up rules;
    - `reported.py` writes the answers' rows during a build.
  - Apple's reader gains an answer mode.
  - The build replays documents and answers in the order they were added. It copies Apple Health's facts into Profile and derives timeline events.
- **App.**
  - The intake helper gets `/intake/about/*` routes that run the command, plus a rebuild queue that runs in the background.
  - A new screen, `/about`, reuses 6.2's review list, which is moved out of AddDocument into a component of its own.
  - Vaults, Home and Profile get a way in.

**Tech Stack:**
- Pipeline: Python 3, standard library only, run with `-I`. Swift 6 with FoundationModels on macOS 26 or later.
- App: Node 26 with TypeScript run directly, React with Vite, and `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-26-guided-flow-design.md` (bitacora, branch `guided-flow`, commit f8fd18d). Read it before starting any task. The 6.2 plan (`docs/superpowers/plans/2026-11-25-document-reading.md`) shows the patterns this one reuses.

**Repositories and branches:**
- Tasks 1–8 are in `~/Claude/Projects/HealthDatabase/vault-pipeline`, on a new branch `guided-flow` cut from `main` (6e68fbf).
- Tasks 9–12 are in `~/Claude/Projects/HealthDatabase/bitacora`, on the existing branch `guided-flow`.
- Task 13 is a manual run across both.

## Global Constraints

- **Where things run:** everything runs on Carlos's Mac, never in the cloud.
- **Node:** always 26. Run `eval "$(fnm env)"; fnm use 26` before any `npm` command.
- **Pipeline tests:** `cd ~/Claude/Projects/HealthDatabase/vault-pipeline && python3 -I testvault/test_build.py`. All 72 existing tests keep passing.
- **App tests:** `cd ~/Claude/Projects/HealthDatabase/bitacora && npm test`, with `VAULT_PIPELINE` set in `.env`. All 44 existing tests keep passing, and the typecheck (`npm run typecheck`) stays clean.
- **Python:** the pipeline's Python is standard library only, and every script runs with `python3 -I`. The `.gitignore` is an allowlist, and `pipeline/*/*.py`, `pipeline/*/*.swift`, `loaders/*.py` and `testvault/*.py` are already allowed.
- **Apple's model:** reading uses Apple's on-device model, created with `SystemLanguageModel(guardrails: .permissiveContentTransformations)`.
  - Text is sent in parts of at most 3,000 characters, split at line ends (`readers.chunks`).
  - A part that stalls is read once more, as in 6.2.
- **When the model is used:** only for a section's opening answer, a free answer ("Anything else?"), a symptom area's items, and a pasted text. A follow-up is never sent to the model (see Decisions).
- **Quotes:** every proposal the model makes carries a quote. A proposal whose quote is not in the answer is not shown, and is counted in `dropped`.
- **Writes:** the read-only API server never writes. All writes go through the intake helper and the pipeline.
- **Hand-made files:** the flow never edits them (`record/base.json`, `record/treatments.json`, `record/record.json`, `profile.json`). Answers live only in `record/confirmed.json`, under `answers`.
- **Nothing is erased:** corrections are new entries, never edits of old ones.
- **"You said":** every row an answer writes has `basis = 'reported'`. Where the table has a source column, it holds `You said, <date said>`.
- **Comparison results** are exactly `new`, `matches`, `upgrades`, `changes` and `disagrees`. Only `disagrees` goes to To settle, and it has no default.
  - It is settled with `said` (use what you said now) or `on_file` (keep what's on file).
  - `changes` comes only from a medication proposal with a `changed` date that its quote writes.
- **App copy:**
  - The screen is titled "About you".
  - Section titles are exactly:
    1. "About you"
    2. "Conditions"
    3. "Medicines, now and before"
    4. "Surgeries and procedures"
    5. "Symptoms"
    6. "What treatments did"
    7. "Care team"
    8. "Goals and questions for your doctors"
  - Buttons: "Read my answer", "Add these", "I don't know", "Skip", "Nothing more here", "Paste a long text".
  - The way in from Vaults, Home and Profile is "Tell us about you".
  - The app's words stay in English. Answers may be in any language.

## Decisions this plan makes (within the spec's "Left to the builder")

1. **A follow-up never goes to the model.** The rule knows the entry and the field it asks about, so each answer is read by its type:
   - **text:** taken as typed;
   - **date:** read by `said.date`; if it can't be read, the person is asked for a year or a month;
   - **choice:** buttons;
   - **grid:** buttons per area;
   - **read:** for a symptom area's items, sent to the model.

   Because the person typed the value into the question about that field, a follow-up answer is added at once, with no review step. It still shows in the section's list, with Edit and Remove. This keeps the flow quick and uses the model only where it is needed.
2. **Typing "I don't know" counts as the button.** A follow-up answer such as "no sé", "no me acuerdo" or "I don't know" counts as pressing "I don't know" (`said.dont_know`).
3. **Effects are asked one medicine at a time.** Each question is a grid: one row per symptom area, with the choices better, worse, mixed, none and unclear, plus a note. One question per medicine, not one per pair.
4. **Questions for your doctors** become a new `reported_lists` kind, `question`. Visit prep shows them as "Questions to ask".
5. **An event's category** is one of `illness`, `injury`, `visit`, `procedure` or `other`. Timeline shows `other` under "Diagnoses and events".
6. **Medicine dates are stored as full days.** A medication's start or stop given as a year or a month is stored as a day, with `start_approx` or `end_approx` set: a start as the first day of the period, a stop as its last. A condition's since and a surgery's date stay as given.
7. **What "on file" means for a comparison.** It is the flow's own entries (folded from `confirmed.json`) plus the vault's rows that are not `reported`. The vault may still be rebuilding, so its reported rows can lag behind the answers. A hand-made reported row, as in Carlos's record, is therefore not seen by the comparison. The apply step still never duplicates a row of the same name. That limit belongs to the update flow, which is not built now.

## Review Focus

1. **The same medicine said in other words.** "Glucophage" in one answer and "metformina" in another are the same entry, through the catalogue, so the second is never a new course. *Test: Task 3, `test_same_medicine_in_other_words_is_one_entry`.*
2. **A pasted text longer than one part.** A medicine named in part 1 and again, with its dose, in part 2 comes out as one proposal with the dose. Each quote is checked against the whole text. *Test: Task 7, `test_a_long_paste_merges_parts`.*
3. **Leaving in the middle of a review.** An answer read but not added leaves nothing in `confirmed.json`, and the state shows the section as it was. *Test: Task 7, `test_a_read_answer_not_added_changes_nothing`.*
4. **A rebuild that fails.** The answers stay in `confirmed.json`, and the state reports `rebuild_error`. The next add tries again, and nothing is lost. *Tests: Task 7, `test_a_failed_rebuild_keeps_the_answers`; Task 9, the rebuild queue.*
5. **Two writes at once** (a double click on "Add these", or an add during a document add). The helper runs them one after the other, or refuses one with a plain sentence, and `confirmed.json` never loses an entry. *Test: Task 9, `two adds at once keep both answers`.*

---

## File Structure

**vault-pipeline**

| File | Responsibility |
|---|---|
| `pipeline/read/said.py` (new) | Dates said in words, "I don't know" in words, and the first and last day of a year or month. |
| `pipeline/read/answers.py` (new) | Sections, kinds and fields; an entry's identity (`key`); turning a reader's proposal into a checked line (`line`); folding the answers into the flow (`fold`); the layer the comparison reads (`Layer`), and `compare`. |
| `pipeline/read/followups.py` (new) | The checklist per kind, the next question in a section, and the state of every section. |
| `pipeline/read/reported.py` (new) | Writing one answers entry into the vault during a build; derived events; Apple Health facts copied into Profile. |
| `pipeline/read/confirmed.py` | `answers` in the file; `seq` on every entry; documents and answers replayed in seq order. |
| `pipeline/read/reader.swift` | An answer mode: the `Said` proposal and its instructions. |
| `pipeline/read/readers.py` | `read(parts, answer=None)`. |
| `loaders/tell.py` (new) | The command: `--state`, `--read`, `--add`, `--fill`, `--close`, `--done`, `--correct`, `--rebuild`, with `--json`. |
| `loaders/read_document.py` | Its add gives the new entry a `seq`. |
| `loaders/build_db.py` | The record stage calls the replay, the derived events and the device facts, and records `confirmed_seq` in `_about`. |
| `testvault/make.py` | `make(folder, new=True)`: the exports and nothing else, like a vault built in Vaults. |
| `testvault/test_build.py` | New classes `Said`, `Answers`, `Reported`, `Followups` and `Tell`. |

**bitacora**

| File | Responsibility |
|---|---|
| `server/src/intake.ts` | The `/intake/about/*` routes, one write to `confirmed.json` at a time, and the rebuild queue. |
| `server/src/api.ts` | `/api/overview` gains `reported` (rows the person said). |
| `web/src/lib/api.ts` | The types `AboutState`, `AboutSection`, `AboutEntry`, `AboutQuestion`, `SaidReview`, `SaidProposal` and `SaidChoice`. |
| `web/src/components/Proposals.tsx` (new) | The grouped review list, moved out of AddDocument: tick, edit, settle, quote. |
| `web/src/components/AddDocument.tsx` | Uses Proposals. Its behaviour is unchanged. |
| `web/src/screens/About.tsx` (new) | The About you screen. |
| `web/src/App.tsx` | The `/about` route. |
| `web/src/screens/Vaults.tsx`, `Home.tsx`, `Summary.tsx` | The ways in. |
| `web/src/screens/Visit.tsx`, `Timeline.tsx` | "Questions to ask"; `other` events. |
| `test/about.test.mjs` (new) | The flow through the helper with the fixed reader, and what the API returns after it. |

---

## Shared shapes (every task uses these names)

**Sections** (`answers.SECTIONS`, in this order). Each has an `id`, its title (exact copy above), its kinds, and an opening question:

| id | kinds | opening question |
|---|---|---|
| `about` | fact | Tell us a little about yourself: your name, where you live, and anything your doctors should always know, such as allergies. |
| `conditions` | condition | What health conditions have you been diagnosed with, or suspect you have? |
| `medicines` | medication | What medicines do you take now, and which have you taken before? |
| `procedures` | procedure | Have you had any surgeries or procedures? Tell us what and when. |
| `symptoms` | symptom | What symptoms bother you, and in which part of your life or body? |
| `effects` | effect | Did any medicine make a difference to how you feel, better or worse? |
| `care_team` | care_team | Who looks after your health: your doctors, therapists and others? |
| `goals` | goal, question, test_wanted, idea, unknown | What do you want from your doctors? Goals, questions you want answered, tests you'd like, and things nobody knows yet. |

- `event` is accepted in every section and belongs to the section it was said in.
- A pasted text is read with section `paste`: all kinds are expected, and each proposal belongs to its kind's section (an event to `about`).

**Kinds and their fields** (`answers.KINDS`, snake_case). The identity fields are in bold:

| Kind | Fields | Written to |
|---|---|---|
| fact | **key**, value | `profile_facts` |
| condition | **name**, status (active, being looked into, past), since, basis (diagnosed, suspected), treated_with | `conditions` |
| medication | **name**, dose, how_often, start, stop, still (yes, no), why_stopped, by, changed | `treatments` |
| procedure | **name**, date, where, by, why | `surgeries` |
| symptom | **area**, **item**, how_long, better_worse | `symptoms` |
| effect | **treatment**, **area**, effect (better, worse, mixed, none, unclear), note | `treatment_effects` |
| care_team | **name**, role, where | `care_team` |
| goal, question, test_wanted, idea, unknown | **text** | `reported_lists` |
| event | **title**, **date**, category | `events` (reported = 1) |

- A fact's `key` is one of `answers.FACT_KEYS`: `name`, `birth_date`, `sex`, `height_cm`, `blood_type`, `drug_allergies`, `other_allergies`, `tobacco`, `alcohol`, `location`, `family_history`. A fact with another key is dropped and counted in `dropped`.
- Each proposal also carries `approx`: a list of its date fields that were said approximately.

**An entry's identity**, `answers.key(kind, fields) -> str | None`:
- medication: `names.med_key(name)`;
- condition: `names.condition_key(name)`;
- procedure: `names.procedure_key(name)`;
- care_team, list kinds: `names.norm(name or text)`;
- fact: `key`;
- symptom: `norm(area) + '|' + norm(item)`;
- effect: `med_key(treatment) + '|' + norm(area)`;
- event: `norm(title) + '|' + date`.

It is `None` when an identity field is empty.

**An answer reading** is what the reader prints in answer mode, and what `VAULT_READER=fixed:<path>` returns verbatim. It has no `doc`, and its keys are camelCase as in 6.2:

```json
{"available": true, "reason": null,
 "chunks": [{"ok": true, "proposals": [
   {"kind": "medication", "name": "metformina", "dose": "850", "howOften": "dos veces al día", "quote": "metformina 850 dos veces al día"}]}]}
```

The reader's keys map to the fields above (`howOften` → `how_often`, `whyStopped` → `why_stopped`, `treatedWith` → `treated_with`, `howLong` → `how_long`, `betterWorse` → `better_worse`, `testWanted` kind → `test_wanted`, `careTeam` kind → `care_team`, `place` → `where`).

**An answer review** is what `tell.py --read --json` prints and the app shows:

```json
{"section": "medicines", "question": "What medicines …", "said": "2026-11-26", "chars": 98,
 "proposals": [{"n": 0, "kind": "medication", "section": "medicines",
   "fields": {"name": "Metformin", "dose": "850", "how_often": "dos veces al día", "start": null, "stop": null, "still": null, "why_stopped": null, "by": null, "changed": null},
   "approx": [], "quote": "metformina 850 dos veces al día", "compare": "new", "on_file": null, "says": "Metformin 850: new, dos veces al día"}],
 "dropped": 1, "not_found": [{"kind": "medication", "quote": "losartán 50 mg", "found": false}], "unread": {"parts": 0, "of": 1}}
```

- `not_found` lists every line whose quote wasn't in the text, as the reader gave it, so that the answer entry keeps every proposal read (the spec asks for that). The app shows only the count.

- `fields.name` is the catalogue's display name when it knows the name (`names.display`), and the said name otherwise.
- `on_file` is the entry as the comparison found it: its fields, and for each field where it came from (`"from": {"dose": "said"|"document"|"device"}`).

**Entries in `record/confirmed.json`.** Every entry has `seq`, an integer, one more than the highest in the file, across `documents` and `answers` (`confirmed.next_seq`). `answers` holds, in the order they were added:

```json
{"seq": 4, "kind": "answer", "section": "medicines", "question": "…", "text": "…", "said": "2026-11-26",
 "proposals": [ …as reviewed… ], "dropped": 1, "not_found": [ … ], "choices": [{"n": 0, "take": true, "fields": {"dose": "850 mg"}, "settle": "said"}]}
{"seq": 5, "kind": "fill", "section": "medicines", "entry": {"kind": "medication", "key": "metformin"}, "field": "start", "value": "2022-01-01", "approx": true, "text": "desde 2022", "said": "2026-11-26"}
{"seq": 6, "kind": "close", "section": "medicines", "entry": {"kind": "medication", "key": "metformin"}, "field": "by", "how": "unknown", "said": "2026-11-26"}
{"seq": 7, "kind": "done", "section": "medicines", "said": "2026-11-26"}
{"seq": 8, "kind": "correct", "entry": {"kind": "medication", "key": "metformin"}, "fields": {"dose": "1000 mg"}, "said": "2026-11-27"}
{"seq": 9, "kind": "correct", "entry": {"kind": "medication", "key": "metformin"}, "withdraw": true, "said": "2026-11-27"}
```

- **choices:** `settle` is used only on a `disagrees` proposal.
- **close:** `how` is `unknown` or `skip`.
- **fill:** `value` is in the record's form (a medication date is a full day; Decision 6), and `approx` marks a date said approximately.

**The state** is what `tell.py --state --json` prints:

```json
{"sections": [{"id": "medicines", "title": "Medicines, now and before", "state": "partly", "opening": "What medicines …", "answered": true,
   "entries": [{"kind": "medication", "key": "metformin", "fields": {"name": "Metformin", "dose": "850", …}, "approx": ["start"], "unknown": ["by"], "said": "2026-11-26", "says": "Metformin 850, dos veces al día, since about 2022"}],
   "next": {"entry": {"kind": "medication", "key": "metformin", "name": "Metformin"}, "field": "still", "type": "choice",
            "question": "Do you still take Metformin?", "choices": ["yes", "no"]},
   "note": null}],
 "device": [{"key": "birth_date", "label": "Date of birth", "value": "1988-03-14", "source": "Apple Health"}],
 "seq": 9, "built_seq": 7}
```

- `state` is `done`, `partly` or `not started`.
- `next.type` is one of:
  - `text`;
  - `number` (a height);
  - `date`;
  - `choice` (with `choices`);
  - `grid` (with `rows`, the areas, and `choices`);
  - `read` (sent to the model with the section and the question).
- `note` explains a section with nothing to ask, such as effects before any medicine or symptom.

---

### Task 1: Dates said in words

**Files:**
- Create: `pipeline/read/said.py`
- Test: `testvault/test_build.py` (new class `Said`)

**Interfaces:**
- Produces:
  - `said.date(text: str, today: str) -> tuple[str, bool] | None` gives the value (`YYYY`, `YYYY-MM` or `YYYY-MM-DD`) and whether it was said approximately.
  - `said.dont_know(text: str) -> bool`
  - `said.first_day(value: str) -> str`
  - `said.last_day(value: str) -> str`

- [ ] **Step 1: Write the failing tests**

```python
class Said(unittest.TestCase):
    S = load('pipeline/read/said.py')
    def test_dates_in_spanish_and_english(self):
        d = lambda s: self.S.date(s, '2026-11-26')
        self.assertEqual(d('desde 2022'), ('2022', False))
        self.assertEqual(d('en marzo de 2025'), ('2025-03', False))
        self.assertEqual(d('March 2025'), ('2025-03', False))
        self.assertEqual(d('el 12 de marzo de 2009'), ('2009-03-12', False))
        self.assertEqual(d('12/03/2009'), ('2009-03-12', False))
        self.assertEqual(d('2023-07'), ('2023-07', False))
        self.assertEqual(d('como en 2019'), ('2019', True))
        self.assertEqual(d('about 2019'), ('2019', True))
        self.assertEqual(d('mediados de 2023'), ('2023', True))
        self.assertEqual(d('mid-2023'), ('2023', True))
        self.assertEqual(d('hace dos años'), ('2024', True))
        self.assertEqual(d('3 years ago'), ('2023', True))
        self.assertEqual(d('el año pasado'), ('2025', True))
    def test_what_is_not_a_date(self):
        for s in ('en febrero', 'cuando me casé', '', 'dos veces al día', '1000 mg'):
            self.assertIsNone(self.S.date(s, '2026-11-26'), s)
    def test_dont_know(self):
        for s in ('no sé', 'No se', 'no me acuerdo', 'no recuerdo', 'ni idea', "I don't know", 'not sure', "don't remember"):
            self.assertTrue(self.S.dont_know(s), s)
        for s in ('no', 'ninguna', 'None known', 'sé que fue en 2020'):
            self.assertFalse(self.S.dont_know(s), s)
    def test_first_and_last_day(self):
        self.assertEqual((self.S.first_day('2022'), self.S.last_day('2022')), ('2022-01-01', '2022-12-31'))
        self.assertEqual((self.S.first_day('2024-02'), self.S.last_day('2024-02')), ('2024-02-01', '2024-02-29'))
        self.assertEqual(self.S.last_day('2025-03-14'), '2025-03-14')
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Said`
Expected: an error, because `pipeline/read/said.py` doesn't exist yet.

- [ ] **Step 3: Implement `said.py`**

Use regular expressions over the text after `quotes.unaccented`. These rules settle the choices the tests leave open:
- Months come in Spanish and English, full or as three letters.
- The words that mark a date as approximate: `about`, `around`, `circa`, `roughly`, `como`, `mas o menos`, `alrededor de`, `aprox`, `aproximadamente`, `~`, `mid`, `mediados`.
- Counted years can be written in digits or in words, one to ten (`uno`…`diez`, `one`…`ten`): `hace N anos` and `N years ago`.
- Only the first date in the text is taken.
- `dont_know` matches the whole answer, trimmed, accents and case ignored, against a fixed list. Never a substring, so "sé que fue en 2020" is not a match.

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Said`
Expected: 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/said.py testvault/test_build.py
git commit -m "Read dates said in words, and 'I don't know' (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: The reader reads answers

**Files:**
- Modify: `pipeline/read/reader.swift`
- Modify: `pipeline/read/readers.py`
- Test: `testvault/test_build.py` (class `Reader`)

**Interfaces:**
- Produces: `readers.read(parts: list[str], answer: dict | None = None) -> dict`.
  - With `answer` (`{"section": <title>, "question": <str>, "kinds": [<kind>, …]}`), the Swift reader gets `{"chunks": [...], "answer": {...}}` on stdin.
  - It answers an answer reading (shape above): each part is `{"ok": true, "proposals": [...]}` or `{"ok": false, "error": ...}`.
  - Without `answer`, the reader is unchanged.

- [ ] **Step 1: Write the failing test**

```python
    def test_fixed_reader_answers_an_answer_too(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, 'r.json'); json.dump(dict(available=True, reason=None, chunks=[dict(ok=True, proposals=[])]), open(p, 'w'))
            os.environ['VAULT_READER'] = f'fixed:{p}'
            try: self.assertEqual(load('pipeline/read/readers.py').read(['a'], answer=dict(section='Conditions', question='q', kinds=['condition']))['chunks'][0]['proposals'], [])
            finally: del os.environ['VAULT_READER']
    def test_the_swift_reader_still_builds(self):
        r = load('pipeline/read/readers.py')
        if shutil.which('swiftc') is None: self.skipTest('no swiftc')
        self.assertTrue(os.path.exists(r._binary()))   # compiles reader.swift, answer mode included
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Reader`
Expected: `read()` fails because it takes no `answer` argument.

- [ ] **Step 3: Implement the answer mode**

- **In `reader.swift`:**
  - Add `@Generable struct Said`.
    - `kind` takes one of the 15 kinds through `.anyOf`, using the reader's camelCase names: `fact`, `condition`, `medication`, `procedure`, `symptom`, `effect`, `careTeam`, `goal`, `question`, `testWanted`, `idea`, `unknown` and `event`.
    - Every other field is an optional `String`: `key`, `value`, `name`, `status`, `since`, `basis`, `treatedWith`, `dose`, `howOften`, `start`, `stop`, `still`, `whyStopped`, `by`, `changed`, `date`, `place`, `why`, `area`, `item`, `howLong`, `betterWorse`, `treatment`, `effect`, `note`, `role`, `text`, `title` and `category`.
    - `quote` has the same guide as in 6.2.
  - Add `@Generable struct Answer { var proposals: [Said] }`.
  - Add `answerInstructions`, with these rules:
    - It reads what a person wrote about their own health in answer to a question, in Spanish or English.
    - It takes only what the text states.
    - It gives dates only as the person gave them: `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, and never invents a day or a month.
    - It makes one proposal per thing said: a medicine, a condition, a symptom (its area and one item), a person who treats them, and so on.
    - A fact's key comes from the list of `FACT_KEYS`.
    - `changed` is the date of a change the person says happened ("lo subieron a 20 en marzo de 2025").
    - Each proposal has a quote, copied exactly as written.
    - Names and words are kept in the person's language.
  - The prompt for each part is `"Section: <section>\nQuestion: <question>\nExpect mostly: <kinds>\nAnswer:\n<part>"`. Retries and deadlines are as in 6.2.
- **In `readers.py`:** `read()` passes `answer` through, and the fixed reader ignores it.

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Reader`
Expected: every Reader test passes, the new two included.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/reader.swift pipeline/read/readers.py testvault/test_build.py
git commit -m "The reader reads a person's answers (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Answers: kinds, checked lines, the fold and the comparison

**Files:**
- Create: `pipeline/read/answers.py`
- Test: `testvault/test_build.py` (new class `Answers`)

**Interfaces:**
- Consumes:
  - `said.date` and `said.first_day` / `said.last_day` (Task 1);
  - `quotes.found`, `quotes.date_in`, `quotes.numbers` and `quotes.number_in`;
  - `names.*`.
- Produces:
  - `SECTIONS: list[dict]` (keys `id`, `title`, `kinds`, `opening`);
  - `KINDS: dict[str, tuple[str, ...]]`;
  - `FACT_KEYS: tuple[str, ...]`;
  - `section_of(kind: str, said_in: str) -> str`;
  - `key(kind: str, fields: dict) -> str | None`;
  - `line(raw: dict, text: str, today: str) -> dict | None`: a reader proposal as `{kind, fields, approx, quote}`, or `None` when its quote is not in `text`, its kind is unknown, its identity is empty, or it is a fact with a key outside `FACT_KEYS`;
  - `fold(data: dict) -> Flow`;
  - `class Layer(vault_path: str, data: dict)` with:
    - `.flow: Flow`;
    - `.on_file(kind, key) -> dict | None`: the merged fields, plus `from` for each field;
    - `.device: dict[str, str]`: `birth_date`, `sex`, `blood_type` and `height_cm`, whichever the exports hold;
  - `compare(p: dict, layer: Layer) -> dict`: `p` with `compare`, `on_file` and `says` added.
- `Flow` is a small class with:
  - `entries: dict[tuple[str, str], dict]`, where each entry has `kind`, `key`, `section`, `fields`, `approx: set`, `said` and `changes: list`;
  - `closed: set[tuple[str, str, str]]`;
  - `unknown: set[tuple[str, str, str]]`;
  - `done: set[str]`;
  - `answered: set[str]`, the sections whose opening question has an added answer.

- [ ] **Step 1: Write the failing tests**

```python
class Answers(unittest.TestCase):
    A = load('pipeline/read/answers.py')
    T = 'metformina 850 dos veces al día desde 2022. Tomé escitalopram 10 casi todo 2025 y lo dejé en febrero.'
    def line(self, **raw): return self.A.line(raw, self.T, '2026-11-26')
    def test_a_line_keeps_only_what_its_quote_says(self):
        x = self.line(kind='medication', name='metformina', dose='850', howOften='dos veces al día', start='2022', quote='metformina 850 dos veces al día desde 2022')
        self.assertEqual((x['fields']['name'], x['fields']['start'], x['approx']), ('Metformin', '2022-01-01', ['start']))
        y = self.line(kind='medication', name='escitalopram', dose='10', start='2025', stop='2026-02', quote='escitalopram 10 casi todo 2025 y lo dejé en febrero')
        self.assertEqual((y['fields']['start'], y['fields']['stop']), ('2025-01-01', None))   # "febrero" gives no year
        self.assertIsNone(self.line(kind='medication', name='losartán', quote='losartán 50 mg'))   # not in the text
        self.assertIsNone(self.line(kind='fact', key='shoe_size', value='42', quote='metformina 850'))
    def test_same_medicine_in_other_words_is_one_entry(self):
        k = self.A.key
        self.assertEqual(k('medication', {'name': 'Glucophage'}), k('medication', {'name': 'metformina 850'}))
    def fold(self, *answers): return self.A.fold(dict(schema=1, documents=[], answers=list(answers), cleared_orders=[]))
    def answer(self, seq, section, *props, settle=None):
        return dict(seq=seq, kind='answer', section=section, said='2026-11-26', proposals=[dict(n=i, **p) for i, p in enumerate(props)],
                    choices=[dict(n=i, take=True, **({'settle': settle} if settle else {})) for i in range(len(props))])
    def test_fold_fills_closes_corrects_and_withdraws(self):
        med = dict(kind='medication', fields=dict(name='Metformin', dose='850'), approx=[], quote='q', compare='new')
        f = self.fold(self.answer(1, 'medicines', med),
                      dict(seq=2, kind='fill', section='medicines', entry=dict(kind='medication', key='metformin'), field='start', value='2022-01-01', approx=True, said='2026-11-26'),
                      dict(seq=3, kind='close', section='medicines', entry=dict(kind='medication', key='metformin'), field='by', how='unknown', said='2026-11-26'),
                      dict(seq=4, kind='correct', entry=dict(kind='medication', key='metformin'), fields=dict(dose='1000 mg'), said='2026-11-27'),
                      dict(seq=5, kind='done', section='medicines', said='2026-11-27'))
        e = f.entries[('medication', 'metformin')]
        self.assertEqual((e['fields']['dose'], e['fields']['start'], e['approx']), ('1000 mg', '2022-01-01', {'start'}))
        self.assertIn(('medication', 'metformin', 'by'), f.unknown); self.assertIn('medicines', f.done); self.assertIn('medicines', f.answered)
        g = self.fold(self.answer(1, 'medicines', med), dict(seq=2, kind='correct', entry=dict(kind='medication', key='metformin'), withdraw=True, said='2026-11-27'))
        self.assertNotIn(('medication', 'metformin'), g.entries)
```

Then a test on Elena, the made-up person with a record (`make.make(t)`). Her reported rows (profile.json's blood type) are not on file for the comparison (Decision 7), and her Apple Health profile's blood type is:

```python
    def test_compare_with_the_flow_and_the_vault(self):
        with tempfile.TemporaryDirectory() as t:
            os.environ['QUIET'] = '1'; vault = make.make(os.path.join(t, 'p'))
            data = dict(schema=1, documents=[], cleared_orders=[], answers=[self.answer(1, 'medicines',
                        dict(kind='medication', fields=dict(name='Metformin', dose='850'), approx=[], quote='q', compare='new'))])
            L = self.A.Layer(vault, data)
            c = lambda kind, **f: self.A.compare(dict(kind=kind, fields=f, approx=[], quote='q'), L)['compare']
            self.assertEqual(c('medication', name='Metformina', how_often='cada 12 h'), 'upgrades')   # fills an empty field
            self.assertEqual(c('medication', name='Glucophage', dose='850'), 'matches')
            self.assertEqual(c('medication', name='Metformin', dose='1000'), 'disagrees')
            self.assertEqual(c('medication', name='Metformin', dose='1000', changed='2025-03'), 'changes')
            self.assertEqual(c('medication', name='Levotiroxina', dose='25 µg'), 'upgrades')  # her hand-made course has its dose only in its name
            self.assertEqual(c('condition', name='Asma'), 'new')
            self.assertEqual(c('fact', key='blood_type', value='A+'), 'matches')   # her Apple Health profile says A+
            self.assertEqual(c('fact', key='blood_type', value='O+'), 'upgrades')  # yours wins over the device's
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Answers`
Expected: an error, because `pipeline/read/answers.py` doesn't exist yet.

- [ ] **Step 3: Implement `answers.py`**

- **`line`:**
  - Map the reader's keys to the fields.
  - Keep a date field when `quotes.date_in(v, quote)` is true. Otherwise use `said.date(quote)` when that finds one, else clear it.
  - Turn a medication's start into its first day and its stop into its last (Decision 6), recording `approx`.
  - Keep a dose only when the quote writes its numbers, as `read_document.in_quote` does.
- **`fold`** replays `data['answers']` in seq order:
  - **answer:** for each taken proposal, with its edited fields:
    - `new` creates the entry, or merges into it when the key exists;
    - `upgrades` fills the empty fields;
    - `disagrees` with settle `said` overwrites the differing fields;
    - `changes` sets the dose and appends `{date: changed, dose}` to `changes`;
    - `matches` and settle `on_file` change nothing.
  - **fill:** sets the field, and creates a stub entry when the key is not in the flow.
  - **close:** adds to `closed`, and to `unknown` when `how` is `unknown`.
  - **correct:** sets fields (`None` clears one), or with `withdraw` removes the entry.
  - **done:** adds to `done`.
  - The section of an answer entry is added to `answered`.
- **`Layer`:**
  - Opens the vault read-only, as `compare.OnFile` does.
  - Reads only rows whose `basis` is not `reported`, plus `profile_facts` keys `apple_health.%` for `.device`. Map `DateOfBirth`, `BiologicalSex` and `BloodType` (`APositive` → `A+`, `ABNegative` → `AB-`, `NotSet` left out). Height is the latest `HeightCm` or `Height` record, in cm.
  - `on_file` merges the flow entry's fields over the vault row's.
- **`compare`:**
  - No entry → `new`.
  - Every field the proposal gives, other than identity fields, is compared with `on_file`, after normalising: case, spaces, `names.norm`, and `compare._dose` for doses.
  - Any field that differs → `disagrees`. The exceptions are `changes` (a medication whose `changed` date is set and whose dose differs) and a fact whose value on file came from the device, which is an `upgrades`.
  - Otherwise, any field that fills an empty one → `upgrades`; otherwise `matches`.
  - `says` is one plain line naming the entry and what it adds, for example "Metformin: adds how often (cada 12 h)".

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Answers`
Expected: 4 tests pass.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/answers.py testvault/test_build.py
git commit -m "Answers: kinds, checked lines, the fold and the comparison (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: The build writes what the person said

**Files:**
- Create: `pipeline/read/reported.py`
- Modify: `pipeline/read/confirmed.py` (`_empty`, `next_seq`, `entries`, `apply_record`)
- Modify: `loaders/read_document.py:add` (a `seq` on the new entry)
- Modify: `loaders/build_db.py` (`meta('confirmed_seq', …)` after `confirmed.apply_record`)
- Test: `testvault/test_build.py` (new class `Reported`)

**Interfaces:**
- Consumes: `answers.key`, `answers.KINDS`, `answers.fold`, and `said.first_day` / `said.last_day`.
- Produces:
  - `confirmed.next_seq(data) -> int`;
  - `confirmed.last_seq(data) -> int` (0 when the file has none);
  - `confirmed.entries(data) -> list[tuple[str, dict]]` gives `('document' | 'answer', entry)` in seq order. An entry without `seq` comes before every entry with one, in file order;
  - `reported.apply(con, entry: dict) -> None` writes one `answers` entry into the open build;
  - `reported.derive_events(con, flow) -> None`.

- [ ] **Step 1: Write the failing tests**

Use `ReadDocument.person`, and `ReadDocument.rebuild(self, person, code)`. Add a static `Reported.confirm(person, documents=(), answers=())` that writes `record/confirmed.json` with both lists. Each test builds, then reads the vault:

```python
class Reported(unittest.TestCase):
    def test_answers_become_reported_rows(self):
        # one answer per kind; then: a treatments row 'Metformin 850' basis reported, dose '850', start '2022-01-01', start_approx 1;
        # a conditions row 'Asthma' basis 'reported', reported 1, state 'active'; a surgeries row with source 'You said, 2026-11-26';
        # symptoms rows for area 'Sleep' with context = how_long; a treatment_effects row (Metformin, Sleep, 'better');
        # care_team row basis reported; reported_lists rows of kinds goal and question; profile_facts 'location' basis reported, as_of the date said
    def test_a_fill_and_an_unknown_reach_the_row(self):
        # a medication answer without a start, then close start how=unknown: kind 'undated', start_unknown 1; a fill of dose
        # into a row with none sets it; a fill into a row that has a different value is listed in confirmed_conflicts
    def test_a_correction_amends_and_a_withdraw_removes_across_a_rebuild(self):
        # correct dose → the row's dose and name change; withdraw → the row is gone; rebuild twice: same rows (fingerprint)
    def test_a_dated_change_ends_one_course_and_starts_another(self):
        # metformin 850 from 2022-01-01, then an answer 'changes' with dose 1000, changed '2025-03-01':
        # two rows, the first ending 2025-02-28, the second from 2025-03-01 with dose 1000, both basis reported
    def test_a_document_after_an_answer_documents_it(self):
        # an answer adds condition 'Hipotiroidismo' (reported, seq 1); a document entry (seq 2) whose proposal upgrades it:
        # the row is basis 'documented'. The same with the document first (seq 1) and the answer second: still documented, no second row
    def test_entries_replay_in_seq_order_and_old_files_still_build(self):
        # documents without seq (a 6.2 file) build as before; confirmed_seq in _about is the highest seq
```

Write each comment as real assertions, with these exact values: `start_approx` = 1, `source` = `'You said, 2026-11-26'`, `end` = `'2025-02-28'`.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Reported`
Expected: the tests fail, because no answers are applied.

- [ ] **Step 3: Implement it**

- **`confirmed.py`:**
  - `_empty()` gains `'answers': []`.
  - `apply_record` loops over `entries(data)`. A document goes through the existing body, moved into `_document(con, e)`. An answer goes through `reported.apply(con, e)`.
  - After the loop, it calls `reported.derive_events(con, answers.fold(data))`, then `_register_orders` and the cleared orders.
  - In `_condition`'s `new` branch, a row of the same key whose basis is `reported` becomes `documented`, with `reported` set to 0 and `source_file` set, instead of being left as it is. That is how a document upgrades what the person said.
- **`read_document.add`:** in `work()`, `entry['seq'] = C.next_seq(data)` before appending.
- **`reported.apply`:** one function per kind, all writing `basis = 'reported'`.
  - **treatments:**
    - The name is `display` plus the dose, as in `confirmed._medication`, and `grp` is `names.grp`.
    - The kind is `span` when there is a start and `undated` when there is none.
    - `note` is "Prescribed by X. Stopped: why." from `by` and `why_stopped`.
    - `start_unknown` is set when a close of `start` has `how = unknown`.
    - A `dose` close with `how = unknown` adds "Dose unknown" to `note`.
  - **conditions:**
    - `state` comes from `STATE` (in `confirmed.py`). A `suspected` basis with no status is `watch`.
    - `status` is "Treated with X" from `treated_with`; a suspected one adds "Your own suspicion, not diagnosed by a doctor".
    - `match` is `[name]`.
  - **surgeries:** `detail` is `why`, `source` is "You said, <said>", and `date_note` is "About" when the date was approximate.
  - **symptoms:**
    - `area_order` is the order in which an area first appears, `item_order` within it.
    - `context` is `how_long` and `note` is `better_worse`, set on every row of the area.
  - **treatment_effects:** `treatment` is the treatments row's name for the key, and `area_order` is the symptoms area order (a new area is added last).
  - **care_team:** `note` is `where`, `match` is the last word of the name, and `source` is "You said".
  - **reported_lists:** `position` is the next one for its kind.
  - **events:** `reported` is 1, `source_file` is NULL, and `text` is the quote.
  - **profile_facts:** `INSERT OR REPLACE`, with `source` "You said", `as_of` the date said, and label and section NULL (profile.ts names them).
  - **Fills, corrections, withdraws and changes** find the row by its key among the rows of its table:
    - a fill sets an empty field; a different value is listed in `confirmed_conflicts`;
    - a correction sets the fields on a `reported` row, and lists a non-reported one in `confirmed_conflicts`;
    - a withdraw deletes only `reported` rows;
    - a `changes` proposal ends the running course on the day before the change date, then inserts the new course.
- **`reported.derive_events`:** for each flow condition with a `since`, add "Diagnosed: <name>" under category `diagnosis` on that date. For each flow procedure with a `date`, add its name under category `procedure`. Skip a date that already has an event whose title names it.
- **`build_db.py`:** `meta('confirmed_seq', confirmed.last_seq(confirmed.load(REC)))` right after `apply_record`.

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Reported ReadDocument`
Expected: every Reported and ReadDocument test passes.

- [ ] **Step 5: Run the whole pipeline suite**

Run: `python3 -I testvault/test_build.py`
Expected: every test passes, the 72 existing ones included.

- [ ] **Step 6: Commit**

```bash
git add pipeline/read/reported.py pipeline/read/confirmed.py loaders/read_document.py loaders/build_db.py testvault/test_build.py
git commit -m "The build writes what the person said, in the order it was added (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: A new person, and Apple Health's facts in Profile

**Files:**
- Modify: `testvault/make.py` (`make(folder, empty=False, new=False)`, and `--new` on the command line)
- Modify: `pipeline/read/reported.py` (`device_facts(con)`)
- Modify: `loaders/build_db.py` (the record stage calls `reported.device_facts(con)` last)
- Test: `testvault/test_build.py` (class `Reported`)

**Interfaces:**
- Produces:
  - `make.make(folder, new=True) -> str` gives the vault path for a person with Elena's Apple export only: no record files, no documents, no lab reports. It is the same as a vault built in Vaults.
  - `reported.device_facts(con) -> None` copies the Apple facts into `birth_date`, `sex` and `blood_type` with `basis = 'device'` and `source = 'Apple Health'`, for each key that has no row yet.

- [ ] **Step 1: Write the failing test**

```python
    def test_apple_health_facts_reach_profile_unless_said(self):
        with tempfile.TemporaryDirectory() as t:
            os.environ['QUIET'] = '1'; vault = make.make(os.path.join(t, 'new'), new=True)
            db = sqlite3.connect(vault)
            facts = dict((k, (v, b)) for k, v, b in db.execute("SELECT key, value, basis FROM profile_facts WHERE key NOT LIKE 'apple_health.%'"))
            self.assertEqual(facts, {'birth_date': ('1988-03-14', 'device'), 'sex': ('Female', 'device'), 'blood_type': ('A+', 'device')})
            self.assertEqual(db.execute('SELECT count(*) FROM conditions').fetchone()[0], 0)
            db.close()
            person = os.path.dirname(vault)
            # she says her blood type is O+: hers wins after a rebuild
            Reported.confirm(person, answers=[dict(seq=1, kind='answer', section='about', said='2026-11-26', proposals=[dict(n=0, kind='fact',
                fields=dict(key='blood_type', value='O+'), approx=[], quote='O+', compare='upgrades', on_file=None, says='')], choices=[dict(n=0, take=True)])])
            ReadDocument.rebuild(self, person, os.path.join(t, 'new', 'code'))
            db = sqlite3.connect(vault)
            self.assertEqual(db.execute("SELECT value, basis FROM profile_facts WHERE key='blood_type'").fetchone(), ('O+', 'reported'))
```

- [ ] **Step 2: Run it and see it fail**

Run: `python3 -I testvault/test_build.py Reported.test_apple_health_facts_reach_profile_unless_said`
Expected: it fails, because `make()` takes no `new` argument.

- [ ] **Step 3: Implement it**

- **`make.py`:** with `new`, the Apple export is still made, but `lab_reports`, `OTHER_DOCS` and `record()` are skipped.
- **`device_facts`:** use the same mapping as `answers.Layer.device`, and share it as `answers.DEVICE`. Height stays where profile.ts already gets it, from device data.
- **`build_db`:** call `device_facts` after `confirmed.apply_record`, so that a fact the person stated, in profile.json or in an answer, wins.

- [ ] **Step 4: Run it and see it pass**

Run: `python3 -I testvault/test_build.py Reported`
Expected: every Reported test passes.

- [ ] **Step 5: Commit**

```bash
git add testvault/make.py pipeline/read/reported.py pipeline/read/answers.py loaders/build_db.py testvault/test_build.py
git commit -m "A new person's Apple Health facts reach Profile (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: The follow-up rules

**Files:**
- Create: `pipeline/read/followups.py`
- Test: `testvault/test_build.py` (new class `Followups`)

**Interfaces:**
- Consumes: `answers.SECTIONS`, `answers.Layer`, `answers.FACT_KEYS`.
- Produces:
  - `followups.CHECKLIST: dict[str, list[dict]]`;
  - `followups.next_question(section_id: str, layer) -> dict | None`, a `next` as in the state shape;
  - `followups.state(layer, seq: int, built_seq: int) -> dict`, the state shape.

The checklist, in order. Each item is a field with its type, the condition for asking it, and its question. `{name}` is the entry's display name, and the other braces are filled the same way.

| Kind | Field: type | Asked when | Question |
|---|---|---|---|
| fact | `name`: text | always | What is your full name? |
| fact | `birth_date`: date | not from the device | When were you born? |
| fact | `sex`: choice (Female, Male, Other) | not from the device | What is your sex? |
| fact | `height_cm`: number | not from the device | How tall are you, in centimetres? |
| fact | `blood_type`: choice (A+, A-, B+, B-, AB+, AB-, O+, O-) | not from the device | What is your blood type? |
| fact | `drug_allergies`: text | always | Are you allergic to any medicine? |
| fact | `tobacco`: text | always | Do you smoke, or did you? |
| fact | `location`: text | always | Where do you live? |
| condition | `since`: date | always | Since when have you had {name}? |
| condition | `status`: choice (active, being looked into, past) | always | Is {name} still active, being looked into, or in the past? |
| condition | `basis`: choice (diagnosed, suspected) | always | Was {name} diagnosed by a doctor, or is it your own suspicion? |
| condition | `treated_with`: text | always | How is {name} treated? |
| medication | `dose`: text | always | What dose of {name} do (or did) you take? |
| medication | `how_often`: text | always | How often do you take {name}? |
| medication | `start`: date | always | Since when have you taken {name}? |
| medication | `still`: choice (yes, no) | no stop yet | Do you still take {name}? |
| medication | `stop`: date | `still` is no | When did you stop {name}? |
| medication | `why_stopped`: text | `still` is no | Why did you stop {name}? |
| medication | `by`: text | always | Who prescribed {name}? |
| procedure | `date`: date | always | When did you have {name}? |
| procedure | `where`: text | always | Where was {name} done? |
| procedure | `by`: text | always | Who did {name}? |
| procedure | `why`: text | always | Why did you have {name}? |
| symptom area | `item`: read | an area with no item | What do you notice about {area}? |
| symptom area | `how_long`: text | always | How long has {area} been like this? |
| symptom area | `better_worse`: text | always | What makes {area} better or worse? |
| effect | grid (rows: the symptom areas with no effect for that medicine yet; choices: better, worse, mixed, none, unclear) | for each flow medicine | What did {treatment} do for each of these? |
| care_team | `role`: text | always | What does {name} do for you? |
| care_team | `where`: text | always | Where does {name} work? |
| event | `date`: date | always | When was {title}? |

Further rules:
- A field is not asked when it is filled in `layer.on_file`, or is in `flow.closed`.
- Entries are asked in the order they were added, and each entry's fields in checklist order. The first missing field is the next question.
- The About you section asks its facts in the order of the table, whether or not the opening was answered.
- A section with no opening answer and no entries returns its opening as a `read` question, with no entry.
- Effects:
  - `note` is "This section uses your medicines and your symptoms: add those first." until there is at least one medicine and one symptom area. The section then counts as done.
  - A grid answer adds one `effect` per row. A row left empty is closed with `skip`.
- State:
  - `done` when `id` is in `flow.done`, or the section was answered and `next_question` is `None`;
  - `not started` when it has no answer and no entries;
  - otherwise `partly`.

- [ ] **Step 1: Write the failing tests**

```python
class Followups(unittest.TestCase):
    F, A = load('pipeline/read/followups.py'), load('pipeline/read/answers.py')
    # a Layer over a new person's vault (make.make(t, new=True)) with the answers given
    def test_each_missing_field_is_asked_once_in_order(self):
        # metformin with dose only: next is how_often, then (after a fill) start, then still; still=no → stop, then why_stopped, then by
    def test_dont_know_and_skip_close_a_question(self):
        # close how_often unknown → next is start; close start skip → next is still; a closed field is never asked again
    def test_what_the_exports_hold_is_not_asked(self):
        # About you on the new person: the fact questions skip birth_date, sex, blood_type and height (her export has Height records);
        # state['device'] lists birth_date, sex and blood_type 'from Apple Health'
    def test_effects_ask_one_grid_per_medicine(self):
        # two medicines and areas Sleep and Energy: next is a grid for the first medicine with rows ['Sleep', 'Energy']; after its
        # effects are added, a grid for the second; with no symptom area, note says to add those first and the section is done
    def test_section_states(self):
        # nothing → every section 'not started'; an answer in medicines with a missing field → 'partly'; done entry → 'done'
```

Write each comment as real assertions, using the exact questions from the table, for example `'How often do you take Metformin?'`.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Followups`
Expected: an error, because `pipeline/read/followups.py` doesn't exist yet.

- [ ] **Step 3: Implement `followups.py`** from the checklist above.

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Followups`
Expected: 5 tests pass.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/followups.py testvault/test_build.py
git commit -m "Follow-up rules: ask what is missing, once (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: The command, `loaders/tell.py`

**Files:**
- Create: `loaders/tell.py`
- Test: `testvault/test_build.py` (new class `Tell`)

**Interfaces:**
- Consumes: everything above, plus `loaders/adding.py` (`write`, `run`, `Undo`) and `readers.read` / `readers.chunks`.
- Produces this command line, each form with `--json`. On a failure the answer is `{"error": …}` with exit code 1, as in `read_document.py`.

```
tell.py --state                                                       the state
tell.py --read --section ID --text FILE [--question Q] [--entry JSON] [--reading R]  an answer review; nothing changes
tell.py --add --review R --choices C                                  {"added": n, "seq": s}
tell.py --fill --entry JSON --field F --value TEXT                    {"filled": F, "seq": s}, or {"error", "needs": "date"}
tell.py --close --entry JSON --field F --how unknown|skip             {"closed": F, "seq": s}
tell.py --done --section ID                                           {"done": ID, "seq": s}
tell.py --correct --entry JSON (--fields JSON | --withdraw)           {"corrected": key, "seq": s}
tell.py --rebuild                                                     {"rebuilt": built_seq}
```

How each form works:
- **`--read`:**
  - `--section` is a section id or `paste`.
  - The text is read with `readers.read(readers.chunks(text), answer={section title, question, kinds})`, and the reading is saved to `--reading` when that is given, as in 6.2.
  - The kinds are those of the section, or all kinds for `paste`.
  - A `read` follow-up passes its `--entry`. A proposal of that kind with an empty identity field takes the entry's, so a symptom item read without its area gets the area that was asked about.
  - Each proposal goes through `answers.line` (against the whole text) and is then deduplicated. Two lines with the same kind and key are merged, the later one filling the earlier's empty fields. Then `answers.compare` runs against a `Layer`.
  - Proposals are sorted with `disagrees` last, then by `SECTIONS` order, then by `n`.
  - A text over 60,000 characters is refused: "That is too long to read at once: paste it in parts of up to 60,000 characters."
- **`--add`:**
  - The checks are those of `read_document.chosen`: a choice for every proposal, at most once each; `settle` is `said` or `on_file`; the fields are the kind's own; a date can be read; a medication stop is not before its start.
  - A proposal whose fields were edited is compared again.
  - A `disagrees` proposal that is taken and not settled is refused with `settle`, as in 6.2.
  - The answer entry is appended with `seq = next_seq`, with the review's `not_found` lines, and `confirmed.save` writes the file. No rebuild runs.
- **`--fill`:**
  - A value for which `said.dont_know` is true is a `--close … --how unknown`.
  - A date is read with `said.date`. One it can't read answers `{"error": "That isn't a date we can read. Give a year, or a month and a year.", "needs": "date"}`.
  - A medication date becomes a full day (Decision 6).
  - A number must be a positive number, in cm; `1.75` is taken as 175.
  - A choice must be one of its choices.
  - A grid's value is a JSON object mapping each area to its effect, plus an optional `note`. It becomes one `answer` entry whose proposals are the rows' effects. Each proposal has the area and the medicine as its identity, the choice as its quote, and is compared and taken. A row left empty becomes a `close` with `how = skip` for that effect's `effect` field.
  - Every `fill`, `close` and grid answer is checked first against the state's `next`: the entry and the field must be the ones asked, or one asked earlier and still open. Anything else is refused with "That question isn't open any more."
- **`--rebuild`:** runs `('loaders/build_db.py', 'record', 'sources', 'fts')` with `adding.run`, then answers the vault's `confirmed_seq`. It never undoes `confirmed.json`: an answer that was added stays.
- **`--state`:** answers `followups.state(Layer(vault, data), last_seq(data), <the vault's _about confirmed_seq, or 0>)`.

The tests run the command as `ReadDocument.read` runs `read_document.py`, on `make.make(t, new=True)`, with `VAULT_READER=fixed:<path>`. The answer text in the tests:

```python
MEDS = 'Tomo metformina 850 dos veces al día desde 2022. Tomé escitalopram 10 casi todo 2025 y lo dejé en febrero.'
```

- [ ] **Step 1: Write the failing tests**

```python
class Tell(unittest.TestCase):
    def test_read_add_and_follow_up(self):
        # --read medicines with MEDS and a reading of three proposals (metformina, escitalopram, and 'losartán 50 mg', not in the text):
        # 2 proposals, dropped 1; Metformin start '2022-01-01' approx ['start']; Escitalopram stop None
        # --add both → added 2; --state: medicines 'partly', next is Metformin's still question (dose, how_often and start were given)
        # --fill still yes → next is by; --fill by 'no sé' → closed as unknown; next is Escitalopram's how_often
        # --rebuild → rebuilt equals --state's seq; the vault has 'Metformin 850' and 'Escitalopram 10', basis reported
    def test_a_fill_that_is_not_a_date_asks_again(self):
        # --fill start 'cuando me casé' → exit 1, needs 'date'; confirmed.json unchanged
    def test_an_answer_that_contradicts_an_earlier_one_goes_to_settle(self):
        # after metformin 850 is added, a read saying 'metformina 1000' → compare 'disagrees'; --add without settle → refused with settle;
        # with settle 'said' → added; after --rebuild the dose is 1000
    def test_a_read_answer_not_added_changes_nothing(self):
        # --read, then --state: confirmed.json does not exist, every section 'not started'
    def test_a_long_paste_merges_parts(self):
        # a 7,000-character paste (filler lines) with 'metformina' in part 1 and 'metformina 850 mg' in part 2; the fixed reading
        # has a proposal in each chunk: one Metformin proposal, dose '850 mg', section 'medicines'
    def test_a_failed_rebuild_keeps_the_answers(self):
        # add an answer, make the vault unwritable (chmod 0o444 on health.sqlite), --rebuild → exit 1 with an error;
        # confirmed.json still holds the answer; restore the mode, --rebuild → ok
    def test_an_empty_person_skips_everything(self):
        # make.make(t, empty=True): for each section, --done; --rebuild; every section 'done'; the vault builds
```

Write each comment as real assertions, with exact values.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Tell`
Expected: every test fails, because `loaders/tell.py` doesn't exist yet.

- [ ] **Step 3: Implement `tell.py`**

Follow `read_document.py`'s layout: `_load`, the folders from `pipeline/originals.py`, `option()`, `main()`, the SIGTERM handler, and `--json` errors.

- [ ] **Step 4: Run them and see them pass**

Run: `python3 -I testvault/test_build.py Tell`
Expected: 7 tests pass.

- [ ] **Step 5: Run the whole pipeline suite and commit**

Run: `python3 -I testvault/test_build.py`
Expected: every test passes.

```bash
git add loaders/tell.py testvault/test_build.py
git commit -m "tell.py: the guided flow's command (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Apple's model on answers (a check by hand, before the app)

**Files:** none changed, unless the check shows the model can't fill `Said`.

- [ ] **Step 1: Read three answers with Apple's model**

Run:

```bash
cd ~/Claude/Projects/HealthDatabase/vault-pipeline && t=$(mktemp -d) && QUIET=1 python3 -I testvault/make.py $t/p --new
```

Then run `tell.py --read --json` for `medicines` with `MEDS`, for `conditions` with "Tengo hipotiroidismo desde 2021 y sospecho que tengo apnea del sueño", and for `paste` with about 3,000 characters of a made-up history. Use `VAULT_HOME=$t/p/person`, and leave `VAULT_READER` unset.

Expected:
- each answer gives at least one proposal of its kind, with quotes that pass the check;
- `medicines` is read in under 30 seconds;
- `paste` gives proposals in at least three sections.

- [ ] **Step 2: If the model fails on the flat `Said` struct**

That means empty proposals or a refusal on every part. Split `Said` into one struct per section, with only that section's fields plus `event`. Read a paste once per section struct, which is slower. Rerun Task 2's tests, and commit the change as "The reader reads each section with its own fields".

- [ ] **Step 3: Note the times in the PR description.**

---

### Task 9: Intake helper routes and the rebuild queue

**Files:**
- Modify: `server/src/intake.ts`
- Test: `test/about.test.mjs` (new), set up like `test/documents.test.mjs`. `make.py` is run with `--new`, and the server is started with `VAULT_READER: fixed:<path>`.

**Interfaces:**
- Consumes: `tell.py` (Task 7).
- Produces these routes. Each is a POST from the app's origin, and is refused for a vault not named `health.sqlite`, as the document routes are.

| Route | Body | Answer |
|---|---|---|
| `/intake/about/state` | none | the state, plus `rebuilding: boolean` and `rebuild_error: string \| null` |
| `/intake/about/read` | `{section, text, question?, entry?}` | `{id, ...review}`; the text is kept in `UPLOADS/<id>/answer.txt` beside `reading.json` and `review.json` |
| `/intake/about/cancel?id=` | none | stops a running read and drops its folder |
| `/intake/about/add` | `{id, choices}` | `{added, seq}`; the folder is dropped; a rebuild is queued |
| `/intake/about/fill` | `{entry, field, value}` | `{filled, seq}`, or 422 with `needs: "date"`; a rebuild is queued |
| `/intake/about/close` | `{entry, field, how}` | `{closed, seq}`; a rebuild is queued |
| `/intake/about/done` | `{section}` | `{done, seq}` |
| `/intake/about/correct` | `{entry, fields}` or `{entry, withdraw: true}` | `{corrected, seq}`; a rebuild is queued |

Rules:
- `entry`, `fields` and grid `value`s are passed to `tell.py` as JSON arguments, through `execFile`, never through a shell.
- **One write to `confirmed.json` at a time.**
  - A module-level `writing` promise chain runs the about-writes (add, fill, close, done, correct) one after another, so that two at once both land.
  - A document or lab add (`adding`) refuses an about-write with `BUSY`. While an about-write runs, a document add waits for it before starting.
- **The rebuild queue.**
  - `queueRebuild(t)` runs `tell.py --rebuild` when nothing is rebuilding and nothing is `adding`. Otherwise it sets `again`, and when a run ends with `again` set, it runs once more.
  - A failure is kept in `rebuildError` until the next run succeeds.
  - A document review or add is refused with `BUSY` while a rebuild runs, because the vault is half built.

- [ ] **Step 1: Write the failing tests**

```js
test('state, read, add and a follow-up on a new person', { skip }, async () => {
  // state: 8 sections, every one 'not started'; device lists birth_date '1988-03-14'
  // read medicines with MEDS (fixed reading as in Task 7) → 2 proposals; add both → added 2
  // fill Metformin 'still' 'yes'; close 'by' unknown; state: rebuilding true or built_seq catching up; wait until built_seq === seq
  // /api/medications has 'Metformin 850' with basis reported and dose '850'; /api/summary lists it under current
});
test('two adds at once keep both answers', { skip }, async () => {
  // two reads, then both adds sent together → both 200; confirmed.json answers has both, with distinct seq
});
test('a correction and a withdraw reach the screens after the rebuild', { skip }, async () => {
  // correct Metformin dose '1000 mg' → after the rebuild /api/medications shows the 1000 mg course; withdraw Escitalopram → gone
});
test('Profile, Visit prep and Timeline show what was said', { skip }, async () => {
  // add a condition with since 2021, a procedure with a date, a symptom area with items, a goal and a question; after the rebuild:
  // /api/profile facts include birth_date with basis device; /api/summary has the condition, basis reported;
  // /api/visit symptoms has the area, lists.goal and lists.question have the texts; /api/timeline events include 'Diagnosed: …';
  // after an effects grid for Metformin, /api/medications effects.areas includes the area and its row has 'better'
});
test('a failed rebuild is reported and the next add retries', { skip }, async () => {
  // chmod the vault read-only; add → 200; state rebuild_error is a string; restore; fill something → state rebuild_error null,
  // built_seq === seq
});
test('no about routes for a vault the pipeline does not rebuild', { skip }, async () => {
  // as in documents.test.mjs: a vault file under another name → 409 on /intake/about/state
});
```

Write each comment as real assertions. Wait for a rebuild by polling `/intake/about/state` every 250 ms, for up to 60 s.

- [ ] **Step 2: Run them and see them fail**

Run: `eval "$(fnm env)"; fnm use 26; node --env-file-if-exists=.env --test test/about.test.mjs`
Expected: the tests fail with 404 on `/intake/about/state`.

- [ ] **Step 3: Implement the routes in `intake.ts`**

Add the routes to the `writes` map. `run()` already takes a script name.

- [ ] **Step 4: Run them and see them pass, then run the whole suite**

Run: `node --env-file-if-exists=.env --test test/about.test.mjs && npm test && npm run typecheck`
Expected: every test passes (44 existing plus 6 new), and the typecheck is clean.

- [ ] **Step 5: Commit**

```bash
git add server/src/intake.ts test/about.test.mjs
git commit -m "Intake helper: the guided flow's routes and a rebuild queue (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: The review list as a component of its own

**Files:**
- Create: `web/src/components/Proposals.tsx`
- Modify: `web/src/components/AddDocument.tsx`

**Interfaces:**
- Produces:

```tsx
export interface ProposalRow { off?: boolean; open?: boolean; vals?: Record<string, string>; settle?: string }
export interface ProposalLike { n: number; kind: string; fields: Record<string, string | number | null>; quote: string; compare: string; says?: string }
export function Proposals<P extends ProposalLike>(props: {
  proposals: P[];
  groups: [string, (p: P) => boolean][];                 // the group titles in order, To settle last
  fields: Record<string, [string, string][]>;            // each kind's editable fields: [key, label]
  choices?: Record<string, string[]>;                    // fields edited with a select (status, still, basis, effect)
  rows: Record<number, ProposalRow>;
  put: (n: number, change: Partial<ProposalRow>) => void;
  sides: (p: P, row: ProposalRow) => [string, string];   // the two settle buttons: Use …, Keep …
  settleValues: [string, string];                        // ['document', 'on_file'] for documents, ['said', 'on_file'] for answers
  warn?: (p: P, row: ProposalRow) => string | null;      // e.g. "The stop date is before the start."
  disabled?: boolean;
  empty: string;                                         // shown when there are no proposals
}): JSX.Element
```

- Also exported: `changed(p, row)` and `value(p, row, k)`, moved out of AddDocument, so that About.tsx builds its choices the same way.

- [ ] **Step 1: Move the list rendering**

Move the `<fieldset className="adddoc-list">` body and the helpers it uses (`value`, `changed`, `day`, `DATES`, `NUMBERS`) into `Proposals.tsx`. AddDocument passes in its `GROUPS`, `FIELDS`, `sides`, `['document', 'on_file']` and a `warn` built from `backwards`. Its classes and copy are unchanged.

- [ ] **Step 2: Check nothing changed**

Run: `npm run typecheck && node --env-file-if-exists=.env --test test/documents.test.mjs test/vaults.test.mjs`
Expected: everything passes. The screen test still opens Documents.

- [ ] **Step 3: Commit**

```bash
git add web/src/components/Proposals.tsx web/src/components/AddDocument.tsx
git commit -m "The review list becomes a component of its own (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: The About you screen

**Files:**
- Create: `web/src/screens/About.tsx`
- Modify: `web/src/App.tsx` (the route `/about`; not in `NAV`)
- Modify: `web/src/lib/api.ts` (the types)
- Modify: `web/src/screens.css` (the styles for `.about-*`)

**Interfaces:**
- Consumes: the routes from Task 9, `Proposals` from Task 10, and `post` from `lib/intake`.
- Produces: the types, matching the shared shapes. `AboutState`, `AboutSection`, `AboutEntry` and `AboutQuestion` follow the state; `SaidReview`, `SaidProposal` and `SaidChoice` follow the review and the choices.

What the screen does, matching the spec's sketch:

- **Layout:**
  - `PageHead` is titled "About you", with the sub-line "What only you know, in your own words. Everything you add is marked You said."
  - The sections run down the side, each with its state: ✓ done, ● partly, ○ not started.
  - The section chosen shows in the middle. The first one not done opens first.
- **Device facts:** About you lists the device facts as "<label>: <value>, from Apple Health". Each has an Edit that fills the fact with the person's value.
- **The opening question or a `read` follow-up:**
  - It shows as a `textarea`, with "Read my answer".
  - While the answer is read, the screen says "Reading your answer… (about ten seconds)", with a Cancel that calls `/intake/about/cancel`.
  - The review shows through `Proposals`, grouped by section title with To settle last, and "Add these". A section's own kinds are ticked; a proposal of another section's kind is ticked too, and grouped under its section.
- **The follow-up** (`next`) shows below the section's entries.
  - **text and number:** an input with Add.
  - **date:** a text input; its placeholder reads "e.g. 2022, March 2025, about two years ago".
  - **choice:** one button per choice.
  - **grid:** one row per area, with the five choices, a note field and Add.
  - Every type has "I don't know" and "Skip".
  - A date refused with `needs: "date"` shows the helper's sentence and keeps the input.
- **Entries:** each section lists its entries with `says` and the date said, each with Edit and Remove.
  - Edit opens the entry's fields, and Save sends `/intake/about/correct` with only the fields changed.
  - Remove asks "Remove <says>?", then sends a withdraw.
- **"Nothing more here"** sends `/intake/about/done`.
- **"Paste a long text"** sits under the About you section's opening question. It opens a large `textarea` and is read with section `paste`. Confirming it marks the sections of what was added as partly done.
- **Rebuilds:** while `seq > built_seq`, a quiet line reads "Updating your screens…". With `rebuild_error`, the line is "Your answers are kept, but the screens could not be updated: <error>. They will be updated after your next answer."
- **Loading:** state is fetched on load and after every write. The heading shows before the state arrives, so the screen test sees an `<h1>`.
- **Words:** every string is in English and follows the spec.

- [ ] **Step 1: Build the screen**

- [ ] **Step 2: Check it**

Run: `npm run typecheck && node --env-file-if-exists=.env --test test/vaults.test.mjs`
Expected: everything passes. `/about` is in the screens list (it comes from `App.tsx`), and it opens with a heading for the made-up person and for the person with no data.

- [ ] **Step 3: Try it in the browser**

Start the app with `npm run dev`, against a vault built with `make.py --new` and the fixed reader in `.env` (`VAULT_READER`).

Go through Medicines:
1. Read and add the two medicines.
2. Answer the follow-ups, typing "no sé" to one.
3. Correct a dose, and remove an entry.
4. Check that Medications shows the result after "Updating your screens…" goes away.

- [ ] **Step 4: Commit**

```bash
git add web/src/screens/About.tsx web/src/App.tsx web/src/lib/api.ts web/src/screens.css
git commit -m "About you: the guided flow's screen (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: Ways in, and what the other screens show

**Files:**
- Modify: `server/src/api.ts`. `/api/overview` gains `reported`: the count of rows with `basis = 'reported'` in conditions, treatments, surgeries, care_team and profile_facts, plus the symptoms and reported_lists rows. Each table is checked with `v.has`.
- Modify: `web/src/lib/api.ts` (`Overview.reported: number`)
- Modify: `web/src/screens/Home.tsx`. When `overview.reported === 0`, a line above the tiles reads "Tell us about you: conditions, medicines, symptoms and what you want from your doctors." and links to `/about`.
- Modify: `web/src/screens/Vaults.tsx`.
  - `openVault(id, then?: string)` sets `location.hash = '#' + then` before reloading.
  - The done panel's first button is "Open and tell us about you" (`openVault(id, '/about')`), then "Open <name>".
  - The last line becomes "Once it's built, documents and lab reports can be added from its Documents and Labs screens, and your own history from About you."
- Modify: `web/src/screens/Summary.tsx`. The Profile `PageHead` gains a link, "Tell us about you", to `/about`.
- Modify: `web/src/screens/Visit.tsx`. A section `['questions', 'Questions to ask']` comes after Goals, with `<List k="questions" items={data.lists.question ?? []} />`, wired into the visibility and count maps the way the others are.
- Modify: `web/src/screens/Timeline.tsx`. `'other'` joins the `health` group's kinds.
- Test: `test/about.test.mjs`.

- [ ] **Step 1: Write the failing test**

```js
test('the ways in', { skip }, async () => {
  // on the new person before any answer: /api/overview reported === 0; after one answer is added and rebuilt: reported > 0
});
```

- [ ] **Step 2: Run it and see it fail, then implement it, then run it and see it pass**

Run: `node --env-file-if-exists=.env --test test/about.test.mjs`
Expected: it fails at first (`reported` is undefined). After the changes, it passes.

- [ ] **Step 3: Run the whole suite**

Run: `npm test && npm run typecheck`
Expected: every test passes, and every screen opens for both test vaults.

- [ ] **Step 4: Commit**

```bash
git add server/src/api.ts web/src/lib/api.ts web/src/screens/Home.tsx web/src/screens/Vaults.tsx web/src/screens/Summary.tsx web/src/screens/Visit.tsx web/src/screens/Timeline.tsx test/about.test.mjs
git commit -m "Ways into About you; questions on Visit prep (plan 6.3)" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 13: Carlos's own run (manual)

This is the spec's manual test. Run it with Carlos once Tasks 1–12 are in and both suites pass.

- [ ] **Step 1: Build a vault from his exports**

Build it in Vaults from the zips in `~/Claude/Projects/HealthDatabase/originals/archive/`: apple-health, google-fit, cpap-card and cpap-earlier.

- [ ] **Step 2: Go through the flow as if new**

Open the vault with "Open and tell us about you" and go through every section, in Spanish, with Apple's model.

- [ ] **Step 3: Paste his history**

Paste `originals/notes/patient-reported-history-2026-11-07.md` once, in parts of 60,000 characters or less.

- [ ] **Step 4: Compare the result with his record's reported content**

| | His record | The flow | Fields that came out |
|---|---|---|---|
| Treatment courses | 26 | | |
| Conditions | 19 | | |
| Surgeries | 4 | | |
| Symptom areas | 8 | | |

Note how long the flow took, and how long each read took.

- [ ] **Step 5: Write up what was learned**

Write the numbers, and what was missing or wrong, into the PR description. Anything that should change becomes a follow-up for Carlos to decide.
