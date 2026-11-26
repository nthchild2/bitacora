// Attention rules: turns lab tests (dated results with their printed ranges) into "Needs attention" notes. Pure: no vault, no imports.

export type Level = 'priority' | 'follow' | 'track';
export interface LabPoint { date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string | null }
/** `inputs` are metric ids of the tests an index is worked out from. */
export interface LabTest { id: string; label: string; group: string; unit: string; decimals: number; read: boolean; inputs: string[]; points: LabPoint[] }
export interface NoteLine {
  id: string; label: string; unit: string; decimals: number; kind: 'out' | 'back'; level: Level; date: string; value: number;
  dir: 'high' | 'low' | null; limit: number | null; streak: number; distance: number | null; months: number | null; outs: number; index: boolean;
  /** First result with no printed range after the latest ranged one: the test was rechecked, but that result can't be judged. */
  unranged_since: string | null;
}
export interface CalcNote { kind: 'calculated'; level: Level; group: string; title: string; date: string; lines: NoteLine[] }
export interface Decision { id: string; label: string; date: string | null; value: number | null; streak: number; distance: number | null; level: Level | null; skipped: string | null }

const DAY = 864e5;
const RANK: Record<Level, number> = { priority: 0, follow: 1, track: 2 };
const days = (from: string, to: string) => (Date.parse(to + 'T12:00:00Z') - Date.parse(from + 'T12:00:00Z')) / DAY;
/** A result that can be judged: flagged high or low, or unflagged with a printed range. Any other flag ("abnormal", "positive"...) is never judged. */
const ranged = (p: LabPoint) => p.flag === 'high' || p.flag === 'low' || (p.flag == null && (p.ref_low != null || p.ref_high != null));
/** Which way a judged result is out of range: its flag says; with no flag it is in range. */
const direction = (p: LabPoint): 'high' | 'low' | null => (p.flag === 'high' || p.flag === 'low' ? p.flag : null);

function judge(test: LabTest, today: string, newest: Map<string, string>): { line: NoteLine | null; decision: Decision } {
  const byDate = new Map<string, LabPoint>();
  for (const p of test.points) if (ranged(p)) byDate.set(p.date, p);
  const pts = [...byDate.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const last = pts[pts.length - 1];
  const decision: Decision = { id: test.id, label: test.label, date: last?.date ?? null, value: last?.value ?? null, streak: 0, distance: null, level: null, skipped: null };
  const skip = (why: string) => ({ line: null, decision: { ...decision, skipped: why } });
  if (!test.read) return skip('not read');
  if (!last) return skip('no ranged result');
  if (test.inputs.some(i => (newest.get(i) ?? '') > last.date)) return skip('an input is newer');

  const dirs = pts.map(direction), outs = dirs.filter(Boolean).length, index = test.inputs.length > 0;
  const unranged_since = test.points.filter(p => !ranged(p) && p.date > last.date).reduce<string | null>((m, p) => (m == null || p.date < m ? p.date : m), null);
  const base = { id: test.id, label: test.label, unit: test.unit, decimals: test.decimals, date: last.date, value: last.value, index, outs, unranged_since };
  const dir = dirs[dirs.length - 1];
  if (dir) {
    let streak = 0;
    for (let i = dirs.length - 1; i >= 0 && dirs[i] === dir; i--) streak++;
    const limit = dir === 'high' ? last.ref_high : last.ref_low;
    const distance = limit == null ? null : limit === 0 ? 0 : Math.abs(last.value - limit) / Math.abs(limit);
    const level: Level = streak >= 2 && distance != null && distance >= 0.25 - 1e-9 ? 'priority' : 'follow';
    const age = days(unranged_since ?? last.date, today);
    const months = age > 365 ? Math.floor(age / 30.4375) : null;
    return { line: { ...base, kind: 'out', level, dir, limit, streak, distance, months }, decision: { ...decision, streak, distance, level } };
  }
  if (dirs.length > 1 && dirs[dirs.length - 2] && days(last.date, today) <= 90) {
    return { line: { ...base, kind: 'back', level: 'track', dir: null, limit: null, streak: 0, distance: null, months: null }, decision: { ...decision, level: 'track' } };
  }
  return { line: null, decision };
}

const order = (a: NoteLine, b: NoteLine) =>
  (a.kind === 'out' ? 0 : 1) - (b.kind === 'out' ? 0 : 1) || RANK[a.level] - RANK[b.level] || Number(a.index) - Number(b.index) || (b.distance ?? -1) - (a.distance ?? -1);
const phrase = (l: NoteLine) => l.kind === 'back' ? `${l.label} back in range` : `${l.label} ${l.dir}${l.streak >= 2 ? ` on the last ${l.streak} results` : ''}`;

export function labNotes(tests: LabTest[], today: string): { notes: CalcNote[]; decisions: Decision[] } {
  const newest = new Map<string, string>();
  for (const t of tests) for (const p of t.points) if (p.date > (newest.get(t.id) ?? '')) newest.set(t.id, p.date);
  const groups = new Map<string, NoteLine[]>(), decisions: Decision[] = [];
  for (const t of tests) {
    const { line, decision } = judge(t, today, newest);
    decisions.push(decision);
    if (line) (groups.get(t.group) ?? groups.set(t.group, []).get(t.group)!).push(line);
  }
  const notes: CalcNote[] = [...groups].map(([group, ls]) => {
    ls.sort(order);
    return {
      kind: 'calculated' as const, group, lines: ls,
      level: ls.reduce((m, l) => (RANK[l.level] < RANK[m] ? l.level : m), ls[0].level),
      date: ls.reduce((m, l) => (l.date > m ? l.date : m), ''),
      title: `${group}: ${ls.slice(0, 2).map(phrase).join(', ')}`,
    };
  });
  notes.sort((a, b) => RANK[a.level] - RANK[b.level] || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  return { notes, decisions };
}
