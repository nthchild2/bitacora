import { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { line as d3line } from 'd3-shape';
import { useApi, type Metric, type Series } from '../lib/api';
import { ago, fmtDate, fmtNum } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { rolling, toPoints } from '../lib/series';
import { useWidth } from '../charts/useWidth';
import { DocLink } from '../components/DocPanel';
import { PageHead } from '../components/ui';

interface Mover { id: string; label: string; group: string; unit: string; decimals: number; now: number; before: number | null; yearAgo: number | null; sd: number }
interface OutLab { id: string; label: string; unit: string; decimals: number; group: string; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string; file: string | null }
interface InsightsData {
  today: string; movers: Mover[];
  links: { ids: string[]; labels: string[]; cells: { r: number | null; n: number }[][] };
  out: OutLab[]; stale: { id: string; label: string; group: string; last: string; n: number; days: number }[]; tests: number;
}
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const UP = 'var(--c-body)', DOWN = 'var(--c-air)';
const range = (lo: number | null, hi: number | null, d: number) => (lo != null && hi != null ? `${fmtNum(lo, d)}–${fmtNum(hi, d)}` : hi != null ? `up to ${fmtNum(hi, d)}` : lo != null ? `${fmtNum(lo, d)} or more` : '');

export function Insights({ route }: { route: Route }) {
  const { data } = useApi<InsightsData>('/api/insights');
  const set = (patch: Record<string, string>) => go('/insights', { ...Object.fromEntries(route.q.entries()), ...patch }, true);
  if (!data) return <><PageHead title="Insights" /><p className="muted">Loading…</p></>;
  return (
    <div className="page">
      <PageHead title="Insights" />
      {data.movers.length > 0 && <Movers movers={data.movers} against={route.q.get('vs') === 'year' ? 'year' : 'prior'} onAgainst={v => set({ vs: v })} />}
      {data.links.ids.length > 2 && <Links links={data.links} pair={route.q.get('pair')} onPair={p => set({ pair: p })} />}
      <YearOnYear id={route.q.get('y') ?? 'apple:RestingHeartRate'} onPick={id => set({ y: id })} today={data.today} />
      {data.out.length > 0 && (
        <section className="surface">
          <div className="surface-head"><h2>Latest lab results outside their range</h2><span className="small muted">{data.out.length} of {data.tests} tests</span></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Test</th><th className="num">Result</th><th>Range on the report</th><th /><th>Date</th><th /></tr></thead>
            <tbody>{data.out.map(o => (
              <tr key={o.id}>
                <td><a href={href('/compare', { m: o.id, r: 'all' })} style={{ color: 'inherit', fontWeight: 600 }}>{o.label}</a><span className="small muted"> · {o.group}</span></td>
                <td className="num"><b style={{ fontWeight: 650 }}>{fmtNum(o.value, o.decimals)}</b> <span className="muted small">{o.unit}</span></td>
                <td className="num" style={{ textAlign: 'left' }}>{range(o.ref_low, o.ref_high, o.decimals)}</td>
                <td><span className={`pill ${o.flag}`}>{o.flag === 'high' ? '▲ High' : '▼ Low'}</span></td>
                <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(o.date)}<span className="small muted"> · {ago(o.date, data.today)}</span></td>
                <td><DocLink file={o.file}>Report</DocLink></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
      {data.stale.length > 0 && <Stale stale={data.stale} today={data.today} />}
    </div>
  );
}

/** The biggest shifts in daily measures, each sized against its own usual day-to-day spread so unlike measures can share one scale. */
function Movers({ movers, against, onAgainst }: { movers: Mover[]; against: 'prior' | 'year'; onAgainst: (v: string) => void }) {
  const rows = movers.map(m => { const ref = against === 'year' ? m.yearAgo : m.before; return ref == null ? null : { ...m, ref, z: (m.now - ref) / m.sd }; })
    .filter((x): x is Mover & { ref: number; z: number } => !!x).sort((a, b) => Math.abs(b.z) - Math.abs(a.z)).slice(0, 14);
  const max = Math.max(0.5, ...rows.map(r => Math.abs(r.z)));
  return (
    <section className="surface">
      <div className="surface-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <h2>What changed in the last 90 days</h2>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
          <div className="legend" style={{ margin: 0 }}><span><i className="swatch" style={{ background: DOWN }} />Lower</span><span><i className="swatch" style={{ background: UP }} />Higher</span></div>
          <div className="segmented" role="group" aria-label="Compared with"><button aria-pressed={against === 'prior'} onClick={() => onAgainst('prior')}>Against the 90 days before</button><button aria-pressed={against === 'year'} onClick={() => onAgainst('year')}>Against a year ago</button></div>
        </div>
      </div>
      <div className="mv">
        {rows.map(r => {
          const d = r.now - r.ref, up = d >= 0, wdt = (Math.abs(r.z) / max) * 50;
          return (
            <a key={r.id} className="mv-row" href={href('/compare', { m: r.id, r: against === 'year' ? '2y' : '1y' })} title={`${r.label}: ${fmtNum(r.ref, r.decimals)} → ${fmtNum(r.now, r.decimals)} ${r.unit}`}>
              <span className="mv-name">{r.label}<span className="small muted"> · {r.group}</span></span>
              <span className="mv-bar"><i style={{ left: up ? '50%' : `${50 - wdt}%`, width: `${wdt}%`, background: up ? UP : DOWN, borderRadius: up ? '0 4px 4px 0' : '4px 0 0 4px' }} /></span>
              <span className="mv-val num"><b>{up ? '▲' : '▼'} {fmtNum(Math.abs(d), r.decimals)}</b> <span className="muted small">{r.unit}</span></span>
              <span className="mv-val num muted small">{fmtNum(r.ref, r.decimals)} → {fmtNum(r.now, r.decimals)}</span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

/** How daily measures move together once each one's slow drift is removed. Blue is opposite, red is together. */
function Links({ links, pair, onPair }: { links: InsightsData['links']; pair: string | null; onPair: (p: string) => void }) {
  const n = links.ids.length;
  const shade = (r: number) => `color-mix(in srgb, ${r >= 0 ? 'var(--div-hi)' : 'var(--div-lo)'} ${Math.round(Math.min(1, Math.abs(r) / 0.6) * 85)}%, var(--div-mid))`;
  const pairs = useMemo(() => { const out: { a: number; b: number; r: number; n: number }[] = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const c = links.cells[a][b]; if (c.r != null) out.push({ a, b, r: c.r, n: c.n }); } return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)); }, [links, n]);
  const [pa, pb] = (pair ?? (pairs[0] ? `${links.ids[pairs[0].a]}~${links.ids[pairs[0].b]}` : '~')).split('~');
  const ia = links.ids.indexOf(pa), ib = links.ids.indexOf(pb);
  return (
    <section className="surface">
      <div className="surface-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}><h2>Measures that move together, day to day</h2>
        <div className="legend" style={{ margin: 0 }}><span>Opposite</span><span style={{ width: 120, height: 10, borderRadius: 4, background: `linear-gradient(90deg, ${shade(-0.6)}, var(--div-mid), ${shade(0.6)})` }} /><span>Together</span></div>
      </div>
      <div className="grid lk">
        <div className="table-wrap">
          <table className="lk-grid" aria-label="Day-to-day correlation between measures">
            <thead><tr><th />{links.ids.map((id, i) => <th key={id} title={links.labels[i]}>{i + 1}</th>)}</tr></thead>
            <tbody>{links.ids.map((a, i) => (
              <tr key={a}><th scope="row"><span className="muted num">{i + 1}</span> {links.labels[i]}</th>
                {links.ids.map((b, j) => { const c = links.cells[i][j], on = (i === ia && j === ib) || (i === ib && j === ia);
                  return i === j ? <td key={b} className="lk-self" /> : c.r == null ? <td key={b} className="lk-none" title="Too few shared days" /> : (
                    <td key={b} style={{ background: shade(c.r), boxShadow: on ? 'inset 0 0 0 2px var(--ink)' : undefined }} title={`${links.labels[i]} and ${links.labels[j]}: ${c.r > 0 ? '+' : ''}${c.r.toFixed(2)} over ${c.n} days`}>
                      <button onClick={() => onPair(`${a}~${b}`)} aria-label={`${links.labels[i]} and ${links.labels[j]}, ${c.r.toFixed(2)}`}>{Math.abs(c.r) >= 0.15 ? (c.r > 0 ? '+' : '−') + Math.abs(c.r).toFixed(2).slice(1) : ''}</button></td>);
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div>
          <h3 style={{ marginBottom: 6 }}>Strongest</h3>
          {pairs.slice(0, 7).map(p => (
            <button key={`${p.a}-${p.b}`} className="lk-pair" aria-pressed={(p.a === ia && p.b === ib) || (p.a === ib && p.b === ia)} onClick={() => onPair(`${links.ids[p.a]}~${links.ids[p.b]}`)}>
              <span>{links.labels[p.a]} <span className="muted">and</span> {links.labels[p.b]}</span><b className="num">{p.r > 0 ? '+' : '−'}{Math.abs(p.r).toFixed(2)}</b>
            </button>
          ))}
        </div>
      </div>
      {ia >= 0 && ib >= 0 && <Scatter a={pa} b={pb} r={links.cells[ia][ib]} />}
    </section>
  );
}

function Scatter({ a, b, r }: { a: string; b: string; r: { r: number | null; n: number } }) {
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(`${a},${b}`)}`);
  const [ref, w] = useWidth<HTMLDivElement>();
  const sa = data?.find(s => s.id === a), sb = data?.find(s => s.id === b);
  const pts = useMemo(() => {
    if (!sa?.rows || !sb?.rows) return [];
    const resid = (s: Series) => { const p = toPoints(s), avg = new Map(rolling(p, 29, 10).map(q => [q.date, q.v])); return new Map(p.filter(q => avg.has(q.date)).map(q => [q.date, q.v - avg.get(q.date)!])); };
    const ra = resid(sa), rb = resid(sb), out: [number, number, string][] = [];
    for (const [d, x] of ra) { const y = rb.get(d); if (y != null) out.push([x, y, d]); }
    return out;
  }, [sa, sb]);
  if (!sa || !sb || pts.length < 10) return <div ref={ref} />;
  const H = 260, L = 46, pw = Math.min(520, Math.max(60, w - L - 10));
  const ext = (k: 0 | 1) => { const v = pts.map(p => p[k]).sort((x, y) => x - y); return [v[Math.floor(v.length * 0.01)], v[Math.floor(v.length * 0.99)]]; };
  const x = scaleLinear().domain(ext(0)).range([L, L + pw]).nice(), y = scaleLinear().domain(ext(1)).range([H, 6]).nice();
  const inside = pts.filter(p => p[0] >= x.domain()[0] && p[0] <= x.domain()[1] && p[1] >= y.domain()[0] && p[1] <= y.domain()[1]);
  return (
    <div ref={ref} style={{ marginTop: 14, borderTop: '1px solid var(--grid)', paddingTop: 12 }}>
      <div className="surface-head"><div><b style={{ fontWeight: 650 }}>{sa.label} and {sb.label}</b><span className="small muted"> · {r.r != null ? `${r.r > 0 ? '+' : '−'}${Math.abs(r.r).toFixed(2)}` : ''} over {r.n} days · each dot is one day, as its distance from that measure's 29-day average</span></div>
        <a className="chipbtn" href={href('/compare', { m: `${a},${b}`, r: '1y' })}>Chart both →</a></div>
      {w > 0 && (
        <svg className="chart-svg" width={L + pw + 10} height={H + 34} role="img" aria-label={`Scatter of daily ${sa.label} against ${sb.label}`}>
          {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={L + pw} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{k > 0 ? '+' : ''}{Number.isInteger(k) ? k : fmtNum(k, 1)}</text></g>)}
          {x.ticks(6).map(k => <g key={k}><line className="gridline" x1={x(k)} x2={x(k)} y1={6} y2={H} /><text x={x(k)} y={H + 14} textAnchor="middle">{k > 0 ? '+' : ''}{Number.isInteger(k) ? k : fmtNum(k, 1)}</text></g>)}
          <line x1={x(0)} x2={x(0)} y1={6} y2={H} stroke="var(--axis)" /><line x1={L} x2={L + pw} y1={y(0)} y2={y(0)} stroke="var(--axis)" />
          {inside.map(p => <circle key={p[2]} cx={x(p[0])} cy={y(p[1])} r={2.5} fill="var(--brand)" opacity={0.45}><title>{`${fmtDate(p[2])}: ${p[0] > 0 ? '+' : ''}${fmtNum(p[0], 1)} ${sa.unit}, ${p[1] > 0 ? '+' : ''}${fmtNum(p[1], 1)} ${sb.unit}`}</title></circle>)}
          <text x={L + pw / 2} y={H + 30} textAnchor="middle" style={{ fill: 'var(--ink-2)' }}>{sa.label} ({sa.unit})</text>
          <text transform={`translate(11,${H / 2}) rotate(-90)`} textAnchor="middle" style={{ fill: 'var(--ink-2)' }}>{sb.label} ({sb.unit})</text>
        </svg>
      )}
    </div>
  );
}

/** The same measure month by month, one line per year, to tell seasons from change. Older years are lighter. */
function YearOnYear({ id, onPick, today }: { id: string; onPick: (id: string) => void; today: string }) {
  const { data: metrics } = useApi<Metric[]>('/api/metrics');
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(id)}`);
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ m: number; x: number; y: number } | null>(null);
  const s = data?.find(x => x.id === id && !x.missing);
  const years = useMemo(() => {
    if (!s?.rows) return [];
    const acc = new Map<string, number[][]>();
    for (const p of toPoints(s)) { const y = p.date.slice(0, 4), a = acc.get(y) ?? acc.set(y, Array.from({ length: 12 }, () => [])).get(y)!; a[+p.date.slice(5, 7) - 1].push(p.v); }
    return [...acc].sort((a, b) => a[0].localeCompare(b[0])).slice(-4).map(([year, m]) => ({ year, v: m.map(xs => (xs.length >= 5 ? xs.reduce((a, b) => a + b, 0) / xs.length : null)) }));
  }, [s]);
  const options = (metrics ?? []).filter(m => m.kind === 'daily' && m.n >= 200);
  const L = 46, H = 220, R = 44, pw = Math.max(60, w - L - R);
  const vals = years.flatMap(y => y.v).filter((x): x is number => x != null);
  const y = scaleLinear().domain(vals.length ? [Math.min(...vals), Math.max(...vals)] : [0, 1]).range([H, 8]).nice();
  const x = (m: number) => L + (m / 11) * pw;
  // year labels sit at each line's end; ones that would collide are pushed apart
  const labelY = new Map<string, number>();
  const ends = years.map(yr => { const e = [...yr.v.entries()].reverse().find(k => k[1] != null); return e ? { year: yr.year, m: e[0], py: y(e[1]!) } : null; }).filter((e): e is { year: string; m: number; py: number } => !!e).sort((a, b) => a.py - b.py);
  ends.forEach((e, i) => { const prev = ends.slice(0, i).filter(k => k.m === e.m).map(k => labelY.get(k.year)!); labelY.set(e.year, prev.length ? Math.max(e.py, Math.max(...prev) + 13) : e.py); });
  return (
    <section className="surface">
      <div className="surface-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <h2>Year against year</h2>
        <select className="chipbtn" value={id} onChange={e => onPick(e.target.value)} aria-label="Measure">{options.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
      </div>
      <div ref={ref}>
        {w > 0 && vals.length > 1 && s && (
          <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label={`${s.label} by month, one line per year`} onMouseLeave={() => setHover(null)}
            onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), m = Math.round(((e.clientX - r.left - L) / pw) * 11); setHover(m >= 0 && m <= 11 ? { m, x: e.clientX, y: e.clientY } : null); }}>
            {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={L + pw} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{fmtNum(k, s.decimals)}</text></g>)}
            {MON.map((m, i) => <text key={m} x={x(i)} y={H + 14} textAnchor="middle">{m}</text>)}
            {years.map((yr, k) => {
              const last = k === years.length - 1, op = last ? 1 : 0.25 + (k / Math.max(1, years.length - 1)) * 0.45;
              const segs: [number, number][][] = []; let cur: [number, number][] = [];
              yr.v.forEach((v, m) => { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([x(m), y(v)]); }); if (cur.length) segs.push(cur);
              const end = [...yr.v.entries()].reverse().find(e => e[1] != null);
              const ly = end ? labelY.get(yr.year) ?? y(end[1]!) : 0;
              return (
                <g key={yr.year} opacity={op}>
                  {segs.map((g, j) => (g.length > 1 ? <path key={j} d={d3line()(g) ?? ''} fill="none" stroke="var(--brand)" strokeWidth={last ? 2.5 : 2} strokeLinejoin="round" /> : <circle key={j} cx={g[0][0]} cy={g[0][1]} r={3} fill="var(--brand)" />))}
                  {end && <text x={x(end[0]) + 8} y={ly} dy="0.32em" style={{ fill: 'var(--ink-2)', fontWeight: last ? 650 : 400 }}>{yr.year}</text>}
                </g>
              );
            })}
            {hover && <line x1={x(hover.m)} x2={x(hover.m)} y1={0} y2={H} stroke="var(--ink-3)" />}
          </svg>
        )}
        {data && !vals.length && <p className="muted small">Not enough days of this measure.</p>}
      </div>
      {hover && s && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 200), top: Math.min(hover.y + 16, innerHeight - 140) }}>
          <div className="t-date">{MON[hover.m]} · {s.label}</div>
          {[...years].reverse().map(yr => yr.v[hover.m] != null && <div key={yr.year} className="t-row" style={{ gridTemplateColumns: '36px auto 1fr' }}><span>{yr.year}</span><b>{fmtNum(yr.v[hover.m], s.decimals)} {s.unit}</b><span /></div>)}
        </div>
      )}
      <span className="small muted">Monthly average{s?.agg === 'sum' ? ' per day' : ''}. Data to {fmtDate(today)}.</span>
    </section>
  );
}

function Stale({ stale, today }: { stale: InsightsData['stale']; today: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? stale : stale.slice(0, 12);
  return (
    <section className="surface">
      <div className="surface-head"><h2>Lab tests last done over a year ago</h2><span className="small muted">{stale.length}</span></div>
      <div className="stale">{rows.map(s => (
        <a key={s.id} className="kv-row" href={href('/compare', { m: s.id, r: 'all' })} style={{ color: 'inherit' }}>
          <span><b style={{ fontWeight: 600 }}>{s.label}</b><span className="small muted"> · {s.group}</span></span>
          <span className="small muted" style={{ whiteSpace: 'nowrap' }}>{fmtDate(s.last)} · {ago(s.last, today)}{s.n > 1 ? ` · ${s.n} results` : ''}</span>
        </a>
      ))}</div>
      {stale.length > 12 && <button className="chipbtn ghost" style={{ marginTop: 6, padding: '4px 0' }} onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${stale.length}`}</button>}
    </section>
  );
}
