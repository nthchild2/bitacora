// What Bitácora's API answers with. Asking it (`get`, `useApi`) and the shape of a measure over time are vault-kit's.
import type { Measure } from 'vault-kit/ui';
export type { DailyRow, PointRow, Series } from 'vault-kit/ui';

export type Metric = Measure;
export interface Treatment { name: string; group: string; kind: 'span' | 'point' | 'undated'; start: string | null; end: string | null; start_approx: number; end_approx: number; basis: string | null; note: string | null }
export interface LifeEvent { date: string; category: string; title: string; text: string | null; file: string | null; reported: number }
export interface Spans { treatments: Treatment[]; events: LifeEvent[]; conditions: { name: string; since: string; status: string; reported: number }[] }
export type Level = 'priority' | 'follow' | 'track';
/** One test inside a calculated note. `out` is out of range now; `back` is in range after being out. */
export interface NoteLine {
  id: string; label: string; unit: string; decimals: number; kind: 'out' | 'back'; level: Level; date: string; value: number;
  dir: 'high' | 'low' | null; limit: number | null; streak: number; distance: number | null; months: number | null; outs: number; index: boolean; unranged_since: string | null;
}
export interface CalcNote { kind: 'calculated'; level: Level; group: string; title: string; date: string; lines: NoteLine[] }
export interface HandNote { kind: 'hand'; level: Level; title: string; found: string | null; gap: string | null; ask: string | null; date: string | null; file: string | null; reported: number; newer_since: string | null }
export type AttentionNote = CalcNote | HandNote;
export interface Overview {
  today: string; built: string;
  name: string | null;
  followups: AttentionNote[];
  coverage: { source: string; first: string; last: string; measures: number; points: number }[];
  /** How many rows of the record are what the person said; 0 when they have told the vault nothing yet. */
  reported: number;
}
export interface LabsData {
  tests: Pick<Metric, 'id' | 'label' | 'group' | 'unit' | 'decimals' | 'source' | 'first' | 'last' | 'n'>[];
  points: { metric: string; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string | null; source_file: string | null; raw: string | null }[];
  words: { date: string; panel: string; test: string; value_text: string; ref: string | null; flag: string | null; source_file: string | null; raw: string | null }[];
  panels?: ({ name: string; kind: 'markers'; columns: string[]; rows: Record<string, string | number | null>[] }
    | { name: string; kind: 'words'; rows: { test: string; dates: string | null; result: string | null; state: string | null }[] })[];
}
/** What the intake helper read from a lab-report PDF, before anything is written. value, lo and hi are what the vault would store;
 *  loose: words stand between the test's name and the value on its line. The later fields are optional: an older pipeline leaves them out. */
export interface LabReview {
  id: string; name: string; pages: number; date: string; known: boolean;
  /** the report on file this one repeats, under whatever name */
  same_as?: string | null;
  read: { key: string; test: string; value: number; raw: string; unit: string | null; lo: number | null; hi: number | null; line: string; loose?: boolean }[];
  /** values read that the vault won't take from this report (another report of that date gave them first, …) */
  not_added?: { key: string; test: string; reason: string }[];
  /** lines that named a test but gave no value the vault takes: a test not read here, no value, a second line of a test, with why */
  skipped?: { line: string; key: string; test: string; reason: string }[];
  unmatched: string[];
}
/** The add's answer: the review without the upload's id (the upload is gone), and how many results the vault now has from the report. */
export type LabAdded = Omit<LabReview, 'id'> & { added: number };
export interface Doc {
  missing?: boolean; file: string; requested: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null;
  facts: { date: string | null; type: string; text: string; fields: string; raw: string; verified: number }[];
  results: { date: string; test: string; value_num: number | null; value_text: string | null; unit: string | null; ref: string | null; flag: string | null; raw: string | null }[];
  text: string; text_source: string | null; pages: number | null;
}

/** What a document read into the record proposes, and the kinds it is grouped by in the review (in this order; To settle comes last). */
export type DocKind = 'medication' | 'condition' | 'procedure' | 'vital' | 'order';
/** How a proposal stands against the record as of the document's date. Only `disagrees` goes to To settle, with no default choice. */
export type DocCompare = 'new' | 'matches' | 'upgrades' | 'changes' | 'disagrees';
/** A field as the record writes it: text, a date as YYYY-MM-DD (a surgery's or a condition's may be a year or a month), or a number. */
export type DocValue = string | number | null;
/** The document's own details, as read (and editable before the add). The date is the default date of every proposal. */
export interface DocDetails { kind: 'clinical note' | 'prescription' | 'imaging report' | 'procedure report' | 'lab report' | 'other' | null; date: string | null; issuer: string | null; author: string | null; title: string | null }
/** One thing the document would add, after its quote was found in the text and it was compared with the record. Its fields are the kind's
 *  own, in snake_case: medication name, dose, how_often, start, stop; condition name, status, since; procedure name, date, by, where;
 *  vital time, systolic, diastolic, pulse, temp_c, weight_kg, height_cm; order test, by, date. `on_file` is the row compared with. */
