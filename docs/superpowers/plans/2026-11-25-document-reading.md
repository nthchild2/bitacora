# Read a Document into the Record: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a medical document (PDF or photo) from Bitácora's Documents screen. Apple's on-device model reads it, the app proposes changes to the record with the words each came from, and the person confirms. The confirmed changes then show on Profile, Medications, Heart, Timeline and Documents.

**Architecture:** The vault-pipeline gets a new step, `loaders/read_document.py`, shaped like `add_lab_report.py`.
- **Review** (`--review`): get the document's text, check whether it is a lab report, read it with a replaceable reader, drop proposals whose quote isn't in the text, and compare each kept proposal with the open vault as of the document's date.
- **Add** (`--add`): write the person's choices to `record/confirmed.json`, file the document, and rebuild.
- **Build:** `build_db.py` applies `confirmed.json` on top of the hand-made record.

On the Bitácora side, the intake helper gets two endpoints that run the step, and the web app gets a review panel plus small additions to Medications and Studies.

**Tech Stack:**
- Pipeline: Python 3 (stdlib only, run with `-I`) and Swift 6 with FoundationModels, PDFKit and Vision on macOS 26+.
- App: Node 26 with TypeScript run directly, React with Vite, and `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-25-document-reading-design.md` (bitacora, commit 4aa3898). Read it before starting any task.

**Repositories and branches:**
- Tasks 1–8 are in `~/Claude/vault-pipeline`, on a new branch `document-reading` cut from `main`.
- Tasks 9–12 are in `~/Claude/bitacora`, on the existing branch `document-reading`.
- Task 13 is a manual run across both.

## Global Constraints

- Everything runs on Carlos's Mac, never in the cloud.
- Node is always 26: run `eval "$(fnm env)"; fnm use 26` before any `npm` command.
- Pipeline tests: `cd ~/Claude/vault-pipeline && python3 -I testvault/test_build.py`. All 31 existing tests must keep passing.
- App tests: `cd ~/Claude/bitacora && npm test`, with `VAULT_PIPELINE` set in `.env`. All existing tests keep passing.
- The pipeline's Python is standard library only, and every script runs with `python3 -I`.
- The vault-pipeline `.gitignore` is an allowlist. `pipeline/*/*.py`, `pipeline/*/*.swift` and `catalogue/*.json` are already allowed. The compiled reader in `pipeline/read/.build/` stays ignored; add no rule for it.
- Reading uses Apple's on-device model, created with `SystemLanguageModel(guardrails: .permissiveContentTransformations)`. The context is 8,192 tokens, so documents are sent in chunks of at most 3,000 characters, split at line ends.
- No model is used for lab reports: they go through the existing `add_lab_report.py` flow.
- Every proposal carries a quote. A proposal whose quote isn't found in the document's text is not shown; it is counted in `dropped`.
- The read-only API server never writes. All writes go through the intake helper and the pipeline.
- The hand-made record files are never edited by this feature: `record/base.json`, `record/treatments.json`, `record/record.json` and the vault's `profile.json`. Confirmed changes live only in `record/confirmed.json`.
- A document joins the vault only on "Add to record". Cancel leaves nothing behind.
- Proposal kinds, and the order groups appear in the review: medication, condition, procedure, vital, order, then To settle. Findings, recommendations and notes are listed collapsed.
- Comparison results are exactly `new`, `matches`, `upgrades`, `changes` and `disagrees`. Only `disagrees` goes to To settle, and it has no default choice.
- Orders never feed Needs attention.
- App copy follows the spec's wording: "Add a document", "Add to record", "Ordered, not registered", "To settle", and "N more lines were read but not used (notes and findings)".

## Review Focus

1. **The same document under another name.** The review says it is already in the vault, naming the file on record, and the add is refused, as for lab reports. *Test: Task 8, `test_the_same_document_under_another_name_is_known`.*
2. **Quotes that differ from the text only in line breaks, repeated spaces, the OCR separator ` ¦ `, a soft hyphen, or composed and decomposed accents.** The quote is still found. *Test: Task 2, `test_found_ignores_layout_and_accents`.*
3. **A document that gives no date.** The review answers `needs: "date"` and still shows what was read. Choosing a date runs the review again from the saved reading, without calling the model, and the add refuses to run without a date. *Tests: Task 7, `test_no_date_asks_for_one_and_reuses_the_reading`; Task 9, the review route.*
4. **Apple's model unavailable** (Apple Intelligence off, or macOS older than 26). The review fails with one plain sentence saying why, and the upload is not kept. *Tests: Task 7, `test_reader_unavailable_is_a_plain_error`; Task 9, the upload is gone.*
5. **A chunk the model refuses or fails on.** The other chunks' proposals are still shown, with `unread: {parts, of}`, and the panel says "N of M parts could not be read". *Test: Task 7, `test_a_refused_part_is_counted_and_the_rest_shown`.*

A sixth case is guarded as well: an edited stop date earlier than the start is refused by the add with a message naming the medication, and the panel won't send it. *Test: Task 8, `test_a_stop_before_the_start_is_refused`.*

---

## File Structure

**vault-pipeline**

| File | Responsibility |
|---|---|
| `loaders/adding.py` (new) | Shared by the add commands: `sha`, `write` (atomic), `run` (a pipeline script), `pdf_text`, `Undo` (note files and folders, then restore them and run the steps again on failure). |
| `loaders/add_lab_report.py` | Imports these helpers from `adding.py`; its behaviour is unchanged. |
| `pipeline/read/quotes.py` (new) | `squash(s)` and `found(quote, text)`. |
| `pipeline/read/names.py` (new) | Normalising names, plus `med_key`, `condition_key`, `procedure_key`, `test_matches` and `display`. |
| `catalogue/medicines.json` (new) | Medicine keys: their names in English and Spanish, brands, and `grp`. |
| `catalogue/conditions.json` (new) | Conditions, procedures and studies: keys, names and abbreviations. |
| `pipeline/read/reader.swift` (new) | Apple's model: reads chunks of text from stdin and prints a reading. |
| `pipeline/read/readers.py` (new) | `chunks(text)`, plus choosing and running the reader (`VAULT_READER`) and compiling the Swift reader into a cache. |
| `pipeline/read/compare.py` (new) | `OnFile` (the open vault, read-only) and `compare(proposal, doc_date, on_file)`. |
| `pipeline/read/confirmed.py` (new) | Loading and saving `record/confirmed.json`, and the `apply_*` functions `build_db.py` calls. |
| `loaders/read_document.py` (new) | The command, with `--review`, `--add` and `--clear-order`, and `--json` for the app. |
| `loaders/build_db.py` | The new columns and tables, and the calls into `confirmed.py`; `load_docfacts` uses `quotes.squash`. |
| `testvault/test_build.py` | New classes `Quotes`, `Names`, `Reader`, `Compare` and `ReadDocument`. |

**bitacora**

| File | Responsibility |
|---|---|
| `server/src/intake.ts` | `run()` takes a script name; adds `/intake/document/review`, `/intake/document/add` and `/intake/orders/clear`. |
| `server/src/medications.ts` | Returns `dose` and `howOften` for each course. |
| `server/src/api.ts` | `/api/studies` gains `orders`; `/api/documents` gains `settle`. |
| `web/src/lib/api.ts` | The types `DocReview`, `DocProposal`, `DocChoice` and `DocAdded`. |
| `web/src/components/AddDocument.tsx` (new) | The panel: pick a file, read it, show the grouped review, add it. |
| `web/src/screens/Records.tsx` | Puts AddDocument in the Documents PageHead; adds the orders list on Studies and the To settle list on Documents. |
| `web/src/screens/Medications.tsx` | Shows dose and how often on each course. |
| `test/documents.test.mjs` (new) | The review, add, known-document and order-clearing routes, using the fixed reader. |

---

## Shared shapes (every task uses these names)

**A reading** is what any reader prints, and what `VAULT_READER=fixed:<path>` returns verbatim:

```json
{"available": true, "reason": null,
 "chunks": [{"ok": true,
             "doc": {"kind": "prescription", "date": "2026-10-02", "issuer": null, "author": "Dra. Laura Méndez Ortiz", "title": "Receta médica"},
             "proposals": [{"kind": "medication", "name": "Levotiroxina", "dose": "25 µg", "howOften": "cada 24 h", "quote": "Levotiroxina 25 µg en ayunas cada 24 h"}]},
            {"ok": false, "error": "The model declined this part."}]}
```

- Proposal keys are flat and camelCase, and all optional except `kind` and `quote`: `name`, `dose`, `howOften`, `start`, `stop`, `status`, `since`, `date`, `by`, `place`, `test`, `systolic`, `diastolic`, `pulse`, `tempC`, `weightKg`, `heightCm`, `text`.
- `doc.kind` is one of `clinical note`, `prescription`, `imaging report`, `procedure report`, `lab report` or `other`.
- `kind` is one of `medication`, `condition`, `procedure`, `vital`, `order`, `finding`, `recommendation` or `note`.

**A proposal** after the check and comparison, as the review prints it:

