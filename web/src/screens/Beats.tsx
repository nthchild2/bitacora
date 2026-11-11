import { useState, type PointerEvent } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum } from '../lib/format';
import { useWidth } from '../charts/useWidth';

interface Reading { id: number; start: string; sdnn: number | null; unit: string | null; beats: [number, number][] }
interface BeatsData { missing?: boolean; day: string; prev: string | null; next: string | null; first: string; last: string; days: number; items: Reading[] }

const clock = (local: string) => local.slice(11, 16);
const BREAK = 3;   // seconds without a beat before the line is broken

/** The heartbeats behind each heart-rate-variability reading: the rate at every beat and the time since the one before, for any day. */
export function Beats() {
  const [day, setDay] = useState('');
  const { data } = useApi<BeatsData>(`/api/heart/beats?d=${day}`);
  const [pickedId, setPicked] = useState<number | null>(null);
  if (!data || data.missing) return null;
  const item = data.items.find(r => r.id === pickedId) ?? data.items[data.items.length - 1];
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Beat by beat</h2>
        <div className="factchips">
          <span className="factchip"><b>{data.days.toLocaleString('en-US')}</b> days · {fmtDate(data.first)} – {fmtDate(data.last)}</span>
          <button className="chipbtn" disabled={!data.prev} onClick={() => data.prev && setDay(data.prev)} aria-label="Previous day with readings">←</button>
          <input className="textfield" type="date" value={data.day} min={data.first} max={data.last} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <button className="chipbtn" disabled={!data.next} onClick={() => data.next && setDay(data.next)} aria-label="Next day with readings">→</button>
        </div>
      </div>
      <div className="bt-readings" role="group" aria-label={`Readings on ${fmtDate(data.day)}`}>
        {data.items.map(r => (
          <button key={r.id} className="chipbtn" aria-pressed={r.id === item?.id} onClick={() => setPicked(r.id)}>
            {clock(r.start)}{r.sdnn != null && <span>{fmtNum(r.sdnn, 0)} {r.unit ?? 'ms'}</span>}
          </button>
        ))}
      </div>
      {item && item.beats.length > 1 && <One key={item.id} r={item} />}
    </section>
  );
}

function One({ r }: { r: Reading }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const t = r.beats.map(b => b[0]), bpm = r.beats.map(b => b[1]);
  const gaps = t.map((x, i) => (i === 0 || x - t[i - 1] > BREAK ? null : Math.round((x - t[i - 1]) * 1000)));
  const real = gaps.filter((g): g is number => g != null);
  const total = t[t.length - 1], R = 46, pw = Math.max(40, w - R), LH = 110;
  const x = (s: number) => (s / total) * pw;
  const lanes: { label: string; unit: string; color: string; v: (number | null)[] }[] = [
    { label: 'Heart rate at each beat', unit: 'bpm', color: 'var(--c-heart)', v: bpm },
    { label: 'Time since the previous recorded beat', unit: 'ms', color: 'var(--c-sleep)', v: gaps },
  ];
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const b = e.currentTarget.getBoundingClientRect(), s = ((e.clientX - b.left) / pw) * total;
    let best = 0; for (let i = 1; i < t.length; i++) if (Math.abs(t[i] - s) < Math.abs(t[best] - s)) best = i;
    setAt(s >= -1 && s <= total + 1 ? best : null);
  };
  const figs: [string, string, string?][] = [
    ['Beats', String(r.beats.length), `in ${fmtNum(total, 0)} s`],
    ['Average', fmtNum(bpm.reduce((a, b) => a + b, 0) / bpm.length, 0), 'bpm'],
    ['Lowest to highest', `${Math.min(...bpm)}–${Math.max(...bpm)}`, 'bpm'],
  ];
  if (r.sdnn != null) figs.push(['Variability (SDNN)', fmtNum(r.sdnn, 0), r.unit ?? 'ms']);
  if (real.length) figs.push(['Between recorded beats', `${Math.min(...real)}–${Math.max(...real)}`, 'ms']);
  return (
    <>
      <div className="wk-figs">{figs.map(([l, v, u]) => <div key={l}><span>{l}</span><b>{v}</b>{u && <small>{u}</small>}</div>)}</div>
      <div ref={ref} className="wk-lanes" onPointerMove={move} onPointerLeave={() => setAt(null)}>
        {w > 0 && lanes.map(l => {
          const vals = l.v.filter((y): y is number => y != null), lo = Math.min(...vals), hi = Math.max(...vals), pad = (hi - lo || 1) * 0.1;
          const y = (val: number) => 22 + (1 - (val - (lo - pad)) / (hi - lo + 2 * pad || 1)) * (LH - 30);
          let path = '', open = false;
          for (let i = 0; i < t.length; i++) {
            const val = l.v[i];
            if (val == null) { open = false; continue; }
            path += `${open && t[i] - t[i - 1] <= BREAK ? 'L' : 'M'}${x(t[i]).toFixed(1)} ${y(val).toFixed(1)}`; open = true;
          }
          return (
            <div key={l.label} className="wk-lane" style={{ ['--c' as string]: l.color }}>
              <div className="wk-lane-head"><b>{l.label}</b><span>{l.unit}</span>{at != null && l.v[at] != null && <em>{fmtNum(l.v[at]!, 0)} {l.unit}</em>}</div>
              <svg className="chart-svg" width={w} height={LH} role="img" aria-label={`${l.label}, from ${lo} to ${hi} ${l.unit}`}>
                {[lo, hi].map((val, i) => <g key={i}><line className="gridline" x1={0} x2={pw} y1={y(val)} y2={y(val)} /><text x={pw + 8} y={y(val)} dy="0.32em">{fmtNum(val, 0)}</text></g>)}
                <path d={path} fill="none" stroke="var(--c)" strokeWidth={1.3} strokeLinejoin="round" opacity={0.7} />
                {t.map((s, i) => l.v[i] != null && <circle key={i} cx={x(s)} cy={y(l.v[i]!)} r={2.6} fill="var(--c)" />)}
                {at != null && <line className="wk-cursor" x1={x(t[at])} x2={x(t[at])} y1={14} y2={LH} />}
                {at != null && l.v[at] != null && <circle cx={x(t[at])} cy={y(l.v[at]!)} r={5} fill="var(--c)" stroke="var(--card-solid)" strokeWidth={2} />}
              </svg>
            </div>
          );
        })}
        {w > 0 && (
          <svg className="chart-svg" width={w} height={20} aria-hidden>
            {Array.from({ length: Math.floor(total / 10) + 1 }, (_, i) => i * 10).map(s => <text key={s} x={x(s)} y={13} textAnchor={s === 0 ? 'start' : 'middle'}>{s === 0 ? clock(r.start) : `${s} s`}</text>)}
            {at != null && <text className="wk-at" x={Math.min(pw - 4, Math.max(18, x(t[at])))} y={13} textAnchor="middle">beat {at + 1} · {fmtNum(t[at], 1)} s</text>}
          </svg>
        )}
      </div>
    </>
  );
}
