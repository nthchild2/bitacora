// Workouts: each one with its figures, and for the ones recorded with GPS the route point by point.
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const num = (s: unknown) => { const x = parseFloat(String(s ?? '')); return Number.isFinite(x) ? x : null; };
const round = (x: number | null | undefined, d = 1) => (x == null ? null : Math.round(x * 10 ** d) / 10 ** d);

export interface WorkoutItem {
  /** "apple:12" or "fit:340": the source and the row it is */
  id: string; origin: string; activity: string; start: string; end: string; minutes: number; device: string | null;
  km: number | null; kcal: number | null; kcalAll: number | null; steps: number | null; bpm: number | null; bpmMin: number | null; bpmMax: number | null;
  indoor: boolean | null; tempC: number | null; humidity: number | null; ascentM: number | null; mets: number | null;
  /** the route's outline for a thumbnail: x, y pairs between 0 and 1, north up */
  shape: number[] | null; points: number;
}

/** A small outline of a route: about 48 of its points, east and north in the same scale, fitted to a unit square. */
function outline(pts: { lat: number; lon: number }[]): number[] | null {
  if (pts.length < 2) return null;
  const step = Math.max(1, Math.ceil(pts.length / 48)), pick = pts.filter((_, i) => i % step === 0 || i === pts.length - 1);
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

// what Google Fit calls an activity, in the words used for the same activity from other sources
const FIT_ACTIVITY: Record<string, string> = { biking: 'Cycling', walking: 'Walking', running: 'Running', calisthenics: 'Calisthenics', other: 'Other' };
const FIT_APP: Record<string, string> = { 'com.google.android.gms': 'Google Fit', 'com.google.android.apps.fitness': 'Google Fit', 'com.xiaomi.hm.health': 'Zepp Life', 'com.sec.android.app.shealth': 'Samsung Health', 'com.huawei.health': 'Huawei Health' };
const appName = (pkg: string | null) => (pkg ? FIT_APP[pkg] ?? pkg : null);

export function workouts(v: Vault): WorkoutItem[] {
  return cached(v, 'workouts', () => [...appleWorkouts(v), ...fitWorkouts(v)].sort((a, b) => b.start.localeCompare(a.start)));
}

function appleWorkouts(v: Vault): WorkoutItem[] {
  {
    if (!v.has('workouts')) return [];
    const stats = new Map<number, Row[]>(), meta = new Map<number, Map<string, string>>(), routes = new Map<string, { lat: number; lon: number }[]>();
    if (v.has('workout_stats')) for (const s of all(v.db, 'SELECT workout_id, type, unit, sum, average, minimum, maximum FROM workout_stats')) (stats.get(s.workout_id) ?? stats.set(s.workout_id, []).get(s.workout_id)!).push(s);
    if (v.has('workout_meta')) for (const m of all(v.db, 'SELECT workout_id, key, value FROM workout_meta')) (meta.get(m.workout_id) ?? meta.set(m.workout_id, new Map()).get(m.workout_id)!).set(m.key, m.value);
    if (v.has('route_points')) for (const p of all(v.db, 'SELECT route_file, lat, lon FROM route_points ORDER BY route_file, time')) (routes.get(p.route_file) ?? routes.set(p.route_file, []).get(p.route_file)!).push({ lat: p.lat, lon: p.lon });
    return all(v.db, 'SELECT id, activity, device, duration_min, start, end, route_file FROM workouts ORDER BY start DESC').map(w => {
      const st = stats.get(w.id) ?? [], hr = st.find(s => s.type === 'HeartRate'), dist = st.find(s => /^Distance/.test(s.type)), pts = w.route_file ? routes.get(w.route_file) ?? [] : [];
      return {
        id: `apple:${w.id}`, origin: 'Apple Health', activity: w.activity, start: w.start, end: w.end, minutes: round(w.duration_min, 2)!, device: w.device,
        km: dist?.sum == null ? null : round(dist.unit === 'mi' ? dist.sum * 1.609344 : dist.sum, 2), kcal: round(st.find(s => s.type === 'ActiveEnergyBurned')?.sum, 0), kcalAll: null, steps: null,
        bpm: round(hr?.average, 0), bpmMin: round(hr?.minimum, 0), bpmMax: round(hr?.maximum, 0),
        ...details(meta.get(w.id) ?? new Map()), shape: outline(pts), points: pts.length,
      };
    });
  }
}

/** Google Fit's sessions other than sleep, each with the track recorded for it. Points outside the session's own minutes belong to another activity in the same file and are left to it. */
function fitWorkouts(v: Vault): WorkoutItem[] {
  if (!v.has('fit_sessions')) return [];
  const tracks = new Map<number, { lat: number; lon: number }[]>(), hr = new Map<number, number[]>();
  if (v.has('fit_track_points')) {
    for (const p of all(v.db, `SELECT p.session_id AS s, p.lat, p.lon, p.heart_rate AS bpm FROM fit_track_points p JOIN fit_sessions f ON f.id = p.session_id
        WHERE p.time_utc BETWEEN f.start_utc - 60 AND f.end_utc + 60 ORDER BY p.session_id, p.time_utc`)) {
      if (p.lat != null && p.lon != null) (tracks.get(p.s) ?? tracks.set(p.s, []).get(p.s)!).push({ lat: p.lat, lon: p.lon });
      if (p.bpm != null) (hr.get(p.s) ?? hr.set(p.s, []).get(p.s)!).push(p.bpm);
    }
  }
  return all(v.db, "SELECT id, activity, start, end, minutes, steps, distance_m, calories, app FROM fit_sessions WHERE activity NOT LIKE 'sleep%' AND start IS NOT NULL AND end IS NOT NULL").map(f => {
    const pts = tracks.get(f.id) ?? [], beats = hr.get(f.id) ?? [];
    return {
      id: `fit:${f.id}`, origin: 'Google Fit', activity: FIT_ACTIVITY[f.activity] ?? f.activity.replace(/^./, (c: string) => c.toUpperCase()).replace(/[._]/g, ' '),
      start: f.start, end: f.end, minutes: round(f.minutes, 2)!, device: appName(f.app),
      km: f.distance_m == null ? null : round(f.distance_m / 1000, 2), kcal: null, kcalAll: round(f.calories, 0), steps: round(f.steps, 0),
      bpm: beats.length ? round(beats.reduce((a, b) => a + b, 0) / beats.length, 0) : null, bpmMin: beats.length ? Math.min(...beats) : null, bpmMax: beats.length ? Math.max(...beats) : null,
      indoor: null, tempC: null, humidity: null, ascentM: null, mets: null, shape: outline(pts), points: pts.length,
    };
  });
}

/** One workout in full: its route (time, position, altitude, speed, accuracy), heart-rate readings, zones, segments, and everything else recorded about it. */
export function workout(v: Vault, id: string) {
  const item = workouts(v).find(w => w.id === id);
  if (!item) return { missing: true };
  const row = Number(id.split(':')[1]);
  return id.startsWith('fit:') ? fitWorkout(v, item, row) : appleWorkout(v, item, row);
}

function fitWorkout(v: Vault, item: WorkoutItem, id: number) {
  // the exact nanosecond times are longer than a JavaScript number holds, so the columns are named
  const f = all(v.db, 'SELECT start_utc, end_utc, app, file, steps, distance_m, calories, heart_points FROM fit_sessions WHERE id=?', id)[0];
  const pts = !v.has('fit_track_points') ? [] : all(v.db, 'SELECT time_utc - ? AS t, lat, lon, ele, heart_rate FROM fit_track_points WHERE session_id=? AND time_utc BETWEEN ? AND ? ORDER BY time_utc',
    f.start_utc, id, f.start_utc - 60, f.end_utc + 60);
  const pos = pts.filter(p => p.lat != null && p.lon != null);
  return {
    ...item, source: appName(f.app),
    // Fit's tracks have no speed or accuracy for a point: only where it was and how high
    route: pos.length < 2 ? null : { t: pos.map(p => p.t), lat: pos.map(p => p.lat), lon: pos.map(p => p.lon), ele: pos.map(p => round(p.ele, 1)), speed: pos.map(() => null), acc: pos.map(() => null) },
    heart: pts.filter(p => p.heart_rate != null).map(p => [p.t, p.heart_rate]),
    laps: !v.has('fit_track_laps') ? [] : all(v.db, 'SELECT activity, start_utc - ? AS t, total_s AS seconds, distance_m AS metres, calories, avg_hr AS bpm, max_hr AS bpmMax, points FROM fit_track_laps WHERE session_id=? ORDER BY start_utc', f.start_utc, id),
    zones: [], events: [],
    stats: [['Steps', 'steps', f.steps], ['Distance', 'm', f.distance_m], ['Energy', 'kcal', f.calories], ['Heart Points', 'points', f.heart_points]].filter(x => x[2] != null)
      .map(([type, unit, sum]) => ({ type, unit, sum, average: null, minimum: null, maximum: null })),
    meta: [{ key: 'App', value: f.app }, { key: 'Session file', value: f.file }].filter(m => m.value),
  };
}

function appleWorkout(v: Vault, item: WorkoutItem, id: number) {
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
  // readings in the latest export, and the ones only an earlier export still had
  const during = `SELECT CAST(strftime('%s', start) AS INTEGER) - ${since} AS t, value`, when = `WHERE type='HeartRate' AND start BETWEEN ? AND ? AND value IS NOT NULL`;
  if (v.has('records')) for (const r of all(v.db, `${during} FROM records ${when}`, w.start, w.start, w.end)) beats.set(r.t, r.value);
  if (v.has('records_earlier')) for (const r of all(v.db, `${during} FROM records_earlier ${when}`, w.start, w.start, w.end)) beats.set(r.t, r.value);
  // the effort score the watch gave the workout, or the one you set yourself
  const effort = !v.has('records') ? undefined : all(v.db, "SELECT type, value FROM records WHERE type IN ('WorkoutEffortScore','EstimatedWorkoutEffortScore') AND start BETWEEN datetime(?, '-90 seconds') AND datetime(?, '+90 seconds') AND value IS NOT NULL ORDER BY type DESC", w.start, w.start)[0];
  return {
    ...item, source: w.source,
    effort: effort ? { score: effort.value as number, estimated: effort.type === 'EstimatedWorkoutEffortScore' } : null,
    route,
    heart: [...beats].sort((a, b) => a[0] - b[0]), laps: [],
    zones: !v.has('workout_zones') ? [] : all(v.db, "SELECT zone_index AS zone, minimum AS min, maximum AS max, duration_min AS minutes FROM workout_zones WHERE workout_id=? AND zone_type='HeartRate' ORDER BY zone_index", id),
    events: !v.has('workout_events') ? [] : all(v.db, `SELECT type, CAST(strftime('%s', start) AS INTEGER) - ${since} AS t, duration_min AS minutes FROM workout_events WHERE workout_id=? ORDER BY start, duration_min DESC`, w.start, id),
    stats: !v.has('workout_stats') ? [] : all(v.db, 'SELECT type, unit, sum, average, minimum, maximum FROM workout_stats WHERE workout_id=?', id),
    meta: !v.has('workout_meta') ? [] : all(v.db, 'SELECT key, value FROM workout_meta WHERE workout_id=?', id),
  };
}
