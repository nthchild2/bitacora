# Read a document into the record — design

Approved 25 November 2026. Reviewed by a builder check; Carlos answered how later documents and doses work. Plan step 6.2, document reading with review.

## Intent

A person adds a medical document to their vault from Bitácora: a clinical note, a prescription, an imaging or procedure report, a photo of a paper. The app reads it, proposes what it adds to the record, and the person confirms. Once confirmed, the record itself changes: conditions, medications, vitals, surgeries. The judgment calls that took days for the first vault should feel like minutes of confirming.

**The point is the record, not the paper trail.** A confirmed fact updates the screens a person uses (Profile, Medications, Heart, Timeline). Tracing a fact back to its document stays possible, but it is not what the feature shows first, and the review is not framed as "this document says…".

**Why now:** the first vault's exports can now be rebuilt in the app (6.1). Everything that came from documents still needs a person and a working session. This is the step the plan says decides whether the product works.

**Who it's for, for now:** Carlos, adding new documents to his own vault, which is already built. Nothing is released to anyone else soon. Re-reading his 205 documents is not the goal; they are already in the record.

## Goals

- From the Documents screen: add a PDF or a photo, wait while it is read, then see a short list of proposed changes to the record, each with the words it came from. Confirm all, some, or edit one, and the record changes.
- Free, local and slow is fine. Reading uses Apple's on-device model; no account, no key, no cost.
- A model only where it is needed. Text comes from the PDF itself or from Apple's text recognition. Lab reports go the existing rule-based way (`add_lab_report.py`), with no model.
- Nothing proposed that isn't in the document: every proposal carries a quote, and a proposal whose quote is not found in the document's text is not shown.
- A later document that differs from what's on file is read as a change over time, never written over silently: a different dose ends the course on file and starts a new one on the document's date; a stopped medicine prescribed again is a restart; a condition on file as past that a later note calls active "came back". These are shown as changes to tick, like anything new.
- Only a real disagreement goes to "To settle": the document's date falls inside what's on file and says something different about that time.
- A test ordered in a document is kept as "ordered, not registered" until a result arrives. It does not go into Needs attention.

## Non-goals (for now)

- Adding conditions, medications or surgeries by hand from the app. Wanted (the guided flow after sign-up is one way, and the screens should also let a person add them directly), but it is its own piece of work. This design leaves room for it: hand-added and document-read entries end up in the same place.
- Re-reading the first vault's documents, or onboarding someone else's 200 documents at once.
- Findings, recommendations and notes as first-class record entries. They are kept with the document (as `doc_facts` are today) and can be searched, but they don't change any screen.
- Feeding Needs attention from documents (orders with nothing after, recommendations).
- Choosing where a person's documents may go (another device, an online model). Not decided, not needed yet.
- Scanned PDFs with no text layer beyond what the existing text recognition already handles.

## Anti-goals

- A fact on a screen that the document doesn't say. The quote check and the person's yes are both required.
- A silent overwrite of something the person told us or confirmed earlier.
- A review that reads like the document: a long list of everything in it. The review is a short list of changes to the record.
- The read-only API server writing. Writes go through the intake helper and the pipeline, as for lab reports and exports.

## Constraints

- **Apple's on-device model** (FoundationModels, macOS 26+, Apple Intelligence on). Checked on this Mac (M2 Pro, macOS 27.2.1): available, 8,192-token context, about 7 seconds for a one-page note.
  - The default safety filter refuses ordinary medical text ("may contain sensitive or unsafe content"). It must be created with `guardrails: .permissiveContentTransformations`, which is meant for extracting from text the person supplies.
  - It is weak: on an emergency-note photo it read the vitals correctly and also turned text-recognition noise into "findings". The quote check removes some of that; the review removes the rest. Long documents are read a page or a chunk at a time.
  - Swift only. The pipeline already has Swift scripts (text recognition, PDF rendering), so a small Swift reader called from Python fits.