```json
{"n": 0, "kind": "medication",
 "fields": {"name": "Levotiroxina", "dose": "25 µg", "how_often": "cada 24 h", "start": "2026-10-02", "stop": null},
 "quote": "Levotiroxina 25 µg en ayunas cada 24 h", "compare": "upgrades",
 "on_file": {"name": "Levothyroxine 25 µg", "start": "2026-06-10", "end": null, "dose": null},
 "says": "Levothyroxine: dose 25 µg, cada 24 h (on file without a dose)"}
```

The fields for each kind, in snake_case:

| Kind | Fields |
|---|---|
| medication | `name`, `dose`, `how_often`, `start`, `stop` |
| condition | `name`, `status` (`active`, `being looked into` or `past`), `since` |
| procedure | `name`, `date`, `by`, `where` |
| vital | `time` (YYYY-MM-DD, or with a time), `systolic`, `diastolic`, `pulse`, `temp_c`, `weight_kg`, `height_cm` |
| order | `test`, `by`, `date` |
| finding, recommendation, note | `text` |

`start`, `date`, `since` and `time` default to the document's date.

**The review answer** (`read_document.py <file> --review --json`):

```json
{"name": "Receta 2026-10-02.pdf", "pages": 1, "chars": 412, "text_source": "pdf",
 "doc": {"kind": "...", "date": "...", "issuer": null, "author": "...", "title": "..."},
 "proposals": [...], "kept": [...findings, recommendations and notes, as proposals...],
 "dropped": 1, "unread": {"parts": 0, "of": 1}, "known": false, "same_as": null, "left_out_before": 0}
```

Other possible answers:
- A lab report: `{"lab": true, "name": ...}`.
- A failure: `{"error": "..."}` with exit code 1, plus `"needs": "date"` when only the date is missing; in that case the answer also carries `doc`, `proposals` and `kept`.

**Choices** (`--choices c.json`):

```json
{"doc": {"kind": "...", "date": "...", "issuer": null, "author": "...", "title": "..."},
 "choices": [{"n": 0, "take": true}, {"n": 3, "take": true, "fields": {"dose": "50 µg"}}, {"n": 5, "take": true, "settle": "on_file"}]}
```

- `settle` is `document` or `on_file`, and is required for every `disagrees` proposal that is taken.
- A proposal that isn't listed counts as `take: false`.

**`record/confirmed.json`:**

```json
{"schema": 1,
 "documents": [{"file": "...", "added": "2026-11-25", "doc": {...}, "text_source": "pdf",
                "proposals": [...as reviewed, with on_file...], "kept": [...], "dropped": 1, "choices": [...]}],
 "cleared_orders": [{"test": "Holter de 24 hrs", "date": "2026-10-02", "cleared": "2026-11-25"}]}
```

---

### Task 1: Shared helpers for the add commands

**Files:**
- Create: `loaders/adding.py`
- Modify: `loaders/add_lab_report.py` (lines 38–70, and the try/except around the add at 150–176)
- Test: `testvault/test_build.py` (the existing `AddLabReport` class guards this refactor; no new tests)

**Interfaces:**
- Produces (in `loaders/adding.py`):
  - `sha(path) -> str`
  - `write(path, data: bytes | str) -> None`
  - `run(script, *args, env=None, stdout=subprocess.DEVNULL) -> str`
  - `pdf_text(pdf, out_dir) -> tuple[str, int]`
  - `class Undo` (below).
- `Undo(steps)`:
  - `.keep(*paths)` saves each file's bytes, or notes that it is absent.
  - `.made(*paths)` notes files and folders this add creates.
  - `.ran(step)` counts a step that ran.
  - `.restore()` puts every noted file back, removes what was made (a folder only if it is empty), runs again the steps that ran, and returns the note text that `add_lab_report` builds today ("Nothing was added: the record and the originals are as they were", plus the rebuild-failed clause).
  - `CODE` is computed inside `adding.py` the same way.

- [ ] **Step 1: Run the existing tests to record a baseline**

Run: `cd ~/Claude/vault-pipeline && git checkout -b document-reading && python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `Ran 31 tests`, then `OK`.

- [ ] **Step 2: Create `loaders/adding.py` and make `add_lab_report.py` import it**

- Move `sha`, `write`, `run` and `pdf_text` into `adding.py` verbatim.
- Replace the hand-written save/restore in `add_lab_report.main()` with an `Undo`.
- The messages must stay byte-for-byte the same: `test_a_failed_add_changes_nothing` asserts `'build2.py failed'` and the script's own words.
- Load `adding.py` from `add_lab_report.py` with `importlib.util.spec_from_file_location`, the way `originals.py` is loaded, because `-I` leaves the script's folder off `sys.path`.

- [ ] **Step 3: Run the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `Ran 31 tests`, then `OK`.

- [ ] **Step 4: Commit**

```bash
git add loaders/adding.py loaders/add_lab_report.py
git commit -m "Share the add commands' file and undo helpers"
```

---

### Task 2: Finding a quote in the text

**Files:**
- Create: `pipeline/read/quotes.py`
- Modify: `loaders/build_db.py:684-687` (`load_docfacts` uses `quotes.squash`)
- Test: `testvault/test_build.py`, new class `Quotes`

**Interfaces:**
- Produces:
  - `squash(s: str) -> str`: NFC; drop U+00AD (soft hyphen); turn U+00A0 and the OCR separator `¦` into spaces; collapse whitespace; strip; lowercase. Apart from `¦`, this is `load_docfacts`'s `squash` today.
  - `found(quote: str, text: str) -> bool`: true when `squash(quote)` is non-empty and is in `squash(text)`, or failing that, when the same holds with combining accents removed from both (NFD, drop category `Mn`).
- Test modules load pipeline files with a helper `load(rel)`, which `importlib`-loads `os.path.join(make.CODE, rel)`. Add it once at the top of `test_build.py`; later tasks reuse it.

- [ ] **Step 1: Write the failing tests**

```python
class Quotes(unittest.TestCase):
    def test_found_ignores_layout_and_accents(self):
        q = load('pipeline/read/quotes.py')
        text = 'Levotiroxina 25\nµg en  ayunas ¦ cada 24 h. Apendicecto­mía'
        self.assertTrue(q.found('Levotiroxina 25 µg en ayunas cada 24 h', text))
        self.assertTrue(q.found('apendicectomía', text))
        self.assertTrue(q.found('Apendicectomía', text))   # decomposed accent
        self.assertTrue(q.found('apendicectomia', text))         # accent dropped by the reader
        self.assertFalse(q.found('Metformina 850 mg', text))
        self.assertFalse(q.found('   ', text))
    def test_build_db_uses_the_same_squash(self):
        with open(os.path.join(make.CODE, 'loaders', 'build_db.py'), encoding='utf-8') as f: src = f.read()
        self.assertIn("quotes.py", src); self.assertNotIn("def squash(s)", src)
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Quotes 2>&1 | tail -3`
Expected: FAIL (no such file `pipeline/read/quotes.py`).

- [ ] **Step 3: Implement `quotes.py`, and use `quotes.squash` in `load_docfacts`**

Load it in `build_db.py` with `importlib`, like `originals`.

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `Ran 33 tests`, then `OK`. `test_a_second_build_changes_nothing` still passes.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/quotes.py loaders/build_db.py testvault/test_build.py
git commit -m "Find a document's quote the way the hand extracts are checked"
```

---

### Task 3: Names in the record and in documents

**Files:**
- Create: `pipeline/read/names.py`, `catalogue/medicines.json`, `catalogue/conditions.json`
- Test: `testvault/test_build.py`, new class `Names`

**Interfaces:**
- Produces (in `names.py`):
  - `norm(s) -> str`: NFC, accents stripped, lowercased, punctuation turned into spaces, whitespace collapsed. Dose tokens are removed, matching `\d+([.,]\d+)?\s*(mg|µg|mcg|ug|g|ml|ui|iu|u|%)\b` and "2,000 IU".
  - `med_key(name) -> str`
  - `condition_key(name) -> str`
  - `procedure_key(name) -> str`: the catalogue key whose names include `norm(name)`, or which `norm(name)` starts with, longest first; otherwise `norm(name)`.
  - `display(kind, key, fallback) -> str`: the catalogue's English `display`, or `fallback` with only the first letter capitalised.
  - `grp(key) -> str`: the medicine's `grp`, or `"Other"`.
  - `test_matches(order_test, *names) -> bool`: true when any normalised name equals, or is a whole-word part of, the normalised order test, or the other way round.
- `catalogue/medicines.json`: `{"about": "...", "medicines": {"levothyroxine": {"display": "Levothyroxine", "names": ["levothyroxine", "levotiroxina", "eutirox", "tirosint"], "grp": "Thyroid"}, ...}}`. Seed it with levothyroxine, ferrous sulfate (`sulfato ferroso`, Supplements), vitamin D3 (`vitamina d3`, `colecalciferol`, Supplements), metformin, losartan, bisoprolol, citalopram and escitalopram (Mind), and ibuprofen.
- `catalogue/conditions.json`:
  - `conditions`: `subclinical hypothyroidism` (names `hipotiroidismo subclinico`), `hypertension` (`hta`, `hipertension arterial`, `hipertension`), `iron deficiency` (`deficiencia de hierro`), `vitamin d deficiency` (`deficiencia de vitamina d`, `hipovitaminosis d`), `obstructive sleep apnea` (`saos`, `apnea obstructiva del sueno`).
  - `procedures`: `appendectomy` (`apendicectomia`).
  - `studies`: `holter` (`holter`, `holter de 24 hrs`), `thyroid ultrasound` (`ecografia tiroidea`, `ultrasonido de tiroides`), `polysomnography` (`polisomnografia`).

