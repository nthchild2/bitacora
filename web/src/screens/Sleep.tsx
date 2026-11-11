import { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { line as d3line } from 'd3-shape';
import { useApi, type Overview } from '../lib/api';
import { DAY, fmtDate, fmtMonth, fmtNum, iso, t } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';
import { Tiles } from '../components/Tiles';

type Iv = [number, number];
interface Night { d: string; a: Iv[]; m: Iv[]; asleep: number; mask: number; covered: number; deep: number | null; core: number | null; rem: number | null; awake: number | null; ev: [number, number, number, number] | null }
interface Stat { p10: number; p50: number; p90: number; n: number }
interface SleepData {
  nights: Night[];
  byStage: { nights: number; rows: { stage: string; hours: number; central: number; obstructive: number; hypopnea: number; events: number }[] };
  spo2: { n: number; first: string | null; last: string | null; months: { month: string; asleep: Stat | null; awake: Stat | null }[]; hist: { value: number; asleep: number; awake: number }[] };
  settings: { current: { label: string; value: string; unit: string | null }[]; changes: { date: string; label: string; from: string; to: string; unit: string | null }[] };
}
interface NightData { d: string; stages: [number, number, string][]; mask: Iv[]; events: [number, string, number][]; hr: [number, number][]; spo2: [number, number][]; machine: [number, number | null, number | null, number | null][] }

const RANGES: [string, string, number | null][] = [['3m', '3M', 92], ['6m', '6M', 183], ['1y', '1Y', 365], ['all', 'All', null]];
const STAGE: Record<string, { label: string; color: string }> = {
  Awake: { label: 'Awake', color: 'var(--s2)' }, AsleepREM: { label: 'REM', color: 'var(--s3)' }, AsleepCore: { label: 'Core', color: 'var(--s1)' },
  AsleepDeep: { label: 'Deep', color: 'var(--s7)' }, AsleepUnspecified: { label: 'Asleep', color: 'var(--muted)' },
};
/** Minutes after noon -> clock time. */
const clock = (m: number) => { const h = (12 + Math.floor(m / 60)) % 24, mm = Math.floor(m % 60); return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;
const ahi = (n: Night) => (n.ev && n.mask >= 30 ? n.ev.reduce((a, b) => a + b, 0) / (n.mask / 60) : null);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

export function Sleep({ route, overview }: { route: Route; overview: Overview }) {
  const { data } = useApi<SleepData>('/api/sleep');
  const range = route.q.get('r') ?? '6m';
  const set = (patch: Record<string, string>) => go('/sleep', { ...Object.fromEntries(route.q.entries()), ...patch }, true);
  const today = t(overview.today);
  const days = RANGES.find(r => r[0] === range)?.[2] ?? null;
  const nights = useMemo(() => (data?.nights ?? []).filter(n => !days || t(n.d) > today - days * DAY), [data, days, today]);
  const lastBoth = useMemo(() => [...(data?.nights ?? [])].reverse().find(n => n.mask > 60 && n.asleep > 120)?.d ?? data?.nights[data.nights.length - 1]?.d, [data]);
  const picked = route.q.get('n') ?? lastBoth ?? null;
  if (!data) return <div className="page"><h1>Sleep</h1><p className="muted">Loading…</p></div>;

  const slept = nights.filter(n => n.asleep > 0), used = nights.filter(n => n.mask > 0);
  const span = nights.length ? Math.round((t(nights[nights.length - 1].d) - t(nights[0].d)) / DAY) + 1 : 0;
  const both = slept.filter(n => data.nights.some(x => x.mask > 0 && x.d <= n.d));
  const events = sum(used.map(n => (n.ev ? sum(n.ev) : 0))), maskH = sum(used.map(n => n.mask)) / 60;
  const facts: [string, string, string][] = [
    ['Sleep per night', slept.length ? hours(sum(slept.map(n => n.asleep)) / slept.length) : '–', `${slept.length} nights recorded`],
    ['Nights with the mask', span ? `${Math.round((used.length / span) * 100)}%` : '–', `${used.length} of ${span} nights`],
    ['Mask time on nights used', used.length ? hours((maskH * 60) / used.length) : '–', `${used.filter(n => n.mask >= 240).length} nights of 4 hours or more`],
    ['Sleep with the mask on', both.length ? `${Math.round((sum(both.map(n => n.covered)) / Math.max(1, sum(both.map(n => n.asleep)))) * 100)}%` : '–', `${hours(sum(both.map(n => n.covered)) / Math.max(1, both.length))} of ${hours(sum(both.map(n => n.asleep)) / Math.max(1, both.length))} a night`],
    ['Events per hour on the mask', maskH > 1 ? fmtNum(events / maskH, 1) : '–', `${events.toLocaleString('en-US')} events in ${Math.round(maskH)} hours`],
  ];

  return (
    <div className="page">
      <div className="page-head">
        <h1>Sleep</h1>
        <div className="seg" role="group" aria-label="Period">{RANGES.map(([id, l]) => <button key={id} aria-pressed={range === id} onClick={() => set({ r: id })}>{l}</button>)}</div>
      </div>
      <Tiles ids={['sleep:asleep', 'sleep:deep', 'cpap:hours', 'cpap:ahi']} today={overview.today} />

      <section className="card">
        <div className="statline">{facts.map(([l, v, s]) => <div key={l}><span className="small muted">{l}</span><b>{v}</b><span className="small muted">{s}</span></div>)}</div>
      </section>

      <section className="card">
        <div className="card-head"><h2>Every night</h2>
          <div className="legend" style={{ margin: 0 }}><span><i className="swatch" style={{ background: 'var(--axis)' }} />Asleep</span><span><i className="swatch" style={{ background: 'var(--s1)' }} />Mask on</span></div>
        </div>
        <NightsChart nights={nights} picked={picked} onPick={d => set({ n: d })} from={nights.length ? t(nights[0].d) : today - 30 * DAY} to={today} />
      </section>

      {picked && <OneNight d={picked} all={data.nights} onPick={d => set({ n: d })} />}

      <div className="grid g2">
        <section className="card"><div className="card-head"><h2>Hours on the mask</h2><span className="small muted">Outlined: 5 or more events an hour</span></div><MaskCalendar nights={data.nights} onPick={d => set({ n: d })} /></section>
        <section className="card"><div className="card-head"><h2>Sleep stages by month</h2><Legend items={['AsleepDeep', 'AsleepCore', 'AsleepREM', 'Awake'].map(k => [STAGE[k].label, STAGE[k].color])} /></div><StagesByMonth nights={data.nights} /></section>
      </div>

      {data.byStage.rows.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Breathing events by sleep stage</h2><span className="small muted">{data.byStage.nights} nights with mask and stages</span></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Stage</th><th className="num">Hours on the mask</th><th className="num">Central / h</th><th className="num">Obstructive / h</th><th className="num">Hypopnea / h</th><th>All events / h</th></tr></thead>
            <tbody>{data.byStage.rows.map(r => {
              const rate = r.events / r.hours, max = Math.max(...data.byStage.rows.map(x => x.events / x.hours));
              return (
                <tr key={r.stage}><td>{r.stage}</td><td className="num">{r.hours.toLocaleString('en-US')}</td><td className="num">{fmtNum(r.central, 2)}</td><td className="num">{fmtNum(r.obstructive, 2)}</td><td className="num">{fmtNum(r.hypopnea, 2)}</td>
                  <td><span className="cellbar"><i style={{ width: `${(rate / max) * 100}%` }} /></span><span className="num" style={{ marginLeft: 8 }}>{fmtNum(rate, 2)}</span></td></tr>
              );
            })}</tbody>
          </table></div>
        </section>
      )}

      {data.spo2.n > 0 && (
        <div className="grid g2">
          <section className="card"><div className="card-head"><h2>Blood oxygen by month</h2><Legend items={[['Asleep, median', 'var(--s1)'], ['Awake, median', 'var(--s2)']]} /></div><Spo2Months months={data.spo2.months} /></section>
          <section className="card"><div className="card-head"><h2>Blood oxygen readings</h2><span className="small muted">{data.spo2.n.toLocaleString('en-US')} readings</span></div><Spo2Hist hist={data.spo2.hist} /></section>
        </div>
      )}

      {data.settings.current.length > 0 && (
        <div className="grid g2">
          <section className="card">
            <div className="card-head"><h2>Machine settings</h2></div>
            {data.settings.current.map(s => <div key={s.label} className="kv-row"><span className="muted">{s.label}</span><b style={{ fontWeight: 600 }}>{s.value}{s.unit ? ` ${s.unit}` : ''}</b></div>)}
          </section>
          {data.settings.changes.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Setting changes</h2><span className="small muted">{data.settings.changes.length}</span></div>
              {data.settings.changes.slice(0, 12).map((c, i) => <div key={i} className="kv-row"><span><span className="muted num">{fmtDate(c.date)}</span> · {c.label}</span><span className="num">{c.from} → <b style={{ fontWeight: 600 }}>{c.to}</b>{c.unit ? ` ${c.unit}` : ''}</span></div>)}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

const Legend = ({ items }: { items: string[][] }) => <div className="legend" style={{ margin: 0 }}>{items.map(([l, c]) => <span key={l}><i className="swatch" style={{ background: c }} />{l}</span>)}</div>;

/** One column per night with the clock running down: grey is sleep, blue is the mask. */
function NightsChart({ nights, picked, onPick, from, to }: { nights: Night[]; picked: string | null; onPick: (d: string) => void; from: number; to: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ n: Night; x: number; y: number } | null>(null);
  const L = 52, H = 250, pw = Math.max(60, w - L), y0 = 420, y1 = 1440;
  const n = Math.max(1, Math.round((to - from) / DAY) + 1), cw = pw / n;
  const x = (d: string) => L + ((t(d) - from) / DAY) * cw;
  const y = scaleLinear().domain([y0, y1]).range([0, H]);
  const seg = (iv: Iv) => { const a = Math.max(iv[0], y0), b = Math.min(iv[1], y1); return b > a ? [y(a), Math.max(1, y(b) - y(a))] : null; };
  const at = (e: React.MouseEvent) => { const r = (e.currentTarget as SVGElement).getBoundingClientRect(), i = Math.floor((e.clientX - r.left - L) / cw), d = iso(from + i * DAY); return nights.find(k => k.d === d) ?? null; };
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label="Sleep and mask time, night by night"
          onMouseMove={e => { const k = at(e); setHover(k ? { n: k, x: e.clientX, y: e.clientY } : null); }} onMouseLeave={() => setHover(null)}
          onClick={e => { const k = at(e); if (k) onPick(k.d); }} style={{ cursor: 'pointer' }}>
          {[480, 600, 720, 840, 960, 1080, 1200, 1320, 1440].map(m => <g key={m}><line className="gridline" x1={L} x2={w} y1={y(m)} y2={y(m)} /><text x={L - 8} y={y(m)} dy="0.32em" textAnchor="end">{clock(m).replace(':00', '')}</text></g>)}
          {nights.map(k => (
            <g key={k.d}>
              {k.a.map((iv, i) => { const s = seg(iv); return s && <rect key={'a' + i} x={x(k.d)} width={Math.max(1, cw - (cw > 4 ? 1 : 0))} y={s[0]} height={s[1]} fill="var(--axis)" />; })}
              {k.m.map((iv, i) => { const s = seg(iv); return s && <rect key={'m' + i} x={x(k.d) + (cw > 6 ? cw * 0.25 : 0)} width={Math.max(1, cw > 6 ? cw * 0.5 - 1 : cw - (cw > 4 ? 1 : 0))} y={s[0]} height={s[1]} fill="var(--s1)" />; })}
            </g>
          ))}
          {picked && t(picked) >= from && <rect x={x(picked) - 1} width={cw + 1} y={-2} height={H + 4} fill="none" stroke="var(--ink)" strokeWidth={1.5} rx={2} />}
          <g transform={`translate(${L},${H + 4})`}>{timeTicks(from, to, pw).map(k => <text key={k.t} x={((k.t - from) / (to - from || 1)) * pw} y={12} textAnchor="middle">{k.label}</text>)}</g>
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 240), top: Math.min(hover.y + 16, innerHeight - 130) }}>
          <div style={{ fontWeight: 650 }}>Night of {fmtDate(hover.n.d)}</div>
          <div className="t-date" style={{ margin: '2px 0 0' }}>Asleep {hover.n.asleep ? hours(hover.n.asleep) : 'not recorded'}</div>
          <div className="t-date" style={{ margin: 0 }}>Mask {hover.n.mask ? hours(hover.n.mask) : 'not used'}{hover.n.asleep > 0 && hover.n.mask > 0 ? ` · ${Math.round((hover.n.covered / hover.n.asleep) * 100)}% of sleep` : ''}</div>
          {ahi(hover.n) != null && <div className="t-date" style={{ margin: 0 }}>{fmtNum(ahi(hover.n), 1)} events per hour</div>}
        </div>
      )}
    </div>
  );
}

