import { useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum } from '../lib/format';
import { useWidth } from '../charts/useWidth';

const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const hm = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** For each hour of the day, the share of days on which that hour was stood in. */
export function StoodByHour({ rows }: { rows: [number, number, number][] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  if (!rows.length) return null;
  const L = 40, H = 190, pw = Math.max(40, w - L - 8), bw = pw / 24;
  const y = (s: number) => 10 + (1 - s) * (H - 38);
  const days = Math.max(...rows.map(r => r[2]));
  return (
    <section className="surface">
      <div ref={ref} style={{ position: 'relative' }} onPointerLeave={() => setAt(null)}>
        <div className="surface-head"><h2>Hours stood, by time of day</h2><span>{days.toLocaleString('en-US')} days</span></div>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H} role="img" aria-label="Share of days on which each hour of the day was stood in">
            {[0, 0.5, 1].map(s => <g key={s}><line className="gridline" x1={L} x2={L + pw} y1={y(s)} y2={y(s)} /><text x={L - 8} y={y(s)} dy="0.32em" textAnchor="end">{s * 100}%</text></g>)}
            {rows.map(([hour, stood, n]) => {
              const s = n ? stood / n : 0;
              return <rect key={hour} x={L + hour * bw + 1.5} y={y(s)} width={Math.max(1, bw - 3)} height={Math.max(0, y(0) - y(s))} rx={Math.min(4, bw / 4)} fill="var(--ring-stand)" opacity={at == null || at === hour ? 1 : 0.5} onPointerEnter={() => setAt(hour)} />;
            })}
            {[0, 3, 6, 9, 12, 15, 18, 21].map(h => <text key={h} x={L + h * bw + bw / 2} y={H - 6} textAnchor="middle">{hourLabel(h)}</text>)}
          </svg>
        )}
        {at != null && w > 0 && (() => { const r = rows.find(x => x[0] === at); return r && (
          <div className="tip" style={{ left: Math.min(Math.max(L + at * bw + bw / 2, 90), w - 90), top: 40, transform: 'translate(-50%, 0)' }}>
            <div className="t-date">{hourLabel(at)} – {hourLabel((at + 1) % 24)}</div>
            <div className="t-row"><i className="swatch" style={{ background: 'var(--ring-stand)' }} /><span>Stood</span><b>{r[2] ? Math.round((r[1] / r[2]) * 100) : 0}%</b><span>{r[1].toLocaleString('en-US')} of {r[2].toLocaleString('en-US')} days</span></div>
          </div>
        ); })()}
      </div>
    </section>
  );
}

interface FitDayData { missing?: boolean; day: string; prev: string | null; next: string | null; first: string; last: string; days: number; metrics: { name: string; points: [number, number][] }[] }
/** "Walking duration (ms)" -> shown in minutes; everything else in the unit Fit gives. */
function shownAs(name: string): { label: string; unit: string; scale: number; total: boolean } {
  const m = /^(.*?)(?: \((.+)\))?$/.exec(name)!, base = m[1], unit = m[2] ?? '';
  const total = !/^(Average|Min|Max) /.test(base);
  if (unit === 'ms') return { label: base.replace(/ duration$/, ' time'), unit: 'min', scale: 1 / 60000, total };
  return { label: base.replace(/ count$/, ''), unit: unit || (base === 'Step count' ? 'steps' : ''), scale: 1, total };
}

/** One day as Google Fit summarised it, in 15-minute blocks: any of its measures, block by block. */
export function FitDay() {
  const [day, setDay] = useState('');
  const { data } = useApi<FitDayData>(`/api/activity/fit-day?d=${day}`);
  // the chart measures its own width when it appears, so it is only put on the page once there is a day to show
  return data && !data.missing ? <FitDayView data={data} setDay={setDay} /> : null;
}