- [ ] **Step 1: Write the failing tests**

```python
class Names(unittest.TestCase):
    def test_record_and_document_names_meet(self):
        n = load('pipeline/read/names.py')
        self.assertEqual(n.med_key('Levothyroxine 25 µg'), n.med_key('Levotiroxina'))
        self.assertEqual(n.med_key('Ferrous sulfate 325 mg'), n.med_key('Sulfato ferroso 325 mg'))
        self.assertEqual(n.med_key('Vitamin D3 2,000 IU'), n.med_key('vitamina D3'))
        self.assertEqual(n.condition_key('HTA'), n.condition_key('Hipertensión arterial'))
        self.assertEqual(n.condition_key('Subclinical hypothyroidism'), n.condition_key('hipotiroidismo subclínico'))
        self.assertEqual(n.procedure_key('Appendectomy'), n.procedure_key('apendicectomía'))
        self.assertEqual(n.med_key('Medicamento raro 5 mg'), 'medicamento raro')
        self.assertEqual((n.grp(n.med_key('Levotiroxina')), n.grp('medicamento raro')), ('Thyroid', 'Other'))
        self.assertEqual(n.display('medication', n.med_key('sulfato ferroso'), 'sulfato ferroso'), 'Ferrous sulfate')
        self.assertTrue(n.test_matches('TSH y T4 libre', 'tsh'))
        self.assertTrue(n.test_matches('Holter de 24 hrs', 'holter'))
        self.assertFalse(n.test_matches('Holter de 24 hrs', 'tsh'))
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Names 2>&1 | tail -3`
Expected: FAIL (no such file).

- [ ] **Step 3: Implement `names.py` and write both catalogue files**

Read the catalogues from `os.path.join(CODE, 'catalogue', ...)`, where `CODE` is two folders above `names.py`.

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/names.py catalogue/medicines.json catalogue/conditions.json testvault/test_build.py
git commit -m "Match medicine, condition and procedure names across languages"
```

---

### Task 4: The reader

**Files:**
- Create: `pipeline/read/reader.swift`, `pipeline/read/readers.py`
- Test: `testvault/test_build.py`, new class `Reader`

**Interfaces:**
- Produces (in `readers.py`):
  - `chunks(text: str, size: int = 3000) -> list[str]`: splits at line ends so that no chunk is over `size`; a single longer line is cut at `size`; empty chunks are dropped.
  - `read(parts: list[str]) -> dict`: a reading, in the shape above.
  - `check() -> tuple[bool, str | None]`
- `VAULT_READER`:
  - Unset, or `apple`: the Swift reader.
  - `fixed:<path>`: the JSON file at `<path>`, returned whatever the input is.
  - Anything else: `SystemExit('VAULT_READER must be apple or fixed:<file>.')`.
- The Swift reader:
  - Compiled with `swiftc -O -parse-as-library pipeline/read/reader.swift -o pipeline/read/.build/reader`, and recompiled whenever the source's mtime is newer than the binary's.
  - Run with `reader --check`, which prints `{"available": bool, "reason": str|null}`, or with `reader`, which reads `{"chunks": [...]}` on stdin and prints a reading.
  - Timeout: 120 s a chunk, `len(parts) * 120` in all.
  - When `available` is false, `read()` raises `SystemExit("Apple's on-device model isn't available on this Mac: <reason>. Reading documents needs macOS 26 or later with Apple Intelligence on.")`.
- `reader.swift` defines the guided types, which are the interface Python maps:

```swift
@Generable struct Proposal {
  @Guide(description: "medication, condition, procedure, vital, order, finding, recommendation or note") var kind: String
  var name: String?; var dose: String?; var howOften: String?; var start: String?; var stop: String?
  var status: String?; var since: String?; var date: String?; var by: String?; var place: String?; var test: String?
  var systolic: Int?; var diastolic: Int?; var pulse: Int?; var tempC: Double?; var weightKg: Double?; var heightCm: Double?
  var text: String?
  @Guide(description: "the exact words in the text this comes from, copied character for character") var quote: String
}
@Generable struct Reading {
  @Guide(description: "clinical note, prescription, imaging report, procedure report, lab report or other") var kind: String
  var date: String?; var issuer: String?; var author: String?; var title: String?
  var proposals: [Proposal]
}
```

- *Note (after Task 13):* `text` was removed from the reader's output on purpose. It repeated the quote and doubled each answer, so long parts ran past the time limit; `read_document.py` uses the quote when `text` is missing. Don't add it back to a reader swapped in later.

- **The prompt** is the builder's call. It must say:
  - Spanish or English medical text, written for the person.
  - Only what the text states.
  - Dates as YYYY-MM-DD.
  - One proposal for each medicine, condition, procedure, vital-sign reading or ordered test.
  - Everything else goes in as finding, recommendation or note.
  - The quote is copied exactly.
- **Each chunk gets its own `LanguageModelSession`.** An error on one chunk, a guardrail refusal included, gives `{"ok": false, "error": <its description>}` for that chunk, and the reader goes on to the next.

- [ ] **Step 1: Write the failing tests**

```python
class Reader(unittest.TestCase):
    def test_chunks_split_at_line_ends(self):
        r = load('pipeline/read/readers.py')
        text = '\n'.join(f'línea {i} ' + 'x' * 90 for i in range(100))   # about 10,000 characters
        parts = r.chunks(text)
        self.assertTrue(all(len(p) <= 3000 for p in parts)); self.assertGreaterEqual(len(parts), 4)
        self.assertEqual('\n'.join(parts), text)
        self.assertEqual([len(p) for p in r.chunks('y' * 7000)], [3000, 3000, 1000])
    def test_fixed_reader_answers_its_file(self):
        with tempfile.TemporaryDirectory() as t:
            p = os.path.join(t, 'r.json'); json.dump(dict(available=True, reason=None, chunks=[dict(ok=True, doc={}, proposals=[])]), open(p, 'w'))
            os.environ['VAULT_READER'] = f'fixed:{p}'
            try: self.assertEqual(load('pipeline/read/readers.py').read(['a', 'b'])['chunks'][0]['ok'], True)
            finally: del os.environ['VAULT_READER']
    def test_apple_reader_reports_whether_it_can_run(self):
        ok, reason = load('pipeline/read/readers.py').check()   # compiles the Swift reader
        self.assertIsInstance(ok, bool)
        if not ok: self.assertTrue(reason)
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Reader 2>&1 | tail -3`
Expected: FAIL (no such file).

- [ ] **Step 3: Implement `readers.py` and `reader.swift`**

- [ ] **Step 4: Run the tests, then try the reader by hand on Elena's clinical note**

Run: `python3 -I testvault/test_build.py Reader 2>&1 | tail -3`
Expected: `OK`.

Then run:
```bash
cd ~/Claude/vault-pipeline && python3 -I -c "import importlib.util as u; s=u.spec_from_file_location('r','pipeline/read/readers.py'); r=u.module_from_spec(s); s.loader.exec_module(r); import json; print(json.dumps(r.read(['Consulta de medicina interna. Fecha: 20/05/2026. Dra. Laura Méndez Ortiz.\nImpresión diagnóstica: hipotiroidismo subclínico.\nPlan: levotiroxina 25 µg en ayunas a partir del 10/06/2026.']), ensure_ascii=False, indent=1))"
```
Expected: `available` is true and one chunk has `ok` true, with a `medication` proposal whose quote contains "levotiroxina 25 µg" and a `condition` proposal for hipotiroidismo subclínico. The exact wording may vary.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/readers.py pipeline/read/reader.swift testvault/test_build.py
git commit -m "Read a document's text with Apple's on-device model, or a fixed answer in tests"
```

---

### Task 5: Comparing a proposal with the record

**Files:**
- Create: `pipeline/read/compare.py`
- Test: `testvault/test_build.py`, new class `Compare`. It builds Elena once in `setUpClass`, and its tests only read the vault.

**Interfaces:**
- Consumes: `names.med_key`, `condition_key`, `procedure_key` and `test_matches`, from Task 3.
- Produces:
  - `OnFile(db_path)` opens the vault read-only (`mode=ro`) and exposes:
    - `courses(key) -> list[dict]`: `name`, `start`, `end`, `dose`, `how_often`, in start order, from `treatments` where `kind='span'` and `med_key(name) == key`.
    - `condition(key) -> dict | None`: `name`, `state`, `basis`, `since`.
    - `surgery(key) -> dict | None`: `name`, `date`.
    - `vitals(day) -> dict`: `weight_kg`, `systolic` and `diastolic` for that day, from `vital_signs`, or failing that from the Apple `records` types `HKQuantityTypeIdentifierBodyMass`, `HKQuantityTypeIdentifierBloodPressureSystolic` and `HKQuantityTypeIdentifierBloodPressureDiastolic`; the last reading of the day wins.
    - `open_orders() -> list[dict]`: from `orders` where `state='open'`, or an empty list when the table is missing.
    - A missing table means nothing is on file for that kind.
  - `compare(p: dict, doc_date: str, on: OnFile) -> dict`: returns `p` with `compare`, `on_file` and `says` added. `p` is `{kind, fields}`, with dates already defaulted to `doc_date`.
