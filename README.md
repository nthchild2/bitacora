# Bitácora

Personal health records: raw data, compared and explained. Local-first, and private.

The app reads a **vault**: one person's health database, built by the import pipeline, plus their archived originals. The app never writes to the vault, and this repository holds no personal data.

## Run it

You need Node 26, and access to [vault-kit](https://github.com/nthchild2/vault-kit), the private repository that holds the design and the server core Bitácora shares with other viewers. `npm install` fetches it at a fixed version and builds it.

```bash
npm install
```

```bash
echo 'VAULT_DB=/path/to/vault/health.sqlite' > .env
```

```bash
npm run dev
```

Then open http://127.0.0.1:5173.

Bitácora names the kit at a tag (`"vault-kit": "git+https://github.com/nthchild2/vault-kit.git#v0.3.0"` in `web/package.json` and `server/package.json`), so it only changes when that tag is moved to a newer one. To try a change to the kit before it is tagged, point both lines at the local folder (`file:../../vault-kit`) and follow "Use it in an app" in the kit's README.

- **API server:** `server/`, on 127.0.0.1:4317, built on the kit's server core (`vault-kit/server`). It opens the vault read-only. On first run, and whenever the vault file changes, it builds a cache of daily summaries in `~/.bitacora/cache/`, outside the vault (`BITACORA_CACHE` names another folder). That takes a few seconds.
- **Web app:** `web/`, built with Vite, React and TypeScript on the kit's shell, controls and charts (`vault-kit/ui`). Charts are hand-built SVG using d3 scales.
- **Scans in 3D.** Where a vault lists original scan files (`dicom_files`), Imaging offers a 3D view for CT, MR and PET series with at least 40 slices that are no thicker than 2.5 mm, or no thicker than twice their pixel size: three planes with a linked crosshair, and a block you can turn and cut. The server reads the original slices from the folder the vault's paths are relative to, on a background thread so other screens keep answering, averages them down by whole-number factors where the block would be too large, and keeps the result in `~/.bitacora/cache/volumes/` (30 to 110 MB per series). Series with thicker or fewer slices stay slice-only, because 3D would have to invent what lies between them. A scan with no slice pictures of its own still gets a card that opens its 3D view.
- **Nothing leaves the computer, with one exception you switch on.** On Workouts, "Street map" draws a route over streets. The map images for the area shown are fetched from OpenStreetMap through the API server the first time and kept in `~/.bitacora/cache/tiles/`, so OpenStreetMap learns which map squares were asked for. It is off until you switch it on, and off again when you switch it off.

## Tests

```bash
npm test
```

The tests open every screen on two test vaults that the vault pipeline builds: a made-up person with realistic data, and a person with no data at all. For each, they start the API server on it, ask every request the screens make, and open every screen in headless Chrome. A request that fails, or a screen that crashes or shows nothing, fails the test. They also build the web app, which typechecks it. A run takes about 30 seconds.

They need the pipeline's folder, which holds `testvault/make.py`, named in `.env`:

```bash
echo 'VAULT_PIPELINE=/path/to/vault-pipeline' >> .env
```

`npm run test:own` also opens every screen on the vault named by `VAULT_DB`, using its usual cache. The tests write nothing outside a temporary folder except `web/dist`. Chrome is looked for in `/Applications`; set `CHROME` to its path elsewhere, or the screen checks are skipped.

## Add a lab report

On Labs, "Add a lab report" takes a PDF, shows the values it read (each as the vault would store it, with the line it came from), the lines it skipped or did not read, and adds them to the vault once you confirm the sample date. A value another report of the same date already gave is shown as not added, and a report already in the vault, under any name, is not added again. It only takes PDFs that have text, not scans, and results in words, such as urinalysis or serology, are not read yet. A second local server, the intake helper, does the work by running the pipeline's `add_lab_report.py`. It needs `VAULT_PIPELINE` in `.env` (see Tests), listens on 127.0.0.1:4318 (`INTAKE_PORT` changes it), and starts with `npm run dev`. The read-only API on 4317 is unchanged; it reopens the vault by itself a few seconds after the file changes.

Vaults (in Records) starts a new person's vault from their exports: the zip the Health app makes, a ResMed CPAP card zipped, and the zip a Google Takeout makes with Fit. Each file is uploaded and checked on its own, then the same intake helper runs the pipeline's `intake.py` in the background and the page follows it. The new vault lives in its own folder under `~/.bitacora/vaults/` (`BITACORA_VAULTS` names another), with the files kept as given. Vaults also opens any of them, and a line at the top of every screen leads back to yours. The vault `VAULT_DB` names is the one that opens at every start; nothing else is remembered across a restart.

## Screens

| Screen | What it shows |
|---|---|
| Home | The latest night on record from the watch or the machine, with its sleep stages, mask time and breathing events (a part with nothing recorded that night shows empty), the pinned measures for a week, month or year, what needs attention (worked out from the lab results by fixed rules and shown with the lines behind it, beside the hand-written notes), the latest labs outside their range, and what is being taken now |
| Trends | Any measures on separate lanes over one time axis, with treatment and event rows above them. A shared hover readout, drag to zoom, daily readings with an optional running average, saved views, and a table view |
| Timeline | The whole record as a strip to move along, every entry beside what surrounded it, documented and reported apart |
| Replay | The record played forward visit by visit: lab results, body measures and devices, and results outside their range |
| Insights | What changed against the 90 days before or a year ago, measures that move together, year against year, and tests not repeated in over a year |
| Sleep | Stages per night and by month, every night on a clock or a calendar, one night breath by breath, blood oxygen, the sleep test and the breathing machine with its settings |
| Heart | Blood pressure, heart rate by hour and month, still and moving, readings from visits, what the watch flagged, ECG recordings and a day beat by beat |
| Body | Body composition, glucose meter readings, and sound around you |
| Mind | Treatment and sessions over time, health searching and its themes, quiet hours at night against measured sleep, the person’s own words, and what an insurer excluded |
| Workouts | Every workout by kind and source, and one workout with its route, optionally over a street map |
| Activity | Goals met per day and by month, hours stood by time of day, and a day from the fitness band |
| Labs | Every test on every draw by panel, coloured against the range printed on its report, results in words, and each result linked to its source report |
| Medications | Every treatment on a shared time axis, equipment, reported effects, what documents say, and what was bought |
| Imaging | Every scan and its report, slice by slice, and a 3D view for series fine enough to build one |
| Documents | Documents with their facts and full text, studies, appointments, insurance, the person’s notes and open questions, and every source of the record |
| Profile | Conditions, background, surgeries, devices, care team and contacts, each marked with how it is known |
| All data | Every table and view in the vault, any page of any one, and which tables no screen shows yet |
| Visit prep | One page with what matters for an appointment, ready to print, with the same calculated and hand-written notes to raise |

## Design rules

The rules every screen follows are in the kit's [DESIGN.md](https://github.com/nthchild2/vault-kit/blob/main/DESIGN.md). In short:

- Colours are roles. The neutral ones (page, card, text, brand, status, the eight series colours) are defined in the kit's `styles/tokens.css`; the health roles (a colour for heart, sleep, breathing, movement, body and labs, the sleep stages, the hero block) are defined in `web/src/ui.css`. Light and dark are each chosen, not inverted. The eight series colours pass the colour-blindness checks in both modes.
- No dual axes. Measures with different units go on separate lanes that share the time axis.
- A colour follows its measure, never its position, so removing one series doesn't repaint the others.
- Out-of-range always pairs colour with ▲/▼ and a word.
- Every chart has a table equivalent.

## Vault format (current)

The API expects the tables produced by the import pipeline: `records` (Apple Health), `cpap_sessions`, `cpap_nights` and `cpap_str`, `results` and `labs`, `treatments`, `events`, `followups`, `profile`, `doc_meta`, `doc_facts` and `documents`. A missing table simply means that part of the app shows nothing.
