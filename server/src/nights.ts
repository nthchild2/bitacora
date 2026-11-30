// Which night a stretch of recorded sleep belongs to. A night runs from noon to noon and is dated by the day it starts. Sleep that is
// still going at noon stays with the night it began in: a stretch that starts after noon belongs to the night before when the same
// source's last stretch ended no more than an hour earlier. A longer break makes it a nap, which starts the next night.

/** The longest break between two stretches of one sleep, in seconds. */
const BREAK = 3600;

/** The noon-to-noon night a moment on the person's clock falls in. */
export const nightOf = (local: string) => new Date(Date.parse(local.slice(0, 19).replace(' ', 'T') + 'Z') - 12 * 3600e3).toISOString().slice(0, 10);

/** A stretch of sleep: who recorded it, when it began on the person's clock, and its start and end in seconds. */
export interface Stretch { source: string; start: string; a: number; b: number }

/** The night of each stretch, in the order given. */
export function sleepNights(rows: Stretch[]): string[] {
  const out = new Array<string>(rows.length);
  const last = new Map<string, { night: string; end: number }>();   // per source: the night its sleep is in, and when that sleep last ended
  for (const i of rows.map((_, k) => k).sort((x, y) => rows[x].a - rows[y].a)) {
    const r = rows[i], own = nightOf(r.start), was = last.get(r.source);
    const night = was && own > was.night && r.a - was.end <= BREAK ? was.night : own;
    out[i] = night;
    last.set(r.source, { night, end: was && was.night === night ? Math.max(was.end, r.b) : r.b });
  }
  return out;
}