- **Medication rules** (`D` is `fields.start`):
  - No course for the key: `new`.
  - A course active at `D` (`start <= D` and its end is missing or `>= D`):
    - The document's dose is unknown, or equal to the course's: `matches`.
    - The course's dose is unknown: `upgrades`.
    - The doses are known and differ:
      - No course for the key starts after `D`: `changes`. `says` names the end date `D` minus one day.
      - Otherwise: `disagrees`.
  - Every course for the key ended before `D`: `changes`, as a restart.
  - The only courses start after `D`: `disagrees`.
  - `fields.stop` set on a course otherwise matched: `changes`, ending the course at the stop.
- **Condition rules:**
  - None on file: `new`.
  - On file with `basis='reported'` while the document says active: `upgrades`.
  - On file with `state='resolved'` while the document says active: `changes` ("came back").
  - On file active while the document says past: `changes`.
  - Otherwise: `matches`.
- **Procedure rules:**
  - None on file: `new`.
  - On-file date is only a year, equal to the document's year: `upgrades`.
  - Same date: `matches`.
  - Otherwise: `disagrees`.
- **Vital rules:** each measure is compared on its own.
  - Weight is the same within 0.5 kg; blood pressure within 2 mmHg on both numbers.
  - A proposal with any measure on file and differing: `disagrees`.
  - All present measures the same: `matches`.
  - None on file: `new`.
- **Order rules:** an open order whose test matches: `matches`; otherwise `new`.
- `on_file` is the snapshot of the row compared with (null for `new`). `confirmed.py` later checks it against the row, so it must hold exactly the keys listed for each kind.

- [ ] **Step 1: Write the failing tests**

In Elena's vault: Levothyroxine 25 µg runs from 2026-06-10, open; Ferrous sulfate 325 mg ran 2026-05-21 to 2026-07-16; Subclinical hypothyroidism is documented and active; Iron deficiency is resolved; the appendectomy is dated `2009`.

```python
class Compare(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.t = tempfile.TemporaryDirectory(prefix='compare-'); os.environ['QUIET'] = '1'
        cls.vault = make.make(os.path.join(cls.t.name, 'made-up'))
        cls.c = load('pipeline/read/compare.py'); cls.on = cls.c.OnFile(cls.vault)
        db = sqlite3.connect(f'file:{cls.vault}?mode=ro', uri=True)
        cls.day, cls.kg = db.execute("SELECT substr(start,1,10), value FROM records WHERE type='HKQuantityTypeIdentifierBodyMass' AND start < '2026-10-20' ORDER BY start DESC LIMIT 1").fetchone()
        db.close()
    @classmethod
    def tearDownClass(cls): cls.t.cleanup()
    def cmp(self, kind, d='2026-10-02', **f): return self.c.compare(dict(kind=kind, fields=f), d, self.on)
    def test_medications(self):
        self.assertEqual(self.cmp('medication', name='Levotiroxina', dose='25 µg', start='2026-10-02')['compare'], 'upgrades')
        r = self.cmp('medication', name='Sulfato ferroso', dose='325 mg', start='2026-10-02')
        self.assertEqual((r['compare'], r['on_file']['end']), ('changes', '2026-07-16'))
        self.assertEqual(self.cmp('medication', name='Bisoprolol', dose='2.5 mg', start='2026-10-02')['compare'], 'new')
        self.assertEqual(self.cmp('medication', name='Levotiroxina', start='2026-10-02')['compare'], 'matches')
        self.assertEqual(self.cmp('medication', name='Levotiroxina', dose='25 µg', start='2026-01-01')['compare'], 'disagrees')
    def test_conditions_procedures_orders(self):
        self.assertEqual(self.cmp('condition', name='hipotiroidismo subclínico', status='active')['compare'], 'matches')
        self.assertEqual(self.cmp('condition', name='Deficiencia de hierro', status='active')['compare'], 'changes')
        self.assertEqual(self.cmp('condition', name='Deficiencia de vitamina D', status='active')['compare'], 'new')
        self.assertEqual(self.cmp('procedure', name='Apendicectomía', date='2009-03-12')['compare'], 'upgrades')
        self.assertEqual(self.cmp('procedure', name='Apendicectomía', date='2011-01-01')['compare'], 'disagrees')
        self.assertEqual(self.cmp('order', test='Holter de 24 hrs', date='2026-10-02')['compare'], 'new')
    def test_vitals_on_a_scale_day(self):
        self.assertEqual(self.cmp('vital', d=self.day, time=self.day, weight_kg=round(self.kg + 0.3, 1))['compare'], 'matches')
        r = self.cmp('vital', d=self.day, time=self.day, weight_kg=round(self.kg + 2, 1))
        self.assertEqual((r['compare'], round(r['on_file']['weight_kg'], 1)), ('disagrees', round(self.kg, 1)))
        self.assertEqual(self.cmp('vital', d='2026-11-15', time='2026-11-15', systolic=118, diastolic=76)['compare'], 'new')
```

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py Compare 2>&1 | tail -3`
Expected: FAIL (no such file).

- [ ] **Step 3: Implement `compare.py`**

`says` is one plain-English line: the display name, what changes, and what is on file. The review shows it as is.

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/compare.py testvault/test_build.py
git commit -m "Compare what a document says with the record as of its date"
```

---

### Task 6: Confirmed entries in the build

**Files:**
- Create: `pipeline/read/confirmed.py`
- Modify: `loaders/build_db.py`:
  - `load_record` (364–475): the `treatments` columns, the `conditions` column, and new tables, plus calls after the documents insert and after `studies`.
  - `load_kept` (600–602)
  - `load_docfacts` (before the "documents with no hand extract" loop at about line 717)
  - `drop()` lists: add `orders` and `confirmed_conflicts` to `load_record`'s list.
- Test: `testvault/test_build.py`, new class `ReadDocument`, which starts with a hand-written `confirmed.json`.

**Interfaces:**
- Consumes: `names.*` (Task 3).
- Produces:
  - `load(rec_dir) -> dict`: an empty `{schema: 1, documents: [], cleared_orders: []}` when the file is missing.
  - `save(rec_dir, data) -> None`: atomic, through `adding.write`'s approach. `confirmed.py` must not import from `loaders`, so it repeats the five-line temp-file-and-rename.
  - `taken(entry) -> list[dict]`: the proposals taken, with edited `fields` merged over the read ones and `settle` attached.
  - `apply_record(con, data) -> None`, called at the end of `load_record`.
  - `apply_vitals(con, data) -> None`, called at the end of `load_kept`.
  - `apply_docfacts(con, data) -> None`, called in `load_docfacts`.
- Schema changes:
  - `treatments` gains `dose TEXT, how_often TEXT, source_file TEXT`. The existing inserts pass `None`, `None`, `None`.
  - `conditions` gains `source_file TEXT`.
  - New table `orders (test TEXT, by TEXT, date TEXT, source_file TEXT, state TEXT, registered_by TEXT, registered_on TEXT)`, where `state` is `open`, `registered` or `cleared`.
  - New table `confirmed_conflicts (kind TEXT, topic TEXT, on_file TEXT, document TEXT, source_file TEXT)`.
- `apply_record` works through documents in order of `doc.date`, then `added`. For each taken proposal it follows this rule: when the row's current value equals the document's, do nothing; when it equals the `on_file` snapshot, apply the change; otherwise insert a `confirmed_conflicts` row and leave the row as it is.

| compare | medication | condition | procedure |
|---|---|---|---|
| new | insert a span: `name = display + ' ' + dose`, `grp`, `basis='doc'`, the dose fields, `source_file` | insert: `state` active, resolved (past) or `being looked into`; `basis='documented'`; `reported=0`; `match=[name]`; `metrics=[]`; `source_file` | insert into `surgeries` with `basis='documented'`, `source='<doc title>'`, `source_file` |
| matches | nothing | nothing | nothing |
| upgrades | set `dose` and `how_often` where null on the course with the snapshot's name and start | set `basis='documented'`, `reported=0` | set `date` |
| changes | end the snapshot course (`end = start - 1 day`, or `stop`), then insert the new course, or only end it when `stop` is given | set `state`; for "came back", `status = 'Came back <date>'` | — |
| disagrees + `document` | as `changes` | as `changes` | set `date` |
| disagrees + `on_file` | nothing | nothing | nothing |

- **Orders:**
  - Every taken `order` that isn't a `matches` is inserted as `open`.
  - Then each open order becomes `registered` when either of these exists, dated strictly after the order:
    - A `results` row where `test_matches(order.test, std_key, std_test, test_es)`. `registered_by` is `'lab'` and `registered_on` is the earliest such date.
    - A `studies` row where `test_matches(order.test, name, type)` or the studies catalogue maps both to the same key. `registered_by` is `'study'`.
  - Then `cleared_orders` entries matching (`test`, `date`) are set to `cleared`.