/** One night on a shared clock: stages, mask and events, then heart rate, blood oxygen, pressure and leak. */
function OneNight({ d, all, onPick }: { d: string; all: Night[]; onPick: (d: string) => void }) {
  const { data } = useApi<NightData>(`/api/sleep/night?d=${d}`);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<{ m: number; x: number; y: number } | null>(null);
  const i = all.findIndex(n => n.d === d), night = all[i];
  const L = 128, pw = Math.max(60, w - L - 8);
  const ok = data && data.d === d;
  const ext = ok ? [...data.stages.map(s => [s[0], s[1]]), ...data.mask].flat() : [];
  const a = ext.length ? Math.max(0, Math.min(...ext) - 20) : 600, b = ext.length ? Math.min(1440, Math.max(...ext) + 20) : 1200;
  const x = scaleLinear().domain([a, b]).range([L, L + pw]);
  const hourTicks: number[] = []; for (let m = Math.ceil(a / 60) * 60; m <= b; m += b - a > 480 ? 120 : 60) hourTicks.push(m);
  const within = <T extends unknown[]>(rows: T[]) => rows.filter(r => (r[0] as number) >= a && (r[0] as number) <= b);
  const rows = ['Awake', 'AsleepREM', 'AsleepCore', 'AsleepDeep'];
  const evRows = ['Central Apnea', 'Obstructive Apnea', 'Hypopnea'];
  const panels: { label: string; unit: string; pts: [number, number][]; color: string; dots?: boolean }[] = !ok ? [] : [
    { label: 'Heart rate', unit: 'bpm', pts: within(data.hr), color: 'var(--s8)' },
    { label: 'Blood oxygen', unit: '%', pts: within(data.spo2), color: 'var(--s1)', dots: true },
    { label: 'Mask pressure', unit: 'cmH₂O', pts: within(data.machine).filter(r => r[1] != null).map(r => [r[0], r[1]!] as [number, number]), color: 'var(--s7)' },
    { label: 'Leak', unit: 'L/min', pts: within(data.machine).filter(r => r[2] != null).map(r => [r[0], r[2]!] as [number, number]), color: 'var(--s4)' },
  ].filter(p => p.pts.length > 1);
  const ST = 18, stagesH = rows.length * ST, evH = evRows.length * 14, PH = 62, GAP = 16;
  const top = { stages: 6, mask: 6 + stagesH + 8, ev: 6 + stagesH + 8 + 14 + 6 };
  const p0 = top.ev + evH + GAP, H = p0 + panels.length * (PH + GAP) + 8;
  const near = (pts: [number, number][], m: number, tol: number) => { let best: [number, number] | null = null; for (const p of pts) if (Math.abs(p[0] - m) <= tol && (!best || Math.abs(p[0] - m) < Math.abs(best[0] - m))) best = p; return best; };
  const stageAt = (m: number) => (ok ? data.stages.find(s => m >= s[0] && m < s[1])?.[2] : undefined);
  return (
    <section className="card">
      <div className="card-head" style={{ alignItems: 'center' }}>
        <h2>Night of {fmtDate(d)}</h2>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          {night && <span className="small muted" style={{ marginRight: 8 }}>{night.asleep ? `Asleep ${hours(night.asleep)}` : 'No sleep recorded'} · {night.mask ? `Mask ${hours(night.mask)}` : 'Mask not used'}{ahi(night) != null ? ` · ${fmtNum(ahi(night), 1)} events/h` : ''}</span>}
          <button className="btn" disabled={i <= 0} onClick={() => onPick(all[i - 1].d)} aria-label="Previous night">←</button>
          <button className="btn" disabled={i < 0 || i >= all.length - 1} onClick={() => onPick(all[i + 1].d)} aria-label="Next night">→</button>
        </div>
      </div>
      <div ref={ref}>
        {!ok && <p className="muted small">Loading…</p>}
        {ok && w > 0 && (
          <svg className="chart-svg" width={w} height={H + 18} role="img" aria-label={`Sleep stages, heart rate, blood oxygen and machine readings for the night of ${fmtDate(d)}`}
            onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), m = x.invert(e.clientX - r.left); setAt(m >= a && m <= b ? { m, x: e.clientX, y: e.clientY } : null); }} onMouseLeave={() => setAt(null)}>
            {hourTicks.map(m => <g key={m}><line className="gridline" x1={x(m)} x2={x(m)} y1={0} y2={H} /><text x={x(m)} y={H + 12} textAnchor="middle">{clock(m).replace(':00', '')}</text></g>)}
            {rows.map((k, r) => <text key={k} x={L - 8} y={top.stages + r * ST + ST / 2} dy="0.32em" textAnchor="end">{STAGE[k].label}</text>)}
            {data.stages.map((s, k) => { const r = rows.indexOf(s[2] === 'AsleepUnspecified' ? 'AsleepCore' : s[2]); return r < 0 ? null : <rect key={k} x={x(s[0])} width={Math.max(1, x(s[1]) - x(s[0]))} y={top.stages + r * ST + 3} height={ST - 6} rx={2} fill={STAGE[s[2]]?.color ?? 'var(--muted)'} />; })}
            <text x={L - 8} y={top.mask + 7} dy="0.32em" textAnchor="end">Mask on</text>
            {data.mask.map((s, k) => <rect key={k} x={x(s[0])} width={Math.max(1, x(s[1]) - x(s[0]))} y={top.mask + 2} height={10} rx={4} fill="var(--s1)" />)}
            {evRows.map((k, r) => <g key={k}><text x={L - 8} y={top.ev + r * 14 + 7} dy="0.32em" textAnchor="end">{k.replace(' Apnea', '')}</text>
              {data.events.filter(e => e[1] === k).map((e, j) => <rect key={j} x={x(e[0]) - 1} width={2} y={top.ev + r * 14 + 2} height={10} fill="var(--ink-2)" />)}</g>)}
            {panels.map((p, k) => {
              const vs = p.pts.map(q => q[1]), lo = Math.min(...vs), hi = Math.max(...vs), y = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range([p0 + k * (PH + GAP) + PH, p0 + k * (PH + GAP) + 4]);
              const gaps: [number, number][][] = []; let cur: [number, number][] = [];
              for (const q of p.pts) { if (cur.length && q[0] - cur[cur.length - 1][0] > 6) { gaps.push(cur); cur = []; } cur.push(q); } if (cur.length) gaps.push(cur);
              const hit = at ? near(p.pts, at.m, p.dots ? 20 : 3) : null;
              return (
                <g key={p.label}>
                  <text x={0} y={p0 + k * (PH + GAP) + 10} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{p.label}</text>
                  <text x={0} y={p0 + k * (PH + GAP) + 25}>{p.unit}</text>
                  <text x={L - 8} y={y(hi)} dy="0.32em" textAnchor="end">{fmtNum(hi, hi < 20 ? 1 : 0)}</text><text x={L - 8} y={y(lo)} dy="0.32em" textAnchor="end">{fmtNum(lo, lo < 20 ? 1 : 0)}</text>
                  <line className="gridline" x1={L} x2={L + pw} y1={y(lo)} y2={y(lo)} />
                  {p.dots ? p.pts.map((q, j) => <circle key={j} cx={x(q[0])} cy={y(q[1])} r={3} fill={p.color} stroke="var(--surface)" strokeWidth={1} />)
                    : gaps.map((g, j) => <path key={j} d={d3line<[number, number]>().x(q => x(q[0])).y(q => y(q[1]))(g) ?? ''} fill="none" stroke={p.color} strokeWidth={1.5} strokeLinejoin="round" />)}
                  {hit && <circle cx={x(hit[0])} cy={y(hit[1])} r={4} fill={p.color} stroke="var(--surface)" strokeWidth={2} />}
                </g>
              );
            })}
            {at && <line x1={x(at.m)} x2={x(at.m)} y1={0} y2={H} stroke="var(--ink-3)" strokeWidth={1} />}
          </svg>
        )}
        {ok && at && (
          <div className="tip" style={{ left: Math.min(at.x + 14, innerWidth - 230), top: Math.min(at.y + 16, innerHeight - 170) }}>
            <div className="t-date">{clock(at.m)}{stageAt(at.m) ? ` · ${STAGE[stageAt(at.m)!]?.label}` : ''}{data.mask.some(s => at.m >= s[0] && at.m <= s[1]) ? ' · mask on' : ''}</div>
            {panels.map(p => { const hit = near(p.pts, at.m, p.dots ? 20 : 3); return hit && <div key={p.label} className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: p.color }} /><b>{fmtNum(hit[1], hit[1] < 20 ? 1 : 0)} {p.unit}</b><span>{p.label}</span></div>; })}
            {data.events.filter(e => Math.abs(e[0] - at.m) < 1.5).map((e, k) => <div key={k} className="t-date" style={{ margin: 0 }}>{e[1]}{e[2] ? `, ${e[2]} s` : ''}</div>)}
          </div>
        )}
      </div>
      {ok && !data.stages.length && !data.mask.length && <p className="muted small">Nothing recorded this night.</p>}
      <a className="btn" style={{ marginTop: 8 }} href={href('/compare', { m: 'sleep:asleep,cpap:hours,cpap:ahi,apple:RestingHeartRate', from: iso(t(d) - 45 * DAY), to: iso(t(d) + 45 * DAY) })}>Chart the weeks around it →</a>
    </section>
  );
}