export interface DocProposal {
  n: number; kind: DocKind; fields: Record<string, DocValue>; quote: string; compare: DocCompare;
  on_file: Record<string, DocValue> | null;
  /** one plain line for the review */
  says: string;
}
/** A finding, recommendation or note: kept with the document as read, never compared. */
export interface DocKept { n: number; kind: 'finding' | 'recommendation' | 'note'; fields: { text: string }; quote: string; says: string }
/** The intake helper's review of a document (POST /intake/document/review), before anything is written: the upload's id and what it would add. */
export interface DocReview {
  id: string; name: string; pages: number; chars: number; text_source: 'pdf' | 'ocr'; doc: DocDetails;
  proposals: DocProposal[]; kept: DocKept[];
  /** proposals whose quote wasn't found in the text, left out */
  dropped: number;
  /** parts of the text the model couldn't read, of all the parts */
  unread: { parts: number; of: number };
  /** already in the vault, as `same_as`, under any name */
  known: boolean; same_as: string | null;
  /** lines left out when this document was added before, not proposed again */
  left_out_before: number;
  /** a word for the person about the document as a whole: a photo the reader takes for a lab report, whose values go to Labs from its PDF */
  note?: string | null;
  /** files under the originals that couldn't be read (a link to nothing, one no one may read), so the document wasn't compared with them */
  unreadable_originals?: number;
}
/** The review's answer for a PDF the lab reader reads: it goes to the lab report review instead, which takes the file again (nothing is kept). */
export interface DocLab { lab: true; name: string }
/** The review's answer (status 422) for a document that gives no date: what was read, not compared. The upload is kept: review it again
 *  with `?id=<id>&date=YYYY-MM-DD` and no body. */
export interface DocNeedsDate { id: string; error: string; needs: 'date'; doc: DocDetails; proposals: Pick<DocProposal, 'n' | 'kind' | 'fields' | 'quote'>[]; kept: DocKept[] }
/** The person's choice for one proposal: taken or not, its edited fields, and for a `disagrees` one taken, how it is settled. A proposal
 *  not listed is not taken. Sent to POST /intake/document/add as `{ id, doc, choices }`. */
export interface DocChoice { n: number; take: boolean; fields?: Record<string, DocValue>; settle?: 'document' | 'on_file' }
/** The add's answer: how many proposals were taken, and the name the document is kept under. */
export interface DocAdded { added: number; file: string }
/** The add's refusal (status 422) when a line taken disagrees with the record and isn't settled, as an edit can make one: each such
 *  proposal compared again with its edited fields. The panel moves them to To settle, with no choice made; the upload is kept. */
export interface DocToSettle { error: string; settle: Pick<DocProposal, 'n' | 'kind' | 'fields' | 'quote' | 'compare' | 'on_file' | 'says'>[] }
/** A test a document ordered (/api/studies `orders`): open (ordered, not registered), registered when a result for it arrived, or cleared. */
export interface Order { test: string; by: string | null; date: string | null; file: string | null; state: 'open' | 'registered' | 'cleared'; registeredBy: string | null; registeredOn: string | null }
/** A hand edit to the record that says something else than an entry confirmed from a document (/api/documents `settle`). */
/** What says otherwise than the record: a document (its file), or with no file what the person said in About you. */
export interface ToSettle { kind: string; topic: string; onFile: string | null; document: string | null; file: string | null }

// ---- About you, the guided flow (the intake helper's /intake/about/*, from the pipeline's tell.py)
/** Which entry: its kind, its key in the flow, and its name when a question is about it. */
export interface AboutEntryRef { kind: string; key: string; name?: string }
/** A question the flow asks. Without an entry it is a section's opening question, answered in words and read. */
export interface AboutQuestion {
  entry: AboutEntryRef | null; field: string | null; type: 'text' | 'number' | 'date' | 'choice' | 'grid' | 'read'; question: string;
  choices?: string[]; rows?: string[];
}
/** One thing the person added: its fields, which dates are approximate, which fields they said they don't know, and one plain line. */
export interface AboutEntry { kind: string; key: string; fields: Record<string, string | null>; approx: string[]; unknown: string[]; said: string; says: string }
export interface AboutSection {
  id: string; title: string; state: 'done' | 'partly' | 'not started'; opening: string; answered: boolean;
  next: AboutQuestion | null; note: string | null; entries: AboutEntry[];
  /** What the person wrote here, in their words, in the order they wrote it; `added` is how many things were added from it. */
  answers: { seq: number; question: string | null; text: string; said: string; added: number }[];
}
/** Every section, the facts the exports gave, and how far the vault is behind the answers (seq against built_seq). */
export interface AboutState {
  sections: AboutSection[]; device: { key: string; label: string; value: string; source: string }[];
  seq: number; built_seq: number; rebuilding: boolean; rebuild_error: string | null;
}
/** One thing read from an answer, with the words it comes from and how it compares with what is there. */
export interface SaidProposal {
  n: number; kind: string; section: string; fields: Record<string, string | null>; approx: string[]; quote: string;
  compare: 'new' | 'matches' | 'upgrades' | 'changes' | 'disagrees';
  on_file: { key: string; fields: Record<string, string | null>; from: Record<string, string>; in_flow: boolean } | null; says: string;
}
/** An answer read, waiting for the person's choices: the helper keeps it under `id` until it is added or cancelled. */
export interface SaidReview {
  id: string; section: string; question: string; said: string; chars: number; text: string; proposals: SaidProposal[];
  dropped: number; not_found: unknown[]; left_out: unknown[]; unread: { parts: number; of: number; sections: string[] };
}
export interface SaidChoice { n: number; take: boolean; fields?: Record<string, string | number | null>; settle?: 'said' | 'on_file' }