- **One `events` row per document:**
  - `date`: `doc.date`.
  - `category`: `visit` for a clinical note or prescription, `study` for an imaging or procedure report, `document` otherwise.
  - `title`: `doc.title`, or the file name.
  - `text`: `'Added to the record: '` and the `says` of each taken proposal, joined by `'; '`.
  - `source_file`: the file.
  - `reported`: 0.
- **`documents`:** `UPDATE documents SET kind=?, date=?, title=? WHERE file=?`. The kind is shown as `Clinical note`, `Prescription`, `Imaging report`, `Procedure report` or `Other`.
- **`apply_vitals`:** inserts each taken vital that is `new`, or `disagrees` with `settle='document'`, into `vital_signs`, with `source='document'`, `source_file` and the columns as named.
- **`apply_docfacts`:** for each document, inserts or replaces `doc_meta`:
  - `extract='confirmed.json'`
  - `recognised` is 1 when `text_source` is `ocr`
  - `facts` is the count

  It inserts one `doc_facts` row for every proposal and kept line, taken or not:
  - Types: `medication`, `diagnosis` (condition), `procedure`, `vital`, `order`, `finding`, `recommendation`, `note`.
  - `text` is `says`, or the line's own text; `fields` is the JSON.
  - `raw` is the quote, `raw_in='document text'`, `verified=1`.

- [ ] **Step 1: Write the failing test, with a hand-written confirmed.json**

Add to `ReadDocument` a helper `person(t)` that returns `vault, person, code` as `AddLabReport.person` does, and a helper `rebuild(person, code)` that runs `build_db.py record docfacts kept sources fts` with `VAULT_HOME=person`.

```python
    def test_confirmed_entries_shape_the_record(self):
        with tempfile.TemporaryDirectory(prefix='read-doc-') as t:
            vault, person, code = self.person(t)
            L = {'name': 'Levothyroxine 25 µg', 'start': '2026-06-10', 'end': None, 'dose': None}
            F = {'name': 'Ferrous sulfate 325 mg', 'start': '2026-05-21', 'end': '2026-07-16', 'dose': None}
            P = lambda n, kind, cmp, fields, on=None: dict(n=n, kind=kind, fields=fields, quote='q', found=True, compare=cmp, on_file=on, says=f'{kind} {n}')
            doc = dict(kind='prescription', date='2026-10-02', issuer=None, author='Dra. Laura Méndez Ortiz', title='Receta médica')
            entry = dict(file='Receta 2026-10-02.pdf', added='2026-11-25', doc=doc, text_source='pdf', dropped=0, kept=[dict(n=9, kind='finding', fields=dict(text='Paciente estable'), quote='Paciente estable', says='Paciente estable')], proposals=[
                P(0, 'medication', 'upgrades', dict(name='Levotiroxina', dose='25 µg', how_often='cada 24 h', start='2026-10-02'), L),
                P(1, 'medication', 'changes', dict(name='Sulfato ferroso', dose='325 mg', how_often='cada 24 h', start='2026-10-02'), F),
                P(2, 'condition', 'new', dict(name='Deficiencia de vitamina D', status='active', since='2026-10-02')),
                P(3, 'procedure', 'upgrades', dict(name='Apendicectomía', date='2009-03-12'), {'name': 'Appendectomy', 'date': '2009'}),
                P(4, 'order', 'new', dict(test='TSH', date='2026-10-02')),
                P(5, 'order', 'new', dict(test='Holter de 24 hrs', date='2026-10-02')),
                P(6, 'vital', 'new', dict(time='2026-10-02', systolic=118, diastolic=76))],
                choices=[dict(n=i, take=True) for i in range(7)])
            with open(os.path.join(person, 'record', 'confirmed.json'), 'w', encoding='utf-8') as f: json.dump(dict(schema=1, documents=[entry], cleared_orders=[dict(test='Holter de 24 hrs', date='2026-10-02', cleared='2026-11-25')]), f, ensure_ascii=False)
            self.rebuild(person, code)
            db = sqlite3.connect(f'file:{vault}?mode=ro', uri=True)
            q = lambda s, *a: db.execute(s, a).fetchall()
            self.assertEqual(q("SELECT dose, how_often, end FROM treatments WHERE name='Levothyroxine 25 µg'"), [('25 µg', 'cada 24 h', None)])
            self.assertEqual(q("SELECT name, grp, start, dose, source_file FROM treatments WHERE start='2026-10-02'"), [('Ferrous sulfate 325 mg', 'Supplements', '2026-10-02', '325 mg', 'Receta 2026-10-02.pdf')])
            self.assertEqual(q("SELECT state, basis FROM conditions WHERE name='Deficiencia de vitamina D'"), [('active', 'documented')])
            self.assertEqual(q("SELECT date FROM surgeries WHERE name='Appendectomy'"), [('2009-03-12',)])
            self.assertEqual(dict(q("SELECT test, state FROM orders")), {'TSH': 'registered', 'Holter de 24 hrs': 'cleared'})
            self.assertEqual(q("SELECT systolic, diastolic, source FROM vital_signs WHERE time='2026-10-02'"), [(118, 76, 'document')])
            self.assertEqual(q("SELECT category FROM events WHERE source_file='Receta 2026-10-02.pdf'"), [('visit',)])
            self.assertEqual(q("SELECT count(*), sum(verified) FROM doc_facts WHERE file='Receta 2026-10-02.pdf'"), [(8, 8)])
            db.close()
            # a hand edit after the confirmation: the hand value stays and the pair is listed
            pf = os.path.join(person, 'profile.json'); p = json.load(open(pf, encoding='utf-8'))
            p['surgeries'][0]['date'] = '2010'; json.dump(p, open(pf, 'w', encoding='utf-8'), ensure_ascii=False)
            self.rebuild(person, code)
            db = sqlite3.connect(f'file:{vault}?mode=ro', uri=True)
            self.assertEqual(db.execute("SELECT date FROM surgeries WHERE name='Appendectomy'").fetchall(), [('2010',)])
            self.assertEqual(db.execute("SELECT kind, on_file, document FROM confirmed_conflicts").fetchall(), [('procedure', '2010', '2009-03-12')])
            db.close()
```

- [ ] **Step 2: Run it and see it fail**

Run: `python3 -I testvault/test_build.py ReadDocument 2>&1 | tail -3`
Expected: FAIL (no `dose` column in `treatments`).

- [ ] **Step 3: Implement `confirmed.py`, and the `build_db.py` schema changes and calls**

The `documents` row for the file doesn't exist in this test, because the file was never added, so the `UPDATE` changes nothing. That is expected.

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `OK`. `test_a_second_build_changes_nothing` still passes, because a vault without `confirmed.json` is unchanged apart from the new empty columns and tables.

- [ ] **Step 5: Commit**

```bash
git add pipeline/read/confirmed.py loaders/build_db.py testvault/test_build.py
git commit -m "Build confirmed document entries into the record, keeping hand edits"
```

---

### Task 7: The review

**Files:**
- Create: `loaders/read_document.py` (review half)
- Test: `testvault/test_build.py`, `ReadDocument`

**Interfaces:**
- Consumes:
  - `adding.pdf_text` and `adding.run` (Task 1)
  - `quotes.found` (Task 2)
  - `readers.chunks`, `readers.read` and `readers.check` (Task 4)
  - `compare.OnFile` and `compare.compare` (Task 5)
  - `confirmed.load` (Task 6)
- Usage: `python3 -I loaders/read_document.py <file> --review [--date YYYY-MM-DD] [--reading path.json] [--json]`
- **Accepted files:** `.pdf`, `.jpg`, `.jpeg`, `.png`, `.heic` (any case). Anything else: `SystemExit('<name>: only PDFs and photos (JPEG, PNG, HEIC) can be read.')`.
- **Text:**
  - PDF: `adding.pdf_text` gives `text_source='pdf'`. Under 100 characters of non-space text, it uses `pipeline/tools/pdfocr` with `text_source='ocr'`; compile `pdfocr.swift` the way `readers.py` compiles the reader when the binary is missing or older.
  - Photo: HEIC is first converted with `sips -s format jpeg <in> --out <tmp>.jpg`. Then `pipeline/tools/ocrbin`, compiled from `ocr.swift` the same way, with `' ¦ '` turned into newlines; `text_source='ocr'`.
  - No text at all: `SystemExit('<name> has no text that could be read.')`.
- **Lab check:** PDFs only. Run `add_lab_report.py <pdf> --json` with no `--date`. Exit 0 with a non-empty `read` means `{"lab": true, "name": ...}` is printed and the review ends.
- **Known:** the same bytes as a file in `confirmed.json`'s documents (kept in the documents source), or the same squashed text as one of their saved texts, gives `known: true` and `same_as`. Proposals that the earlier entry left out (`take` false), matched by kind and squashed quote, are removed and counted in `left_out_before`.
- **Reading:**
  - When `--reading` names an existing file, use it.
  - Otherwise call `readers.read(readers.chunks(text))`, and write the result to `--reading` if given.
- **Document details:** for each of `doc.kind`, `date`, `issuer`, `author` and `title`, the first non-null value across the ok chunks.
- **The date:**
  - `--date` overrides `doc.date`. Dates read as `DD/MM/YYYY` are normalised to `YYYY-MM-DD`; any date that won't parse becomes null.
  - With no date at all, the answer is `{"error": "The document does not say its date. Choose one.", "needs": "date"}` plus `doc`, `proposals` (not compared) and `kept`, with exit code 1.
