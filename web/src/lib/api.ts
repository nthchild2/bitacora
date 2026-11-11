import { useEffect, useRef, useState } from 'react';

export interface Metric {
  id: string; label: string; group: string; unit: string; kind: 'daily' | 'points'; agg: 'sum' | 'mean';
  source: string; decimals: number; first: string; last: string; n: number;
}
/** daily row: [day, value, lo, hi, n] — points row: [date, value, refLow, refHigh, flag, sourceFile, raw] */
export type DailyRow = [string, number, number | null, number | null, number];
export type PointRow = [string, number, number | null, number | null, string | null, string | null, string | null];
export interface Series extends Metric { rows: (DailyRow | PointRow)[]; missing?: boolean }
export interface Treatment { name: string; group: string; kind: 'span' | 'point' | 'undated'; start: string | null; end: string | null; start_approx: number; end_approx: number; basis: string | null; note: string | null }
export interface LifeEvent { date: string; category: string; title: string; text: string | null; file: string | null; reported: number }
export interface Spans { treatments: Treatment[]; events: LifeEvent[]; conditions: { name: string; since: string; status: string; reported: number }[] }
export interface Followup { level: string; title: string; found: string; gap: string; ask: string; date: string; file: string | null; reported: number }
export interface Overview {
  today: string; built: string;
  profile: { detail: string; value: string; basis: string }[];
  followups: Followup[];
  coverage: { source: string; first: string; last: string; measures: number; points: number }[];
}
export interface LabsData {
  tests: Pick<Metric, 'id' | 'label' | 'group' | 'unit' | 'decimals' | 'source' | 'first' | 'last' | 'n'>[];
  points: { metric: string; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string | null; source_file: string | null; raw: string | null }[];
  words: { date: string; panel: string; test: string; value_text: string; ref: string | null; flag: string | null; source_file: string | null; raw: string | null }[];
  catecholamines?: { columns: string[]; rows: Record<string, string | number | null>[] } | null;
  serology?: { test: string; dates: string | null; result: string | null; state: string | null }[];
}
export interface Doc {
  missing?: boolean; file: string; requested: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null;
  facts: { date: string | null; type: string; text: string; fields: string; raw: string; verified: number }[];
  results: { date: string; test: string; value_num: number | null; value_text: string | null; unit: string | null; ref: string | null; flag: string | null; raw: string | null }[];
  text: string; text_source: string | null; pages: number | null;
}

const cache = new Map<string, Promise<unknown>>();
export function get<T>(url: string): Promise<T> {
  if (!cache.has(url)) cache.set(url, fetch(url).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.json(); }).catch(e => { cache.delete(url); throw e; }));
  return cache.get(url) as Promise<T>;
}

/** Fetches and keeps the previous value while a new one loads, so charts hold their frame instead of flashing. */
export function useApi<T>(url: string | null): { data: T | undefined; loading: boolean; error?: string } {
  const [state, setState] = useState<{ data?: T; loading: boolean; error?: string }>({ loading: !!url });
  const current = useRef(url);
  useEffect(() => {
    current.current = url;
    if (!url) return;
    setState(s => ({ ...s, loading: true }));
    get<T>(url).then(d => { if (current.current === url) setState({ data: d, loading: false }); })
      .catch(e => { if (current.current === url) setState(s => ({ ...s, loading: false, error: String(e) })); });
  }, [url]);
  return { data: state.data, loading: state.loading, error: state.error };
}
