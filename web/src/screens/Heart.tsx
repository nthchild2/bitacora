import { useMemo, useState } from 'react';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { ago, Badge, DAY, fmtDate, fmtMonth, fmtNum, go, href, PageHead, PERIODS, Segmented, t, timeTicks, toPoints, TraceChart, useApi, useWidth, type Route } from 'vault-kit/ui';
import type { Overview, Series } from '../lib/api';
import { StatTiles } from '../components/StatTile';
import { Beats } from './Beats';
import { Alerts, MotionChart, Vitals, type Alert, type Motion, type Vital } from './HeartExtras';

interface Ecg { id: number; date: string; classification: string | null; bpm: number | null }
interface EcgDetail extends Ecg { symptoms: string | null; device: string | null; lead: string | null; unit: string | null; hz: number; samples: number[]; missing?: boolean }
interface HeartData {
  hourly: { month: string; hours: (number | null)[] }[]; ecgs: Ecg[]; bp: [string, number, number][];
  workouts: { month: string; activity: string; n: number; minutes: number; bpm: number | null }[];
  vitals?: Vital[]; alerts?: Alert[]; motion?: Motion[];
}
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, c => c.toUpperCase()).replace(/ (\w)/g, (_, c) => ' ' + c.toLowerCase());
const hourLabel = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
const ACT = ['var(--c-move)', 'var(--c-air)', 'var(--c-body)', 'var(--text-3)'];

type HeartPeriod = 'month' | 'quarter' | 'year';
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;