- **Proposals:**
  - Fields map from camelCase to snake_case (`place` becomes `where`).
  - The dates default to `doc.date`.
  - The quote check drops unfound proposals and counts them in `dropped`.
  - Identical proposals across chunks (same kind, same squashed quote) are kept once.
  - `finding`, `recommendation` and `note` go to `kept` without comparison.
  - The rest are compared against `OnFile(<vault>/health.sqlite)`, numbered by `n` in reading order, and printed in the spec's group order.
- **`unread`:** `{"parts": <chunks with ok false>, "of": <chunks>}`.
- **`--json` mode:** stdout carries the one object only. Errors print `{"error": ...}` with exit code 1, using the same wrapper as `add_lab_report.py`.

- [ ] **Step 1: Write the failing tests**

Fixture helpers in `ReadDocument`:
- `scale_day(vault)`: Elena's last weight day before 2026-10-20 that has no blood-pressure record.
- `prescription(day, kg)`: the text below.
- `reading(day, kg)`: the fixed reader's answer for it.

```python
RX = '''Receta médica. Fecha: {dmy}. Dra. Laura Méndez Ortiz, medicina interna.
Dx: hipotiroidismo subclínico. Deficiencia de vitamina D.
Levotiroxina 25 µg en ayunas cada 24 h.
Sulfato ferroso 325 mg cada 24 h.
TA 118/76. Peso {kg} kg.
Antecedente: apendicectomía el 12/03/2009.
Solicito TSH y T4 libre. Holter de 24 hrs.
Paciente estable, sin datos de alarma.'''
```

`reading(day, kg)` returns one ok chunk with `doc = {kind: 'prescription', date: day, author: 'Dra. Laura Méndez Ortiz', title: 'Receta médica'}` and these proposals, in this order, each quoting its line exactly:

| # | kind | content | expected |
|---|---|---|---|
| 1 | medication | Levotiroxina 25 µg cada 24 h | upgrades |
| 2 | medication | Sulfato ferroso 325 mg cada 24 h | changes |
| 3 | condition | hipotiroidismo subclínico, active | matches |
| 4 | condition | Deficiencia de vitamina D, active | new |
| 5 | vital | 118/76 | new |
| 6 | vital | weight `kg` | disagrees |
| 7 | procedure | Apendicectomía, 2009-03-12 | upgrades |
| 8 | order | TSH | new |
| 9 | order | Holter de 24 hrs | new |
| 10 | finding | Paciente estable, sin datos de alarma | kept |
| 11 | medication | Metformina 850 mg, quote `Metformina 850 mg cada 12 h` (not in the text) | dropped |

```python
    def test_review_reads_checks_and_compares(self):
        with tempfile.TemporaryDirectory(prefix='read-doc-') as t:
            vault, person, code = self.person(t)
            day, kg = self.scale_day(vault)
            pdf = self.pdf_of(t, self.prescription(day, round(kg + 2, 1)), 'receta')
            before = fingerprint(vault)
            rc, j = self.read(t, person, code, pdf, self.reading(day, round(kg + 2, 1)), '--review')
            self.assertEqual(rc, 0, j)
            self.assertEqual((j['dropped'], j['unread'], j['known']), (1, {'parts': 0, 'of': 1}, False))
            self.assertEqual([(p['kind'], p['compare']) for p in j['proposals']], [
                ('medication', 'upgrades'), ('medication', 'changes'), ('condition', 'matches'), ('condition', 'new'),
                ('procedure', 'upgrades'), ('vital', 'new'), ('order', 'new'), ('order', 'new'), ('vital', 'disagrees')])
            self.assertEqual([k['fields']['text'] for k in j['kept']], ['Paciente estable, sin datos de alarma'])
            self.assertEqual(fingerprint(vault), before)   # a review changes nothing
    def test_no_date_asks_for_one_and_reuses_the_reading(self):
        # a reading whose doc.date is null and a text with no date; the first review saves the reading, the second (with --date and a
        # fixed reader file that no longer exists) still answers from it
        ...
        self.assertEqual((rc, j['needs']), (1, 'date')); self.assertTrue(j['proposals'])
        os.remove(fixed)
        rc, j = self.read(..., '--review', '--date', '2026-10-02', '--reading', saved)
        self.assertEqual(rc, 0, j)
    def test_reader_unavailable_is_a_plain_error(self):
        rc, j = self.read(..., dict(available=False, reason='Apple Intelligence is off', chunks=[]), '--review')
        self.assertEqual(rc, 1); self.assertIn("Apple's on-device model isn't available on this Mac: Apple Intelligence is off", j['error'])
    def test_a_refused_part_is_counted_and_the_rest_shown(self):
        # the reading has two chunks: the first is ok with the levothyroxine proposal, the second is {ok: False, error: 'refused'}
        self.assertEqual((rc, j['unread'], len(j['proposals'])), (0, {'parts': 1, 'of': 2}, 1))
    def test_a_lab_report_is_handed_to_the_lab_flow(self):
        rc, j = self.read(t, person, code, self.pdf_of(t, REPORT, 'lab'), self.reading('2026-11-15', 60), '--review')
        self.assertEqual((rc, j.get('lab')), (0, True))
```

`self.read(t, person, code, file, reading_or_path, *args)` writes the reading to `t/reading.json` when it is a dict. It runs `read_document.py file --json *args` with `VAULT_HOME=person` and `VAULT_READER=fixed:<path>`, and returns `(returncode, json)`. In the tests above, the `...` are set up the same way as in the first test.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py ReadDocument 2>&1 | tail -3`
Expected: the five new tests FAIL (no such file `read_document.py`); the Task 6 test passes.

- [ ] **Step 3: Implement the review in `loaders/read_document.py`**

Its docstring is the command's help, written in the style of `add_lab_report.py`'s.

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `OK`.

- [ ] **Step 5: Commit**

```bash
git add loaders/read_document.py testvault/test_build.py
git commit -m "Review what a document would add to the record"
```

---

### Task 8: The add and clearing an order

**Files:**
- Modify: `loaders/read_document.py` (add half)
- Test: `testvault/test_build.py`, `ReadDocument`

**Interfaces:**
- Consumes:
  - `adding.Undo` and `adding.write`, from Task 1
  - `confirmed.load` and `confirmed.save`, from Task 6
  - the review from Task 7
- Usage:
  - `read_document.py <file> --add --review r.json --choices c.json [--json]`. `r.json` is the review answer printed earlier, so the model isn't run again.
  - `read_document.py --clear-order "<test>" --date YYYY-MM-DD [--json]`
- **The add, in order:**
  - Refuse when:
    - `known`;
    - there is no date in `choices.doc.date`;
    - a `disagrees` proposal is taken without `settle`;
    - a medication's `stop` is before its `start` (`'<name>: the stop date is before the start.'`);
    - a file of the same name and different bytes is in the documents source.
  - Note with `Undo`:
    - `record/confirmed.json`
    - `pipeline/docs_unique.json`
    - the saved text
    - the copied original
  - Copy the file to `originals.source('documents') or HOME`, under its own NFC name.
  - Save the text to `pipeline/txt/<name>.txt` (pdf) or `pipeline/ocr/<name>.txt` (ocr).
  - Append `[name, 1, pages, chars, first 70 characters]` to `docs_unique.json`.
  - Append the entry to `confirmed.json`:
    - `doc` comes from the choices.
    - `proposals` and `kept` come from the review.
    - `choices` and `text_source` are recorded.
    - `added` is today.
  - Run `pipeline/build2.py`, then `loaders/build_db.py record docfacts kept sources fts`.
  - On any failure, `Undo.restore()`, and the error carries the step's words, as for lab reports.
- **The JSON answer:**
  - `{"added": <number taken>, "file": name}`.
  - `known`, a missing date, an unsettled disagreement and the bad-stop error all come back as `{"error": ...}` with exit code 1.
- **`--clear-order`:**
  - Appends `{test, date, cleared: today}` to `cleared_orders`, then runs `build_db.py record sources fts`, undoing on failure.
  - An order that isn't open is refused with `'There is no open order for <test> on <date>.'`.
  - It answers `{"cleared": test}`.

- [ ] **Step 1: Write the failing tests**

```python
    def test_review_then_add_then_a_later_dose(self):
        with tempfile.TemporaryDirectory(prefix='read-doc-') as t:
            vault, person, code = self.person(t)
            day, kg = self.scale_day(vault); w = round(kg + 2, 1)
            pdf = self.pdf_of(t, self.prescription(day, w), 'receta')
            rc, rev = self.read(t, person, code, pdf, self.reading(day, w), '--review')
            ch = dict(doc=rev['doc'], choices=[dict(n=p['n'], take=True, **({'settle': 'on_file'} if p['compare'] == 'disagrees' else {})) for p in rev['proposals']])
            rc, j = self.add(t, person, code, pdf, rev, ch)
            self.assertEqual((rc, j.get('added')), (0, 9), j)
            db = sqlite3.connect(f'file:{vault}?mode=ro', uri=True); q = lambda s: db.execute(s).fetchall()
            self.assertEqual(q("SELECT dose FROM treatments WHERE name='Levothyroxine 25 µg'"), [('25 µg',)])
            self.assertEqual(q(f"SELECT name FROM treatments WHERE start='{day}'"), [('Ferrous sulfate 325 mg',)])
            self.assertEqual(q("SELECT kind FROM documents WHERE file='receta.pdf'"), [('Prescription',)])
            self.assertEqual(q(f"SELECT count(*) FROM vital_signs WHERE weight_kg={w}"), [(0,)])   # settled as on file
            self.assertEqual(dict(q("SELECT test, state FROM orders")), {'TSH': 'registered', 'Holter de 24 hrs': 'open'})
            db.close()
            rc, j = self.clear(person, code, 'Holter de 24 hrs', day)
            self.assertEqual((rc, j), (0, {'cleared': 'Holter de 24 hrs'}))
            self.assertNotEqual(self.clear(person, code, 'Holter de 24 hrs', day)[0], 0)
            # a later prescription at a new dose: the course on file ends the day before
            pdf2 = self.pdf_of(t, 'Receta médica. Fecha: 01/12/2026.\nLevotiroxina 50 µg en ayunas cada 24 h.', 'receta-2')
            r2 = dict(available=True, reason=None, chunks=[dict(ok=True, doc=dict(kind='prescription', date='2026-12-01', title='Receta médica'),
                      proposals=[dict(kind='medication', name='Levotiroxina', dose='50 µg', howOften='cada 24 h', quote='Levotiroxina 50 µg en ayunas cada 24 h')])])
            rc, rev2 = self.read(t, person, code, pdf2, r2, '--review')
            self.assertEqual(rev2['proposals'][0]['compare'], 'changes')
            rc, j = self.add(t, person, code, pdf2, rev2, dict(doc=rev2['doc'], choices=[dict(n=0, take=True)]))
            self.assertEqual(rc, 0, j)
            db = sqlite3.connect(f'file:{vault}?mode=ro', uri=True)
            self.assertEqual(db.execute("SELECT name, start, end, dose FROM treatments WHERE name LIKE 'Levothyroxine%' ORDER BY start").fetchall(),
                             [('Levothyroxine 25 µg', '2026-06-10', '2026-11-30', '25 µg'), ('Levothyroxine 50 µg', '2026-12-01', None, '50 µg')])
            db.close()
    def test_the_same_document_under_another_name_is_known(self):
        # add receta.pdf as above, copy it to otra.pdf, review otra.pdf
        self.assertEqual((j['known'], j['same_as']), (True, 'receta.pdf'))
        rc, j = self.add(t, person, code, other, j, ch); self.assertEqual(rc, 1); self.assertIn('already', j['error'])
    def test_a_stop_before_the_start_is_refused(self):
        # choices edit proposal 0 to fields {start: day, stop: '2026-01-01'}
        self.assertEqual(rc, 1); self.assertIn('the stop date is before the start', j['error'])
    def test_a_failed_add_changes_nothing(self):
        # as AddLabReport.test_a_failed_add_changes_nothing: build2.py replaced by one that exits with 'build2 broke on purpose';
        # record/, originals/, pipeline/txt and docs_unique.json are byte-identical afterwards, and the vault's fingerprint is unchanged;
        # with build2.py restored the add succeeds