/** A row per month, a cell per night: darker is more hours on the mask. */
function MaskCalendar({ nights, onPick }: { nights: Night[]; onPick: (d: string) => void }) {
  const used = nights.filter(n => n.mask > 0);
  if (!used.length) return <p className="muted small">No mask sessions.</p>;
  const by = new Map(nights.map(n => [n.d, n]));
  const months: string[] = []; for (let m = used[0].d.slice(0, 7); m <= used[used.length - 1].d.slice(0, 7);) { months.push(m); const [y, k] = m.split('-').map(Number); m = k === 12 ? `${y + 1}-01` : `${y}-${String(k + 1).padStart(2, '0')}`; }
  return (
    <div className="cal">
      {months.reverse().map(m => (
        <div key={m} className="cal-row">
          <span className="small muted">{fmtMonth(m + '-15')}</span>
          <div>{Array.from({ length: new Date(Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0)).getUTCDate() }, (_, i) => {
            const d = `${m}-${String(i + 1).padStart(2, '0')}`, n = by.get(d), h = (n?.mask ?? 0) / 60, a = n ? ahi(n) : null;
            return <button key={d} className={`cal-cell${a != null && a >= 5 ? ' hi' : ''}`} onClick={() => onPick(d)} title={`${fmtDate(d)}: ${h ? hours(n!.mask) + ' on the mask' : 'mask not used'}${a != null ? `, ${fmtNum(a, 1)} events/h` : ''}`}
              style={{ background: h ? `color-mix(in srgb, var(--s1) ${Math.round(18 + Math.min(1, h / 8) * 82)}%, var(--surface-2))` : 'var(--surface-2)' }} aria-label={`${fmtDate(d)}, ${h ? fmtNum(h, 1) + ' hours' : 'not used'}`} />;
          })}</div>
        </div>
      ))}
    </div>
  );
}

