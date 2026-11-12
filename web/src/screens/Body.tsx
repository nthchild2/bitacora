import { useMemo, useState } from 'react';
import { useApi, type Overview, type Series } from '../lib/api';
import { fmtDate, fmtMonth, fmtNum, t } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { toPoints, type Pt } from '../lib/series';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';
import { StatTiles } from '../components/StatTile';
import { MiniChart, PageHead, Segmented, TraceChart } from '../components/ui';

interface Glucose { time: string; value: number; unit: string; source: string | null; meal: string | null }
interface Loud { time: string; minutes: number | null; db: number | null }
interface BodyData { glucose: Glucose[]; loud: Loud[] }
type BodyPeriod = 'month' | 'quarter' | 'year';

const IDS = { weight: 'apple:BodyMass', fat: 'apple:BodyFatPercentage', lean: 'apple:LeanBodyMass', bmi: 'apple:BodyMassIndex', weightFit: 'fit:weight', sound: 'apple:EnvironmentalAudioExposure' };
const when = (s: string) => `${fmtDate(s.slice(0, 10))} · ${s.slice(11, 16)}`;

/** What the scale, the glucose meter and the watch's microphone recorded: body composition, glucose readings and sound levels. */
export function Body({ route, overview }: { route: Route; overview: Overview }) {
  const { data } = useApi<BodyData>('/api/body');
  const { data: series } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(Object.values(IDS).join(','))}`);
  const period = (['month', 'quarter', 'year'] as BodyPeriod[]).find(p => p === route.q.get('p')) ?? 'quarter';
  const pts = (id: string) => { const s = series?.find(x => x.id === id && !x.missing && x.rows?.length); return s ? toPoints(s) : []; };
  const weight = pts(IDS.weight), sound = pts(IDS.sound);
  if (!data || !series) return <><PageHead title="Body" /><p className="muted">Loading…</p></>;
  const g = data.glucose, loud = data.loud;
  const months = new Map<string, number>(); for (const a of loud) months.set(a.time.slice(0, 7), (months.get(a.time.slice(0, 7)) ?? 0) + 1);
  // every month from the first alert to the last, so a quiet month shows as an empty bar
  const span: { date: string; v: number }[] = [];
  if (loud.length) { const d = new Date(loud[0].time.slice(0, 7) + '-15T12:00:00Z'), end = loud[loud.length - 1].time.slice(0, 7); for (;;) { const m = d.toISOString().slice(0, 7); span.push({ date: m + '-15', v: months.get(m) ?? 0 }); if (m >= end) break; d.setUTCMonth(d.getUTCMonth() + 1); } }
  const loudest = loud.reduce<Loud | null>((a, x) => (x.db != null && (!a || x.db > a.db!) ? x : a), null), longest = loud.reduce<Loud | null>((a, x) => (x.minutes != null && (!a || x.minutes > a.minutes!) ? x : a), null);
  const nothing = !weight.length && !g.length && !sound.length && !loud.length;

  return (
    <div className="page">
      <PageHead title="Body">
        <Segmented label="Period" value={period} options={[['month', 'Month'], ['quarter', '3 months'], ['year', 'Year']]} onChange={p => go('/body', { p }, true)} />
      </PageHead>
      {nothing && <section className="surface empty">No body measurements in this record.</section>}

      <StatTiles ids={[IDS.weight, IDS.fat, IDS.lean, IDS.bmi]} today={overview.today} period={period} />
      {weight.length > 1 && <Composition weight={weight} earlier={pts(IDS.weightFit)} fat={pts(IDS.fat)} lean={pts(IDS.lean)} />}

      {g.length > 0 && (
        <section className="surface" style={{ ['--c' as string]: 'var(--c-lab)' }}>
          <header><h2>Glucose by meter</h2><span>{g.length} readings · {Math.min(...g.map(x => x.value))} – {Math.max(...g.map(x => x.value))} {g[0].unit}</span></header>
          {g.length > 1 && <TraceChart points={g.map(x => ({ date: x.time.slice(0, 10), v: x.value }))} label={`Glucose meter readings, ${g.length} from ${fmtDate(g[0].time.slice(0, 10))} to ${fmtDate(g[g.length - 1].time.slice(0, 10))}`} fmt={v => `${fmtNum(v, 0)} ${g[0].unit}`} dateFmt={d => fmtDate(d)} />}
          <details className="bd-more">
            <summary>Every reading</summary>
            <div className="table-wrap"><table>
              <thead><tr><th>When</th><th className="num">Glucose</th>{g.some(x => x.meal) && <th>Meal</th>}<th>Entered in</th></tr></thead>
              <tbody>{[...g].reverse().map((x, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}>{when(x.time)}</td><td className="num"><b style={{ fontWeight: 650 }}>{fmtNum(x.value, 0)}</b> <span className="muted">{x.unit}</span></td>{g.some(y => y.meal) && <td>{x.meal ?? ''}</td>}<td className="muted">{x.source ?? ''}</td></tr>)}</tbody>
            </table></div>
          </details>
          <a className="chipbtn" style={{ marginTop: 10 }} href={href('/compare', { m: 'apple:BloodGlucose,lab:glucose', r: 'all' })}>Chart against lab glucose →</a>
        </section>
      )}

      {(sound.length > 1 || loud.length > 0) && (
        <div className="grid g2" style={{ alignItems: 'start' }}>
          {sound.length > 1 && (
            <section className="surface" style={{ ['--c' as string]: 'var(--c-air)' }}>
              <header><h2>Sound around you</h2><span>Daily average · {fmtDate(sound[0].date)} – {fmtDate(sound[sound.length - 1].date)}</span></header>
              <TraceChart points={sound.map(p => ({ date: p.date, v: p.v }))} label="Average sound level around you each day, in decibels" fmt={v => `${fmtNum(v, 0)} dB`} dateFmt={d => fmtDate(d)} />
            </section>
          )}
          {loud.length > 0 && (
            <section className="surface" style={{ ['--c' as string]: 'var(--c-heart)' }}>
              <header><h2>Loud sound alerts</h2><span>{loud.length} · {fmtDate(loud[0].time.slice(0, 10))} – {fmtDate(loud[loud.length - 1].time.slice(0, 10))}</span></header>
              {span.length > 1 && <MiniChart points={span} kind="bars" label="Loud sound alerts each month" fmt={v => `${fmtNum(v, 0)} ${v === 1 ? 'alert' : 'alerts'}`} dateFmt={d => fmtMonth(d)} />}
              <div className="kv-row"><span className="muted">Latest</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{when(loud[loud.length - 1].time)}</b>{loud[loud.length - 1].db != null && <>&nbsp;· {fmtNum(loud[loud.length - 1].db, 0)} dB</>}</span></div>
              {loudest && <div className="kv-row"><span className="muted">Loudest</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{fmtNum(loudest.db, 0)} dB</b>&nbsp;· {when(loudest.time)}</span></div>}
              {longest && longest.minutes! > 0 && <div className="kv-row"><span className="muted">Longest</span><span className="kv-right"><b style={{ color: 'var(--text)' }}>{fmtNum(longest.minutes, 0)} min</b>&nbsp;· {when(longest.time)}</span></div>}
            </section>
          )}
        </div>
      )}
    </div>
  );
}

/** Weight with the lean and fat mass the scale gave, on one scale of kilograms. Fat mass is weight times body fat on days that have both. */
function Composition({ weight, earlier, fat, lean }: { weight: Pt[]; earlier: Pt[]; fat: Pt[]; lean: Pt[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const S = useMemo(() => {
    const byDay = new Map(weight.map(p => [p.date, p.v]));
    const fatKg = fat.filter(p => byDay.has(p.date)).map(p => ({ ...p, v: (byDay.get(p.date)! * p.v) / 100 }));
    const first = weight[0].t, old = earlier.filter(p => p.t < first); // the earlier source only where the main one has nothing yet
    return [
      { key: 'weight', label: 'Weight', color: 'var(--c-body)', pts: weight, dash: false },
      ...(old.length > 1 ? [{ key: 'old', label: 'Weight · earlier source', color: 'var(--c-body)', pts: old, dash: true }] : []),
      ...(lean.length > 1 ? [{ key: 'lean', label: 'Lean mass', color: 'var(--c-move)', pts: lean, dash: false }] : []),
      ...(fatKg.length > 1 ? [{ key: 'fat', label: 'Fat mass · weight × body fat', color: 'var(--c-heart)', pts: fatKg, dash: false }] : []),
    ];
  }, [weight, earlier, fat, lean]);
  const days = useMemo(() => [...new Set(S.flatMap(s => s.pts.map(p => p.date)))].sort(), [S]);
  const vals = S.flatMap(s => s.pts.map(p => p.v)), lo = Math.floor(Math.min(...vals) / 10) * 10, hi = Math.ceil(Math.max(...vals) / 10) * 10;
  const from = t(days[0]), to = t(days[days.length - 1]);
  const L = 40, R = 12, H = 260, pw = Math.max(40, w - L - R);
  const x = (ms: number) => L + ((ms - from) / (to - from || 1)) * pw, y = (v: number) => 10 + (1 - (v - lo) / (hi - lo || 1)) * (H - 20);
  const at = hover ?? days.length - 1, day = days[at];
  const pick = (e: React.PointerEvent) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; const ms = from + ((px - L) / pw) * (to - from); let best = 0; for (let i = 1; i < days.length; i++) if (Math.abs(t(days[i]) - ms) < Math.abs(t(days[best]) - ms)) best = i; setHover(best); };
  // a line breaks where two weigh-ins are more than 60 days apart, so a gap is not drawn as a trend
  const path = (pts: Pt[]) => pts.map((p, i) => `${i === 0 || p.t - pts[i - 1].t > 60 * 864e5 ? 'M' : 'L'}${x(p.t).toFixed(1)} ${y(p.v).toFixed(1)}`).join('');
  const ticks = [lo, lo + (hi - lo) / 4, (lo + hi) / 2, lo + ((hi - lo) * 3) / 4, hi];
  return (
    <section className="surface">
      <div className="surface-head"><h2>Body composition</h2><div className="legend" style={{ margin: 0 }}>{S.map(s => <span key={s.key}><i className="swatch" style={{ background: s.color, opacity: s.dash ? 0.5 : 1 }} />{s.label}</span>)}</div></div>
      <div ref={ref} onPointerMove={pick} onPointerLeave={() => setHover(null)} style={{ cursor: 'crosshair', touchAction: 'pan-y' }}>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label={`Weight, lean mass and fat mass in kilograms, ${fmtDate(days[0])} to ${fmtDate(days[days.length - 1])}`}>
            {ticks.map(v => <g key={v}><line className="gridline" x1={L} x2={L + pw} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v)} dy="0.32em" textAnchor="end">{Math.round(v)}</text></g>)}
            {timeTicks(from, to, pw).filter(k => x(k.t) > L + 16 && x(k.t) < L + pw - 16).map(k => <text key={k.t} x={x(k.t)} y={H + 15} textAnchor="middle">{k.label}</text>)}
            {S.map(s => <path key={s.key} d={path(s.pts)} fill="none" stroke={s.color} strokeWidth={s.dash ? 1.5 : 2} strokeDasharray={s.dash ? '4 4' : undefined} strokeLinejoin="round" strokeOpacity={s.dash ? 0.7 : 1} />)}
            {hover != null && <line x1={x(t(day))} x2={x(t(day))} y1={6} y2={H} stroke="var(--text-3)" />}
            {S.map(s => { const p = s.pts.find(q => q.date === day); return p && <circle key={s.key} cx={x(p.t)} cy={y(p.v)} r={4} fill={s.color} stroke="var(--card-solid)" strokeWidth={2} />; })}
          </svg>
        )}
      </div>
      <div className="axisrow"><span>{fmtDate(days[0])}</span>
        <span className="readout"><b>{fmtDate(day)}</b>{S.map(s => { const p = s.pts.find(q => q.date === day); return p ? ` · ${s.label.split(' · ')[0]} ${fmtNum(p.v, 1)} kg` : ''; }).join('')}{(() => { const f = fat.find(q => q.date === day); return f ? ` · Body fat ${fmtNum(f.v, 1)}%` : ''; })()}{hover == null ? ' · latest' : ''}</span>
        <span>{fmtDate(days[days.length - 1])}</span></div>
    </section>
  );
}