export function Heart({ route, overview }: { route: Route; overview: Overview }) {
  const { data } = useApi<HeartData>('/api/heart');
  const { data: series } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent('apple:RestingHeartRate')}`);
  const period = (['month', 'quarter', 'year'] as HeartPeriod[]).find(p => p === route.q.get('p')) ?? 'quarter';
  if (!data) return <><PageHead title="Heart" /><p className="muted">Loading…</p></>;
  const P = PERIODS[period], T = t(overview.today);
  const rest = series?.find(x => x.id === 'apple:RestingHeartRate' && !x.missing && x.rows?.length);
  const pts = rest ? toPoints(rest) : [], cur = pts.filter(p => p.t > T - P.days * DAY), prev = pts.filter(p => p.t <= T - P.days * DAY && p.t > T - 2 * P.days * DAY);
  const avg = cur.length ? mean(cur.map(p => p.v)) : null, before = prev.length >= 5 ? mean(prev.map(p => p.v)) : null;
  const low = cur.reduce<typeof cur[number] | null>((a, p) => (!a || p.v < a.v ? p : a), null), high = cur.reduce<typeof cur[number] | null>((a, p) => (!a || p.v > a.v ? p : a), null);
  const bp = data.bp, last = bp[bp.length - 1];
  const top = bp.reduce<typeof bp[number] | null>((a, r) => (!a || r[1] > a[1] ? r : a), null), bottom = bp.reduce<typeof bp[number] | null>((a, r) => (!a || r[1] < a[1] ? r : a), null);

  return (
    <div className="page">
      <PageHead title="Heart">
        <Segmented label="Period" value={period} options={[['month', 'Month'], ['quarter', '3 months'], ['year', 'Year']]} onChange={p => go('/heart', { p }, true)} />
      </PageHead>

      {avg == null && !bp.length && !data.hourly.length && !data.ecgs.length && !data.vitals?.length && !data.alerts?.length && !data.workouts.length && !data.motion?.length
        && <section className="surface empty">No heart data in this record.</section>}
      <div className={avg != null && bp.length ? 'cols-hero' : 'grid'}>
        {avg != null && (
          <section className="surface hero" style={{ ['--c-page' as string]: 'var(--c-heart)' }}>
            <div className="top">
              <div>
                <div className="caption"><Badge icon="heart" color="var(--hero-accent)" />Resting heart rate · last {P.span}</div>
                <div className="big">{fmtNum(avg, 0)}<small>bpm</small></div>
              </div>
              <div className="herofigs">
                <div className="herofig"><span>Against {P.before}</span><b>{before == null ? '–' : `${avg - before >= 0.5 ? '▲' : avg - before <= -0.5 ? '▼' : '•'} ${fmtNum(Math.abs(avg - before), 0)} bpm`}</b><small>{before == null ? 'Too few readings' : `${fmtNum(before, 0)} → ${fmtNum(avg, 0)} bpm`}</small></div>
                {low && <div className="herofig"><span>Lowest day</span><b>{fmtNum(low.v, 0)} bpm</b><small>{fmtDate(low.date)}</small></div>}
                {high && <div className="herofig"><span>Highest day</span><b>{fmtNum(high.v, 0)} bpm</b><small>{fmtDate(high.date)}</small></div>}
              </div>
            </div>
            <TraceChart height={210} points={cur.map(p => ({ date: p.date, v: p.v }))} label={`Resting heart rate, daily, last ${P.span}`} fmt={v => `${fmtNum(v, 0)} bpm`} dateFmt={d => fmtDate(d)} />
          </section>
        )}
        {bp.length > 0 && (
          <section className="surface">
            <header><h2>Blood pressure</h2><span>{bp.length} readings</span></header>
            <div className="caption">Latest · {fmtDate(last[0].slice(0, 10))} · {ago(last[0].slice(0, 10), overview.today)}</div>
            <div className="figure" style={{ margin: '8px 0 12px' }}>{last[1]}/{last[2]}<small>mmHg</small></div>
            <div className="kv-row"><span className="muted">Average</span><b>{Math.round(mean(bp.map(r => r[1])))}/{Math.round(mean(bp.map(r => r[2])))}</b></div>
            <div className="kv-row"><span className="muted">Upper number (systolic)</span><b>{Math.min(...bp.map(r => r[1]))} – {Math.max(...bp.map(r => r[1]))}</b></div>
            <div className="kv-row"><span className="muted">Lower number (diastolic)</span><b>{Math.min(...bp.map(r => r[2]))} – {Math.max(...bp.map(r => r[2]))}</b></div>
            {top && <div className="kv-row"><span className="muted">Highest reading</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{top[1]}/{top[2]}</b>&nbsp;· {fmtDate(top[0].slice(0, 10))}</span></div>}
            {bottom && <div className="kv-row"><span className="muted">Lowest reading</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{bottom[1]}/{bottom[2]}</b>&nbsp;· {fmtDate(bottom[0].slice(0, 10))}</span></div>}
            <div className="kv-row"><span className="muted">Readings from</span><span className="kv-right">{fmtDate(bp[0][0].slice(0, 10))} – {fmtDate(last[0].slice(0, 10))}</span></div>
          </section>
        )}
      </div>

      <StatTiles ids={['apple:HeartRateVariabilitySDNN', 'apple:WalkingHeartRateAverage', 'apple:VO2Max', 'apple:HeartRate']} today={overview.today} period={period} />
      {data.hourly.length > 0 && <section className="surface"><HourGrid rows={data.hourly} /></section>}
      {data.motion && <MotionChart rows={data.motion} />}
      {data.bp.length > 0 && <section className="surface"><BloodPressure bp={data.bp} /></section>}
      {data.vitals && <Vitals rows={data.vitals} />}
      {data.alerts && <Alerts rows={data.alerts} />}
      {data.ecgs.length > 0 && <Ecgs ecgs={data.ecgs} />}
      <Beats />
      {data.workouts.length > 0 && <section className="surface"><Workouts rows={data.workouts} /></section>}
    </div>
  );
}

/** Average heart rate for each hour of the day, month by month. One hue: darker is faster. */
function HourGrid({ rows }: { rows: HeartData['hourly'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ m: number; h: number; x: number; y: number } | null>(null);
  const vals = rows.flatMap(r => r.hours).filter((x): x is number => x != null), lo = Math.min(...vals), hi = Math.max(...vals);
  const L = 44, CH = 13, pw = Math.max(60, w - L), cw = pw / rows.length;
  const shade = (v: number) => `color-mix(in srgb, var(--c-heart) ${Math.round(8 + ((v - lo) / (hi - lo || 1)) * 92)}%, var(--surface-2))`;
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>Heart rate by hour and month</h2>
        <div className="legend" style={{ margin: 0 }}><span>{Math.round(lo)} bpm</span><span style={{ width: 120, height: 10, borderRadius: 4, background: `linear-gradient(90deg, ${shade(lo)}, ${shade(hi)})` }} /><span>{Math.round(hi)} bpm</span></div>
      </div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={24 * CH + 20} role="img" aria-label="Average heart rate for each hour of the day, by month" onMouseLeave={() => setHover(null)}
          onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), m = Math.floor((e.clientX - r.left - L) / cw), h = Math.floor((e.clientY - r.top) / CH); setHover(m >= 0 && m < rows.length && h >= 0 && h < 24 && rows[m].hours[h] != null ? { m, h, x: e.clientX, y: e.clientY } : null); }}>
          {[0, 3, 6, 9, 12, 15, 18, 21].map(h => <text key={h} x={L - 8} y={h * CH + CH / 2} dy="0.32em" textAnchor="end">{hourLabel(h)}</text>)}
          {rows.map((r, m) => r.hours.map((v, h) => v != null && <rect key={`${m}-${h}`} x={L + m * cw} y={h * CH} width={Math.max(1, cw - 1)} height={CH - 1} fill={shade(v)} />))}
          {rows.map((r, m) => (r.month.endsWith('-01') || m === 0) && <text key={r.month} x={L + m * cw + cw / 2} y={24 * CH + 13} textAnchor="middle">{r.month.slice(0, 4)}</text>)}
          {hover && <rect x={L + hover.m * cw - 0.5} y={hover.h * CH - 0.5} width={cw} height={CH} fill="none" stroke="var(--ink)" strokeWidth={1.5} />}
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 200), top: Math.min(hover.y + 16, innerHeight - 80) }}>
          <div className="t-date">{fmtMonth(rows[hover.m].month + '-15')} · {hourLabel(hover.h)}–{hourLabel((hover.h + 1) % 24)}</div>
          <div style={{ fontWeight: 650 }}>{fmtNum(rows[hover.m].hours[hover.h], 0)} bpm</div>
        </div>
      )}
    </div>
  );
}

/** Each reading as a bar from the lower number to the upper one, so both share one axis. */
function BloodPressure({ bp }: { bp: HeartData['bp'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const [view, setView] = useState<'chart' | 'table'>('chart');
  const L = 40, H = 220, pw = Math.max(60, w - L - 10);
  const ts = bp.map(r => t(r[0].slice(0, 10))), from = Math.min(...ts) - 12 * 864e5, to = Math.max(...ts) + 12 * 864e5;
  const x = scaleUtc().domain([from, to]).range([L, L + pw]);
  const all = bp.flatMap(r => [r[1], r[2]]), y = scaleLinear().domain([Math.floor(Math.min(...all) / 10) * 10, Math.ceil(Math.max(...all) / 10) * 10]).range([H, 6]);
  const avg = (k: 1 | 2) => bp.reduce((a, r) => a + r[k], 0) / bp.length;
  return (
    <div ref={ref}>
      <div className="surface-head" style={{ alignItems: 'center' }}>
        <h2>Blood pressure</h2>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <span className="small muted">{bp.length} readings · {fmtDate(bp[0][0].slice(0, 10))} – {fmtDate(bp[bp.length - 1][0].slice(0, 10))} · average {Math.round(avg(1))}/{Math.round(avg(2))}</span>
          <div className="segmented" role="group" aria-label="View"><button aria-pressed={view === 'chart'} onClick={() => setView('chart')}>Chart</button><button aria-pressed={view === 'table'} onClick={() => setView('table')}>Table</button></div>
        </div>
      </div>
      {view === 'table' ? (
        <div className="table-wrap" style={{ maxHeight: 360, overflowY: 'auto' }}><table><thead><tr><th>Date</th><th>Time</th><th className="num">Upper (systolic)</th><th className="num">Lower (diastolic)</th></tr></thead>
          <tbody>{[...bp].reverse().map((r, i) => <tr key={i}><td>{fmtDate(r[0].slice(0, 10))}</td><td className="num">{r[0].slice(11, 16)}</td><td className="num">{r[1]}</td><td className="num">{r[2]}</td></tr>)}</tbody></table></div>
      ) : w > 0 && (
        <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label="Blood pressure readings over time" onMouseLeave={() => setHover(null)}
          onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), px = e.clientX - r.left; let best = -1, d = 14; bp.forEach((_, i) => { const k = Math.abs(x(ts[i]) - px); if (k < d) { d = k; best = i; } }); setHover(best >= 0 ? { i: best, x: e.clientX, y: e.clientY } : null); }}>
          {y.ticks(6).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k}</text></g>)}
          {bp.map((r, i) => (
            <g key={i} opacity={hover && hover.i !== i ? 0.45 : 1}>
              <line x1={x(ts[i])} x2={x(ts[i])} y1={y(r[1])} y2={y(r[2])} stroke="var(--c-heart)" strokeWidth={2} strokeLinecap="round" opacity={0.45} />
              <circle cx={x(ts[i])} cy={y(r[1])} r={4} fill="var(--c-heart)" stroke="var(--surface)" strokeWidth={1.5} />
              <circle cx={x(ts[i])} cy={y(r[2])} r={4} fill="var(--surface)" stroke="var(--c-heart)" strokeWidth={2} />
            </g>
          ))}
          <g transform={`translate(0,${H + 6})`}>{timeTicks(from, to, pw).map(k => <text key={k.t} x={x(k.t)} y={12} textAnchor="middle">{k.label}</text>)}</g>
        </svg>
      )}
      {view === 'chart' && <div className="legend" style={{ margin: '6px 0 0' }}><span><svg width="12" height="12"><circle cx="6" cy="6" r="4" fill="var(--c-heart)" /></svg>Upper (systolic)</span><span><svg width="12" height="12"><circle cx="6" cy="6" r="3.5" fill="var(--surface)" stroke="var(--c-heart)" strokeWidth="2" /></svg>Lower (diastolic)</span><span>mmHg</span></div>}
      {hover && view === 'chart' && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 200), top: Math.min(hover.y + 16, innerHeight - 80) }}>
          <div className="t-date">{fmtDate(bp[hover.i][0].slice(0, 10))} · {bp[hover.i][0].slice(11, 16)}</div>
          <div style={{ fontWeight: 650 }}>{bp[hover.i][1]}/{bp[hover.i][2]} mmHg</div>
        </div>
      )}
    </div>
  );
}

const MARK: Record<string, { label: string; color: string }> = {
  'Sinus Rhythm': { label: 'Sinus rhythm', color: 'var(--c-air)' }, 'High Heart Rate': { label: 'High heart rate', color: 'var(--c-heart)' }, 'Poor Recording': { label: 'Poor recording', color: 'var(--text-3)' },
};
const mark = (c: string | null) => MARK[c ?? ''] ?? { label: c ?? 'Not classified', color: 'var(--text-3)' };
function Shape({ c, x, y, on }: { c: string | null; x: number; y: number; on?: boolean }) {
  const m = mark(c), s = on ? 6 : 4.5, st = { stroke: on ? 'var(--ink)' : 'var(--surface)', strokeWidth: on ? 2 : 1 };
  if (c === 'High Heart Rate') return <path d={`M${x},${y - s}L${x + s},${y + s * 0.8}L${x - s},${y + s * 0.8}Z`} fill={m.color} {...st} />;
  if (c === 'Sinus Rhythm') return <circle cx={x} cy={y} r={s - 0.5} fill={m.color} {...st} />;
  return <rect x={x - s + 1} y={y - s + 1} width={2 * s - 2} height={2 * s - 2} fill="var(--surface)" stroke={on ? 'var(--ink)' : m.color} strokeWidth={2} />;
}

/** Every watch ECG by date and heart rate; picking one shows its tracing. */
function Ecgs({ ecgs }: { ecgs: Ecg[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [picked, setPicked] = useState<number>(ecgs[ecgs.length - 1].id);
  const [hover, setHover] = useState<{ e: Ecg; x: number; y: number } | null>(null);
  const pts = useMemo(() => ecgs.filter(e => e.bpm != null && e.date), [ecgs]);
  const L = 40, H = 200, pw = Math.max(60, w - L - 10);
  const ts = pts.map(e => t(e.date.slice(0, 10))), from = Math.min(...ts) - 15 * 864e5, to = Math.max(...ts) + 15 * 864e5;
  const x = scaleUtc().domain([from, to]).range([L, L + pw]);
  const y = scaleLinear().domain([Math.floor(Math.min(...pts.map(e => e.bpm!)) / 10) * 10, Math.ceil(Math.max(...pts.map(e => e.bpm!)) / 10) * 10]).range([H, 8]);
  const nearest = (ev: React.MouseEvent<SVGSVGElement>) => { const r = ev.currentTarget.getBoundingClientRect(), px = ev.clientX - r.left, py = ev.clientY - r.top; let best: Ecg | null = null, d = 16; pts.forEach((e, i) => { const k = Math.hypot(x(ts[i]) - px, y(e.bpm!) - py); if (k < d) { d = k; best = e; } }); return best as Ecg | null; };
  const kinds = [...new Set(ecgs.map(e => e.classification))];
  return (
    <section className="surface">
      <div className="surface-head"><h2>ECG recordings</h2>
        <div className="legend" style={{ margin: 0 }}>{kinds.map(k => <span key={k}><svg width="14" height="14"><Shape c={k} x={7} y={7} /></svg>{mark(k).label} · {ecgs.filter(e => e.classification === k).length}</span>)}</div>
      </div>
      <div ref={ref}>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label="ECG recordings by date and heart rate" style={{ cursor: 'pointer' }}
            onMouseMove={ev => { const e = nearest(ev); setHover(e ? { e, x: ev.clientX, y: ev.clientY } : null); }} onMouseLeave={() => setHover(null)} onClick={ev => { const e = nearest(ev); if (e) setPicked(e.id); }}>
            {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k}</text></g>)}
            {pts.map((e, i) => e.id !== picked && <Shape key={e.id} c={e.classification} x={x(ts[i])} y={y(e.bpm!)} />)}
            {pts.map((e, i) => e.id === picked && <Shape key={e.id} c={e.classification} x={x(ts[i])} y={y(e.bpm!)} on />)}
            <g transform={`translate(0,${H + 6})`}>{timeTicks(from, to, pw).map(k => <text key={k.t} x={x(k.t)} y={12} textAnchor="middle">{k.label}</text>)}</g>
          </svg>
        )}
      </div>
      <div className="small muted" style={{ marginTop: 2 }}>Beats per minute, calculated from each tracing</div>
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 220), top: Math.min(hover.y + 16, innerHeight - 80) }}>
          <div className="t-date">{fmtDate(hover.e.date.slice(0, 10))} · {hover.e.date.slice(11, 16)}</div>
          <div style={{ fontWeight: 650 }}>{hover.e.bpm} bpm · {mark(hover.e.classification).label}</div>
        </div>
      )}
      <Tracing id={picked} list={ecgs} onPick={setPicked} />
    </section>
  );
}

function Tracing({ id, list, onPick }: { id: number; list: Ecg[]; onPick: (id: number) => void }) {
  const { data } = useApi<EcgDetail>(`/api/ecg?id=${id}`);
  const [ref, w] = useWidth<HTMLDivElement>();
  const i = list.findIndex(e => e.id === id);
  const ok = data && data.id === id && !data.missing;
  const ROW = 10, RH = 90, n = ok ? Math.ceil(data.samples.length / data.hz / ROW) : 0;
  const paths = useMemo(() => {
    if (!ok || !w) return [];
    const sorted = [...data.samples].sort((a, b) => a - b), lo = sorted[Math.floor(sorted.length * 0.002)], hi = sorted[Math.floor(sorted.length * 0.998)];
    const y = scaleLinear().domain([lo, hi]).range([RH - 6, 6]).clamp(true), per = data.hz * ROW, step = Math.max(1, Math.floor(per / (w * 2)));
    return Array.from({ length: n }, (_, r) => { let d = ''; for (let k = r * per; k < Math.min((r + 1) * per, data.samples.length); k += step) d += `${d ? 'L' : 'M'}${(((k - r * per) / per) * w).toFixed(1)},${y(data.samples[k]).toFixed(1)}`; return d; });
  }, [ok, data, w, n]);
  return (
    <div style={{ marginTop: 14, borderTop: '1px solid var(--grid)', paddingTop: 12 }}>
      <div className="surface-head" style={{ alignItems: 'center' }}>
        <div>{ok ? <><b style={{ fontWeight: 650 }}>{fmtDate(data.date.slice(0, 10))} · {data.date.slice(11, 16)}</b><span className="small muted"> · {mark(data.classification).label}{data.bpm ? ` · ${data.bpm} bpm` : ''}{data.symptoms && !/^none$/i.test(data.symptoms) ? ` · ${data.symptoms}` : ''} · {data.lead}, {Math.round(data.samples.length / data.hz)} seconds</span></> : <span className="muted small">Loading…</span>}</div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="chipbtn" disabled={i <= 0} onClick={() => onPick(list[i - 1].id)} aria-label="Previous recording">←</button>
          <button className="chipbtn" disabled={i >= list.length - 1} onClick={() => onPick(list[i + 1].id)} aria-label="Next recording">→</button>
        </div>
      </div>
      <div ref={ref}>
        {ok && w > 0 && (
          <svg className="chart-svg" width={w} height={n * RH + 16} role="img" aria-label="ECG tracing, ten seconds per row">
            {Array.from({ length: n }, (_, r) => (
              <g key={r} transform={`translate(0,${r * RH})`}>
                {Array.from({ length: ROW + 1 }, (_, s) => <line key={s} className="gridline" x1={(s / ROW) * w} x2={(s / ROW) * w} y1={4} y2={RH - 4} />)}
                <path d={paths[r] ?? ''} fill="none" stroke="var(--c-heart)" strokeWidth={1.2} strokeLinejoin="round" />
                <text x={2} y={RH - 6}>{r * ROW} s</text>
              </g>
            ))}
          </svg>
        )}
      </div>
    </div>
  );
}

function Workouts({ rows }: { rows: HeartData['workouts'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const totals = new Map<string, number>(); for (const r of rows) totals.set(r.activity, (totals.get(r.activity) ?? 0) + r.minutes);
  const top = [...totals].sort((a, b) => b[1] - a[1]).slice(0, 3).map(a => a[0]), acts = totals.size > 3 ? [...top, 'Other'] : top;
  const months: string[] = []; for (let m = rows[0].month; m <= rows[rows.length - 1].month;) { months.push(m); const [y, k] = m.split('-').map(Number); m = k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; }
  const data = months.map(m => ({ m, v: acts.map(a => rows.filter(r => r.month === m && (a === 'Other' ? !top.includes(r.activity) : r.activity === a)).reduce((x, r) => x + r.minutes, 0) / 60), n: rows.filter(r => r.month === m).reduce((x, r) => x + r.n, 0) }));
  const L = 34, H = 180, pw = Math.max(60, w - L), bw = pw / data.length, max = Math.max(...data.map(d => d.v.reduce((a, b) => a + b, 0)));
  const y = scaleLinear().domain([0, Math.ceil(max)]).range([H, 4]);
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>Workouts by month</h2><div className="legend" style={{ margin: 0 }}>{acts.map((a, k) => <span key={a}><i className="swatch" style={{ background: ACT[k] }} />{words(a)}</span>)}</div></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label="Hours of workouts each month, by activity" onMouseLeave={() => setHover(null)}>
          {y.ticks(4).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k}h</text></g>)}
          {data.map((d, i) => {
            let acc = 0;
            return (
              <g key={d.m} onMouseMove={e => setHover({ i, x: e.clientX, y: e.clientY })}>
                <rect x={L + i * bw} width={bw} y={0} height={H} fill="transparent" />
                {d.v.map((val, k) => { if (!val) return null; const y1 = y(acc + val), h = y(acc) - y1; acc += val; return <rect key={k} x={L + i * bw + Math.min(3, bw * 0.15)} width={Math.max(1, bw - Math.min(6, bw * 0.3))} y={y1} height={Math.max(1, h - 1)} fill={ACT[k]} rx={2} />; })}
                {(d.m.endsWith('-01') || i === 0) && <text x={L + i * bw + bw / 2} y={H + 14} textAnchor="middle">{d.m.slice(0, 4)}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 220), top: Math.min(hover.y + 16, innerHeight - 130) }}>
          <div className="t-date">{fmtMonth(data[hover.i].m + '-15')} · {data[hover.i].n} workouts</div>
          {acts.map((a, k) => data[hover.i].v[k] > 0 && <div key={a} className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: ACT[k] }} /><b>{fmtNum(data[hover.i].v[k], 1)} h</b><span>{words(a)}</span></div>)}
        </div>
      )}
      <a className="chipbtn" style={{ marginTop: 8 }} href={href('/compare', { m: 'apple:AppleExerciseTime,apple:StepCount,apple:VO2Max,apple:RestingHeartRate', r: 'all' })}>Chart activity against heart measures →</a>
    </div>
  );
}
