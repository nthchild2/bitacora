import { useMemo, useState } from 'react';
import { scaleLinear } from 'd3-scale';
import { useApi, type Metric, type Series } from '../lib/api';
import { DAY, ago, fmtDate, fmtNum, t } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { rolling, toPoints } from '../lib/series';
import { useWidth } from '../charts/useWidth';
import { lookOf } from '../components/StatTile';
import { Badge, PageHead, RangeBar, Segmented, TraceChart } from '../components/ui';

interface Mover { id: string; label: string; group: string; unit: string; decimals: number; now: number; before: number | null; yearAgo: number | null; sd: number }
interface OutLab { id: string; label: string; unit: string; decimals: number; group: string; date: string; value: number; ref_low: number | null; ref_high: number | null; flag: string; file: string | null }
interface InsightsData {
  today: string; movers: Mover[];
  links: { ids: string[]; labels: string[]; cells: { r: number | null; n: number }[][] };
  out: OutLab[]; stale: { id: string; label: string; group: string; last: string; n: number; days: number }[]; tests: number;
}
type Against = 'prior' | 'year';
/** A measure's change between two periods, with that change sized against the measure's own usual day-to-day spread so unlike measures can be ranked together. */
type Move = Mover & { ref: number; diff: number; z: number };
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const tint = (c: string) => ({ ['--c' as string]: c });
const arrow = (m: Move) => (Number(Math.abs(m.diff).toFixed(m.decimals)) === 0 ? '•' : m.diff > 0 ? '▲' : '▼');
const fromTo = (m: Move) => `${fmtNum(m.ref, m.decimals)} → ${fmtNum(m.now, m.decimals)}${m.unit ? ' ' + m.unit : ''}`;
const signed = (r: number) => `${r > 0 ? '+' : r < 0 ? '−' : ''}${Math.abs(r).toFixed(2)}`;
const trendsLink = (id: string, against: Against) => href('/compare', { m: id, r: against === 'year' ? '2y' : '1y' });

export function Insights({ route }: { route: Route }) {
  const { data } = useApi<InsightsData>('/api/insights');
  const against: Against = route.q.get('vs') === 'year' ? 'year' : 'prior';
  const set = (patch: Record<string, string>) => go('/insights', { ...Object.fromEntries(route.q.entries()), ...patch }, true);
  if (!data) return <><PageHead title="Insights" /><p className="muted">Loading…</p></>;
  const moves = data.movers.map(m => { const ref = against === 'year' ? m.yearAgo : m.before; return ref == null || !m.sd ? null : { ...m, ref, diff: m.now - ref, z: (m.now - ref) / m.sd }; })
    .filter((x): x is Move => !!x).sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
  const top = moves[0], rest = moves.slice(4, 13);
  return (
    <div className="page">
      <PageHead title="Insights" sub={`Last 90 days · to ${fmtDate(data.today)}`}>
        <Segmented label="Compared with" value={against} options={[['prior', 'Against the 90 days before'], ['year', 'Against a year ago']]} onChange={v => set({ vs: v })} />
      </PageHead>

      {top && (
        <div className={rest.length ? 'cols-hero' : 'grid'}>
          <TopMove top={top} next={moves.slice(1, 4)} against={against} today={data.today} />
          {rest.length > 0 && <OtherMoves rows={rest} scale={Math.abs(top.z)} against={against} />}
        </div>
      )}
      {data.links.ids.length > 2 && <Links links={data.links} pair={route.q.get('pair')} onPair={p => set({ pair: p })} />}
      <YearOnYear id={route.q.get('y') ?? 'apple:RestingHeartRate'} onPick={id => set({ y: id })} today={data.today} />
      {(data.out.length > 0 || data.stale.length > 0) && (
        <div className="grid g2 in-labs">
          {data.out.length > 0 && <OutOfRange out={data.out} tests={data.tests} today={data.today} />}
          {data.stale.length > 0 && <Stale stale={data.stale} today={data.today} />}
        </div>
      )}
    </div>
  );
}

