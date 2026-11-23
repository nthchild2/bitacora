# Add a lab report from the app — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From the Labs screen, a person picks a lab report PDF, sees what will be read, and adds it to their vault.

**Architecture:** The pipeline's `add_lab_report.py` gains a `--json` mode. Bitácora's server process starts a separate intake helper (its own port, POST only) that saves the upload to a temporary folder and runs that command, once to review and once to add. The web app reaches it through Vite's proxy at `/intake`, and the read-only API stays as it is.

**Tech Stack:** Python 3.14 (pipeline, `-I`), Node 26 running TypeScript directly (server), React 19 + Vite (web), `node:test` (Bitácora tests), `unittest` (pipeline tests), macOS `swift` and `cupsfilter` (PDF text and test PDFs).

**Spec:** `docs/superpowers/specs/2026-11-22-lab-report-upload-design.md`

## Global Constraints

- The API server stays read-only; vault-kit is not changed.
- Intake helper: 127.0.0.1 only, port `INTAKE_PORT`, default `4318`; started only when `VAULT_PIPELINE` is set.
- Uploads: `Content-Type: application/pdf`, body starts with `%PDF-`, at most 20 MB (20 × 1024 × 1024 bytes).
- Requests with an `Origin` header are accepted only from `http://127.0.0.1[:port]` or `http://localhost[:port]`.
- Uploaded files live under `os.tmpdir()/bitacora-intake/` and are removed after a successful add or after 30 minutes.
- One add at a time.
- The helper runs `python3 -I $VAULT_PIPELINE/loaders/add_lab_report.py <file> --json [--date YYYY-MM-DD] [--add]` with `VAULT_HOME` set to the folder of `VAULT_DB`.
- App text is English, like every other screen. Server code is erasable TypeScript (Node runs `src/*.ts` directly: no enums, namespaces or parameter properties).
- Pipeline work goes on branch `lab-names-in-catalogue` of `HealthDatabase/health-data`; Bitácora work on a new branch `lab-report-upload`.

## Review Focus

- A report with no "Fecha Toma": the review asks for the date instead of failing (pipeline test in Task 1, server test in Task 2).
- A scan with no text: a clear message, nothing saved (Task 2 test with a text-less PDF).
- The same report twice: the review says it is already in the vault, and add is refused (Task 2 test).
- A wrong or oversized file, or a post from another website's origin: 400 / 413 / 403 (Task 2 tests).
- After adding, the API serves the new values only once it reopens the vault: the panel waits for them before reloading (Task 3, checked in the browser in Task 4).

---

### Task 1: `--json` for the review and the add (pipeline)

**Files:**
- Modify: `HealthDatabase/health-data/pipeline/labs/extract.py` (the `--show` block)
- Modify: `HealthDatabase/health-data/loaders/add_lab_report.py`
- Test: `HealthDatabase/health-data/testvault/test_build.py` (class `AddLabReport`)

**Interfaces:**
- Produces, on stdout, one JSON object, exit code 0:
  - review: `{"name": str, "pages": int, "date": "YYYY-MM-DD", "known": bool, "read": [{"key": str, "test": str, "value": float, "raw": str, "unit": str|null, "lo": float|null, "hi": float|null, "line": str}], "unmatched": [str]}`
  - add: the same object plus `"added": int` (results in the vault from that file)
- On failure: `{"error": str}` and exit code 1; when only the sample date is missing, `{"error": str, "needs": "date"}`.
- `extract.py <sp> --show <file>... --json` prints `{file: {"date": str, "read": [...as above...], "unmatched": [str]}}`.

- [ ] **Step 1: Write the failing tests** in `AddLabReport`: `test_json_review_and_add` runs the review with `--json` and asserts `sorted(r['key'] for r in j['read']) == ['chol', 'ferritin', 'hdl', 'insulin']`, `j['date'] == '2026-11-15'`, `j['known'] is False`, `j['unmatched'] == ['MIOGLOBINA 30.0 ng/mL 0.0 - 70.0']`, and each `read` item's `line` is the report line; then `--add --json` gives `j['added'] == 4`; then a report text without the "Fecha Toma" line gives exit 1 and `j['needs'] == 'date'`.
- [ ] **Step 2: Run** `QUIET=1 python3 -I testvault/test_build.py AddLabReport -v` — expected FAIL (no `--json`).
- [ ] **Step 3: Implement** `--json` in `extract.py` (collect `read` items with the line, print the object instead of the text) and in `add_lab_report.py` (pass `--json` to the extractor, print the review object, the add object with `added`, and every `SystemExit` message as `{"error"}` with exit 1; the date message carries `"needs": "date"`). Text output without `--json` stays as it is.
- [ ] **Step 4: Run** the whole suite `QUIET=1 python3 -I testvault/test_build.py` — expected all tests OK.
- [ ] **Step 5: Commit** on `lab-names-in-catalogue`: "Give add_lab_report a JSON mode for the app".

### Task 2: The intake helper (Bitácora server)

**Files:**
- Create: `server/src/intake.ts`
- Modify: `server/src/index.ts` (start it), `web/vite.config.ts` (proxy `/intake` to `process.env.BITACORA_INTAKE ?? 'http://127.0.0.1:4318'`)
- Test: `test/intake.test.mjs`; modify `test/vaults.test.mjs` to pass `INTAKE_PORT` = a free port to the servers it starts