- The reader is one replaceable part: the same input (a document's text) and output (proposals with quotes), so swapping in a local open model or Claude later is a setting.
- Everything runs on the Mac, through the intake helper (`server/src/intake.ts`) and the pipeline, like lab reports.
- The vault is rebuilt from the record, so confirmed changes must live in the record (the pipeline's `record/` folder), not only in `health.sqlite`.

## Approaches

| | Reader | Trade-off |
|---|---|---|
| **A (picked)** | Apple's on-device model | Free, nothing to install, private. The weakest reader, small context, needs the permissive safety setting. Fine for one person's new documents, with the quote check and review catching its mistakes. |
| B | An open model run locally with Ollama (Qwen or Gemma, 7–12 billion parameters) | Free, clearly better reading, one install and a 5–8 GB download, tens of seconds a document. |
| C | Google's free Gemini tier | Best reading of the three and fast, but needs a key the person creates, has daily limits, and Google may train on what is sent. |

Carlos picked A: his vault is already built, nothing is going to production soon, and free and local is enough for the MVP. The reader is written to be swapped, so B, C or Claude stay a setting away.

## Design

### What a person sees

On Documents, "Add a document". Choose a PDF or a photo (JPEG, PNG, HEIC).

```
Reading Receta Dr Vela 2026-11-20.jpg…  (about half a minute)

Receta Dr Vela · prescription · 20 Nov 2026 · Dr. Vela Vizcaíno, cardiology

Medications
  [x] Start bisoprolol 2.5 mg, once a day            "Bisoprolol 2.5 mg 1 tableta cada 24 hrs"
  [x] Keep losartan 50 mg — matches what's on file    "Losartán 50 mg c/24h"
Conditions
  [x] Hypertension: documented (you had said it)      "Dx: HTA"
  [x] Citalopram 10 mg once a day, from 20 Nov 2026   "Citalopram 10 mg c/24h"
      (escitalopram 20 mg stopped Feb 2026 — this is a new course)
Vitals
  [x] Blood pressure 138/92, 20 Nov 2026              "TA 138/92"
Ordered, not registered
  [x] Holter 24 h                                      "Solicito Holter de 24 hrs"
To settle
  ( ) Weight on 20 Nov 2026: on file 108.6 kg, this says 110 kg   "Peso 110 kg"  [Use 110] [Keep 108.6]

3 more lines were read but not used (notes and findings)  ▸
                                         [Add to record]  [Cancel]
```

- Proposals are grouped by what they change, in this order: Medications, Conditions, Surgeries and procedures, Vitals, Ordered, To settle. Each shows the change in plain words, and the quote underneath or beside it.
- Each proposal is ticked by default; unticking leaves it out. A proposal's few fields (name, dose, date, status) can be edited before adding.
- The document's own details (kind, date, author) are shown and editable; the date is the default date of every proposal.
- "To settle" items have no default: the person chooses.
- Findings, recommendations and notes read from the document are listed under a collapsed line. They are kept with the document whether or not anything is added.
- A document already in the vault (same file, or same text) says so, as a lab report does.
- A lab report is recognised and sent to the existing lab review instead.

### What happens underneath

1. **Upload** to the intake helper, as for a lab report (a new endpoint beside `lab-report/review`).
2. **Text**: the PDF's own text, or Apple's text recognition for a photo or a PDF with no text, using the pipeline's existing Swift scripts.
3. **Lab report?** If the existing lab reader finds results, hand over to the lab flow. No model.
4. **Read** (new, Swift): the reader sends the text, a page or a chunk at a time, to Apple's model with a fixed list of proposal kinds and asks for structured output (guided generation): the document's kind, date, issuer and author; and proposals, each with a kind, the fields for that kind, and the exact quote.
5. **Check**: each quote is looked for in the document's text the way `build_db.py`'s `load_docfacts` already does (spaces and accents normalised). A proposal whose quote isn't found is dropped and counted.
6. **Compare with the record, at the document's date**: each kept proposal is matched against what's on file as it stood on the document's date: a medication by name, a condition by name, a vital by date and kind, an order by test. The result is one of:
   - new;
   - matches (nothing to change, shown so the person sees it was understood);
   - upgrades (a reported condition becomes documented; a medication course gets its dose or start date);
   - changes over time (a different dose from the document's date, a restart, a condition that came back): the course on file ends the day before and a new one starts on the document's date;
   - disagrees: the document's date falls inside what's on file and says something different about that time. Goes to To settle.
7. **Review** in the app, as above.
8. **Add**: the choices are written to the record, then the vault is rebuilt the way lab reports do it (the stages that the record feeds), and the API reopens it.

### Proposal kinds and where each goes

| Kind | Fields | Goes to |
|---|---|---|
| medication | name, dose, how often, start, stop | Medications (`treatments`, which gains dose and how-often fields; see below) |
| condition | name, status (active, being looked into, past), since | Profile › Conditions (`conditions`) |
| procedure | name, date, by, where | Profile › Surgeries (`surgeries`) |
| vital | blood pressure, pulse, temperature, weight, height, with the time | Heart, Body (`vital_signs`) |
| test ordered | test, ordered by, date | a new "ordered, not registered" list (`orders`); marked registered when a result for that test arrives later |
| finding, recommendation, note | text | kept with the document (`doc_facts`); no screen changes |

### Doses

Medications get real dose and how-often fields, today they live only inside free-text names. The pipeline's build carries them into `treatments`, the API returns them, and the Medications screen shows them on each course. Existing hand-made courses keep their names as they are and have no dose fields until someone adds them; nothing tries to parse doses out of old names. Comparisons use the fields when both sides have them, and otherwise treat the dose as unknown (shown as a match on name, with the document's dose as an upgrade).

### Where confirmed changes live

A new record file, `record/confirmed.json`, owned by this feature: one entry per document added, with the document's details, every proposal as read (with its quote and whether the quote was found), and the person's choice for each (added, left out, edited values, settled which way). The pipeline's build reads it and adds its entries to the same tables the hand-made record feeds, each marked as documented and pointing to its document. Rejected proposals are remembered so reading the same document again doesn't propose them again.

The hand-made record files (`base.json`, `treatments.json`, `record.json`) and the vault's `profile.json` (where conditions and surgeries are written by hand) are not edited by this feature. *(My call.)* Confirmed entries are applied on top of them when the vault is built. If a later hand edit and a confirmed entry say different things about the same condition or course, the build doesn't pick one: it lists the pair as something to settle, the same way review item 24 asks for disagreements to be handled.

### Orders *(my call)*

"Ordered, not registered" is a short list on Documents › Studies, under the studies. An order is marked registered automatically when a lab result, study or procedure for the same test arrives dated after the order; matching starts with the lab catalogue's names and a small table of study names, and an order it can't match stays open. The person can clear an order that will never be done. Nothing goes to Needs attention.

### When a document joins the vault *(my call)*

Only on "Add to record". Cancel drops the upload, as an unadded lab report is dropped. Adding with nothing ticked still files the document (copied to the originals, its text kept, listed on Documents, its findings and notes kept with it). A photo is filed like a PDF.

### The reader's place

`pipeline/read/` (new): the Swift reader and a Python step that runs text, lab check, reader, quote check and comparison, and answers with JSON, like `add_lab_report.py --json`. One command reads (`--review`), another adds the person's choices (`--add`). The reader is chosen by a setting; Apple's model is the only one for now.

## Left to the builder

- The exact prompt, the chunk size within the 8,192-token context, and how chunks' proposals are merged.
- Name matching for medications and conditions (accents, brand and generic names, abbreviations like HTA), starting simple: normalised exact names plus a small table of known abbreviations.
- How `confirmed.json` entries merge into each table in the build, and how the existing reported/documented marks are set, within the rules above.
- The `grp` (group) a new medication gets on the Medications screen: from a small table of known medicines, or "Other".
- Which rebuild stages run after an add.
- HEIC handling for photos.

## Testing

- The made-up person gets a prescription and a clinical note whose proposals are known. The reader is replaced by a fixed answer in tests (Apple's model isn't deterministic and isn't on every machine), so the test checks the quote check, the comparison, the review answer, the add and the rebuild.
- One manual run with Apple's model on a few of Carlos's real documents (a prescription photo, the emergency note, an imaging report), comparing its proposals with the hand extracts in `pipeline/extract/docs/`.
