// Sleep: every night's sleep and mask time on one clock, one night in detail, and what the two devices say together.
// A night runs from noon to noon and is dated by the day it starts, and sleep still going at noon stays with the night it began in
// (nights.ts). Times in the vault are local wall-clock strings.
import { cached, type Vault } from 'vault-kit/server';
import { nightOf, sleepNights } from './nights.ts';

type Row = Record<string, any>;
type Iv = [number, number];
const all = (db: Vault['db'], sql: string, ...p: any[]) => db.prepare(sql).all(...p) as Row[];
const ms = (s: string) => Date.parse(s.slice(0, 19).replace(' ', 'T') + 'Z');
const noon = (night: string) => Date.parse(night + 'T12:00:00Z');
const minute = (s: string, night: string) => (ms(s) - noon(night)) / 60e3;
const clip = (x: number) => Math.round(Math.min(1440, Math.max(0, x)) * 10) / 10;
/** A minute of a night whose sleep can run past the next noon, so past 1440. */
const tenth = (x: number) => Math.round(Math.max(0, x) * 10) / 10;
const overlap = (a: Iv[], b: Iv[]) => { let o = 0; for (const [s, e] of a) for (const [s2, e2] of b) o += Math.max(0, Math.min(e, e2) - Math.max(s, s2)); return o; };
const total = (a: Iv[]) => a.reduce((x, [s, e]) => x + e - s, 0);
const pctl = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(p * (sorted.length - 1))))];
const EVENTS = ['Central Apnea', 'Obstructive Apnea', 'Hypopnea', 'Apnea'];
const STAGES: [string, string][] = [['Awake', 'Awake'], ['AsleepREM', 'REM'], ['AsleepCore', 'Core'], ['AsleepDeep', 'Deep'], ['AsleepUnspecified', 'Asleep, stage not recorded']];

interface Night { stages: [number, number, string][]; asleep: Iv[]; mask: Iv[]; events: [number, string, number][] }
/** When a night's recorded sleep ended, in minutes after its noon: more than 1440 when it ran into the next afternoon. */
const sleptUntil = (n: Night | undefined) => (n ? n.stages.reduce((m, s) => Math.max(m, s[1]), 0) : 0);
/** The night a moment belongs to: the one before while that night's sleep was still going, or else the noon-to-noon night it falls in. */
function nightAt(ns: Map<string, Night>, s: string) {
  const own = nightOf(s), before = new Date(noon(own) - 864e5).toISOString().slice(0, 10);
  return minute(s, before) < sleptUntil(ns.get(before)) ? before : own;
}

