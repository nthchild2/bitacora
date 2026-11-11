// Insights: what changed lately, which daily measures move together, and where the lab record stands.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';
import { runningSince } from './profile.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const DAY = 864e5;
const t = (d: string) => Date.parse(d + 'T12:00:00Z');
const iso = (m: number) => new Date(m).toISOString().slice(0, 10);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

/** Measures compared for day-to-day links: one per kind of signal, so near-duplicates (weight and BMI) don't fill the grid. */
const LINKED = ['apple:RestingHeartRate', 'apple:HeartRateVariabilitySDNN', 'apple:RespiratoryRate', 'apple:OxygenSaturation', 'apple:AppleSleepingWristTemperature',
  'sleep:asleep', 'sleep:deep', 'sleep:rem', 'cpap:hours', 'cpap:ahi', 'apple:StepCount', 'apple:AppleExerciseTime', 'apple:TimeInDaylight', 'apple:BodyMass'];

/** The latest result of each lab test that is outside the range printed on its report. */
export function labsOutOfRange(v: Vault) {
  return all(v.cache, `SELECT p.metric AS id, m.label, m.unit, m.decimals, m.grp AS "group", p.date, p.value, p.ref_low, p.ref_high, p.flag, p.source_file AS file
      FROM points p JOIN metrics m ON m.id = p.metric WHERE p.flag IN ('high','low') AND p.date = (SELECT max(q.date) FROM points q WHERE q.metric = p.metric) GROUP BY p.metric ORDER BY p.date DESC, m.label`);
}

export function insights(v: Vault) {
  return cached(v, 'insights', () => {
    const { latest } = runningSince(v), T = t(latest);
    const metrics = all(v.cache, "SELECT id, label, grp AS \"group\", unit, decimals, agg, first, last, n FROM metrics WHERE kind='daily'");
    const series = new Map<string, Map<string, number>>();
    for (const r of all(v.cache, 'SELECT metric, day, value FROM daily WHERE day >= ?', iso(T - 760 * DAY))) (series.get(r.metric) ?? series.set(r.metric, new Map()).get(r.metric)!).set(r.day, r.value);

    // what moved: the last 90 days against the 90 before and against the same 90 days a year earlier, sized by the measure's own day-to-day spread
    const win = (s: Map<string, number>, a: number, b: number) => { const xs: number[] = []; for (const [d, x] of s) { const k = (T - t(d)) / DAY; if (k >= a && k < b) xs.push(x); } return xs.length >= 20 ? mean(xs) : null; };
    const movers = metrics.map(m => {
      const s = series.get(m.id);
      if (!s || s.size < 120 || (T - t(m.last)) / DAY > 30) return null;
      const vals = [...s.values()], mu = mean(vals), sd = Math.sqrt(mean(vals.map(x => (x - mu) ** 2)));
      const now = win(s, 0, 90), before = win(s, 90, 180), yearAgo = win(s, 365, 455);
      if (now == null || !(sd > 0) || (before == null && yearAgo == null)) return null;
      return { id: m.id, label: m.label, group: m.group, unit: m.unit, decimals: m.decimals, now, before, yearAgo, sd };
    }).filter(Boolean);

    // which measures move together day to day, after taking out each one's slow drift (a 29-day running average)
    const resid = new Map<string, Map<string, number>>();
    for (const id of LINKED) {
      const s = series.get(id);
      if (!s || s.size < 150) continue;
      const days = [...s.keys()].sort(), ts = days.map(t), vs = days.map(d => s.get(d)!), out = new Map<string, number>();
      let i0 = 0, i1 = 0, sum = 0;
      for (let i = 0; i < days.length; i++) {
        while (i1 < days.length && ts[i1] <= ts[i] + 14 * DAY) sum += vs[i1++];
        while (ts[i0] < ts[i] - 14 * DAY) sum -= vs[i0++];
        if (i1 - i0 >= 10) out.set(days[i], vs[i] - sum / (i1 - i0));
      }
      resid.set(id, out);
    }
    const ids = LINKED.filter(id => resid.has(id));
    const pair = (a: Map<string, number>, b: Map<string, number>) => {
      let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
      for (const [d, x] of a) { const y = b.get(d); if (y == null) continue; n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y; }
      const den = Math.sqrt((saa - (sa * sa) / n) * (sbb - (sb * sb) / n));
      return n >= 60 && den > 0 ? { r: Math.round(((sab - (sa * sb) / n) / den) * 100) / 100, n } : { r: null, n };
    };
    const links = { ids, labels: ids.map(id => metrics.find(m => m.id === id)?.label ?? id), cells: ids.map(a => ids.map(b => (a === b ? { r: 1, n: resid.get(a)!.size } : pair(resid.get(a)!, resid.get(b)!)))) };

    const tests = all(v.cache, "SELECT id, label, grp AS \"group\", last, n FROM metrics WHERE kind='points' ORDER BY last");
    const stale = tests.filter(x => (T - t(x.last)) / DAY > 365).map(x => ({ ...x, days: Math.round((T - t(x.last)) / DAY) }));
    return { today: latest, movers, links, out: labsOutOfRange(v), stale, tests: tests.length };
  });
}