```

`self.add(t, person, code, file, review, choices)` writes both to `t` and runs `--add --review --choices --json`. `self.clear(person, code, test, date)` runs `--clear-order`. The tests sketched with `#` comments are set up like the first test.

- [ ] **Step 2: Run them and see them fail**

Run: `python3 -I testvault/test_build.py ReadDocument 2>&1 | tail -3`
Expected: the four new tests FAIL (`--add` is not handled).

- [ ] **Step 3: Implement the add and `--clear-order`**

- [ ] **Step 4: Run all the tests**

Run: `python3 -I testvault/test_build.py 2>&1 | tail -3`
Expected: `OK` (31 earlier tests plus the new ones).

- [ ] **Step 5: Commit, push, open the PR**

```bash
git add loaders/read_document.py testvault/test_build.py
git commit -m "Add a read document's confirmed changes to the record, and clear an order"
git push -u origin document-reading
gh pr create --base main --title "Read a document into the record" --body "<what it adds, what was checked, and 🤖 Generated with [Claude Code](https://claude.com/claude-code)>"
```

Don't merge yet: the app side is tested against this branch.

---

### Task 9: Intake helper routes

**Files:**
- Modify: `server/src/intake.ts`
- Create: `test/documents.test.mjs`

**Interfaces:**
- Consumes: `read_document.py`'s review, add and clear answers (Tasks 7–8).
- Produces:
  - `POST /intake/document/review[?date=YYYY-MM-DD][&id=<uuid>]`
    - The body is the file, with `X-File-Name`.
    - Accepted when the content type is `application/pdf`, `image/jpeg`, `image/png` or `image/heic`, and the magic bytes match: `%PDF-`; `FF D8 FF`; `89 50 4E 47`; `ftypheic`, `ftypheix` or `ftypmif1` at offset 4. Up to 20 MB.
    - A new upload is kept in `UPLOADS/<id>/`, named by `safeName`, which is generalised to keep the real extension.
    - It runs `--review --json --reading <dir>/reading.json [--date]` and writes stdout to `<dir>/review.json`.
    - It answers `{id, ...review}` with status 200. A `needs: date` answer comes back with status 422 and the upload is kept; any other failure removes the upload.
    - With `id` and no body, it reviews that upload again, which is how a date chosen in the panel is used.
  - `POST /intake/document/add {id, doc, choices}`
    - It writes `<dir>/choices.json` and runs `--add --review <dir>/review.json --choices <dir>/choices.json --json`.
    - It shares the `adding` lock, answering 409 while a lab report or document is being added.
    - On 200 it removes the upload.
  - `POST /intake/orders/clear {test, date}` runs `--clear-order` and shares the lock.
  - All three answer 409 with the lab message's wording when the open vault isn't `health.sqlite`.
  - `run(o, script, file | null, args)` takes the script's path relative to the pipeline; the two lab routes pass `loaders/add_lab_report.py`.
  - Reviews get a 10-minute timeout.

- [ ] **Step 1: Write the failing test**

Model it on `test/intake.test.mjs`:
- Build Elena with `make.py`.
- Start `server/src/index.ts` with `VAULT_READER=fixed:<tmp>/reading.json`, writing a reading for `Receta médica. Fecha: 15/11/2026.\nLevotiroxina 25 µg en ayunas cada 24 h.\nHolter de 24 hrs.` with three proposals: levothyroxine, a Holter order, and one quote not in the text.
- Make the PDF with `cupsfilter`.

```js
test('a document is reviewed, added, and its order cleared', { skip }, async () => {
  const r = await upload(rxPdf, 'receta.pdf');
  assert.equal(r.status, 200, await r.clone().text());
  const rev = await r.json();
  assert.equal(rev.dropped, 1);
  assert.deepEqual(rev.proposals.map(p => [p.kind, p.compare]), [['medication', 'upgrades'], ['order', 'new']]);
  const add = await asJson('/intake/document/add', { id: rev.id, doc: rev.doc, choices: rev.proposals.map(p => ({ n: p.n, take: true })) });
  assert.equal(add.status, 200, await add.clone().text());
  const meds = await (await fetch(`${api}/api/medications`, { cache: 'no-store' })).json();
  assert.equal(meds.treatments.find(t => t.name === 'Levothyroxine 25 µg').dose, '25 µg');
  const st = await (await fetch(`${api}/api/studies`, { cache: 'no-store' })).json();
  assert.deepEqual(st.orders.map(o => [o.test, o.state]), [['Holter de 24 hrs', 'open']]);
  assert.equal((await asJson('/intake/orders/clear', { test: 'Holter de 24 hrs', date: '2026-11-15' })).status, 200);
  const again = await (await upload(rxPdf, 'otra.pdf')).json();
  assert.equal(again.known, true);
  assert.equal((await asJson('/intake/document/add', { id: again.id, doc: again.doc, choices: [] })).status, 422);
});
test('only PDFs and photos, only from the app', { skip }, async () => {
  assert.equal((await post('/intake/document/review', 'hello', { 'Content-Type': 'text/plain' })).status, 400);
  assert.equal((await post('/intake/document/review', 'x', { Origin: 'https://example.com' })).status, 403);
});
test('an unavailable reader leaves nothing behind', { skip }, async () => {
  // rewrite reading.json to {available: false, reason: 'Apple Intelligence is off', chunks: []}
  const r = await upload(rxPdf, 'receta3.pdf');
  assert.equal(r.status, 422);
  assert.match((await r.json()).error, /Apple Intelligence is off/);
  // no folder in tmpdir()/bitacora-intake holds receta3.pdf
});
```

Because the API reopens the vault after a rebuild, these checks read the API, as `intake.test.mjs` does after a lab add.

- [ ] **Step 2: Run it and see it fail**

Run: `cd ~/Claude/bitacora && eval "$(fnm env)"; fnm use 26 && node --env-file-if-exists=.env --test test/documents.test.mjs`
Expected: FAIL, because `/intake/document/review` answers 404.

- [ ] **Step 3: Implement the routes in `intake.ts`**

The test also needs the API additions from Task 10. Do Task 10's server part before running Step 4, or run only the route assertions first.

