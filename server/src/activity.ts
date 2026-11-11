// Activity rings: for each day, how much was moved, exercised and stood, against that day's goals.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

/** One row per day: [date, move, move goal, exercise minutes, exercise goal, stand hours, stand goal]. Move is energy, or minutes for a person whose goal is set in minutes. A goal of null means none was set that day. */
export function activity(v: Vault) {
  return cached(v, 'activity', () => {
    if (!v.has('activity_summaries')) return { unit: 'kcal', days: [] };
    const rows = v.db.prepare('SELECT date, energy, energy_goal, move_min, move_min_goal, exercise_min, exercise_goal, stand_hours, stand_goal FROM activity_summaries WHERE date IS NOT NULL ORDER BY date').all() as Record<string, any>[];
    const minutes = rows.filter(r => r.move_min_goal > 0).length > rows.filter(r => r.energy_goal > 0).length;
    const goal = (g: number | null) => (g != null && g > 0 ? g : null), r1 = (x: number | null) => (x == null ? null : Math.round(x * 10) / 10);
    return {
      unit: minutes ? 'min' : 'kcal',
      days: rows.map(r => [r.date, r1(minutes ? r.move_min : r.energy), goal(minutes ? r.move_min_goal : r.energy_goal), r1(r.exercise_min), goal(r.exercise_goal), r1(r.stand_hours), goal(r.stand_goal)]),
    };
  });
}
