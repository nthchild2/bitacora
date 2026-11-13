// Visit prep: the facts a clinician asks for first, gathered on one page that prints cleanly.
import type { Vault } from 'vault-kit/server';
import { profile, summary, runningSince } from './profile.ts';
import { labsOutOfRange } from './insights.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];

export function visit(v: Vault) {
  const { latest } = runningSince(v);
  const since = new Date(Date.parse(latest) - 180 * 864e5).toISOString().slice(0, 10);
  const p = profile(v), s = summary(v);
  const changes = !v.has('treatments') ? [] : all(v.db, "SELECT name, kind, start, end, start_approx, end_approx, start_unknown, basis FROM treatments WHERE kind IN ('span','point') AND (start >= ? OR end >= ?)", since, since)
    .flatMap(r => [
      r.start && r.start >= since && !r.start_unknown ? { date: r.start, what: r.kind === 'point' ? 'One-off' : 'Started', name: r.name, approx: !!r.start_approx, reported: r.basis === 'reported' } : null,
      r.kind === 'span' && r.end && r.end >= since && r.end < new Date(Date.parse(latest) - 7 * 864e5).toISOString().slice(0, 10) ? { date: r.end, what: 'Stopped', name: r.name, approx: !!r.end_approx, reported: r.basis === 'reported' } : null,
    ]).filter(Boolean).sort((a, b) => b!.date.localeCompare(a!.date));
  const symptoms: { area: string; context: string | null; note: string | null; items: string[] }[] = [];
  if (v.has('symptoms')) for (const r of all(v.db, 'SELECT area, item, context, note FROM symptoms ORDER BY area_order, item_order')) {
    let g = symptoms.find(x => x.area === r.area);
    if (!g) symptoms.push((g = { area: r.area, context: r.context, note: r.note, items: [] }));
    g.items.push(r.item);
  }
  const lists: Record<string, string[]> = {};
  if (v.has('reported_lists')) for (const r of all(v.db, 'SELECT kind, text FROM reported_lists ORDER BY kind, position')) (lists[r.kind] ??= []).push(r.text);
  const followups = !v.has('followups') ? [] : all(v.db, "SELECT level, title, found, gap, ask, date, source_file AS file, reported FROM followups ORDER BY CASE level WHEN 'priority' THEN 0 WHEN 'follow' THEN 1 ELSE 2 END, rowid");
  const studies = !v.has('studies') ? [] : all(v.db, 'SELECT date, type, name, result, source_file AS file FROM studies WHERE date >= ? ORDER BY date DESC', new Date(Date.parse(latest) - 730 * 864e5).toISOString().slice(0, 10));
  return { today: latest, facts: p.facts, surgeries: p.surgeries, careTeam: p.careTeam, conditions: s.conditions.map(c => ({ name: c.name, since: c.since, status: c.status, state: c.state, basis: c.basis })), current: s.current,
    changes, labs: labsOutOfRange(v), followups, symptoms, lists, studies };
}