/** Per night: sleep stages from the source that recorded the most sleep, mask sessions and breathing events. */
function nights(v: Vault): Map<string, Night> {
  return cached(v, 'sleep:nights', () => {
    const out = new Map<string, Night>();
    const get = (d: string) => out.get(d) ?? out.set(d, { stages: [], asleep: [], mask: [], events: [] }).get(d)!;
    if (v.has('records')) {
      const bySource = new Map<string, Map<string, [number, number, string][]>>();
      const rows = all(v.db, "SELECT source, replace(value_text,'SleepAnalysis','') AS stage, start, end, start_utc AS a, end_utc AS b FROM records WHERE type='SleepAnalysis' AND end_utc > start_utc AND value_text <> 'SleepAnalysisInBed'");
      const night = sleepNights(rows as { source: string; start: string; a: number; b: number }[]);
      rows.forEach((r, i) => {
        const d = night[i], src = bySource.get(d) ?? bySource.set(d, new Map()).get(d)!;
        (src.get(r.source) ?? src.set(r.source, []).get(r.source)!).push([tenth(minute(r.start, d)), tenth(minute(r.end, d)), r.stage]);
      });
      for (const [d, src] of bySource) {
        let best: [number, number, string][] = [], bestMin = 0;
        for (const segs of src.values()) { const m = segs.filter(s => s[2].startsWith('Asleep')).reduce((a, s) => a + s[1] - s[0], 0); if (m > bestMin) { bestMin = m; best = segs; } }
        if (bestMin < 60) continue;
        best.sort((a, b) => a[0] - b[0]);
        const asleep: Iv[] = [];
        for (const [s, e, st] of best) if (st.startsWith('Asleep')) { const last = asleep[asleep.length - 1]; if (last && s - last[1] <= 2) last[1] = Math.max(last[1], e); else asleep.push([s, e]); }
        const n = get(d); n.stages = best; n.asleep = asleep;
      }
    }
    if (v.has('cpap_sessions')) {
      for (const r of all(v.db, "SELECT start, duration_s FROM cpap_sessions WHERE kind='PLD' AND duration_s > 0 ORDER BY start")) {
        // a session begun while the night before was still asleep belongs to that night, past its 1440th minute
        const d = nightAt(out, r.start), s = minute(r.start, d), at = d === nightOf(r.start) ? clip : tenth;
        get(d).mask.push([at(s), at(s + r.duration_s / 60)]);
      }
    }
    if (v.has('cpap_events')) {
      for (const r of all(v.db, `SELECT time, type, duration_s FROM cpap_events WHERE type IN (${EVENTS.map(() => '?').join(',')}) ORDER BY time`, ...EVENTS)) {
        const d = nightAt(out, r.time), at = d === nightOf(r.time) ? clip : tenth;
        // the machine stamps an event when it ends, so it began its own length earlier
        get(d).events.push([at(minute(r.time, d) - (r.duration_s ?? 0) / 60), r.type, Math.round(r.duration_s ?? 0)]);
      }
    }
    return out;
  });
}

/** Sleep tests on file, with what each one measured as its report states it. */
function sleepTests(v: Vault) {
  if (!v.has('doc_facts') || !v.has('doc_meta')) return [];
  const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
  return all(v.db, "SELECT file, date, title FROM doc_meta WHERE copy_of IS NULL AND lower(kind) LIKE '%sleep%' ORDER BY date").map(d => {
    const f: Record<string, unknown> = {};
    for (const r of all(v.db, "SELECT fields FROM doc_facts WHERE file=? AND type IN ('measurement', 'encounter')", d.file)) { try { Object.assign(f, JSON.parse(r.fields || '{}')); } catch { /* a fact without readable fields */ } }
    const rec = /^(\d{1,2}):(\d{2})$/.exec(String(f.recording ?? '')), hours = rec ? +rec[1] + +rec[2] / 60 : null;
    return { file: d.file as string, title: d.title as string | null, date: (typeof f.recorded === 'string' ? f.recorded : d.date) as string | null, device: typeof f.device === 'string' ? f.device : null, hours,
      ahi: num(f.ahi), odi: num(f.odi3), mean: num(f.spo2_mean), lowest: num(f.spo2_min), under88: num(f.spo2_below88_pct),
      obstructive: num(f.obstructive_apneas), central: num(f.central_or_mixed_apneas), hypopneas: num(f.hypopneas) };
  }).filter(x => x.ahi != null);
}

function settings(v: Vault) {
  if (!v.has('cpap_str')) return { current: [], changes: [] };
  const SIG: [string, string, string | null, ((x: number) => string)?][] = [
    ['Mode', 'Mode', null, x => ({ 0: 'Fixed pressure', 1: 'Automatic pressure', 2: 'Automatic pressure (for Her)' } as Record<number, string>)[x] ?? String(x)],
    ['S.AS.MinPress', 'Lowest pressure', 'cmH₂O'], ['S.AS.MaxPress', 'Highest pressure', 'cmH₂O'], ['S.EPR.Level', 'Pressure relief on breathing out', 'cmH₂O'],
    ['S.RampTime', 'Ramp time', 'min'], ['S.HumLevel', 'Humidity level', null], ['S.Temp', 'Tube temperature', '°C'],
  ];
  const current: Row[] = [], changes: Row[] = [];
  for (const [sig, label, unit, fmt] of SIG) {
    const rows = all(v.db, "SELECT s.date, s.value FROM cpap_str s JOIN cpap_str d ON d.date=s.date AND d.signal='Duration' AND d.idx=0 AND d.value>0 WHERE s.signal=? AND s.idx=0 AND s.value >= 0 ORDER BY s.date", sig);
    if (!rows.length) continue;
    const show = (x: number) => (fmt ? fmt(Math.round(x)) : String(Math.round(x * 10) / 10));
    current.push({ label, value: show(rows[rows.length - 1].value), unit });
    for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i].value - rows[i - 1].value) > 0.05) changes.push({ date: rows[i].date, label, from: show(rows[i - 1].value), to: show(rows[i].value), unit });
  }
  changes.sort((a, b) => b.date.localeCompare(a.date));
  return { current, changes };
}

