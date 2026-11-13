// Breath by breath: the airflow and pressure a CPAP machine records many times a second, for one night.
// A night runs from noon to noon, like the rest of Sleep; times are seconds after that noon.
import { inflateSync } from 'node:zlib';
import type { Vault } from 'vault-kit/server';

type Row = Record<string, any>;
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const ms = (s: string) => Date.parse(s.slice(0, 19).replace(' ', 'T') + 'Z');
const noon = (night: string) => Date.parse(night + 'T12:00:00Z');
const span = (d: string): [string, string] => [`${d} 12:00:00`, `${new Date(noon(d) + 864e5).toISOString().slice(0, 10)} 12:00:00`];
const BUCKET = 10;   // seconds summarised into one step of the night's overview

interface Wave { session: number; signal: string; t: number; hz: number; n: number; gain: number; offset: number }

/** The recordings that start in a night, with where each begins. */
function waves(v: Vault, d: string): Wave[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !v.has('cpap_waveforms')) return [];
  const [from, to] = span(d);
  return all(v.db, 'SELECT session_id, signal, start, rate_hz, n, gain, "offset" AS off FROM cpap_waveforms WHERE start >= ? AND start < ? ORDER BY start', from, to)
    .map(r => ({ session: r.session_id, signal: r.signal, t: (ms(r.start) - noon(d)) / 1000, hz: r.rate_hz, n: r.n, gain: r.gain, offset: r.off ?? 0 }));
}

// samples are stored compressed; the last few recordings opened are kept ready, since one night is read again and again while it is looked at
const open = new Map<string, Int16Array>();
function samples(v: Vault, w: Wave): Int16Array {
  const key = `${v.path}:${w.session}:${w.signal}`;
  let x = open.get(key);
  if (!x) {
    const r = all(v.db, 'SELECT data FROM cpap_waveforms WHERE session_id=? AND signal=?', w.session, w.signal)[0];
    const raw = inflateSync(r.data as Uint8Array);
    x = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + w.n * 2));
    if (open.size >= 8) open.delete(open.keys().next().value!);
  } else open.delete(key);
  open.set(key, x);
  return x;
}

/** The whole night at a glance: for each ten seconds the lowest and highest airflow and the mean pressure, and every event the machine flagged. */
export function breathNight(v: Vault, d: string) {
  const ws = waves(v, d), flows = ws.filter(w => w.signal === 'Flow');
  if (!flows.length) return { d, bucket: BUCKET, sessions: [], events: [] };
  const sessions = flows.map(f => {
    const x = samples(v, f), per = Math.round(f.hz * BUCKET), k = Math.ceil(f.n / per);
    const lo: number[] = [], hi: number[] = [];
    for (let b = 0; b < k; b++) {
      let a = Infinity, z = -Infinity;
      for (let i = b * per, e = Math.min(f.n, i + per); i < e; i++) { const s = x[i]; if (s < a) a = s; if (s > z) z = s; }
      lo.push(Math.round((a * f.gain + f.offset) * 1000) / 1000); hi.push(Math.round((z * f.gain + f.offset) * 1000) / 1000);
    }
    const p = ws.find(w => w.signal === 'Press' && w.session === f.session), press: number[] = [];
    if (p) {
      const y = samples(v, p), pp = Math.round(p.hz * BUCKET);
      for (let b = 0; b * pp < p.n; b++) { let s = 0, c = 0; for (let i = b * pp, e = Math.min(p.n, i + pp); i < e; i++) { s += y[i]; c++; } press.push(Math.round(((s / c) * p.gain + p.offset) * 100) / 100); }
    }
    return { t: f.t, seconds: f.n / f.hz, hz: f.hz, lo, hi, press };
  });
  const [from, to] = span(d);
  // the machine stamps an event when it ends: an apnea of 12 seconds stamped 01:56:01 began at 01:55:49
  const events = !v.has('cpap_events') ? [] : all(v.db, "SELECT time, type, duration_s FROM cpap_events WHERE time >= ? AND time < ? AND type <> 'Recording starts' ORDER BY time", from, to)
    .map(e => ({ end: (ms(e.time) - noon(d)) / 1000, seconds: e.duration_s ?? 0, type: e.type as string }));
  return { d, bucket: BUCKET, sessions, events };
}

/** A stretch of the night at full detail: every sample of airflow and pressure between two moments. */
export function breathWindow(v: Vault, d: string, t: number, len: number) {
  const a = Number.isFinite(t) ? t : 0, b = a + Math.min(900, Math.max(5, Number.isFinite(len) ? len : 120));
  const ws = waves(v, d);
  const parts = ws.filter(w => w.signal === 'Flow' && w.t < b && w.t + w.n / w.hz > a).map(f => {
    const i0 = Math.max(0, Math.floor((a - f.t) * f.hz)), i1 = Math.min(f.n, Math.ceil((b - f.t) * f.hz));
    const x = samples(v, f), flow: number[] = [];
    for (let i = i0; i < i1; i++) flow.push(Math.round((x[i] * f.gain + f.offset) * 1000) / 1000);
    const p = ws.find(w => w.signal === 'Press' && w.session === f.session), press: number[] = [];
    if (p) { const y = samples(v, p); for (let i = Math.max(0, Math.floor((a - p.t) * p.hz)), e = Math.min(p.n, Math.ceil((b - p.t) * p.hz)); i < e; i++) press.push(Math.round((y[i] * p.gain + p.offset) * 100) / 100); }
    return { t: f.t + i0 / f.hz, hz: f.hz, flow, press };
  });
  return { d, from: a, to: b, parts };
}
