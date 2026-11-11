import { useState } from 'react';
import { fmtDate, fmtMonth, fmtNum } from '../lib/format';
import { useWidth } from '../charts/useWidth';

export interface Vital { time: string; systolic: number | null; diastolic: number | null; pulse: number | null; resp_rate: number | null; temp_c: number | null; weight_kg: number | null; height_cm: number | null; source: string | null }
export interface Alert { type: string; date: string; minutes: number; threshold: number | null; vo2: number | null }
export interface Motion { month: string; context: number; bpm: number; n: number }

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const when = (s: string) => fmtDate(s.slice(0, 10)) + (s.length > 10 ? ` · ${s.slice(11, 16)}` : '');

/** Heart rate while still and while moving, month by month. The watch notes which it was at each reading; a dot is a month's average. */
export function MotionChart({ rows }: { rows: Motion[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const KIND = [{ k: 1, label: 'Still', color: 'var(--c-sleep)' }, { k: 2, label: 'Moving', color: 'var(--c-heart)' }];
  const months = [...new Set(rows.map(r => r.month))].sort();
  const get = (m: string, k: number) => rows.find(r => r.month === m && r.context === k && r.n >= 20);
  const vals = rows.filter(r => r.context > 0 && r.n >= 20).map(r => r.bpm);
  if (months.length < 2 || !vals.length) return null;
  const lo = Math.floor(Math.min(...vals) / 5) * 5, hi = Math.ceil(Math.max(...vals) / 5) * 5;
  const L = 40, R = 14, H = 200, pw = Math.max(40, w - L - R);
  const x = (i: number) => L + (i / (months.length - 1)) * pw, y = (b: number) => 12 + (1 - (b - lo) / (hi - lo || 1)) * (H - 40);
  return (
    <section className="surface">
      <div ref={ref} style={{ position: 'relative' }} onPointerLeave={() => setAt(null)}
        onPointerMove={e => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(months.length - 1, Math.round(((e.clientX - b.left - L) / pw) * (months.length - 1))))); }}>
        <div className="surface-head"><h2>Heart rate, still and moving</h2><div className="legend" style={{ margin: 0 }}>{KIND.map(s => <span key={s.k}><i className="swatch" style={{ background: s.color }} />{s.label}</span>)}</div></div>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H} role="img" aria-label={`Average heart rate each month while still and while moving, from ${lo} to ${hi} beats a minute`}>
            {[lo, (lo + hi) / 2, hi].map(b => <g key={b}><line className="gridline" x1={L} x2={L + pw} y1={y(b)} y2={y(b)} /><text x={L - 8} y={y(b)} dy="0.32em" textAnchor="end">{Math.round(b)}</text></g>)}
            {KIND.map(s => {
              let path = '', open = false;
              months.forEach((m, i) => { const r = get(m, s.k); if (!r) { open = false; return; } path += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(r.bpm).toFixed(1)}`; open = true; });
              return <g key={s.k}><path d={path} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />{months.map((m, i) => { const r = get(m, s.k); return r && <circle key={m} cx={x(i)} cy={y(r.bpm)} r={3.2} fill={s.color} />; })}</g>;
            })}
            {months.map((m, i) => (m.endsWith('-01') || i === 0) && <text key={m} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : 'middle'}>{m.endsWith('-01') ? m.slice(0, 4) : fmtMonth(m + '-15')}</text>)}
            {at != null && <line className="wk-cursor" x1={x(at)} x2={x(at)} y1={8} y2={H - 24} />}
          </svg>
        )}
        {at != null && w > 0 && (
          <div className="tip" style={{ left: Math.min(Math.max(x(at), 110), w - 110), top: 44, transform: 'translate(-50%, 0)' }}>
            <div className="t-date">{fmtMonth(months[at] + '-15')}</div>
            {KIND.map(s => { const r = get(months[at], s.k); return <div key={s.k} className="t-row"><i className="swatch" style={{ background: s.color }} /><span>{s.label}</span><b>{r ? `${fmtNum(r.bpm, 0)} bpm` : '–'}</b><span>{r ? `${r.n.toLocaleString('en-US')} readings` : ''}</span></div>; })}
          </div>
        )}
      </div>
    </section>
  );
}

/** Readings written down at a visit or photographed from a home monitor, as they were noted. */
export function Vitals({ rows }: { rows: Vital[] }) {
  if (!rows.length) return null;
  const has = (k: keyof Vital) => rows.some(r => r[k] != null);
  return (
    <section className="surface">
      <div className="surface-head"><h2>Readings from visits and photos</h2><span>{rows.length}</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>Date</th><th className="num">Blood pressure</th>{has('pulse') && <th className="num">Pulse</th>}{has('resp_rate') && <th className="num">Breathing</th>}{has('temp_c') && <th className="num">Temperature</th>}{has('weight_kg') && <th className="num">Weight</th>}{has('height_cm') && <th className="num">Height</th>}<th>From</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td style={{ whiteSpace: 'nowrap' }}>{when(r.time)}</td>
            <td className="num"><b style={{ fontWeight: 650 }}>{r.systolic != null && r.diastolic != null ? `${fmtNum(r.systolic, 0)}/${fmtNum(r.diastolic, 0)}` : '–'}</b> <span className="muted">mmHg</span></td>
            {has('pulse') && <td className="num">{r.pulse != null ? `${fmtNum(r.pulse, 0)} bpm` : '–'}</td>}
            {has('resp_rate') && <td className="num">{r.resp_rate != null ? `${fmtNum(r.resp_rate, 0)} a min` : '–'}</td>}
            {has('temp_c') && <td className="num">{r.temp_c != null ? `${fmtNum(r.temp_c, 1)} °C` : '–'}</td>}
            {has('weight_kg') && <td className="num">{r.weight_kg != null ? `${fmtNum(r.weight_kg, 1)} kg` : '–'}</td>}
            {has('height_cm') && <td className="num">{r.height_cm != null ? `${fmtNum(r.height_cm, 0)} cm` : '–'}</td>}
            <td className="muted">{r.source ? cap(r.source) : ''}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

const ALERT: Record<string, string> = { LowCardioFitnessEvent: 'Low cardio fitness', HighHeartRateEvent: 'High heart rate', LowHeartRateEvent: 'Low heart rate', IrregularHeartRhythmEvent: 'Irregular rhythm' };
/** What the watch flagged, with the figure it gave. */
export function Alerts({ rows }: { rows: Alert[] }) {
  if (!rows.length) return null;
  return (
    <section className="surface">
      <div className="surface-head"><h2>Flagged by the watch</h2><span>{rows.length}</span></div>
      {[...rows].reverse().map((a, i) => (
        <div key={i} className="kv-row">
          <span><b style={{ fontWeight: 650 }}>{ALERT[a.type] ?? a.type}</b><span className="muted"> · {when(a.date)}</span></span>
          <span className="num">
            {a.vo2 != null ? `VO₂ max ${fmtNum(a.vo2, 1)}${a.threshold != null ? ` · alert under ${fmtNum(a.threshold, 0)}` : ''}`
              : a.threshold != null ? `${a.type.startsWith('Low') ? 'Under' : 'Over'} ${fmtNum(a.threshold, 0)} bpm${a.minutes > 0 && a.minutes < 600 ? ` for ${a.minutes} min` : ''}` : ''}
          </span>
        </div>
      ))}
    </section>
  );
}
