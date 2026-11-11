// Activity rings: for each day, how much was moved, exercised and stood, against that day's goals.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

/** One row per day: [date, move, move goal, exercise minutes, exercise goal, stand hours, stand goal]. Move is energy, or minutes for a person whose goal is set in minutes. A goal of null means none was set that day. */
export function activity(v: Vault) {
  return cached(v, 'activity', () => {
    if (!v.has('activity_summaries')) return { unit: 'kcal', days: [], stood: [] };
    const rows = v.db.prepare('SELECT date, energy, energy_goal, move_min, move_min_goal, exercise_min, exercise_goal, stand_hours, stand_goal FROM activity_summaries WHERE date IS NOT NULL ORDER BY date').all() as Record<string, any>[];
    const minutes = rows.filter(r => r.move_min_goal > 0).length > rows.filter(r => r.energy_goal > 0).length;
    const goal = (g: number | null) => (g != null && g > 0 ? g : null), r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
    // for each hour of the day, on how many days that hour was stood in, out of the days the watch recorded it
    const stood = !v.has('records') ? [] : (v.db.prepare(`SELECT CAST(substr(start,12,2) AS INTEGER) AS hour, sum(value_text LIKE '%Stood') AS stood, count(*) AS n FROM records WHERE type='AppleStandHour' GROUP BY 1 ORDER BY 1`).all() as Record<string, any>[])
      .map(r => [r.hour, r.stood, r.n]);
    return {
      stood,
      unit: minutes ? 'min' : 'kcal',
      days: rows.map(r => [r.date, r1(minutes ? r.move_min : r.energy), goal(minutes ? r.move_min_goal : r.energy_goal), r1(r.exercise_min), goal(r.exercise_goal), r1(r.stand_hours), goal(r.stand_goal)]),
    };
  });
}

/** One day in the 15-minute blocks Google Fit summarises: every measure it has for that day, block by block. */
export function fitDay(v: Vault, d: string) {
  if (!v.has('fit_intervals')) return { missing: true };
  const days = cached(v, 'fit:days', () => (v.db.prepare('SELECT DISTINCT substr(start,1,10) AS day FROM fit_intervals ORDER BY 1').all() as { day: string }[]).map(r => r.day));
  if (!days.length) return { missing: true };
  const i = days.includes(d) ? days.indexOf(d) : days.length - 1, day = days[i];
  const rows = v.db.prepare("SELECT CAST(substr(start,12,2) AS INTEGER) * 60 + CAST(substr(start,15,2) AS INTEGER) AS minute, metric, value FROM fit_intervals WHERE start >= ? AND start <= ? AND metric NOT LIKE '%itude%' ORDER BY start")
    .all(day + ' 00:00:00', day + ' 23:59:59') as { minute: number; metric: string; value: number }[];
  const metrics = new Map<string, [number, number][]>();
  for (const r of rows) (metrics.get(r.metric) ?? metrics.set(r.metric, []).get(r.metric)!).push([r.minute, Math.round(r.value * 100) / 100]);
  return { day, prev: days[i - 1] ?? null, next: days[i + 1] ?? null, first: days[0], last: days[days.length - 1], days: days.length,
    metrics: [...metrics].filter(([, pts]) => pts.some(p => p[1] !== 0)).map(([name, points]) => ({ name, points })) };
}