**Interfaces:**
- Consumes: Task 1's JSON.
- Produces: `export function startIntake(o: { pipeline: string; vaultDir: string; port: number }): import('node:http').Server`
  - `POST /intake/lab-report/review[?date=YYYY-MM-DD]`, header `X-File-Name` (the chosen file's name, reduced to a safe basename ending `.pdf`), body the PDF → 200 `{ id: string, ...review }`; 400 not a PDF; 413 over 20 MB; 403 bad Origin; 422 `{ error, needs? }` from the pipeline.
  - `POST /intake/lab-report/add` with JSON `{ id: string, date: string }` → 200 `{ ...add }`; 404 unknown or expired id; 409 `{ error }` while another add runs; 422 `{ error }` from the pipeline (e.g. already in the vault).
  - Anything else → 404.

- [ ] **Step 1: Write the failing test** `test/intake.test.mjs` (skipped without `VAULT_PIPELINE` or `cupsfilter`): builds the made-up person with `make.py` into a temporary folder; starts `server/src/index.ts` with `VAULT_DB`, `VAULT_PIPELINE=<folder>/code`, free `PORT` and `INTAKE_PORT`, temporary `BITACORA_CACHE`; makes `report.pdf` and an empty-text PDF with `cupsfilter` (the Task 1 report text, blank lines between lines). Assertions:
  - review from `Origin: http://127.0.0.1:5173` → 200, the four keys, date `2026-11-15`
  - same post from `Origin: https://example.com` → 403; a body `hello` → 400; 21 MB starting `%PDF-` → 413; the text-less PDF → 422 with an `error`
  - add `{id, date}` → 200, `added === 4`; then `/api/labs` (polled up to 60 s) has a point with `source_file === 'report.pdf'` and `value === 80` for `ferritin`
  - reviewing the same file again → `known === true`; adding it → 422
- [ ] **Step 2: Run** `node --env-file-if-exists=.env --test test/intake.test.mjs` — expected FAIL (connection refused on the intake port).
- [ ] **Step 3: Implement** `startIntake` with `node:http` (read the body with a running byte count against the limit; `crypto.randomUUID()` ids; files at `tmpdir()/bitacora-intake/<id>/<name>`; a sweep of entries older than 30 minutes on each request; `child_process.execFile('python3', ['-I', …, '--json', …], { env: { ...process.env, VAULT_HOME: vaultDir }, timeout: 10 min, maxBuffer: 10 MB })`; a module-level busy flag around add). In `index.ts`, call it after `serve` when `VAULT_PIPELINE` is set, with `vaultDir = dirname(resolve(VAULT_DB))` and `port = Number(process.env.INTAKE_PORT ?? 4318)`, and log its address. Add the proxy entry. Give `vaults.test.mjs`'s servers their own `INTAKE_PORT`.
- [ ] **Step 4: Run** `npm test` — expected the intake test and the existing vault tests pass.
- [ ] **Step 5: Commit** on `lab-report-upload`: "Add a local intake helper that takes a lab report PDF".

### Task 3: "Add a lab report" on the Labs screen (web)

**Files:**
- Create: `web/src/components/AddLabReport.tsx`
- Modify: `web/src/screens/Labs.tsx` (the button in the `PageHead` of the normal and the empty state), `web/src/lib/api.ts` (types `LabReview`, `LabAdded`), `web/src/screens.css` (panel styles, if the kit's classes don't cover it), `README.md` (a short "Add a lab report" section), `docs/plan.md` (6.1 app side: lab reports done)

**Interfaces:**
- Consumes: Task 2's endpoints at `/intake/lab-report/review` and `/intake/lab-report/add`.
- Produces: `export function AddLabReport(): JSX.Element` — a button "Add a lab report"; a hidden `<input type="file" accept="application/pdf">`; a panel with states choose → reviewing → review (date input, values read with their lines, lines not read, "Add to vault" / "Cancel"; "Already in your vault" when `known`) → adding ("Adding… this takes about a minute") → done ("Added N results") or error (the message; a date field when `needs === 'date'`, which reviews again with `?date=`). After `done`, poll `fetch('/api/labs', { cache: 'no-store' })` every 2 s up to 90 s until a point has `source_file === name`, then `location.reload()`.

- [ ] **Step 1: Run** `npm run build -w web` — baseline passes.
- [ ] **Step 2: Implement** the component, the types, the two `PageHead` placements, and the docs.
- [ ] **Step 3: Run** `npm test` — expected the web build typechecks and every screen still opens on both test vaults.
- [ ] **Step 4: Commit** on `lab-report-upload`: "Add a lab report from the Labs screen".

### Task 4: Check it in the app

- [ ] **Step 1:** Run Bitácora on a copy of the made-up person (a `bitacora-testvault` entry in the session's launch file, with `VAULT_DB`, `VAULT_PIPELINE` and `BITACORA_CACHE` pointing at the temporary copy), open Labs, put a made-up PDF into the file input, review, correct nothing, add, and see the new values after the reload. Screenshot.
- [ ] **Step 2:** Run it on the person's own vault and review the lab report it already holds: the panel says it is already in the vault. Cancel. Nothing is added to the real vault.
- [ ] **Step 3:** `npm run test:own` — expected pass. Restart the person's usual instance.
