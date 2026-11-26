// Needs attention: the notes worked out from lab results by fixed rules, and the hand-written follow-ups, in one list.
import { cached, type Vault } from 'vault-kit/server';
import { labNotes, type CalcNote, type Decision, type Level, type LabTest } from './attention-rules.ts';
import { runningSince } from './profile.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];

export interface HandNote { kind: 'hand'; level: Level; title: string; found: string | null; gap: string | null; ask: string | null; date: string | null; file: string | null; reported: number; newer_since: string | null }
export type AttentionNote = CalcNote | HandNote;

const RANK: Record<Level, number> = { priority: 0, follow: 1, track: 2 };
/** A JSON list of strings from a vault cell; anything else (bad JSON, another shape) counts as empty. */
function strings(cell: unknown): string[] {
  try { const x = typeof cell === 'string' ? JSON.parse(cell) : null; return Array.isArray(x) && x.every(i => typeof i === 'string') ? x : []; } catch { return []; }
}
const columns = (v: Vault, table: string) => new Set(all(v.db, `PRAGMA table_info(${table})`).map(c => c.name));

function labTests(v: Vault): LabTest[] {
  const catalogue = new Map<string, { read: boolean; inputs: string[] }>();
  if (v.has('lab_tests')) {
    for (const r of all(v.db, 'SELECT key, read, inputs FROM lab_tests')) {
      const keys = strings(r.inputs);
      catalogue.set(r.key, { read: !!r.read, inputs: keys.map(k => `lab:${k}`) });
    }
  }
  const points = new Map<string, LabTest['points']>();
  for (const p of all(v.cache, "SELECT metric, date, value, ref_low, ref_high, flag FROM points WHERE metric LIKE 'lab:%' ORDER BY date")) {
    (points.get(p.metric) ?? points.set(p.metric, []).get(p.metric)!).push({ date: p.date, value: p.value, ref_low: p.ref_low, ref_high: p.ref_high, flag: p.flag });
  }
  return all(v.cache, "SELECT id, label, grp, unit, decimals FROM metrics WHERE kind = 'points' AND id LIKE 'lab:%' ORDER BY grp, label").map(m => {
    const c = v.has('lab_tests') ? catalogue.get(m.id.slice(4)) : { read: true, inputs: [] };
    return { id: m.id, label: m.label, group: m.grp, unit: m.unit, decimals: m.decimals, read: c?.read ?? true, inputs: c?.inputs ?? [], points: points.get(m.id) ?? [] };
  });
}

function handNotes(v: Vault): HandNote[] {
  if (!v.has('followups')) return [];
  const have = columns(v, 'followups');
  const rows = all(v.db, `SELECT level, title, found, gap, ask, date, source_file AS file, reported, ${have.has('about') ? 'about' : 'NULL AS about'}, ${have.has('as_of') ? 'as_of' : 'NULL AS as_of'} FROM followups ORDER BY rowid`);
  return rows.map(r => {
    const about = strings(r.about);
    let newer: string | null = null;
    if (r.as_of && about.length) {
      const marks = about.map(() => '?').join(',');
      const hit = v.cache.prepare(`SELECT 1 FROM points WHERE metric IN (${marks}) AND date > ? LIMIT 1`).get(...about, r.as_of)
        ?? v.cache.prepare(`SELECT 1 FROM daily WHERE metric IN (${marks}) AND day > ? LIMIT 1`).get(...about, r.as_of);
      if (hit) newer = r.as_of;
    }
    return { kind: 'hand' as const, level: r.level, title: r.title, found: r.found, gap: r.gap, ask: r.ask, date: r.date, file: r.file, reported: r.reported, newer_since: newer };
  });
}

export function attention(v: Vault): { today: string; notes: AttentionNote[]; decisions: Decision[] } {
  return cached(v, 'attention', () => {
    const today = runningSince(v).latest;
    const { notes: calc, decisions } = labNotes(labTests(v), today);
    const hand = handNotes(v);
    const notes: AttentionNote[] = [];
    for (const level of ['priority', 'follow', 'track'] as Level[]) {
      notes.push(...calc.filter(n => n.level === level), ...hand.filter(n => RANK[n.level] === RANK[level]));
    }
    return { today, notes, decisions };
  });
}