export function sleep(v: Vault) {
  return cached(v, 'sleep', () => {
    const ns = nights(v);
    const days = [...ns.keys()].sort();
    const list = days.map(d => {
      const n = ns.get(d)!;
      const st = (k: string) => { const m = n.stages.filter(s => s[2] === k).reduce((a, s) => a + s[1] - s[0], 0); return n.stages.length ? Math.round(m) : null; };
      const ev = (k: string) => n.events.filter(e => e[1] === k).length;
      return {
        d, a: n.asleep, m: n.mask, asleep: Math.round(total(n.asleep)), mask: Math.round(total(n.mask)), covered: Math.round(overlap(n.asleep, n.mask)),
        deep: st('AsleepDeep'), core: st('AsleepCore'), rem: st('AsleepREM'), awake: st('Awake'),
        ev: n.mask.length ? [ev('Central Apnea'), ev('Obstructive Apnea'), ev('Hypopnea'), ev('Apnea')] : null,
      };
    });

    // breathing events per hour on the mask, split by the sleep stage recorded at that minute
    const acc = new Map<string, { hours: number; ev: Record<string, number> }>();
    const slot = (k: string) => acc.get(k) ?? acc.set(k, { hours: 0, ev: {} }).get(k)!;
    let both = 0;
    for (const n of ns.values()) {
      if (!n.mask.length || !n.stages.length) continue;
      both++;
      let staged = 0;
      for (const [s, e, st] of n.stages) { const o = overlap([[s, e]], n.mask); slot(st).hours += o / 60; staged += o; }
      slot('none').hours += Math.max(0, total(n.mask) - staged) / 60;
      for (const [t, type] of n.events) { const seg = n.stages.find(x => t >= x[0] && t < x[1]); const k = slot(seg ? seg[2] : 'none'); k.ev[type] = (k.ev[type] ?? 0) + 1; }
    }
    const byStage = { nights: both, rows: [...STAGES, ['none', 'No sleep recorded by the watch'] as [string, string]].filter(([k]) => (acc.get(k)?.hours ?? 0) > 0.5).map(([k, label]) => {
      const a = acc.get(k)!;
      return { stage: label, hours: Math.round(a.hours), central: (a.ev['Central Apnea'] ?? 0) / a.hours, obstructive: (a.ev['Obstructive Apnea'] ?? 0) / a.hours, hypopnea: (a.ev['Hypopnea'] ?? 0) / a.hours, events: EVENTS.reduce((x, e) => x + (a.ev[e] ?? 0), 0) };
    }) };

    // blood oxygen readings, split by whether the watch had the person asleep at that minute
    const months = new Map<string, { asleep: number[]; awake: number[] }>();
    const hist = new Map<number, [number, number]>();
    // asleep readings in three groups: before the machine's first night, and since then with the mask on or off at that minute
    const firstMask = days.find(d => ns.get(d)!.mask.length > 0) ?? null;
    const groups: Record<'before' | 'mask' | 'off', number[]> = { before: [], mask: [], off: [] };
    let n = 0, first: string | null = null, last: string | null = null;
    if (v.has('records')) {
      for (const r of all(v.db, "SELECT start, value FROM records WHERE type='OxygenSaturation' AND value IS NOT NULL ORDER BY start")) {
        const d = nightAt(ns, r.start), t = minute(r.start, d), val = r.value <= 1 ? r.value * 100 : r.value;
        const asleep = !!ns.get(d)?.asleep.some(([s, e]) => t >= s && t <= e);
        const m = months.get(r.start.slice(0, 7)) ?? months.set(r.start.slice(0, 7), { asleep: [], awake: [] }).get(r.start.slice(0, 7))!;
        (asleep ? m.asleep : m.awake).push(val);
        if (asleep && firstMask) groups[d < firstMask ? 'before' : ns.get(d)!.mask.some(([s, e]) => t >= s && t <= e) ? 'mask' : 'off'].push(val);
        const h = hist.get(Math.round(val)) ?? hist.set(Math.round(val), [0, 0]).get(Math.round(val))!; h[asleep ? 0 : 1]++;
        n++; first ??= r.start.slice(0, 10); last = r.start.slice(0, 10);
      }
    }
    const stat = (a: number[]) => { if (a.length < 5) return null; const s = [...a].sort((x, y) => x - y); return { p10: pctl(s, 0.1), p50: pctl(s, 0.5), p90: pctl(s, 0.9), n: s.length }; };
    const spo2 = { n, first, last, months: [...months].sort((a, b) => a[0].localeCompare(b[0])).map(([month, m]) => ({ month, asleep: stat(m.asleep), awake: stat(m.awake) })),
      hist: [...hist].sort((a, b) => a[0] - b[0]).map(([value, [asleep, awake]]) => ({ value, asleep, awake })) };

    const share = (a: number[], under: number) => Math.round((a.filter(x => x < under).length / a.length) * 1000) / 10;
    const oxygen = (['before', 'mask', 'off'] as const).filter(k => groups[k].length >= 20).map(k => { const s = [...groups[k]].sort((x, y) => x - y); return { group: k, n: s.length, median: pctl(s, 0.5), lowest: s[0], under90: share(s, 90), under88: share(s, 88) }; });
    // the machine's own count of breathing events over every hour on the mask
    const worn = list.filter(x => x.ev && x.mask > 0), hours = worn.reduce((a, x) => a + x.mask / 60, 0), sum = (i: number) => worn.reduce((a, x) => a + x.ev![i], 0);
    const machine = hours > 0 ? { nights: worn.length, hours: Math.round(hours), first: worn[0].d, last: worn[worn.length - 1].d, ahi: (sum(0) + sum(1) + sum(2) + sum(3)) / hours, central: sum(0) / hours, obstructive: sum(1) / hours, hypopnea: sum(2) / hours } : null;

    // the sleep goal set on the phone, in hours
    const goal = v.has('records') ? (all(v.db, "SELECT value FROM records WHERE type='SleepDurationGoal' AND value IS NOT NULL ORDER BY start DESC LIMIT 1")[0]?.value as number | undefined) ?? null : null;
    return { nights: list, byStage, spo2, settings: settings(v), goal, tests: sleepTests(v), machine, oxygen };
  });
}