- [ ] **Step 4: Run all the app tests**

Run: `npm test 2>&1 | tail -5`
Expected: all pass, including `intake.test.mjs` (the lab routes are unchanged).

- [ ] **Step 5: Commit**

```bash
git add server/src/intake.ts test/documents.test.mjs
git commit -m "Intake helper: review and add a document, clear an order"
```

---

### Task 10: The API returns dose, orders and things to settle

**Files:**
- Modify:
  - `server/src/medications.ts:11-14`
  - `server/src/api.ts:97-100` (`/api/studies`)
  - `server/src/api.ts:160-182` (`/api/documents`)
  - `web/src/lib/api.ts`
- Test: `test/documents.test.mjs` (Task 9 asserts `dose` and `orders`); add an assertion for `settle`.

**Interfaces:**
- Produces:
  - In each `treatments[]` item: `dose: string | null` and `howOften: string | null`, read only when `cols_of` shows the columns. Use `v.has` plus a `PRAGMA table_info` check, so that an older vault still loads.
  - `/api/studies` gains `orders: {test, by, date, file, state, registeredBy, registeredOn}[]`, with open orders first, then by date descending; empty without the table.
  - `/api/documents` gains `settle: {kind, topic, onFile, document, file}[]` from `confirmed_conflicts`; empty without the table.
  - In `web/src/lib/api.ts`:
    - `DocProposal` (the proposal shape)
    - `DocReview` (the review answer plus `id`)
    - `DocChoice` (`{n, take, fields?, settle?}`)
    - `DocAdded` (`{added, file}`)
    - `Rx` gains `dose` and `howOften`.

- [ ] **Step 1: Add the `settle` assertion to `documents.test.mjs`**

```js
test('a hand edit that disagrees with a confirmed entry is listed to settle', { skip }, async () => {
  // after the first test's add: edit person/profile.json so a confirmed change no longer matches (as in the pipeline test), then
  // rebuild with build_db.py record (VAULT_HOME=person) and reopen through /intake/vaults/open
  const d = await (await fetch(`${api}/api/documents`, { cache: 'no-store' })).json();
  assert.equal(d.settle.length, 1);
});
```

For a conflict to be possible, the Task 9 fixture also needs a procedure proposal: add `Apendicectomía el 12/03/2009` to its text and reading.

- [ ] **Step 2: Run it and see it fail**

Run: `node --env-file-if-exists=.env --test test/documents.test.mjs`
Expected: FAIL (`settle` is undefined, and `dose` too if the earlier test runs).

- [ ] **Step 3: Implement the changes to the three endpoints and the types**

- [ ] **Step 4: Run the tests and the type checks**

Run: `npm test 2>&1 | tail -5 && npm run typecheck`
Expected: all pass, with no type errors.

- [ ] **Step 5: Commit**

```bash
git add server/src/medications.ts server/src/api.ts web/src/lib/api.ts test/documents.test.mjs
git commit -m "API: medication doses, open orders, and confirmed entries to settle"
```

---

### Task 11: The Add a document panel

**Files:**
- Create: `web/src/components/AddDocument.tsx`
- Modify: `web/src/screens/Records.tsx:39-41` (the Documents PageHead), and add styles to the stylesheet that holds `AddLabReport`'s classes.

**Interfaces:**
- Consumes: `DocReview`, `DocProposal`, `DocChoice` and `DocAdded` (Task 10), and the routes from Task 9.
- **Steps**, following `AddLabReport.tsx`, including its `run` counter and abort handling:
  - `choose`
  - `reading`, showing "Reading <name>… (about half a minute)"
  - `review`
  - `date`: the document gives no date, so the panel asks for one and re-reviews with `?id=&date=`
  - `adding`
  - `done`
  - `error`
- **The file input** accepts `.pdf,.jpg,.jpeg,.png,.heic`.
- **A lab report:** a `{lab: true}` answer shows "This is a lab report. Add it from Labs." with a link to `/labs`.
- **The review**, laid out as the spec's sketch:
  - A header with the document's kind, date (editable; changing it re-reviews with `?id=`), author and title.
  - Groups in the order Medications, Conditions, Surgeries and procedures, Vitals, Ordered (not registered), To settle; each row a checkbox, `says`, and the quote in a muted line.
  - Rows are ticked by default.
  - Each row has an "Edit" toggle with the kind's fields as inputs. Dates use `type="date"`. A stop date before the start disables Add to record and shows "The stop date is before the start."
  - To settle rows have two radio buttons, "Use <document value>" and "Keep <on-file value>", with neither chosen; Add to record stays disabled until each ticked one is chosen.
  - "N more lines were read but not used (notes and findings) ▸" expands `kept`.
  - When `unread.parts > 0`: "N of M parts could not be read."
  - When `dropped > 0`: "N things read weren't found in the document's text and were left out."
  - When `known`: "Already in the vault as <same_as>." and no Add to record.
  - Buttons: Add to record and Cancel.
- **Done:** "Added to the record: N changes." The `useApi` data is refreshed the way AddLabReport does it.

- [ ] **Step 1: Write the component and place it in the Documents PageHead**

- [ ] **Step 2: Type-check**

Run: `npm run typecheck`
Expected: no errors.

- [ ] **Step 3: Check it in the app**

- Start the app via the preview's `bitacora-web` and `bitacora-api` (`.claude/launch.json`). The API needs `VAULT_READER=fixed:<path>` in its environment and a test vault opened through Vaults; never add to Carlos's own vault in this step.
- Open Documents, choose the Task 9 prescription PDF, and check:
  - the groups, the quotes, a To settle row blocking the add until chosen, the date re-review, and the done message
  - the course on Medications
- Take a screenshot.

- [ ] **Step 4: Commit**

```bash
git add web/src/components/AddDocument.tsx web/src/screens/Records.tsx web/src/*.css
git commit -m "Documents: add a document and confirm what it adds to the record"
```

---

### Task 12: Doses, orders and things to settle on screen

**Files:**
- Modify: `web/src/screens/Medications.tsx` (the course rows in the current list and in History) and `web/src/screens/Records.tsx` (`Studies` at 123, `Documents` at 52)

**Interfaces:**
- Consumes: `Rx.dose` and `Rx.howOften`, `StudiesData.orders`, and `DocsData.settle` (Task 10).
- **Medications:** when a course has a dose, show it after the name as `· 25 µg, cada 24 h`, but not when the name already ends with that dose. Courses without one show as today.
- **Studies:**
  - Under the studies table, a section "Ordered, not registered" lists the open orders (test, ordered by, date, document link), each with a "Clear" button that posts `/intake/orders/clear` and refreshes the list.
  - Registered and cleared orders are listed below it, collapsed, with their state.
  - With no orders, the section is not shown.
- **Documents:** when `settle` is non-empty, a short "To settle" list above the documents shows each pair: "<topic>: your record says <onFile>, <document file> says <document>". There's no action: settling is done by editing the record.

- [ ] **Step 1: Implement the three changes**

- [ ] **Step 2: Type-check and test**

Run: `npm run typecheck && npm test 2>&1 | tail -5`
Expected: no errors, and all tests pass.

- [ ] **Step 3: Check it in the app on the test vault**

Check that:
- Medications shows the dose.
- Studies lists the Holter order, Clear works, and the order moves to the collapsed list.
- After the hand edit from Task 10, Documents shows one To settle pair.

Take a screenshot of each.

- [ ] **Step 4: Commit and open the PR**

```bash
git add web/src/screens/Medications.tsx web/src/screens/Records.tsx
git commit -m "Show medication doses, open orders and entries to settle"
git push -u origin document-reading
gh pr create --base main --title "Read a document into the record" --body "<summary, checks run, the pipeline PR it needs, and 🤖 Generated with [Claude Code](https://claude.com/claude-code)>"
```

---

### Task 13: Apple's model on real documents (manual)

**Files:** none changed, unless the prompt needs tuning in `pipeline/read/reader.swift`. Commit any tuning on the pipeline branch.

- [ ] **Step 1: Run reviews only, on three of Carlos's documents, without `VAULT_READER`**

Use a prescription photo, the emergency note, and an imaging report, all from `~/Claude/HealthDatabase/originals/documents` or `imaging`. A review changes nothing:

```bash
cd ~/Claude/HealthDatabase && VAULT_HOME=$PWD python3 -I ~/Claude/vault-pipeline/loaders/read_document.py "<file>" --review --json > ~/Claude/HealthDatabase/logs/read-<name>.json
```

Expected: exit 0 (or a `needs: date` answer) within about a minute for each.

- [ ] **Step 2: Compare each review with that document's hand extract in `pipeline/extract/docs/`**

Note, for each document:
- the proposals that match the hand facts
- those missing
- those dropped by the quote check
- the wrong ones that survived the check

Write the notes to `~/Claude/HealthDatabase/logs/read-check-2026-11.md`.

- [ ] **Step 3: Tune the prompt if a pattern repeats, re-run Step 1, then commit**

```bash
cd ~/Claude/vault-pipeline && git add pipeline/read/reader.swift && git commit -m "Tune the reading prompt on three real documents" && git push
```

- [ ] **Step 4: Report the findings to Carlos before either PR is merged**

Merging needs his yes.
