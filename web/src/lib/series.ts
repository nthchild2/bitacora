import { DAY, t } from './format';
import type { DailyRow, PointRow, Series } from './api';

export interface Pt { t: number; v: number; lo?: number | null; hi?: number | null; flag?: string | null; file?: string | null; raw?: string | null; date: string }

export function toPoints(s: Series): Pt[] {
  if (s.kind === 'points') return (s.rows as PointRow[]).map(r => ({ t: t(r[0]), v: r[1], lo: r[2], hi: r[3], flag: r[4], file: r[5], raw: r[6], date: r[0] }));
  return (s.rows as DailyRow[]).map(r => ({ t: t(r[0]), v: r[1], lo: r[2], hi: r[3], date: r[0] }));
}

/** Centered rolling mean over a window of days; needs at least a third of the window present. */
export function rolling(pts: Pt[], days: number, minCount = Math.max(2, days / 3)): Pt[] {
  if (days <= 1 || pts.length < 3) return pts;
  const half = (days / 2) * DAY, out: Pt[] = [];
  let i0 = 0, i1 = 0, sum = 0;
  for (const p of pts) {
    while (i1 < pts.length && pts[i1].t <= p.t + half) { sum += pts[i1].v; i1++; }
    while (pts[i0].t < p.t - half) { sum -= pts[i0].v; i0++; }
    const n = i1 - i0;
    if (n >= minCount) out.push({ t: p.t, v: sum / n, date: p.date });
  }
  return out;
}

/** Splits a series where consecutive points are further apart than maxGap, so lines don't bridge missing data. */
export function segments(pts: Pt[], maxGapDays: number): Pt[][] {
  const out: Pt[][] = []; let cur: Pt[] = [];
  for (const p of pts) {
    if (cur.length && p.t - cur[cur.length - 1].t > maxGapDays * DAY) { out.push(cur); cur = []; }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out;
}

export function nearest(pts: Pt[], at: number, within = Infinity): Pt | null {
  let lo = 0, hi = pts.length - 1;
  if (hi < 0) return null;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m].t < at) lo = m; else hi = m; }
  const p = Math.abs(pts[lo].t - at) <= Math.abs(pts[hi].t - at) ? pts[lo] : pts[hi];
  return Math.abs(p.t - at) <= within ? p : null;
}

export function mean(a: number[]) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null; }

/** Typical spacing between readings, in days. */
export function medianGap(pts: Pt[]): number {
  if (pts.length < 2) return Infinity;
  const g = pts.slice(1).map((p, i) => (p.t - pts[i].t) / DAY).sort((a, b) => a - b);
  return g[g.length >> 1];
}