function StagesByMonth({ nights }: { nights: Night[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const keys: [keyof Night, string][] = [['deep', 'AsleepDeep'], ['core', 'AsleepCore'], ['rem', 'AsleepREM'], ['awake', 'Awake']];
  const by = new Map<string, Night[]>();
  for (const n of nights) if (n.deep != null && n.asleep > 0 && (n.deep ?? 0) + (n.rem ?? 0) > 0) (by.get(n.d.slice(0, 7)) ?? by.set(n.d.slice(0, 7), []).get(n.d.slice(0, 7))!).push(n);
  const months = [...by].sort((a, b) => a[0].localeCompare(b[0])).slice(-30).map(([m, ns]) => ({ m, n: ns.length, v: keys.map(([k]) => sum(ns.map(x => (x[k] as number) ?? 0)) / ns.length / 60) }));
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  if (!months.length) return <p className="muted small">No sleep stages recorded.</p>;
  const L = 30, H = 200, pw = Math.max(60, w - L), bw = pw / months.length, max = Math.max(...months.map(m => sum(m.v)));
  const y = scaleLinear().domain([0, Math.ceil(max)]).range([H, 0]);
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label="Average hours in each sleep stage per night, by month" onMouseLeave={() => setHover(null)}>
          {y.ticks(4).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k}h</text></g>)}
          {months.map((m, i) => {
            let acc = 0;
            return (
              <g key={m.m} onMouseMove={e => setHover({ i, x: e.clientX, y: e.clientY })}>
                <rect x={L + i * bw} width={bw} y={0} height={H} fill="transparent" />
                {m.v.map((val, k) => { const y1 = y(acc + val), h = y(acc) - y1; acc += val; return <rect key={k} x={L + i * bw + Math.min(2, bw * 0.15)} width={Math.max(1, bw - Math.min(4, bw * 0.3))} y={y1 + (k ? 1 : 0)} height={Math.max(0, h - (k ? 1 : 0))} fill={STAGE[keys[k][1]].color} />; })}
                {(m.m.endsWith('-01') || i === 0) && <text x={L + i * bw + bw / 2} y={H + 14} textAnchor="middle">{m.m.slice(0, 4)}</text>}
              </g>
            );
          })}
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 220), top: Math.min(hover.y + 16, innerHeight - 150) }}>
          <div className="t-date">{fmtMonth(months[hover.i].m + '-15')} · {months[hover.i].n} nights</div>
          {keys.map(([, k], j) => <div key={k} className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: STAGE[k].color }} /><b>{hours(months[hover.i].v[j] * 60)}</b><span>{STAGE[k].label}</span></div>)}
        </div>
      )}
    </div>
  );
}

