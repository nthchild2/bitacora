// Heart: heart rate by hour and month, blood pressure readings, ECG recordings and workouts.
import { inflateSync } from 'node:zlib';
import type { Vault } from './vault.ts';
import { cached } from './memo.ts';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];

function samples(blob: Uint8Array): Float32Array {
  const raw = inflateSync(blob);
  return new Float32Array(raw.buffer, raw.byteOffset, Math.floor(raw.byteLength / 4));
}

/** Heart rate from a one-lead tracing: beats are the sharp peaks left after removing slow drift; the rate is the median gap between them. */
function rateOf(x: Float32Array, hz: number): number | null {
  if (x.length < hz * 5) return null;
  const w = Math.round(hz * 0.2), y = new Float32Array(x.length);
  let sum = 0;
  for (let i = 0; i < x.length; i++) { sum += x[i]; if (i >= w) sum -= x[i - w]; y[i] = x[i] - sum / Math.min(i + 1, w); }
  const sorted = Float32Array.from(y).sort(), thr = 0.5 * sorted[Math.floor(sorted.length * 0.995)];
  if (!(thr > 0)) return null;
  const peaks: number[] = [], refractory = Math.round(hz * 0.25);
  for (let i = 1; i < y.length - 1; i++) {
    if (y[i] > thr && y[i] >= y[i - 1] && y[i] >= y[i + 1]) {
      if (peaks.length && i - peaks[peaks.length - 1] < refractory) { if (y[i] > y[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i; } else peaks.push(i);
    }
  }
  if (peaks.length < 4) return null;
  const gaps = peaks.slice(1).map((p, i) => p - peaks[i]).sort((a, b) => a - b), bpm = (60 * hz) / gaps[gaps.length >> 1];
  return bpm >= 30 && bpm <= 220 ? Math.round(bpm) : null;
}

export function heart(v: Vault) {
  return cached(v, 'heart', () => {
    const byMonth = new Map<string, (number | null)[]>();
    if (v.has('records')) {
      for (const r of all(v.db, "SELECT substr(start,1,7) AS m, CAST(substr(start,12,2) AS INTEGER) AS h, avg(value) AS bpm, count(*) AS n FROM records WHERE type='HeartRate' AND value IS NOT NULL GROUP BY 1, 2")) {
        const row = byMonth.get(r.m) ?? byMonth.set(r.m, Array(24).fill(null)).get(r.m)!;
        if (r.n >= 5) row[r.h] = Math.round(r.bpm * 10) / 10;
      }
    }
    const hourly = [...byMonth].sort((a, b) => a[0].localeCompare(b[0])).map(([month, hours]) => ({ month, hours }));
    const ecgs = !v.has('ecg') ? [] : all(v.db, 'SELECT id, recorded, classification, sample_rate_hz, samples FROM ecg ORDER BY recorded').map(r => {
      let bpm: number | null = null;
      try { bpm = rateOf(samples(r.samples), r.sample_rate_hz || 512); } catch { /* unreadable tracing */ }
      return { id: r.id, date: (r.recorded ?? '').slice(0, 19), classification: r.classification, bpm };
    });
    const bp = !v.has('blood_pressure') ? [] : all(v.db, 'SELECT start, systolic, diastolic FROM blood_pressure WHERE systolic IS NOT NULL AND diastolic IS NOT NULL GROUP BY start ORDER BY start').map(r => [r.start, r.systolic, r.diastolic]);
    const workouts = !v.has('workouts') ? [] : all(v.db, `SELECT substr(w.start,1,7) AS month, w.activity, count(*) AS n, round(sum(w.duration_min)) AS minutes,
        round(avg((SELECT s.average FROM workout_stats s WHERE s.workout_id=w.id AND s.type='HeartRate'))) AS bpm FROM workouts w GROUP BY 1, 2 ORDER BY 1`);
    // readings written down at a visit or photographed from a home monitor
    const vitals = !v.has('vital_signs') ? [] : all(v.db, 'SELECT time, systolic, diastolic, pulse, resp_rate, temp_c, weight_kg, height_cm, source FROM vital_signs ORDER BY time');
    // what the watch flagged, with the figure it gave for it
    const detail = (id: number) => new Map(v.has('record_meta') ? all(v.db, 'SELECT key, value FROM record_meta WHERE record_id=?', id).map(m => [m.key as string, m.value as string]) : []);
    const alerts = !v.has('records') ? [] : all(v.db, "SELECT id, type, start, (end_utc - start_utc) / 60.0 AS minutes FROM records WHERE type IN ('LowCardioFitnessEvent','HighHeartRateEvent','LowHeartRateEvent','IrregularHeartRhythmEvent') ORDER BY start").map(r => {
      const m = detail(r.id), num = (k: string) => { const x = parseFloat(m.get(k) ?? ''); return Number.isFinite(x) ? x : null; };
      return { type: r.type as string, date: r.start as string, minutes: Math.round(r.minutes), threshold: num('HKHeartRateEventThreshold') ?? num('HKLowCardioFitnessEventThreshold'), vo2: num('HKVO2MaxValue') };
    });
    // heart rate while still and while moving, month by month: the watch notes which it was at each reading
    const motion = !v.has('record_meta') ? [] : all(v.db, `SELECT substr(r.start,1,7) AS month, m.value AS context, avg(r.value) AS bpm, count(*) AS n FROM record_meta m JOIN records r ON r.id = m.record_id
        WHERE m.key='HKMetadataKeyHeartRateMotionContext' AND r.value IS NOT NULL GROUP BY 1, 2 ORDER BY 1`).map(r => ({ month: r.month, context: Number(r.context), bpm: Math.round(r.bpm * 10) / 10, n: r.n }));
    return { hourly, ecgs, bp, workouts, vitals, alerts, motion };
  });
}

export function ecg(v: Vault, id: number) {
  const r = v.has('ecg') ? all(v.db, 'SELECT id, recorded, classification, symptoms, device, sample_rate_hz, lead, unit, samples FROM ecg WHERE id=?', id)[0] : undefined;
  if (!r) return { missing: true };
  const x = samples(r.samples), hz = r.sample_rate_hz || 512;
  return { id: r.id, date: (r.recorded ?? '').slice(0, 19), classification: r.classification, symptoms: r.symptoms || null, device: r.device, lead: r.lead, unit: r.unit, hz, bpm: rateOf(x, hz), samples: Array.from(x, s => Math.round(s)) };
}

/** "1:32:00.14 a.m." -> seconds since midnight. Apple writes each beat as a clock time in the language of the phone. */
function clockSeconds(s: string): number | null {
  const m = /(\d{1,2}):(\d{2}):(\d{2}(?:\.\d+)?)\s*([ap])?/i.exec(s.replace(/[\u202f\u00a0]/g, ' '));
  if (!m) return null;
  const h = m[4] ? (Number(m[1]) % 12) + (m[4].toLowerCase() === 'p' ? 12 : 0) : Number(m[1]);
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** The heartbeats behind each heart-rate-variability reading of one day: when each beat fell and the rate at that beat. */
export function beats(v: Vault, d: string) {
  if (!v.has('hrv_beats') || !v.has('records')) return { missing: true };
  const days = cached(v, 'beats:days', () => all(v.db, 'SELECT DISTINCT substr(r.start,1,10) AS day FROM records r WHERE r.id IN (SELECT DISTINCT record_id FROM hrv_beats) ORDER BY 1').map(r => r.day as string));
  if (!days.length) return { missing: true };
  const i = days.includes(d) ? days.indexOf(d) : days.length - 1, day = days[i];
  const items = all(v.db, "SELECT id, start, value, unit FROM records WHERE type='HeartRateVariabilitySDNN' AND start >= ? AND start <= ? AND id IN (SELECT record_id FROM hrv_beats) ORDER BY start", day + ' 00:00:00', day + ' 23:59:59').map(r => {
    const raw = all(v.db, 'SELECT time, bpm FROM hrv_beats WHERE record_id=? ORDER BY rowid', r.id);
    let first: number | null = null;
    const list: [number, number][] = [];
    for (const b of raw) {
      const s = clockSeconds(b.time);
      if (s == null || b.bpm == null) continue;
      if (first == null) first = s;
      list.push([Math.round(((s - first + 86400) % 86400) * 100) / 100, b.bpm]);   // a reading that runs past midnight keeps counting up
    }
    return { id: r.id, start: r.start, sdnn: r.value, unit: r.unit, beats: list };
  });
  return { day, prev: days[i - 1] ?? null, next: days[i + 1] ?? null, first: days[0], last: days[days.length - 1], days: days.length, items };
}
