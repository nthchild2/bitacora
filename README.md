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

Bitácora names the kit at a tag (`"vault-kit": "git+https://github.com/nthchild2/vault-kit.git#v0.2.0"` in `web/package.json` and `server/package.json`), so it only changes when that tag is moved to a newer one. To try a change to the kit before it is tagged, point both lines at the local folder (`file:../../vault-kit`) and follow "Use it in an app" in the kit's README.

- **API server:** `server/`, on 127.0.0.1:4317, built on the kit's server core (`vault-kit/server`). It opens the vault read-only. On first run, and whenever the vault file changes, it builds a cache of daily summaries in `~/.bitacora/cache/`, outside the vault. That takes a few seconds.
- **Web app:** `web/`, built with Vite, React and TypeScript on the kit's shell, controls and charts (`vault-kit/ui`). Charts are hand-built SVG using d3 scales.
- **Scans in 3D.** Where a vault lists original scan files (`dicom_files`), Imaging offers a 3D view for CT, MR and PET series with at least 40 slices that are no thicker than 2.5 mm, or no thicker than twice their pixel size: three planes with a linked crosshair, and a block you can turn and cut. The server reads the original slices from the folder the vault's paths are relative to, on a background thread so other screens keep answering, averages them down by whole-number factors where the block would be too large, and keeps the result in `~/.bitacora/cache/volumes/` (30 to 110 MB per series). Series with thicker or fewer slices stay slice-only, because 3D would have to invent what lies between them. A scan with no slice pictures of its own still gets a card that opens its 3D view.
- **Nothing leaves the computer, with one exception you switch on.** On Workouts, "Street map" draws a route over streets. The map images for the area shown are fetched from OpenStreetMap through the API server the first time and kept in `~/.bitacora/cache/tiles/`, so OpenStreetMap learns which map squares were asked for. It is off until you switch it on, and off again when you switch it off.

## Screens

| Screen | Status |
|---|---|
| Today | Pinned measures with 7-day averages and trends, what to act on, latest lab panel, data coverage |
| Compare | Any measures on aligned lanes over one time axis. Medication and care rows, a shared hover readout, drag to zoom, smoothing, saved views, a table view |
| Labs | Every test on every draw, coloured against the range printed on its report. Results in words. Each cell opens its source report |
| Timeline, Medications, Sleep, Heart, Insights, Imaging, Records, Visit prep | Next |

## Design rules

The rules every screen follows are in the kit's [DESIGN.md](https://github.com/nthchild2/vault-kit/blob/main/DESIGN.md). In short:

- Colours are roles. The neutral ones (page, card, text, brand, status, the eight series colours) are defined in the kit's `styles/tokens.css`; the health roles (a colour for heart, sleep, breathing, movement, body and labs, the sleep stages, the hero block) are defined in `web/src/ui.css`. Light and dark are each chosen, not inverted. The eight series colours pass the colour-blindness checks in both modes.
- No dual axes. Measures with different units go on separate lanes that share the time axis.
- A colour follows its measure, never its position, so removing one series doesn't repaint the others.
- Out-of-range always pairs colour with ▲/▼ and a word.
- Every chart has a table equivalent.

## Vault format (current)

The API expects the tables produced by the import pipeline: `records` (Apple Health), `cpap_sessions`, `cpap_nights` and `cpap_str`, `results` and `labs`, `treatments`, `events`, `followups`, `profile`, `doc_meta`, `doc_facts` and `documents`. A missing table simply means that part of the app shows nothing.
