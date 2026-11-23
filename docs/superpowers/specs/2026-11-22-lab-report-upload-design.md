# Add a lab report from the app — design

Approved 22 November 2026. Plan step 6.1, app side, for lab reports.

## Intent

The person adds a lab report PDF to their own vault from Bitácora, instead of running the pipeline's `add_lab_report.py` by hand. They see what will be read before anything changes, then confirm. This is the first write path from the app, and the first piece of "upload and parse".

## Goals

- From the Labs screen: choose a PDF, see a review (sample date, each value read with the line it came from, lines that look like results but match no test), confirm, and see the new values.
- The sample date can be corrected before adding.
- A report already in the vault is reported, not added twice.

## Non-goals (for now)

- Apple Health, CPAP or Google Fit exports, and building a new person's vault.
- Scanned PDFs (no text layer).
- Adding wordings to the lab catalogue from the app. Unmatched lines are shown; the catalogue is edited by hand.
- Hosting, accounts.

## Anti-goals

- The read-only API server must stay read-only. It never writes, and the shared kit (vault-kit) is not changed.
- Nothing leaves the computer. No request from another website can trigger an upload.
- A half-added report. The pipeline's command either adds everything or refuses.

## Approaches

| | Approach | Trade-off |
|---|---|---|
| **A (picked)** | A small local intake helper inside Bitácora's server process, on its own port, separate from the read-only API. It saves the upload to a temporary file and runs the pipeline's `add_lab_report.py`: once to review, once with `--add` when the person confirms. | A second port and a proxy entry. The read-only promise of the API stays true, and the pipeline keeps all the logic. |
| B | Make vault-kit's `serve()` accept uploads. | Changes a kit another viewer shares, and breaks its read-only rule. |
| C | The app only shows the command to copy. | Not an upload from the app. |

## Design

- **Intake helper** (`server/src/intake.ts`), started by `server/src/index.ts` only when `VAULT_PIPELINE` names the pipeline folder. Listens on 127.0.0.1, port `INTAKE_PORT` (default 4318). The web app reaches it through Vite's proxy at `/intake`.
  - `POST /intake/lab-report/review` with the PDF as the body (`Content-Type: application/pdf`), optional `?date=YYYY-MM-DD`. Answers the review as JSON, with an id for the uploaded file.
  - `POST /intake/lab-report/add` with `{ id, date }`. Runs the add, answers how many results came in. One add at a time.
  - Guards: only `application/pdf` bodies that start with `%PDF-`, at most 20 MB; only requests whose `Origin` is the app on 127.0.0.1 or localhost (a non-simple content type also makes browsers refuse cross-site posts); uploaded files live in a temporary folder and are removed after adding or after 30 minutes.
  - Runs `python3 -I $VAULT_PIPELINE/loaders/add_lab_report.py <file> --json [--date] [--add]` with `VAULT_HOME` set to the vault's folder.
- **Pipeline:** `add_lab_report.py --json` prints the review (and the add's result) as JSON; `extract.py --show --json` gives it the values read and their lines.
- **Web:** an "Add a lab report" button on the Labs screen opens a panel: choose file → review (date field, values read, lines not read) → "Add to vault" → progress → done. After adding, it waits until the API serves the new report (the API reopens the vault once the file has been still for a few seconds), then reloads the Labs data.
- **Tests:** in `test/vaults.test.mjs`, on the made-up person: make a PDF (macOS `cupsfilter`), review it, add it, and check the new values through the API; skipped without `cupsfilter`. The pipeline's own tests cover `--json`.

## Left to the builder

Exact panel layout and wording, within the kit's existing controls; how long to wait for the API to reopen the vault.
