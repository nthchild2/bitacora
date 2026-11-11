// Workouts: each one with its figures, and for the ones recorded with GPS the route point by point.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const num = (s: unknown) => { const x = parseFloat(String(s ?? '')); return Number.isFinite(x) ? x : null; };
const round = (x: number | null | undefined, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

export interface WorkoutItem {
  id: number; activity: string; start: string; end: string; minutes: number; device: string | null;
  km: number | null; kcal: number | null; bpm: number | null; bpmMin: number | null; bpmMax: number | null;
  indoor: boolean | null; tempC: number | null; humidity: number | null; ascentM: number | null; mets: number | null;
  /** the route's outline for a thumbnail: x, y pairs between 0 and 1, north up */
  shape: number[] | null; points: number;
}

/** A small outline of a route: at most 80 of its points, east and north in the same scale, fitted to a unit square. */
function outline(pts: { lat: number; lon: number }[]): number[] | null {
  if (pts.length < 2) return null;
  const step = Math.max(1, Math.ceil(pts.length / 80)), pick = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
  const k = Math.cos((pick[0].lat * Math.PI) / 180);
  const xs = pick.map(p => p.lon * k), ys = pick.map(p => p.lat);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), span = Math.max(x1 - x0, y1 - y0);
  if (!(span > 0)) return null;
  const ox = (1 - (x1 - x0) / span) / 2, oy = (1 - (y1 - y0) / span) / 2;
  return pick.flatMap((_, i) => [round(ox + (xs[i] - x0) / span, 3)!, round(oy + (y1 - ys[i]) / span, 3)!]);
}

/** Apple writes weather and climb with their units in the text ("65.2 degF", "5400 %", "1315 cm"). */
function details(meta: Map<string, string>) {
  const t = meta.get('HKWeatherTemperature'), h = meta.get('HKWeatherHumidity'), a = meta.get('HKElevationAscended'), indoor = meta.get('HKIndoorWorkout');
  const tv = num(t), hv = num(h), av = num(a);
  return {
    tempC: tv == null ? null : round(/degF/.test(t!) ? ((tv - 32) * 5) / 9 : tv, 1),
    humidity: hv == null ? null : round(hv > 100 ? hv / 100 : hv, 0),
    ascentM: av == null ? null : round(/cm/.test(a!) ? av / 100 : av, 0),
    mets: round(num(meta.get('HKAverageMETs')), 1),
    indoor: indoor == null ? null : indoor === '1',
  };
}

export function workouts(v: Vault): WorkoutItem[] {
  return cached(v, 'workouts', () => {
    if (!v.has('workouts')) return [];
    const stats = new Map<number, Row[]>(), meta = new Map<number, Map<string, string>>(), routes = new Map<string, { lat: number; lon: number }[]>();
    if (v.has('workout_stats')) for (const s of all(v.db, 'SELECT workout_id, type, unit, sum, average, minimum, maximum FROM workout_stats')) (stats.get(s.workout_id) ?? stats.set(s.workout_id, []).get(s.workout_id)!).push(s);
    if (v.has('workout_meta')) for (const m of all(v.db, 'SELECT workout_id, key, value FROM workout_meta')) (meta.get(m.workout_id) ?? meta.set(m.workout_id, new Map()).get(m.workout_id)!).set(m.key, m.value);
    if (v.has('route_points')) for (const p of all(v.db, 'SELECT route_file, lat, lon FROM route_points ORDER BY route_file, time')) (routes.get(p.route_file) ?? routes.set(p.route_file, []).get(p.route_file)!).push({ lat: p.lat, lon: p.lon });
    return all(v.db, 'SELECT id, activity, device, duration_min, start, end, route_file FROM workouts ORDER BY start DESC').map(w => {
      const st = stats.get(w.id) ?? [], hr = st.find(s => s.type === 'HeartRate'), dist = st.find(s => /^Distance/.test(s.type)), pts = w.route_file ? routes.get(w.route_file) ?? [] : [];
      return {
        id: w.id, activity: w.activity, start: w.start, end: w.end, minutes: round(w.duration_min, 2)!, device: w.device,
        km: dist?.sum == null ? null : round(dist.unit === 'mi' ? dist.sum * 1.609344 : dist.sum, 2), kcal: round(st.find(s => s.type === 'ActiveEnergyBurned')?.sum, 0),
        bpm: round(hr?.average, 0), bpmMin: round(hr?.minimum, 0), bpmMax: round(hr?.maximum, 0),
        ...details(meta.get(w.id) ?? new Map()), shape: outline(pts), points: pts.length,
      };
    });
  });
}