/** The measure that moved furthest, with every day of the last 180 so the two periods can be seen side by side, and the three next furthest. */
function TopMove({ top, next, against, today }: { top: Move; next: Move[]; against: Against; today: string }) {
  const { data } = useApi<Series[]>(`/api/series?ids=${encodeURIComponent(top.id)}`);
  const s = data?.find(x => x.id === top.id && !x.missing && x.rows?.length);
  const T = t(today), pts = s ? toPoints(s).filter(p => p.t > T - 180 * DAY).map(p => ({ date: p.date, v: p.v })) : [];
  const lk = lookOf(top.group, top.id), unit = top.unit ? ' ' + top.unit : '';
  return (
    <section className="surface hero" style={{ ['--c-page' as string]: lk.color }}>
      <div className="top">
        <div>
          <div className="caption"><Badge icon={lk.icon} color="var(--hero-accent)" />Biggest change</div>
          <div className="in-name">{top.label}</div>
          <div className="big"><span className="in-arrow" aria-hidden>{arrow(top)}</span>{fmtNum(Math.abs(top.diff), top.decimals)}{top.unit && <small>{top.unit}</small>}</div>
          <div className="in-fromto num">{fromTo(top)} · {against === 'year' ? 'a year ago → now' : '90 days before → now'}</div>
        </div>
        {next.length > 0 && (
          <div className="herofigs">
            {next.map(m => (
              <a key={m.id} className="herofig in-fig" href={trendsLink(m.id, against)} title={`${m.label}: ${fromTo(m)}`}>
                <span>{m.label}</span><b>{arrow(m)} {fmtNum(Math.abs(m.diff), m.decimals)}</b><small>{fromTo(m)}</small>
              </a>
            ))}
          </div>
        )}
      </div>
      {pts.length > 1 && (
        <div className="grow in-trace">
          <TraceChart height={236} points={pts} label={`${top.label}, each day, last 180 days`} fmt={v => `${fmtNum(v, top.decimals)}${unit}`} dateFmt={d => fmtDate(d)} />
          <a className="in-more" href={trendsLink(top.id, against)}>{top.label} · each day · last 180 days →</a>
        </div>
      )}
    </section>
  );
}

/** The next measures by size of change. The bar runs left for lower and right for higher, on one scale shared with the biggest change. */
function OtherMoves({ rows, scale, against }: { rows: Move[]; scale: number; against: Against }) {
  const max = Math.max(0.2, scale);
  return (
    <section className="surface">
      <header><h2>Other changes</h2><div className="legend"><span>▼ Lower</span><span>▲ Higher</span></div></header>
      <div className="mv">
        {rows.map(m => {
          const lk = lookOf(m.group, m.id), up = m.diff >= 0, w = Math.min(50, (Math.abs(m.z) / max) * 50);
          return (
            <a key={m.id} className="mv-row" href={trendsLink(m.id, against)} style={tint(lk.color)} title={`${m.label}: ${fromTo(m)}`}>
              <Badge icon={lk.icon} color={lk.color} />
              <span className="mv-name"><b>{m.label}</b><small className="num">{fromTo(m)}</small></span>
              <span className="mv-bar" aria-hidden><i style={{ left: up ? '50%' : `${50 - w}%`, width: `${w}%`, borderRadius: up ? '0 5px 5px 0' : '5px 0 0 5px' }} /></span>
              <span className="mv-val num"><span aria-hidden>{arrow(m)}</span> {fmtNum(Math.abs(m.diff), m.decimals)}{m.unit && <small>{m.unit}</small>}</span>
            </a>
          );
        })}
      </div>
    </section>
  );
}