function FitDayView({ data, setDay }: { data: FitDayData; setDay: (d: string) => void }) {
  const [pick, setPick] = useState('Step count');
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const metric = data.metrics.find(m => m.name === pick) ?? data.metrics[0];
  const how = metric ? shownAs(metric.name) : null;
  const pts = metric ? metric.points.map(([m, v]) => [m, v * how!.scale] as [number, number]) : [];
  const L = 46, H = 200, pw = Math.max(40, w - L - 8), bw = pw / 96;
  const hi = Math.max(1e-9, ...pts.map(p => p[1])), lo = how?.total ? 0 : Math.min(...pts.map(p => p[1]));
  const x = (min: number) => L + (min / 1440) * pw, y = (val: number) => 10 + (1 - (val - lo) / (hi - lo || 1)) * (H - 38);
  const dec = hi < 10 ? 1 : 0;
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Through the day · Google Fit</h2>
        <div className="factchips">
          <span className="factchip"><b>{data.days.toLocaleString('en-US')}</b> days · {fmtDate(data.first)} – {fmtDate(data.last)}</span>
          <select className="chipbtn" value={metric?.name ?? ''} onChange={e => setPick(e.target.value)} aria-label="Measure">
            {data.metrics.map(m => { const s = shownAs(m.name); return <option key={m.name} value={m.name}>{s.label}{s.unit ? ` (${s.unit})` : ''}</option>; })}
          </select>
          <button className="chipbtn" disabled={!data.prev} onClick={() => data.prev && setDay(data.prev)} aria-label="Previous day">←</button>
          <input className="textfield" type="date" value={data.day} min={data.first} max={data.last} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Day" />
          <button className="chipbtn" disabled={!data.next} onClick={() => data.next && setDay(data.next)} aria-label="Next day">→</button>
        </div>
      </div>
      <div ref={ref} style={{ position: 'relative' }} onPointerLeave={() => setAt(null)}
        onPointerMove={e => { const b = e.currentTarget.getBoundingClientRect(), min = Math.floor((((e.clientX - b.left - L) / pw) * 1440) / 15) * 15; setAt(min >= 0 && min < 1440 ? min : null); }}>
        {w > 0 && metric && how && (
          <svg className="chart-svg" width={w} height={H} role="img" aria-label={`${how.label} on ${fmtDate(data.day)}, in 15-minute blocks`}>
            {[lo, hi].map((val, i) => <g key={i}><line className="gridline" x1={L} x2={L + pw} y1={y(val)} y2={y(val)} /><text x={L - 8} y={y(val)} dy="0.32em" textAnchor="end">{fmtNum(val, dec)}</text></g>)}
            {how.total
              ? pts.map(([min, val]) => val > 0 && <rect key={min} x={x(min) + 0.75} y={y(val)} width={Math.max(1, bw - 1.5)} height={Math.max(1, y(0) - y(val))} rx={Math.min(3, bw / 4)} fill="var(--ring-exercise)" />)
              : <>
                  <path d={pts.map(([min, val], i) => `${i && min - pts[i - 1][0] <= 15 ? 'L' : 'M'}${(x(min) + bw / 2).toFixed(1)} ${y(val).toFixed(1)}`).join('')} fill="none" stroke="var(--ring-move)" strokeWidth={1.4} opacity={0.7} />
                  {pts.map(([min, val]) => <circle key={min} cx={x(min) + bw / 2} cy={y(val)} r={2.6} fill="var(--ring-move)" />)}
                </>}
            {[0, 3, 6, 9, 12, 15, 18, 21].map(h => <text key={h} x={x(h * 60)} y={H - 6} textAnchor={h === 0 ? 'start' : 'middle'}>{hourLabel(h)}</text>)}
            {at != null && <line className="wk-cursor" x1={x(at) + bw / 2} x2={x(at) + bw / 2} y1={6} y2={H - 24} />}
          </svg>
        )}
        {at != null && w > 0 && metric && how && (() => { const p = pts.find(q => q[0] === at); return (
          <div className="tip" style={{ left: Math.min(Math.max(x(at), 90), w - 90), top: 20, transform: 'translate(-50%, 0)' }}>
            <div className="t-date">{hm(at)} – {hm((at + 15) % 1440)}</div>
            <div className="t-row"><span>{how.label}</span><b>{p ? `${fmtNum(p[1], dec)} ${how.unit}` : '–'}</b></div>
          </div>
        ); })()}
        {metric && pts.length === 0 && <p className="empty">Nothing recorded for this measure on this day.</p>}
      </div>
    </section>
  );
}