/** One workout in full: its route (time, position, altitude, speed, accuracy), heart-rate readings, zones, segments, and everything else recorded about it. */
export function workout(v: Vault, id: number) {
  const item = workouts(v).find(w => w.id === id);
  if (!item) return { missing: true };
  const w = all(v.db, 'SELECT * FROM workouts WHERE id=?', id)[0];
  const since = `CAST(strftime('%s', ?) AS INTEGER)`;   // seconds since the workout began, both sides read the same way
  let route: Row | null = null;
  if (w.route_file && v.has('route_points')) {
    const cols = new Set(all(v.db, 'PRAGMA table_info(route_points)').map(c => c.name as string));
    const pts = all(v.db, `SELECT CAST(strftime('%s', time) AS INTEGER) AS t, lat, lon, ele, speed, h_acc${cols.has('v_acc') ? ', v_acc' : ''} FROM route_points WHERE route_file=? ORDER BY time`, w.route_file);
    if (pts.length > 1) {
      // a route's times are UTC; the workout's start as a universal time places them. Without one, the route is taken to end when the workout does.
      const startT = typeof w.start_utc === 'number' ? w.start_utc : pts[pts.length - 1].t - Math.round(item.minutes * 60);
      route = {
        t: pts.map(p => p.t - startT), lat: pts.map(p => p.lat), lon: pts.map(p => p.lon),
        // a point the watch had no altitude for is stored as 0 with an accuracy of -1
        ele: pts.map(p => (cols.has('v_acc') ? (p.v_acc < 0 ? null : round(p.ele, 1)) : p.ele === 0 ? null : round(p.ele, 1))),
        speed: pts.map(p => round(p.speed, 2)), acc: pts.map(p => round(p.h_acc, 1)),
      };
    }
  }
  const beats = new Map<number, number>();
  for (const t of ['records', 'records_earlier']) {
    if (!v.has(t)) continue;
    for (const r of all(v.db, `SELECT CAST(strftime('%s', start) AS INTEGER) - ${since} AS t, value FROM ${t} WHERE type='HeartRate' AND start BETWEEN ? AND ? AND value IS NOT NULL`, w.start, w.start, w.end)) beats.set(r.t, r.value);
  }
  return {
    ...item, source: w.source,
    route,
    heart: [...beats].sort((a, b) => a[0] - b[0]),
    zones: !v.has('workout_zones') ? [] : all(v.db, "SELECT zone_index AS zone, minimum AS min, maximum AS max, duration_min AS minutes FROM workout_zones WHERE workout_id=? AND zone_type='HeartRate' ORDER BY zone_index", id),
    events: !v.has('workout_events') ? [] : all(v.db, `SELECT type, CAST(strftime('%s', start) AS INTEGER) - ${since} AS t, duration_min AS minutes FROM workout_events WHERE workout_id=? ORDER BY start, duration_min DESC`, w.start, id),
    stats: !v.has('workout_stats') ? [] : all(v.db, 'SELECT type, unit, sum, average, minimum, maximum FROM workout_stats WHERE workout_id=?', id),
    meta: !v.has('workout_meta') ? [] : all(v.db, 'SELECT key, value FROM workout_meta WHERE workout_id=?', id),
  };
}