/** How daily measures move together once each one's slow drift is taken out. One colour is opposite, the other together. */
function Links({ links, pair, onPair }: { links: InsightsData['links']; pair: string | null; onPair: (p: string) => void }) {
  const n = links.ids.length;
  const shade = (r: number) => `color-mix(in srgb, ${r >= 0 ? 'var(--div-hi)' : 'var(--div-lo)'} ${Math.round(Math.min(1, Math.abs(r) / 0.6) * 85)}%, var(--div-mid))`;
  const pairs = useMemo(() => { const out: { a: number; b: number; r: number; n: number }[] = []; for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) { const c = links.cells[a][b]; if (c.r != null) out.push({ a, b, r: c.r, n: c.n }); } return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r)); }, [links, n]);
  const [pa, pb] = (pair ?? (pairs[0] ? `${links.ids[pairs[0].a]}~${links.ids[pairs[0].b]}` : '~')).split('~');
  const ia = links.ids.indexOf(pa), ib = links.ids.indexOf(pb);
  const chosen = (i: number, j: number) => (i === ia && j === ib) || (i === ib && j === ia);
  return (
    <section className="surface">
      <header><h2>Measures that move together</h2>
        <div className="legend"><span>− Opposite</span><span className="lk-scale" style={{ background: `linear-gradient(90deg, ${shade(-0.6)}, var(--div-mid), ${shade(0.6)})` }} /><span>+ Together</span></div>
      </header>
      <div className="lk">
        <div className="table-wrap">
          <table className="lk-grid" aria-label="Day-to-day correlation between measures">
            <thead><tr><th />{links.ids.map((id, i) => <th key={id} title={links.labels[i]}>{i + 1}</th>)}</tr></thead>
            <tbody>{links.ids.map((a, i) => (
              <tr key={a}><th scope="row" title={links.labels[i]}><span className="num">{i + 1}</span>{links.labels[i]}</th>
                {links.ids.map((b, j) => { const c = links.cells[i][j];
                  return i === j ? <td key={b} className="lk-self" /> : c.r == null ? <td key={b} className="lk-none" title="Too few shared days" /> : (
                    <td key={b} className={chosen(i, j) ? 'on' : undefined} style={{ background: shade(c.r) }} title={`${links.labels[i]} and ${links.labels[j]}: ${signed(c.r)} over ${c.n} days`}>
                      <button onClick={() => onPair(`${a}~${b}`)} aria-label={`${links.labels[i]} and ${links.labels[j]}, ${c.r.toFixed(2)}`}>{Math.abs(c.r) >= 0.15 ? (c.r > 0 ? '+' : '−') + Math.abs(c.r).toFixed(2).slice(1) : ''}</button></td>);
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div className="lk-side">
          <h3>Strongest pairs</h3>
          <div className="lk-pairs">
            {pairs.slice(0, 6).map(p => (
              <button key={`${p.a}-${p.b}`} className="lk-pair" aria-pressed={chosen(p.a, p.b)} onClick={() => onPair(`${links.ids[p.a]}~${links.ids[p.b]}`)}>
                <span>{links.labels[p.a]} <i>and</i> {links.labels[p.b]}</span><b className="num">{signed(p.r)}</b>
              </button>
            ))}
          </div>
          {ia >= 0 && ib >= 0 && <Scatter a={pa} b={pb} r={links.cells[ia][ib]} />}
        </div>
      </div>
    </section>
  );
}

/** One pair, one dot per day. Each axis is that day's reading less the measure's own 29-day average. */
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
  const H = 232, L = 58, pw = Math.min(520, Math.max(60, w - L - 8));
  const ext = (k: 0 | 1) => { const v = pts.map(p => p[k]).sort((x, y) => x - y); return [v[Math.floor(v.length * 0.01)], v[Math.floor(v.length * 0.99)]]; };
  const x = scaleLinear().domain(ext(0)).range([L, L + pw]).nice(), y = scaleLinear().domain(ext(1)).range([H, 6]).nice();
  const inside = pts.filter(p => p[0] >= x.domain()[0] && p[0] <= x.domain()[1] && p[1] >= y.domain()[0] && p[1] <= y.domain()[1]);
  const tick = (k: number) => `${k > 0 ? '+' : ''}${Number.isInteger(k) ? k : fmtNum(k, 1)}`;
  return (
    <div ref={ref} className="lk-scatter">
      <div className="lk-scatterhead">
        <div className="factchips">{r.r != null && <span className="factchip"><b>{signed(r.r)}</b></span>}<span className="factchip">{r.n} days</span></div>
        <a className="chipbtn" href={href('/compare', { m: `${a},${b}`, r: '1y' })}>Chart both →</a>
      </div>
      {w > 0 && (
        <svg className="chart-svg" width={L + pw + 8} height={H + 34} role="img" aria-label={`Each day's ${sa.label} against ${sb.label}, both as the difference from their 29-day average`}>
          {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={L + pw} y1={y(k)} y2={y(k)} /><text x={L - 6} y={y(k)} dy="0.32em" textAnchor="end">{tick(k)}</text></g>)}
          {x.ticks(pw < 380 ? 4 : 6).map(k => <g key={k}><line className="gridline" x1={x(k)} x2={x(k)} y1={6} y2={H} /><text x={x(k)} y={H + 14} textAnchor="middle">{tick(k)}</text></g>)}
          <line className="baseline" x1={x(0)} x2={x(0)} y1={6} y2={H} /><line className="baseline" x1={L} x2={L + pw} y1={y(0)} y2={y(0)} />
          {inside.map(p => <circle key={p[2]} cx={x(p[0])} cy={y(p[1])} r={2.4} fill="var(--brand)" opacity={0.5}><title>{`${fmtDate(p[2])}: ${p[0] > 0 ? '+' : ''}${fmtNum(p[0], 1)} ${sa.unit}, ${p[1] > 0 ? '+' : ''}${fmtNum(p[1], 1)} ${sb.unit}`}</title></circle>)}
          <text className="axis-name" x={L + pw / 2} y={H + 30} textAnchor="middle">{sa.label} ({sa.unit})</text>
          <text className="axis-name" transform={`translate(10,${H / 2}) rotate(-90)`} textAnchor="middle">{sb.label} ({sb.unit})</text>
        </svg>
      )}
      <div className="stat-foot">Each dot is one day · axes: difference from the 29-day average</div>
    </div>
  );
}

/** The same measure month by month, one line per year. Older years are lighter. A month is drawn only when it holds at least five days. */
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
  const lk = s ? lookOf(s.group, s.id) : { color: 'var(--brand)', icon: 'trends' as const };
  const L = 46, H = 230, R = 44, pw = Math.max(60, w - L - R);
  const vals = years.flatMap(y => y.v).filter((x): x is number => x != null);
  const y = scaleLinear().domain(vals.length ? [Math.min(...vals), Math.max(...vals)] : [0, 1]).range([H, 8]).nice();
  const x = (m: number) => L + (m / 11) * pw;
  // year labels sit at each line's end; ones that would collide are pushed apart
  const labelY = new Map<string, number>();
  const ends = years.map(yr => { const e = [...yr.v.entries()].reverse().find(k => k[1] != null); return e ? { year: yr.year, m: e[0], py: y(e[1]!) } : null; }).filter((e): e is { year: string; m: number; py: number } => !!e).sort((a, b) => a.py - b.py);
  ends.forEach((e, i) => { const prev = ends.slice(0, i).filter(k => k.m === e.m).map(k => labelY.get(k.year)!); labelY.set(e.year, prev.length ? Math.max(e.py, Math.max(...prev) + 13) : e.py); });
  return (
    <section className="surface" style={tint(lk.color)}>
      <header>
        <h2>Year against year</h2>
        <select className="chipbtn" value={id} onChange={e => onPick(e.target.value)} aria-label="Measure">{options.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select>
      </header>
      <div ref={ref}>
        {w > 0 && vals.length > 1 && s && (
          <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label={`${s.label} by month, one line per year`} onMouseLeave={() => setHover(null)}
            onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(), m = Math.round(((e.clientX - r.left - L) / pw) * 11); setHover(m >= 0 && m <= 11 ? { m, x: e.clientX, y: e.clientY } : null); }}>
            {y.ticks(5).map(k => <g key={k}><line className="gridline" x1={L} x2={L + pw} y1={y(k)} y2={y(k)} /><text x={L - 8} y={y(k)} dy="0.32em" textAnchor="end">{fmtNum(k, s.decimals)}</text></g>)}
            {MON.map((m, i) => <text key={m} x={x(i)} y={H + 16} textAnchor="middle">{m}</text>)}
            {hover && <line className="crosshair" x1={x(hover.m)} x2={x(hover.m)} y1={0} y2={H} />}
            {years.map((yr, k) => {
              const last = k === years.length - 1, op = last ? 1 : 0.28 + (k / Math.max(1, years.length - 1)) * 0.4;
              const segs: [number, number][][] = []; let cur: [number, number][] = [];
              yr.v.forEach((v, m) => { if (v == null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([x(m), y(v)]); }); if (cur.length) segs.push(cur);
              const end = [...yr.v.entries()].reverse().find(e => e[1] != null);
              const ly = end ? labelY.get(yr.year) ?? y(end[1]!) : 0;
              return (
                <g key={yr.year}>
                  <g opacity={op}>
                    {segs.map((g, j) => g.length > 1 && <path key={j} d={g.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('')} fill="none" stroke="var(--c)" strokeWidth={last ? 2.5 : 1.75} strokeLinejoin="round" strokeLinecap="round" />)}
                    {segs.flat().map((p, j) => <circle key={'p' + j} cx={p[0]} cy={p[1]} r={last ? 3.4 : 2.6} fill="var(--c)" stroke="var(--card-solid)" strokeWidth={last ? 1.5 : 1} />)}
                  </g>
                  {end && <text className={last ? 'yy-year on' : 'yy-year'} x={x(end[0]) + 9} y={ly} dy="0.32em">{yr.year}</text>}
                </g>
              );
            })}
          </svg>
        )}
        {data && !vals.length && <div className="empty">Not enough days of this measure.</div>}
      </div>
      {hover && s && (
        <div className="tip" style={{ left: Math.min(hover.x + 14, innerWidth - 200), top: Math.min(hover.y + 16, innerHeight - 140) }}>
          <div className="t-date">{MON[hover.m]} · {s.label}</div>
          {[...years].reverse().map(yr => yr.v[hover.m] != null && <div key={yr.year} className="t-row" style={{ gridTemplateColumns: '36px auto 1fr' }}><span>{yr.year}</span><b>{fmtNum(yr.v[hover.m], s.decimals)} {s.unit}</b><span /></div>)}
        </div>
      )}
      <div className="stat-foot">Monthly average{s?.agg === 'sum' ? ' per day' : ''}{s?.unit ? ` · ${s.unit}` : ''} · months with at least 5 days · to {fmtDate(today)}</div>
    </section>
  );
}

/** Each test whose latest result sits outside the range printed on its report. */
function OutOfRange({ out, tests, today }: { out: OutLab[]; tests: number; today: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? out : out.slice(0, 10);
  return (
    <section className="surface">
      <header><h2>Latest results outside range</h2><span>{out.length} of {tests} tests</span></header>
      {rows.map(o => (
        <a key={o.id} className="labrow tight dated" href={href('/compare', { m: o.id, r: 'all' })} title={`${o.label} · ${ago(o.date, today)}`} style={{ ['--d' as string]: o.flag === 'high' ? 'var(--bad-text)' : 'var(--warn-text)' }}>
          <span className="stale-name"><b>{o.label}</b><small>{o.group} · {fmtDate(o.date)}</small></span>
          <span className="v num">{fmtNum(o.value, o.decimals)}{o.unit && <small>{o.unit}</small>}</span>
          <RangeBar value={o.value} lo={o.ref_low} hi={o.ref_high} tone={o.flag === 'high' ? 'var(--bad)' : 'var(--warn)'} />
          <span className="flagword">{o.flag === 'high' ? '▲ High' : '▼ Low'}</span>
        </a>
      ))}
      {out.length > 10 && <button className="chipbtn ghost in-all" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${out.length}`}</button>}
    </section>
  );
}

function Stale({ stale, today }: { stale: InsightsData['stale']; today: string }) {
  const [all, setAll] = useState(false);
  const rows = all ? stale : stale.slice(0, 10);
  return (
    <section className="surface">
      <header><h2>Tests last done over a year ago</h2><span>{stale.length} tests</span></header>
      <div className="stale">{rows.map(s => (
        <a key={s.id} className="kv-row" href={href('/compare', { m: s.id, r: 'all' })}>
          <span className="stale-name"><b>{s.label}</b><small>{s.group}{s.n > 1 ? ` · ${s.n} results` : ''}</small></span>
          <span className="kv-right num">{fmtDate(s.last)}<small>{ago(s.last, today)}</small></span>
        </a>
      ))}</div>
      {stale.length > 10 && <button className="chipbtn ghost in-all" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${stale.length}`}</button>}
    </section>
  );
}
