import { useMemo } from 'react';
import { scaleUtc } from 'd3-scale';
import { useApi, type LabsData, type Overview, type Series } from '../lib/api';
import { DAY, ago, fmtDate, fmtNum, iso, t } from '../lib/format';
import { href } from '../lib/router';
import { toPoints, type Pt } from '../lib/series';
import { Sparkline } from '../charts/Sparkline';
import { DocLink } from '../components/DocPanel';
import { useWidth } from '../charts/useWidth';
import { timeTicks } from '../charts/axis';
import { initials, type ProfileData, type SummaryData } from '../lib/profile';

export const DEFAULT_PINNED = ['apple:RestingHeartRate', 'apple:HeartRateVariabilitySDNN', 'apple:BodyMass', 'apple:StepCount', 'sleep:asleep', 'cpap:hours', 'cpap:ahi', 'apple:OxygenSaturation', 'lab:insulin', 'lab:glucose', 'lab:ldl', 'lab:tg'];

export function Today({ overview }: { overview: Overview }) {
  const pinned = useMemo(() => { try { return JSON.parse(localStorage.getItem('today.pinned') ?? 'null') ?? DEFAULT_PINNED; } catch { return DEFAULT_PINNED; } }, []) as string[];
  const today = overview.today;
  const { data: series } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(pinned.join(','))}`);
  const { data: labs } = useApi<LabsData>('/api/labs');
  const priority = overview.followups.filter(f => f.level === 'priority');
  const rest = overview.followups.filter(f => f.level !== 'priority');
  const lastLab = labs?.points.reduce((a, p) => (p.date > a ? p.date : a), '');
  const outOfRange = labs && lastLab ? labs.points.filter(p => p.date === lastLab && (p.flag === 'high' || p.flag === 'low')) : [];
  const testName = new Map(labs?.tests.map(x => [x.id, x]) ?? []);

  return (
    <div className="page">
      <PatientStrip />
      <div className="page-head">
        <div>
          <h1>Today</h1>
          <p>Latest data from {fmtDate(today)}. {priority.length ? `${priority.length} finding${priority.length > 1 ? 's' : ''} to raise with a doctor first.` : ''}</p>
        </div>
      </div>

      <section className="grid g4" aria-label="Pinned measures">
        {(series ?? pinned.map(id => ({ id, missing: false, rows: [] } as unknown as Series))).filter(s => !s.missing).map(s => <Tile key={s.id} s={s} today={today} />)}
      </section>

      <div className="grid split">
        <section className="card">
          <div className="card-head"><h2>What to act on</h2><span className="small muted">{overview.followups.length} open</span></div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {[...priority, ...rest].map((f, i) => (
              <article key={i} style={{ padding: '12px 0', borderTop: i ? '1px solid var(--grid)' : 0 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                  <span className={`pill ${f.level === 'priority' ? 'priority' : 'follow'}`}>{f.level === 'priority' ? '● Priority' : f.level === 'follow' ? 'Follow up' : 'Keep an eye on'}</span>
                  <b style={{ fontWeight: 650 }}>{f.title}</b>
                </div>
                <p style={{ margin: '6px 0 0', color: 'var(--ink-2)', fontSize: 14 }}>{f.found} <b style={{ color: 'var(--ink)', fontWeight: 600 }}>{f.gap}</b> {f.ask}</p>
                <div className="small muted" style={{ marginTop: 4 }}>{f.date}{f.reported ? ' · reported by you' : ''}{f.file && !/^(cpap|spo2|apple)/.test(f.file) ? <> · <DocLink file={f.file} /></> : null}</div>
              </article>
            ))}
            {!overview.followups.length && <p className="muted">Nothing open.</p>}
          </div>
        </section>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <section className="card">
            <div className="card-head"><h2>Latest lab panel</h2>{lastLab && <span className="small muted">{fmtDate(lastLab)} · {ago(lastLab, today)}</span>}</div>
            {lastLab && <p className="small" style={{ margin: '0 0 8px', color: 'var(--ink-2)' }}>{outOfRange.length} of {labs!.points.filter(p => p.date === lastLab).length} results outside the report's range.</p>}
            <table><tbody>{outOfRange.map((p, i) => {
              const m = testName.get(p.metric);
              return (
                <tr key={i}>
                  <td><a href={href('/compare', { m: p.metric, r: 'all' })}>{m?.label}</a></td>
                  <td className="num"><b style={{ fontWeight: 650 }}>{fmtNum(p.value, m?.decimals)}</b> <span className="muted small">{m?.unit}</span></td>
                  <td><span className={`pill ${p.flag}`}>{p.flag === 'high' ? '▲ High' : '▼ Low'}</span></td>
                  <td className="small muted num">{p.ref_low ?? ''}{p.ref_low != null && p.ref_high != null ? '–' : p.ref_high != null ? '≤ ' : '≥ '}{p.ref_high ?? ''}</td>
                </tr>
              );
            })}</tbody></table>
            <div style={{ marginTop: 10 }}><a href={href('/labs')}>All lab results →</a></div>
          </section>
          <Coverage overview={overview} />
        </div>
      </div>
    </div>
  );
}

export function Tile({ s, today }: { s: Series; today: string }) {
  const pts = s.rows?.length ? toPoints(s) : [];
  if (!s.label) return <div className="card tile" style={{ minHeight: 118 }} />;
  const isPts = s.kind === 'points';
  const T = t(today);
  let value: number | null = null, sub = '', delta = '', spark: Pt[] = [], band: [number | null, number | null] | undefined;
  if (isPts) {
    const last = pts[pts.length - 1], prev = pts[pts.length - 2];
    if (last) {
      value = last.v; sub = `${fmtDate(last.date)} · ${ago(last.date, today)}`;
      if (prev) { const d = last.v - prev.v; delta = `${d >= 0 ? '+' : '−'}${fmtNum(Math.abs(d), s.decimals)} since ${fmtDate(prev.date)}`; }
      spark = pts.filter(p => p.t > T - 4 * 365 * DAY); band = [last.lo ?? null, last.hi ?? null];
    }
  } else {
    const recent = pts.filter(p => p.t > T - 7.5 * DAY), prior = pts.filter(p => p.t <= T - 7.5 * DAY && p.t > T - 37.5 * DAY);
    const avg = (a: Pt[]) => a.reduce((x, p) => x + p.v, 0) / a.length;
    if (recent.length) {
      value = avg(recent); sub = '7-day average';
      if (prior.length >= 5) { const d = value - avg(prior); delta = `${d >= 0 ? '+' : '−'}${fmtNum(Math.abs(d), s.decimals)} vs prior 30 days`; }
    } else if (pts.length) { const last = pts[pts.length - 1]; value = last.v; sub = `last recorded ${fmtDate(last.date)}`; }
    const weeks = new Map<number, number[]>();
    for (const p of pts.filter(p => p.t > T - 182 * DAY)) { const k = Math.floor(p.t / (7 * DAY)); (weeks.get(k) ?? weeks.set(k, []).get(k)!).push(p.v); }
    spark = [...weeks].map(([k, v]) => ({ t: k * 7 * DAY, v: v.reduce((a, b) => a + b, 0) / v.length, date: iso(k * 7 * DAY) }));
  }
  const flag = isPts ? pts[pts.length - 1]?.flag : null;
  return (
    <a className="card tile" href={href('/compare', { m: s.id, r: isPts ? 'all' : '1y' })} style={{ textDecoration: 'none' }}>
      <span className="label">{s.label}</span>
      <span className="value">{fmtNum(value, s.decimals)}<small>{s.unit}</small> {flag === 'high' || flag === 'low' ? <span className={`pill ${flag}`} style={{ verticalAlign: 'middle' }}>{flag === 'high' ? '▲ High' : '▼ Low'}</span> : null}</span>
      <span className="delta">{sub}</span>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8, marginTop: 'auto' }}>
        <span className="delta" style={{ color: 'var(--ink-2)' }}>{delta}</span>
        <Sparkline pts={spark} band={band} w={96} h={28} />
      </div>
    </a>
  );
}

function Coverage({ overview }: { overview: Overview }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const rows = overview.coverage;
  if (!rows.length) return null;
  const a = Math.min(...rows.map(r => t(r.first))), b = t(overview.today);
  const lw = 128, pw = Math.max(60, w - lw - 8);
  const x = scaleUtc().domain([a, b]).range([0, pw]);
  return (
    <section className="card">
      <div className="card-head"><h2>Your data</h2><span className="small muted">by source</span></div>
      <div ref={ref}>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={rows.length * 26 + 22}>
            {rows.map((r, i) => (
              <g key={r.source} transform={`translate(0,${i * 26})`}>
                <text x={0} y={14} style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{r.source.length > 22 ? r.source.slice(0, 21) + '…' : r.source}</text>
                <title>{`${r.source}: ${fmtDate(r.first)} – ${fmtDate(r.last)}, ${r.measures} measures`}</title>
                <rect x={lw + x(t(r.first))} y={7} width={Math.max(4, x(t(r.last)) - x(t(r.first)))} height={8} rx={4} fill="var(--s1)" opacity={0.85} />
              </g>
            ))}
            <g transform={`translate(${lw},${rows.length * 26 + 2})`}>
              {timeTicks(a, b, pw).map(k => <text key={k.t} x={x(k.t)} y={12} textAnchor="middle">{k.label}</text>)}
            </g>
          </svg>
        )}
      </div>
    </section>
  );
}

/** Who this is, in one line: name, age and active conditions. The full picture is on Summary. */
function PatientStrip() {
  const { data: prof } = useApi<ProfileData>('/api/profile');
  const { data: sum } = useApi<SummaryData>('/api/summary');
  if (!prof) return <div style={{ height: 44 }} />;
  const get = (k: string) => prof.facts.find(f => f.key === k)?.value;
  const name = get('name');
  const active = (sum?.conditions ?? []).filter(c => c.state === 'active');
  return (
    <a className="patient-strip" href={href('/summary')}>
      <span className="avatar" aria-hidden>{name ? initials(name) : '?'}</span>
      <span style={{ minWidth: 0 }}>
        <b style={{ fontWeight: 650 }}>{name}</b>
        <span className="muted"> · {[get('age') && `${get('age')} years old`, get('sex')].filter(Boolean).join(' · ')}</span>
      </span>
      <span className="patient-chips">{active.map(c => <span key={c.name} className="chip-soft">{c.name}</span>)}</span>
      <span className="small" style={{ color: 'var(--accent-ink)', whiteSpace: 'nowrap' }}>Summary →</span>
    </a>
  );
}