function Spo2Months({ months }: { months: SleepData['spo2']['months'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ i: number; x: number; y: number } | null>(null);
  const ms = months.filter(m => m.asleep || m.awake);
  if (ms.length < 2) return <p className="muted small">Not enough readings.</p>;
  const L = 34, H = 200, pw = Math.max(60, w - L - 8);
  const vals = ms.flatMap(m => [m.asleep?.p10, m.asleep?.p90, m.awake?.p50].filter((x): x is number => x != null));
  const y = scaleLinear().domain([Math.floor(Math.min(...vals)) - 1, Math.min(100, Math.ceil(Math.max(...vals)) + 1)]).range([H, 4]);
  const x = (i: number) => L + (i / (ms.length - 1)) * pw;
  const path = (f: (m: typeof ms[number]) => number | undefined) => d3line<[number, number]>()(ms.map((m, i) => [x(i), f(m)] as [number, number | undefined]).filter((p): p is [number, number] => p[1] != null).map(p => [p[0], y(p[1])])) ?? '';
  const band = ms.map((m, i) => (m.asleep ? [x(i), y(m.asleep.p90), y(m.asleep.p10)] : null)).filter((p): p is number[] => !!p);
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label="Monthly blood oxygen, asleep and awake"
          onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), i = Math.round(((e.clientX - r.left - L) / pw) * (ms.length - 1)); setHover(i >= 0 && i < ms.length ? { i, x: e.clientX, y: e.clientY } : null); }} onMouseLeave={() => setHover(null)}>
          {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k}%</text></g>)}
          <path d={`M${band.map(p => `${p[0]},${p[1]}`).join('L')}L${[...band].reverse().map(p => `${p[0]},${p[2]}`).join('L')}Z`} fill="var(--s1)" opacity={0.12} />
          <path d={path(m => m.awake?.p50)} fill="none" stroke="var(--s2)" strokeWidth={2} strokeLinejoin="round" />
          <path d={path(m => m.asleep?.p50)} fill="none" stroke="var(--s1)" strokeWidth={2} strokeLinejoin="round" />
          {ms.map((m, i) => (m.month.endsWith('-01') || i === 0) && <text key={m.month} x={x(i)} y={H + 14} textAnchor="middle">{m.month.slice(0, 4)}</text>)}
          {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={0} y2={H} stroke="var(--ink-3)" />}
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 240), top: Math.min(hover.y + 16, innerHeight - 120) }}>
          <div className="t-date">{fmtMonth(ms[hover.i].month + '-15')}</div>
          {ms[hover.i].asleep && <div className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--s1)' }} /><b>{ms[hover.i].asleep!.p50}%</b><span>Asleep · most between {ms[hover.i].asleep!.p10} and {ms[hover.i].asleep!.p90}</span></div>}
          {ms[hover.i].awake && <div className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--s2)' }} /><b>{ms[hover.i].awake!.p50}%</b><span>Awake</span></div>}
        </div>
      )}
    </div>
  );
}