/** The pressure a machine was set to deliver on a night: its lowest and highest in automatic mode, or the one fixed pressure.
 *  Null for a night before the first setting on record: a machine's limits can change, so an earlier night's are not guessed from a later one. */
export function pressureRange(v: Vault, d: string) {
  if (!v.has('cpap_str')) return null;
  const val = (sig: string) => all(v.db, 'SELECT value FROM cpap_str WHERE signal=? AND idx=0 AND value >= 0 AND date <= ? ORDER BY date DESC LIMIT 1', sig, d)[0]?.value as number | undefined;
  const mode = val('Mode');
  if (mode == null) return null;
  if (Math.round(mode) === 0) { const p = val('S.C.Press'); return p == null ? null : { min: p, max: p, fixed: true }; }
  const min = val('S.AS.MinPress'), max = val('S.AS.MaxPress');
  return min == null || max == null ? null : { min, max, fixed: false };
}

/** One night, minute by minute: stages, heart rate, blood oxygen, and the machine's pressure, leak and events.
 *  Pressure is what the machine delivered. The pressure measured at the mask reads lower whenever the machine eases off as the person breathes out. */
export function sleepNight(v: Vault, d: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return { missing: true };
  const ns = nights(v), n = ns.get(d);
  // from noon to the next noon, or to the end of the sleep when it ran past that
  const from = `${d} 12:00:00`, to = new Date(noon(d) + Math.ceil(Math.max(1440, sleptUntil(n))) * 60e3).toISOString().slice(0, 19).replace('T', ' ');
  const perMinute = (type: string, scale = 1) => {
    const acc = new Map<number, [number, number]>();
    for (const r of all(v.db, 'SELECT start, value FROM records WHERE type=? AND start >= ? AND start < ? AND value IS NOT NULL', type, from, to)) {
      const k = Math.floor(minute(r.start, d)), a = acc.get(k) ?? acc.set(k, [0, 0]).get(k)!; a[0] += r.value * scale; a[1]++;
    }
    return [...acc].sort((a, b) => a[0] - b[0]).map(([k, [s, c]]) => [k, Math.round((s / c) * 10) / 10]);
  };
  // the sessions of this night: those begun in its window, less any that belong to the night before
  const mine = !v.has('cpap_pld') ? [] : all(v.db, "SELECT id, start FROM cpap_sessions WHERE kind='PLD' AND start >= ? AND start < ?", from, to).filter(s => nightAt(ns, s.start) === d).map(s => s.id as number);
  const machine = !mine.length ? [] : all(v.db, `SELECT substr(p.time,1,16) AS m, avg(coalesce(p.Press, p.MaskPress)) AS press, avg(p.Leak) AS leak, avg(p.RespRate) AS rr
      FROM cpap_pld p WHERE p.session_id IN (${mine.map(() => '?').join(',')}) GROUP BY 1 ORDER BY 1`, ...mine)
    .map(r => [Math.floor(minute(r.m + ':00', d)), r.press == null ? null : Math.round(r.press * 100) / 100, r.leak == null ? null : Math.round(r.leak * 60 * 10) / 10, r.rr == null ? null : Math.round(r.rr * 10) / 10]);
  const spo2Scale = v.has('records') && (all(v.db, "SELECT max(value) AS m FROM records WHERE type='OxygenSaturation'")[0]?.m ?? 100) <= 1 ? 100 : 1;
  // activity online during the night (the optional time-online module): each moment, and the quiet stretch worked out for the night
  const next = to.slice(0, 10);
  const online = !v.has('online_moments') ? [] : all(v.db, 'SELECT time, kind, source, product, strength FROM online_moments WHERE day IN (?, ?) AND time >= ? AND time < ? ORDER BY time', d, next, from, to)
    .map(r => [Math.floor(minute(r.time, d)), r.strength === 'strong' ? 1 : 0, [r.product ?? r.source, r.kind].filter(Boolean).join(', ')]);
  const q = !v.has('online_nights') ? null : (all(v.db, 'SELECT last_active AS last, first_active AS first, quiet_minutes AS minutes, quality, note FROM online_nights WHERE night = ?', d)[0] ?? null);
  // the quiet stretch's ends as minutes on the night's axis, so the chart can take them in
  const quiet = q && { ...q, edges: [q.last, q.first].filter(Boolean).map(s => Math.floor(minute(s, d))).filter(m => m >= 0 && m <= 1440) };
  return {
    d, stages: n?.stages ?? [], mask: n?.mask ?? [], events: n?.events ?? [], online, quiet,
    hr: v.has('records') ? perMinute('HeartRate') : [], spo2: v.has('records') ? perMinute('OxygenSaturation', spo2Scale) : [], machine, pressure: pressureRange(v, d),
  };
}
