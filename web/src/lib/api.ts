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