function Spo2Hist({ hist }: { hist: SleepData['spo2']['hist'] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const ta = sum(hist.map(h => h.asleep)), tw = sum(hist.map(h => h.awake));
  const rows = hist.filter(h => h.value >= 85).map(h => ({ v: h.value, a: ta ? h.asleep / ta : 0, w: tw ? h.awake / tw : 0 }));
  const below = hist.filter(h => h.value < 85), L = 34, H = 200, pw = Math.max(60, w - L), bw = pw / Math.max(1, rows.length), max = Math.max(...rows.flatMap(r => [r.a, r.w]));
  const y = scaleLinear().domain([0, max]).range([H, 4]);
  return (
    <div ref={ref}>
      <Legend items={[['Asleep', 'var(--s1)'], ['Awake', 'var(--s2)']]} />
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label="Share of blood oxygen readings at each value, asleep and awake" style={{ marginTop: 6 }}>
          {y.ticks(4).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{Math.round(k * 100)}%</text></g>)}
          {rows.map((r, i) => (
            <g key={r.v}>
              <title>{`${r.v}%: ${fmtNum(r.a * 100, 1)}% of readings asleep, ${fmtNum(r.w * 100, 1)}% awake`}</title>
              <rect x={L + i * bw + bw * 0.12} width={bw * 0.36} y={y(r.a)} height={H - y(r.a)} fill="var(--s1)" rx={2} />
              <rect x={L + i * bw + bw * 0.52} width={bw * 0.36} y={y(r.w)} height={H - y(r.w)} fill="var(--s2)" rx={2} />
              <text x={L + i * bw + bw / 2} y={H + 14} textAnchor="middle">{r.v}</text>
            </g>
          ))}
        </svg>
      )}
      {below.length > 0 && <p className="small muted" style={{ margin: '6px 0 0' }}>{sum(below.map(b => b.asleep + b.awake))} readings below 85%, lowest {below[0].value}%.</p>}
    </div>
  );
}
