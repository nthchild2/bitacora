// Replay: the whole record as it stood on any date, so it can be played through time.
// Lab results come with the range printed on each report; device measures come as a 28-day average for every week.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'] | Vault['cache'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const DAY = 864e5, WEEK = 7 * DAY;
const ms = (d: string) => Date.parse(d.slice(0, 10) + 'T12:00:00Z');

// the device measures shown, group by group; each appears only when the vault has enough of it
const WEAR: [string, string[]][] = [
  ['Body', ['apple:BodyMass', 'apple:BodyFatPercentage', 'apple:LeanBodyMass', 'apple:BodyMassIndex']],
  ['Heart', ['apple:RestingHeartRate', 'apple:HeartRateVariabilitySDNN', 'apple:WalkingHeartRateAverage', 'apple:VO2Max']],
  ['Sleep and breathing', ['sleep:asleep', 'sleep:deep', 'apple:OxygenSaturation', 'cpap:hours', 'cpap:ahi', 'cpap:CAI']],
  ['Movement', ['apple:StepCount', 'apple:AppleExerciseTime', 'apple:TimeInDaylight', 'apple:WalkingSpeed']],
];
const PER_GROUP = 6, MIN_TESTS = 3, MIN_DAYS = 30;

export function replay(v: Vault) {
  return cached(v, 'replay', () => {
    const metrics = new Map(all(v.cache, 'SELECT id, label, grp, unit, kind, decimals, first, last, n FROM metrics').map(m => [m.id as string, m]));
    // lab tests done at least three times; in each group, those that have ever been outside their range come first, then the most-tested
    const flagged = new Set(all(v.cache, "SELECT DISTINCT metric FROM points WHERE flag IN ('high', 'low')").map(r => r.metric as string));
    const byGroup = new Map<string, Row[]>();
    for (const m of metrics.values()) if (m.kind === 'points' && m.id.startsWith('lab:') && m.n >= MIN_TESTS) (byGroup.get(m.grp) ?? byGroup.set(m.grp, []).get(m.grp)!).push(m);
    const labs = [...byGroup].sort((a, b) => b[1].length - a[1].length).flatMap(([group, ms]) => ms.sort((a, b) => +flagged.has(b.id) - +flagged.has(a.id) || b.n - a.n || a.label.localeCompare(b.label)).slice(0, PER_GROUP).map(m => ({
      id: m.id as string, label: m.label as string, group, unit: m.unit as string | null, decimals: m.decimals as number | null,
      pts: all(v.cache, 'SELECT date, value, ref_low, ref_high, flag FROM points WHERE metric=? AND value IS NOT NULL ORDER BY date', m.id).map(p => [p.date, p.value, p.ref_low, p.ref_high, p.flag === 'high' || p.flag === 'low' ? p.flag : null]),
    })));
    // how many results were outside their range at each lab visit
    const draws = all(v.cache, "SELECT date, sum(flag IN ('high', 'low')) AS out, count(*) AS n FROM points WHERE metric LIKE 'lab:%' AND value IS NOT NULL GROUP BY date HAVING count(*) >= 3 ORDER BY date").map(r => ({ date: r.date as string, out: r.out as number, n: r.n as number }));
    const events = v.has('events') ? all(v.db, 'SELECT date, category, title, reported FROM events WHERE date IS NOT NULL ORDER BY date').map(e => ({ date: (e.date as string).slice(0, 10), category: e.category as string, title: e.title as string, reported: !!e.reported })) : [];

    const firsts = [...labs.map(l => l.pts[0][0] as string), ...events.map(e => e.date), ...WEAR.flatMap(g => g[1]).map(id => metrics.get(id)?.first).filter(Boolean) as string[]].sort();
    const lasts = [...labs.map(l => l.pts[l.pts.length - 1][0] as string), ...WEAR.flatMap(g => g[1]).map(id => metrics.get(id)?.last).filter(Boolean) as string[]].sort();
    if (!firsts.length || !lasts.length) return { start: null, weeks: 0, labs: [], wear: [], draws: [], events: [], birth: null };
    const end = ms(lasts[lasts.length - 1]), weeks = Math.max(1, Math.ceil((end - ms(firsts[0])) / WEEK)) + 1, start = end - (weeks - 1) * WEEK; // the last frame is the latest day with data
    // each device measure, as the average of the 28 days up to each week; a week with fewer than 4 days of data is left empty
    const wear = WEAR.flatMap(([group, ids]) => ids.map(id => metrics.get(id)).filter((m): m is Row => !!m && m.n >= MIN_DAYS).map(m => {
      const rows = all(v.cache, 'SELECT day, value FROM daily WHERE metric=? AND value IS NOT NULL ORDER BY day', m.id).map(r => [ms(r.day), r.value] as [number, number]);
      const w: (number | null)[] = []; let i0 = 0, i1 = 0, sum = 0;
      for (let k = 0; k < weeks; k++) {
        const t = start + k * WEEK;
        while (i1 < rows.length && rows[i1][0] <= t) sum += rows[i1++][1];
        while (i0 < i1 && rows[i0][0] <= t - 28 * DAY) sum -= rows[i0++][1];
        w.push(i1 - i0 >= 4 ? Math.round((sum / (i1 - i0)) * 1000) / 1000 : null);
      }
      const seen = (w.filter(x => x != null) as number[]).sort((a, b) => a - b);
      return { id: m.id as string, label: m.label as string, group, unit: m.unit as string | null, decimals: m.decimals as number | null, first: m.first as string, lo: seen[0] ?? 0, hi: seen[seen.length - 1] ?? 1, w };
    }));
    const birth = v.has('profile_facts') ? (all(v.db, "SELECT value FROM profile_facts WHERE key='birth_date'")[0]?.value as string | undefined) ?? null : null;
    return { start: new Date(start).toISOString().slice(0, 10), weeks, labs, wear, draws, events, birth: birth && /^\d{4}-\d{2}-\d{2}$/.test(birth) ? birth : null };
  });
}
