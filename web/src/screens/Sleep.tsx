import { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { line as d3line } from 'd3-shape';
import { Badge, DAY, fmtDate, fmtMonth, fmtNum, fmtShort, go, href, iso, PageHead, Segmented, t, timeTicks, useApi, useWidth, type Route } from 'vault-kit/ui';
import type { Overview } from '../lib/api';
import { StatTiles } from '../components/StatTile';
import { Breathing } from './Breathing';

type Iv = [number, number];
interface Night { d: string; a: Iv[]; m: Iv[]; asleep: number; mask: number; covered: number; deep: number | null; core: number | null; rem: number | null; awake: number | null; ev: [number, number, number, number] | null }
interface Stat { p10: number; p50: number; p90: number; n: number }
import { OxygenGroups, TestCompare, type Machine, type OxygenGroup, type SleepTest } from './SleepExtras';
interface SleepData {
  nights: Night[];
  byStage: { nights: number; rows: { stage: string; hours: number; central: number; obstructive: number; hypopnea: number; events: number }[] };
  spo2: { n: number; first: string | null; last: string | null; months: { month: string; asleep: Stat | null; awake: Stat | null }[]; hist: { value: number; asleep: number; awake: number }[] };
  goal?: number | null;
  tests?: SleepTest[]; machine?: Machine | null; oxygen?: OxygenGroup[];
  settings: { current: { label: string; value: string; unit: string | null }[]; changes: { date: string; label: string; from: string; to: string; unit: string | null }[] };
}
interface NightData { d: string; stages: [number, number, string][]; mask: Iv[]; events: [number, string, number][]; hr: [number, number][]; spo2: [number, number][]; machine: [number, number | null, number | null, number | null][]; online?: [number, number, string][]; quiet?: { last: string | null; first: string | null; minutes: number | null; quality: string | null; note: string | null; edges?: number[] } | null; pressure?: { min: number; max: number; fixed: boolean } | null }

const RANGES: [string, string, number | null][] = [['3m', '3M', 92], ['6m', '6M', 183], ['1y', '1Y', 365], ['all', 'All', null]];
const STAGE: Record<string, { label: string; color: string }> = {
  Awake: { label: 'Awake', color: 'var(--st-awake)' }, AsleepREM: { label: 'REM', color: 'var(--st-rem)' }, AsleepCore: { label: 'Core', color: 'var(--st-core)' },
  AsleepDeep: { label: 'Deep', color: 'var(--st-deep)' }, AsleepUnspecified: { label: 'Asleep', color: 'var(--text-3)' },
};
/** Minutes after noon -> clock time. */
const clock = (m: number) => { const h = (12 + Math.floor(m / 60)) % 24, mm = Math.floor(m % 60); return `${h % 12 || 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
const hours = (min: number) => `${Math.floor(min / 60)}h ${String(Math.round(min % 60)).padStart(2, '0')}m`;
const ahi = (n: Night) => (n.ev && n.mask >= 30 ? n.ev.reduce((a, b) => a + b, 0) / (n.mask / 60) : null);
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SPAN: Record<string, string> = { '3m': 'last 3 months', '6m': 'last 6 months', '1y': 'last 12 months', all: 'all nights on record' };
const SHORT: Record<string, string> = { 'Asleep, stage not recorded': 'Stage not recorded', 'No sleep recorded by the watch': 'No sleep recorded' };
const dur = (min: number) => (min >= 60 ? hours(min) : `${Math.round(min)}m`);

export function Sleep({ route, overview }: { route: Route; overview: Overview }) {
  const { data } = useApi<SleepData>('/api/sleep');
  const range = RANGES.some(r => r[0] === route.q.get('r')) ? route.q.get('r')! : '6m';
  const view = route.q.get('v') === 'calendar' ? 'calendar' : 'clock';
  const set = (patch: Record<string, string>) => go('/sleep', { ...Object.fromEntries(route.q.entries()), ...patch }, true);
  const today = t(overview.today);
  const days = RANGES.find(r => r[0] === range)?.[2] ?? null;
  const nights = useMemo(() => (data?.nights ?? []).filter(n => !days || t(n.d) > today - days * DAY), [data, days, today]);
  const lastBoth = useMemo(() => [...(data?.nights ?? [])].reverse().find(n => n.mask > 60 && n.asleep > 120)?.d ?? data?.nights[data.nights.length - 1]?.d, [data]);
  const picked = route.q.get('n') ?? lastBoth ?? null;
  if (!data) return <><PageHead title="Sleep" /><p className="muted">Loading…</p></>;
  if (!data.nights.length) return <div className="page"><PageHead title="Sleep" /><section className="surface empty">No sleep in this record.</section></div>;
  const machine = data.nights.some(n => n.mask > 0);   // a breathing machine's nights are on record; without one, none of its parts are shown

  const slept = nights.filter(n => n.asleep > 0), used = nights.filter(n => n.mask > 0);
  const span = nights.length ? Math.round((t(nights[nights.length - 1].d) - t(nights[0].d)) / DAY) + 1 : 0;
  const both = slept.filter(n => data.nights.some(x => x.mask > 0 && x.d <= n.d));
  const events = sum(used.map(n => (n.ev ? sum(n.ev) : 0))), maskH = sum(used.map(n => n.mask)) / 60;
  const asleepAvg = slept.length ? sum(slept.map(n => n.asleep)) / slept.length : 0;
  const coveredAvg = both.length ? sum(both.map(n => n.covered)) / both.length : 0, bothAvg = both.length ? sum(both.map(n => n.asleep)) / both.length : 0;
  const staged = slept.filter(n => n.deep != null && (n.deep ?? 0) + (n.rem ?? 0) > 0);
  const stageAvg = ([['AsleepDeep', 'deep'], ['AsleepCore', 'core'], ['AsleepREM', 'rem'], ['Awake', 'awake']] as const).map(([k, f]) => ({ k, min: staged.length ? sum(staged.map(n => n[f] ?? 0)) / staged.length : 0 }));
  const stageAll = sum(stageAvg.map(x => x.min)) || 1;
  const median = (xs: number[]) => { const a = [...xs].sort((x, y) => x - y); return a[a.length >> 1]; };
  const longest = slept.reduce<Night | null>((a, n) => (!a || n.asleep > a.asleep ? n : a), null), shortest = slept.reduce<Night | null>((a, n) => (!a || n.asleep < a.asleep ? n : a), null);

  return (
    <div className="page">
      <PageHead title="Sleep" sub={nights.length ? `${fmtDate(nights[0].d)} – ${fmtDate(nights[nights.length - 1].d)} · ${slept.length} nights recorded${data.goal ? ` · goal ${data.goal} h a night` : ''}` : undefined}>
        <Segmented label="Period" value={range} options={RANGES.map(r => [r[0], r[1]] as [string, string])} onChange={r => set({ r })} />
      </PageHead>

      <div className="cols-hero">
        <section className="surface hero" style={{ ['--c-page' as string]: 'var(--c-sleep)' }}>
          <div className="top">
            <div>
              <div className="caption"><Badge icon="moon" color="var(--hero-accent)" />Sleep per night · {SPAN[range]}</div>
              <div className="big">{Math.floor(asleepAvg / 60)}<small>h</small>{String(Math.round(asleepAvg % 60)).padStart(2, '0')}<small>m</small></div>
            </div>
            {machine ? <div className="herofigs">
              <div className="herofig"><span>Nights with the mask</span><b>{span ? `${Math.round((used.length / span) * 100)}%` : '–'}</b><small>{used.length} of {span} nights</small></div>
              <div className="herofig"><span>Mask time on nights used</span><b>{used.length ? dur((maskH * 60) / used.length) : '–'}</b><small>{used.filter(n => n.mask >= 240).length} nights of 4 hours or more</small></div>
              <div className="herofig"><span>Events per hour on the mask</span><b>{maskH > 1 ? fmtNum(events / maskH, 1) : '–'}</b><small>{events.toLocaleString('en-US')} events in {Math.round(maskH)} hours</small></div>
            </div> : <div className="herofigs">
              <div className="herofig"><span>Nights recorded</span><b>{slept.length}</b><small>of {span} in this period</small></div>
              <div className="herofig"><span>Nights of 7 hours or more</span><b>{slept.length ? `${Math.round((slept.filter(n => n.asleep >= 420).length / slept.length) * 100)}%` : '–'}</b><small>{slept.filter(n => n.asleep >= 420).length} of {slept.length} nights</small></div>
              <div className="herofig"><span>Shortest night</span><b>{shortest ? dur(shortest.asleep) : '–'}</b><small>{shortest ? fmtShort(shortest.d) : ''}</small></div>
            </div>}
          </div>
          <Coverage nights={slept} today={today} />
          {both.length > 0 && (
            <div>
              <div className="cover"><span>Asleep with the mask on <b>{dur(coveredAvg)}</b> of <b>{dur(bothAvg)}</b> a night</span><span><b>{Math.round((coveredAvg / (bothAvg || 1)) * 100)}%</b> of sleep covered</span></div>
              <div className="maskbar" role="img" aria-label="Share of sleep with the mask on"><i style={{ left: 0, width: `${(coveredAvg / (bothAvg || 1)) * 100}%` }} /></div>
            </div>
          )}
        </section>

        <section className="surface">
          <header><h2>Stages per night</h2><span>{staged.length} nights with stages</span></header>
          {staged.length > 0 ? (
            <>
              <div className="stackbar" role="img" aria-label="Average share of each sleep stage">{stageAvg.map(x => <i key={x.k} style={{ flex: x.min, background: STAGE[x.k].color }} />)}</div>
              {stageAvg.map(x => (
                <div key={x.k} className="kv-row">
                  <span className="rowlabel"><i className="swatch" style={{ background: STAGE[x.k].color }} />{STAGE[x.k].label}</span>
                  <span className="kv-right"><b style={{ color: 'var(--text)' }}>{dur(x.min)}</b>&nbsp;· {Math.round((x.min / stageAll) * 100)}%</span>
                </div>
              ))}
            </>
          ) : <p className="muted small">No sleep stages recorded in this period.</p>}
          {slept.length > 0 && (
            <>
              <h3 style={{ margin: '16px 0 2px' }}>Timing</h3>
              <div className="kv-row"><span className="muted">Usually asleep by</span><b>{clock(median(slept.map(n => n.a[0][0])))}</b></div>
              <div className="kv-row"><span className="muted">Usually awake by</span><b>{clock(median(slept.map(n => n.a[n.a.length - 1][1])))}</b></div>
              {longest && <div className="kv-row"><span className="muted">Longest night</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{dur(longest.asleep)}</b>&nbsp;· {fmtShort(longest.d)}</span></div>}
              {shortest && <div className="kv-row"><span className="muted">Shortest night</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{dur(shortest.asleep)}</b>&nbsp;· {fmtShort(shortest.d)}</span></div>}
            </>
          )}
        </section>
      </div>

      <StatTiles ids={machine ? ['sleep:asleep', 'sleep:deep', 'cpap:hours', 'cpap:ahi'] : ['sleep:asleep', 'sleep:deep', 'sleep:rem', 'apple:OxygenSaturation']} today={overview.today} period={range === '3m' ? 'quarter' : range === '6m' ? 'half' : 'year'} />

      <section className="surface">
        <div className="surface-head"><h2>Every night</h2>
          <div className="factchips">
            {view === 'clock' || !machine
              ? <div className="legend"><span><i className="swatch" style={{ background: 'color-mix(in srgb, var(--c-sleep) 42%, transparent)' }} />Asleep</span>{machine && <span><i className="swatch" style={{ background: 'var(--c-air)' }} />Mask on</span>}</div>
              : <div className="legend"><span><i className="swatch" style={{ background: 'var(--c-air)' }} />More hours on the mask</span><span><i className="swatch" style={{ background: 'transparent', boxShadow: 'inset 0 0 0 1.5px var(--text)' }} />5 or more events an hour</span></div>}
            {machine && <Segmented label="View" value={view} options={[['clock', 'Clock'], ['calendar', 'Calendar']]} onChange={v => set({ v })} />}
          </div>
        </div>
        {view === 'clock' || !machine
          ? <NightsChart nights={nights} picked={picked} onPick={d => set({ n: d })} from={nights.length ? t(nights[0].d) : today - 30 * DAY} to={today} />
          : <MaskCalendar nights={nights} onPick={d => set({ n: d })} />}
      </section>

      {picked && <OneNight d={picked} all={data.nights} onPick={d => set({ n: d })} />}
      {picked && machine && <Breathing key={picked} d={picked} />}

      <div className="grid g2">
        <section className="surface"><div className="surface-head"><h2>Stages by month</h2><Legend items={['AsleepDeep', 'AsleepCore', 'AsleepREM', 'Awake'].map(k => [STAGE[k].label, STAGE[k].color])} /></div><StagesByMonth nights={data.nights} /></section>
        {data.byStage.rows.length > 0 && (
          <section className="surface">
            <div className="surface-head"><h2>Breathing events by stage</h2><span>per hour on the mask · {data.byStage.nights} nights</span></div>
            <div className="table-wrap"><table>
              <thead><tr><th>Stage</th><th className="num">Hours</th><th className="num">Central</th><th className="num">Obstructive</th><th className="num">Hypopnea</th><th className="num">All</th></tr></thead>
              <tbody>{data.byStage.rows.map(r => (
                <tr key={r.stage}><td style={{ whiteSpace: 'nowrap' }}>{SHORT[r.stage] ?? r.stage}</td><td className="num">{r.hours.toLocaleString('en-US')}</td><td className="num">{fmtNum(r.central, 2)}</td><td className="num">{fmtNum(r.obstructive, 2)}</td><td className="num">{fmtNum(r.hypopnea, 2)}</td>
                  <td className="num"><b>{fmtNum(r.events / r.hours, 2)}</b></td></tr>
              ))}</tbody>
            </table></div>
          </section>
        )}
      </div>

      {data.spo2.n > 0 && (
        <div className="grid g2">
          <section className="surface"><div className="surface-head"><h2>Blood oxygen by month</h2><Legend items={[['Asleep, median', 'var(--c-sleep)'], ['Awake, median', 'var(--st-awake)']]} /></div><Spo2Months months={data.spo2.months} /></section>
          <section className="surface"><div className="surface-head"><h2>Blood oxygen readings</h2><span>{data.spo2.n.toLocaleString('en-US')} readings</span></div><Spo2Hist hist={data.spo2.hist} /></section>
        </div>
      )}

      {data.tests && data.tests.length > 0 && <TestCompare tests={data.tests} machine={data.machine ?? null} oxygen={data.oxygen ?? []} />}
      {data.oxygen && data.oxygen.length > 1 && <OxygenGroups rows={data.oxygen} />}
      {data.settings.current.length > 0 && (
        <div className="grid g2">
          <section className="surface">
            <div className="surface-head"><h2>Machine settings</h2></div>
            {data.settings.current.map(x => <div key={x.label} className="kv-row"><span className="muted">{x.label}</span><b>{x.value}{x.unit ? ` ${x.unit}` : ''}</b></div>)}
          </section>
          {data.settings.changes.length > 0 && (
            <section className="surface">
              <div className="surface-head"><h2>Setting changes</h2><span>{data.settings.changes.length}</span></div>
              {data.settings.changes.slice(0, 12).map((c, k) => <div key={k} className="kv-row"><span><span className="muted num">{fmtDate(c.date)}</span> · {c.label}</span><span className="num">{c.from} → <b>{c.to}</b>{c.unit ? ` ${c.unit}` : ''}</span></div>)}
            </section>
          )}
        </div>
      )}
      {!machine && <p className="muted small">Bitácora can also read the card from a CPAP machine. When one is added, its nights appear here.</p>}
    </div>
  );
}

/** Sleep against mask time, week by week (month by month over long periods): the pale bar is time asleep, the solid part is the sleep the mask covered. */
function Coverage({ nights, today }: { nights: Night[]; today: number }) {
  if (nights.length < 2) return null;
  const byMonth = (today - t(nights[0].d)) / DAY > 420;
  const groups = new Map<string, Night[]>();
  for (const n of nights) { const k = byMonth ? n.d.slice(0, 7) : String(100000 - Math.floor((today - t(n.d)) / (7 * DAY))).padStart(7, '0'); (groups.get(k) ?? groups.set(k, []).get(k)!).push(n); }
  const bars = [...groups].sort((a, b) => a[0].localeCompare(b[0])).map(([, ns]) => ({ from: ns[0].d, to: ns[ns.length - 1].d, asleep: sum(ns.map(n => n.asleep)) / ns.length, covered: sum(ns.map(n => n.covered)) / ns.length }));
  const max = Math.max(...bars.map(b => b.asleep));
  return (
    <div className="grow">
      <div className="weekbars" role="img" aria-label={`Average time asleep and time asleep with the mask on, ${byMonth ? 'month by month' : 'week by week'}`}>
        {bars.map(b => (
          <div key={b.from} style={{ height: `${(b.asleep / max) * 100}%` }} title={`${fmtShort(b.from)} – ${fmtDate(b.to)}: asleep ${dur(b.asleep)} a night${b.covered > 0 ? `, ${dur(b.covered)} with the mask on` : ''}`}>
            <i style={{ height: `${(b.covered / (b.asleep || 1)) * 100}%` }} />
          </div>
        ))}
      </div>
      <div className="axisrow"><span>{fmtDate(bars[0].from)}</span><span>{byMonth ? 'Monthly' : 'Weekly'} averages{nights.some(n => n.mask > 0) ? ' · pale: asleep · solid: asleep with the mask on' : ' of time asleep'}</span><span>{fmtDate(bars[bars.length - 1].to)}</span></div>
    </div>
  );
}

const Legend = ({ items }: { items: string[][] }) => <div className="legend" style={{ margin: 0 }}>{items.map(([l, c]) => <span key={l}><i className="swatch" style={{ background: c }} />{l}</span>)}</div>;

/** One column per night with the clock running down: grey is sleep, blue is the mask. */
function NightsChart({ nights, picked, onPick, from, to }: { nights: Night[]; picked: string | null; onPick: (d: string) => void; from: number; to: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ n: Night; x: number; y: number } | null>(null);
  // the clock runs from 7 pm to noon, or further down when a night shown was still asleep or on the mask after noon
  const latest = Math.max(0, ...nights.filter(k => t(k.d) >= from && t(k.d) <= to).flatMap(k => [...k.a, ...k.m].map(iv => iv[1])));
  const L = 52, H = 250, pw = Math.max(60, w - L), y0 = 420, y1 = Math.max(1440, Math.ceil(latest / 120) * 120);
  const lines: number[] = []; for (let m = 480; m <= y1; m += 120) lines.push(m);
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
          {lines.map(m => <g key={m}><line className="gridline" x1={L} x2={w} y1={y(m)} y2={y(m)} /><text x={L - 8} y={y(m)} dy="0.32em" textAnchor="end">{clock(m).replace(':00', '')}</text></g>)}
          {nights.map(k => (
            <g key={k.d}>
              {k.a.map((iv, i) => { const s = seg(iv); return s && <rect key={'a' + i} x={x(k.d)} width={Math.max(1, cw - (cw > 4 ? 1 : 0))} y={s[0]} height={s[1]} fill="color-mix(in srgb, var(--c-sleep) 42%, transparent)" />; })}
              {k.m.map((iv, i) => { const s = seg(iv); return s && <rect key={'m' + i} x={x(k.d) + (cw > 6 ? cw * 0.25 : 0)} width={Math.max(1, cw > 6 ? cw * 0.5 - 1 : cw - (cw > 4 ? 1 : 0))} y={s[0]} height={s[1]} fill="var(--c-air)" />; })}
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
          {nights.some(n => n.mask > 0) && <div className="t-date" style={{ margin: 0 }}>Mask {hover.n.mask ? hours(hover.n.mask) : 'not used'}{hover.n.asleep > 0 && hover.n.mask > 0 ? ` · ${Math.round((hover.n.covered / hover.n.asleep) * 100)}% of sleep` : ''}</div>}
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
  const ext = ok ? [...data.stages.map(s => [s[0], s[1]]), ...data.mask, data.quiet?.edges ?? []].flat() : [];
  // the clock stops at noon unless the night's sleep or mask time ran past it
  const end = ext.length ? Math.max(...ext) : 0;
  const a = ext.length ? Math.max(0, Math.min(...ext) - 20) : 600, b = !ext.length ? 1200 : end > 1440 ? end + 20 : Math.min(1440, end + 20);
  const x = scaleLinear().domain([a, b]).range([L, L + pw]);
  const hourTicks: number[] = []; for (let m = Math.ceil(a / 60) * 60; m <= b; m += b - a > 480 ? 120 : 60) hourTicks.push(m);
  const within = <T extends unknown[]>(rows: T[]) => rows.filter(r => (r[0] as number) >= a && (r[0] as number) <= b);
  const rows = ['Awake', 'AsleepREM', 'AsleepCore', 'AsleepDeep'];
  const evRows = ['Central Apnea', 'Obstructive Apnea', 'Hypopnea'];
  const limit = ok && data.pressure && !data.pressure.fixed ? data.pressure.max : null;   // the most an automatic machine was allowed to give that night
  const atLimit = limit == null || !ok ? 0 : within(data.machine).filter(r => r[1] != null && r[1] >= limit - 0.2).length;
  const panels: { label: string; unit: string; pts: [number, number][]; color: string; dots?: boolean; limit?: number | null; short?: string }[] = !ok ? [] : [
    { label: 'Heart rate', unit: 'bpm', pts: within(data.hr), color: 'var(--c-heart)' },
    { label: 'Blood oxygen', unit: '%', pts: within(data.spo2), color: 'var(--c-move)', dots: true },
    { label: 'Pressure delivered', short: 'Pressure', unit: 'cmH₂O', pts: within(data.machine).filter(r => r[1] != null).map(r => [r[0], r[1]!] as [number, number]), color: 'var(--c-air)', limit },
    { label: 'Leak', unit: 'L/min', pts: within(data.machine).filter(r => r[2] != null).map(r => [r[0], r[2]!] as [number, number]), color: 'var(--c-body)' },
  ].filter(p => p.pts.length > 1);
  const online = ok ? within(data.online ?? []) : [];
  const ST = 18, stagesH = rows.length * ST, evH = evRows.length * 14, PH = 62, GAP = 16, onH = online.length ? 20 : 0;
  const top = { stages: 6, mask: 6 + stagesH + 8, ev: 6 + stagesH + 8 + 14 + 6, online: 6 + stagesH + 8 + 14 + 6 + evH + 6 };
  const p0 = top.ev + evH + onH + GAP, H = p0 + panels.length * (PH + GAP) + 8;
  const near = (pts: [number, number][], m: number, tol: number) => { let best: [number, number] | null = null; for (const p of pts) if (Math.abs(p[0] - m) <= tol && (!best || Math.abs(p[0] - m) < Math.abs(best[0] - m))) best = p; return best; };
  const stageAt = (m: number) => (ok ? data.stages.find(s => m >= s[0] && m < s[1])?.[2] : undefined);
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Night of {WEEKDAY[new Date(t(d)).getUTCDay()]} {fmtDate(d)}</h2>
        <div className="factchips">
          {night && <span className="factchip">{night.asleep ? <>Asleep <b>{dur(night.asleep)}</b></> : 'No sleep recorded'}</span>}
          {night && all.some(n => n.mask > 0) && <span className="factchip">{night.mask ? <>Mask on <b>{dur(night.mask)}</b></> : 'Mask not used'}</span>}
          {night && night.asleep > 0 && night.mask > 0 && <span className="factchip"><b>{Math.round((night.covered / night.asleep) * 100)}%</b> of sleep covered</span>}
          {night && ahi(night) != null && <span className="factchip"><b>{fmtNum(ahi(night), 1)}</b> events an hour</span>}
          {atLimit > 0 && <span className="factchip"><b>{dur(atLimit)}</b> at the machine's pressure limit</span>}
          {ok && data.quiet?.last && data.quiet?.first && <span className="factchip" title={data.quiet.note ?? undefined}>Online until <b>{data.quiet.last.slice(11, 16)}</b>, back at <b>{data.quiet.first.slice(11, 16)}</b></span>}
          <button className="chipbtn" disabled={i <= 0} onClick={() => onPick(all[i - 1].d)} aria-label="Previous night">←</button>
          <button className="chipbtn" disabled={i < 0 || i >= all.length - 1} onClick={() => onPick(all[i + 1].d)} aria-label="Next night">→</button>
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
            {all.some(n => n.mask > 0) && <text x={L - 8} y={top.mask + 7} dy="0.32em" textAnchor="end">Mask on</text>}
            {data.mask.map((s, k) => <rect key={k} x={x(s[0])} width={Math.max(1, x(s[1]) - x(s[0]))} y={top.mask + 2} height={10} rx={4} fill="var(--c-air)" />)}
            {evRows.map((k, r) => <g key={k}><text x={L - 8} y={top.ev + r * 14 + 7} dy="0.32em" textAnchor="end">{k.replace(' Apnea', '')}</text>
              {data.events.filter(e => e[1] === k).map((e, j) => <rect key={j} x={x(e[0]) - 1} width={2} y={top.ev + r * 14 + 2} height={10} fill="var(--ink-2)" />)}</g>)}
            {online.length > 0 && <g><text x={L - 8} y={top.online + 7} dy="0.32em" textAnchor="end">Online</text>
              {online.map((o, j) => <rect key={j} x={x(o[0]) - 1} width={2} y={top.online + 2} height={10} fill="var(--c-body)" opacity={o[1] ? 1 : 0.35} />)}</g>}
            {panels.map((p, k) => {
              const vs = p.pts.map(q => q[1]), lo = Math.min(...vs), hi = Math.max(...vs, p.limit ?? -Infinity), y = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range([p0 + k * (PH + GAP) + PH, p0 + k * (PH + GAP) + 4]);
              const gaps: [number, number][][] = []; let cur: [number, number][] = [];
              for (const q of p.pts) { if (cur.length && q[0] - cur[cur.length - 1][0] > 6) { gaps.push(cur); cur = []; } cur.push(q); } if (cur.length) gaps.push(cur);
              const hit = at ? near(p.pts, at.m, p.dots ? 20 : 3) : null;
              return (
                <g key={p.label}>
                  <text x={0} y={p0 + k * (PH + GAP) + 10} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{p.short ?? p.label}</text>
                  <text x={0} y={p0 + k * (PH + GAP) + 25}>{p.unit}</text>
                  <text x={L - 8} y={y(hi)} dy="0.32em" textAnchor="end">{fmtNum(hi, hi < 20 ? 1 : 0)}</text><text x={L - 8} y={y(lo)} dy="0.32em" textAnchor="end">{fmtNum(lo, lo < 20 ? 1 : 0)}</text>
                  <line className="gridline" x1={L} x2={L + pw} y1={y(lo)} y2={y(lo)} />
                  {p.dots ? p.pts.map((q, j) => <circle key={j} cx={x(q[0])} cy={y(q[1])} r={3} fill={p.color} stroke="var(--surface)" strokeWidth={1} />)
                    : gaps.map((g, j) => <path key={j} d={d3line<[number, number]>().x(q => x(q[0])).y(q => y(q[1]))(g) ?? ''} fill="none" stroke={p.color} strokeWidth={1.5} strokeLinejoin="round" />)}
                  {p.limit != null && <g><line x1={L} x2={L + pw} y1={y(p.limit)} y2={y(p.limit)} stroke="var(--ink-3)" strokeWidth={1} strokeDasharray="4 3" /><text x={L + pw} y={y(p.limit) - 4} textAnchor="end">The machine's limit</text></g>}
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
            {online.filter(o => Math.abs(o[0] - at.m) < 2).slice(0, 4).map((o, k) => <div key={`o${k}`} className="t-date" style={{ margin: 0 }}>Online: {o[2]}</div>)}
          </div>
        )}
      </div>
      {ok && !data.stages.length && !data.mask.length && <p className="muted small">Nothing recorded this night.</p>}
      <a className="chipbtn" style={{ marginTop: 8 }} href={href('/compare', { m: 'sleep:asleep,cpap:hours,cpap:ahi,apple:RestingHeartRate', from: iso(t(d) - 45 * DAY), to: iso(t(d) + 45 * DAY) })}>Chart the weeks around it →</a>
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
              style={{ background: h ? `color-mix(in srgb, var(--c-air) ${Math.round(18 + Math.min(1, h / 8) * 82)}%, var(--surface-2))` : 'var(--surface-2)' }} aria-label={`${fmtDate(d)}, ${h ? fmtNum(h, 1) + ' hours' : 'not used'}`} />;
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
          <path d={`M${band.map(p => `${p[0]},${p[1]}`).join('L')}L${[...band].reverse().map(p => `${p[0]},${p[2]}`).join('L')}Z`} fill="var(--c-sleep)" opacity={0.12} />
          <path d={path(m => m.awake?.p50)} fill="none" stroke="var(--st-awake)" strokeWidth={2} strokeLinejoin="round" />
          <path d={path(m => m.asleep?.p50)} fill="none" stroke="var(--c-sleep)" strokeWidth={2} strokeLinejoin="round" />
          {ms.map((m, i) => (m.month.endsWith('-01') || i === 0) && <text key={m.month} x={x(i)} y={H + 14} textAnchor="middle">{m.month.slice(0, 4)}</text>)}
          {hover && <line x1={x(hover.i)} x2={x(hover.i)} y1={0} y2={H} stroke="var(--ink-3)" />}
        </svg>
      )}
      {hover && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 240), top: Math.min(hover.y + 16, innerHeight - 120) }}>
          <div className="t-date">{fmtMonth(ms[hover.i].month + '-15')}</div>
          {ms[hover.i].asleep && <div className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--c-sleep)' }} /><b>{ms[hover.i].asleep!.p50}%</b><span>Asleep · most between {ms[hover.i].asleep!.p10} and {ms[hover.i].asleep!.p90}</span></div>}
          {ms[hover.i].awake && <div className="t-row"><i style={{ width: 10, height: 10, borderRadius: 3, background: 'var(--st-awake)' }} /><b>{ms[hover.i].awake!.p50}%</b><span>Awake</span></div>}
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
      <Legend items={[['Asleep', 'var(--c-sleep)'], ['Awake', 'var(--st-awake)']]} />
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label="Share of blood oxygen readings at each value, asleep and awake" style={{ marginTop: 6 }}>
          {y.ticks(4).map(k => <g key={k}><line className="gridline" x1={L} x2={w} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{Math.round(k * 100)}%</text></g>)}
          {rows.map((r, i) => (
            <g key={r.v}>
              <title>{`${r.v}%: ${fmtNum(r.a * 100, 1)}% of readings asleep, ${fmtNum(r.w * 100, 1)}% awake`}</title>
              <rect x={L + i * bw + bw * 0.12} width={bw * 0.36} y={y(r.a)} height={H - y(r.a)} fill="var(--c-sleep)" rx={2} />
              <rect x={L + i * bw + bw * 0.52} width={bw * 0.36} y={y(r.w)} height={H - y(r.w)} fill="var(--st-awake)" rx={2} />
              <text x={L + i * bw + bw / 2} y={H + 14} textAnchor="middle">{r.v}</text>
            </g>
          ))}
        </svg>
      )}
      {below.length > 0 && <p className="small muted" style={{ margin: '6px 0 0' }}>{sum(below.map(b => b.asleep + b.awake))} readings below 85%, lowest {below[0].value}%.</p>}
    </div>
  );
}
