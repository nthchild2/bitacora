import { useMemo, useState } from 'react';
import { ago, Badge, fmtDate, fmtMonth, fmtNum, fmtShort, href, PageHead, RangeBar, Segmented, useApi } from 'vault-kit/ui';
import type { LabsData, Overview } from '../lib/api';
import { openDoc, DocLink } from '../components/DocPanel';
import { AddLabReport } from '../components/AddLabReport';
import { MarkerPanel, WordPanel } from './LabPanels';

const ORDER = ['Metabolic', 'Lipids', 'Liver', 'Kidney', 'Blood count', 'Hormones', 'Minerals', 'Pancreas', 'Immune', 'Clotting'];

/** How far outside its range a value sits: 0 inside, up to 1 when it is a full range-width outside. */
function deviation(v: number, lo: number | null, hi: number | null): number {
  const w = lo != null && hi != null ? Math.max(hi - lo, 1e-9) : Math.abs(hi ?? lo ?? 1) || 1;
  if (hi != null && v > hi) return Math.min(1, (v - hi) / w);
  if (lo != null && v < lo) return -Math.min(1, (lo - v) / w);
  return 0;
}
function cellStyle(d: number, flagged: boolean): React.CSSProperties {
  if (!flagged && d === 0) return { background: 'var(--fill)', color: 'var(--text-2)' };
  const pct = Math.round(22 + Math.abs(d) * 50);
  return { background: `color-mix(in srgb, ${d < 0 ? 'var(--div-lo)' : 'var(--div-hi)'} ${pct}%, var(--surface))`, color: 'var(--ink)', fontWeight: 650 };
}

type P = LabsData['points'][number];
type Test = LabsData['tests'][number];
const flagged = (p: P | undefined) => !!p && (p.flag === 'high' || p.flag === 'low');
const refText = (p: P, d: number) => (p.ref_low != null && p.ref_high != null ? `${fmtNum(p.ref_low, d)} – ${fmtNum(p.ref_high, d)}` : p.ref_high != null ? `up to ${fmtNum(p.ref_high, d)}` : p.ref_low != null ? `${fmtNum(p.ref_low, d)} or more` : '');

export function Labs({ overview }: { overview: Overview }) {
  const { data } = useApi<LabsData>('/api/labs');
  const [q, setQ] = useState('');
  const [onlyOut, setOnlyOut] = useState(false);
  const [group, setGroup] = useState('All');
  const [view, setView] = useState<'latest' | 'draws'>('latest');
  const nf = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

  const model = useMemo(() => {
    if (!data) return null;
    const dates = [...new Set(data.points.map(p => p.date))].sort();
    const by = new Map<string, Map<string, P>>();
    for (const p of data.points) { const m = by.get(p.metric) ?? by.set(p.metric, new Map()).get(p.metric)!; if (!m.has(p.date)) m.set(p.date, p); }
    const groups = [...new Set(data.tests.map(x => x.group))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
    const history = new Map<string, P[]>([...by].map(([id, m]) => [id, [...m.values()].sort((a, b) => a.date.localeCompare(b.date))]));
    const draws = dates.map(d => { const ps = data.points.filter(p => p.date === d); return { d, n: ps.length, out: ps.filter(flagged).length }; });
    return { dates, by, groups, history, draws };
  }, [data]);
  if (!data || !model) return <><PageHead title="Labs" /><p className="muted">Loading…</p></>;
  if (!model.dates.length) return <div className="page"><PageHead title="Labs"><AddLabReport /></PageHead><section className="surface empty">No lab results in this record.</section></div>;

  const qq = nf(q.trim());
  const latestOf = (x: Test) => { const h = model.history.get(x.id); return h?.[h.length - 1]; };
  const tests = data.tests.filter(x => (group === 'All' || x.group === group) && (!qq || nf(`${x.label} ${x.group}`).includes(qq))
    && (!onlyOut || (view === 'latest' ? flagged(latestOf(x)) : (model.history.get(x.id) ?? []).some(flagged))));
  const usedDates = model.dates.filter(d => tests.some(x => model.by.get(x.id)?.has(d))).reverse();
  const lastDraw = model.draws[model.draws.length - 1], maxDraw = Math.max(...model.draws.map(d => d.n));
  const outNow = data.tests.map(x => ({ x, p: latestOf(x) })).filter((r): r is { x: Test; p: P } => flagged(r.p))
    .sort((a, b) => Math.abs(deviation(b.p.value, b.p.ref_low, b.p.ref_high)) - Math.abs(deviation(a.p.value, a.p.ref_low, a.p.ref_high)) || b.p.date.localeCompare(a.p.date));

  return (
    <div className="page">
      <PageHead title="Labs" sub={`${data.tests.length} tests · ${model.dates.length} draws · ${fmtDate(model.dates[0])} – ${fmtDate(model.dates[model.dates.length - 1])}`}><AddLabReport /></PageHead>

      <div className="cols-hero">
        <section className="surface hero" style={{ ['--c-page' as string]: 'var(--c-lab)' }}>
          <div className="top">
            <div>
              <div className="caption"><Badge icon="flask" color="var(--hero-accent)" />Latest draw · {fmtDate(lastDraw.d)} · {ago(lastDraw.d, overview.today)}</div>
              <div className="big">{lastDraw.out}<small>of {lastDraw.n} outside range</small></div>
            </div>
            <div className="herofigs">
              <div className="herofig"><span>Tests outside range now</span><b>{outNow.length}</b><small>of {data.tests.length}, by each test's latest result</small></div>
              <div className="herofig"><span>Results on record</span><b>{data.points.length.toLocaleString('en-US')}</b><small>{data.points.filter(flagged).length} outside range</small></div>
              <div className="herofig"><span>Draws</span><b>{model.dates.length}</b><small>since {fmtDate(model.dates[0])}</small></div>
            </div>
          </div>
          <div className="grow">
            <div className="weekbars" role="img" aria-label="Results in each draw, and how many were outside range">
              {model.draws.map(d => <div key={d.d} style={{ height: `${Math.max(4, (d.n / maxDraw) * 100)}%` }} title={`${fmtDate(d.d)}: ${d.n} result${d.n === 1 ? '' : 's'}, ${d.out} outside range`}><i style={{ height: `${(d.out / d.n) * 100}%` }} /></div>)}
            </div>
            <div className="axisrow"><span>{fmtDate(model.dates[0])}</span><span>One bar per draw · pale: results · solid: outside range</span><span>{fmtDate(lastDraw.d)}</span></div>
          </div>
        </section>

        <section className="surface">
          <header><h2>Furthest outside range</h2><span>{outNow.length} tests</span></header>
          {outNow.slice(0, 7).map(({ x, p }) => (
            <a key={x.id} className="labrow tight" href={href('/compare', { m: x.id, r: 'all' })} style={{ ['--d' as string]: p.flag === 'high' ? 'var(--bad-text)' : 'var(--warn-text)' }}>
              <b title={x.label}>{x.label}</b>
              <span className="v num">{fmtNum(p.value, x.decimals)}<small>{x.unit}</small></span>
              <RangeBar value={p.value} lo={p.ref_low} hi={p.ref_high} tone={p.flag === 'high' ? 'var(--bad)' : 'var(--warn)'} />
              <span className="flagword">{p.flag === 'high' ? '▲ High' : '▼ Low'}</span>
            </a>
          ))}
          {!outNow.length && <p className="muted small">Every test's latest result is inside its range.</p>}
        </section>
      </div>

      <section className="surface workbar">
        <div className="viewchips">
          <input className="textfield" type="search" placeholder="Find a test" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} aria-label="Find a test" />
          <select className="chipbtn" value={group} onChange={e => setGroup(e.target.value)} aria-label="Group">
            {['All', ...model.groups].map(g => <option key={g} value={g}>{g === 'All' ? 'All groups' : g}</option>)}
          </select>
          <button className="chipbtn" aria-pressed={onlyOut} onClick={() => setOnlyOut(v => !v)}>{view === 'latest' ? 'Outside range now' : 'Ever outside range'}</button>
        </div>
        <div className="workctl">
          {view === 'draws' && <Legend />}
          <Segmented label="View" value={view} options={[['latest', 'Latest results'], ['draws', 'Every draw']]} onChange={setView} />
        </div>
      </section>

      {view === 'latest' && model.groups.filter(g => tests.some(x => x.group === g)).map(g => {
        const rows = tests.filter(x => x.group === g);
        return (
          <section key={g} className="surface">
            <header><h2>{g}</h2><span>{rows.filter(x => flagged(latestOf(x))).length ? `${rows.filter(x => flagged(latestOf(x))).length} outside range · ` : ''}{rows.length} tests</span></header>
            <div className="labgrid labgrid-head"><span>Test</span><span className="num">Latest</span><span>Against its range</span><span className="num">Before</span><span>History</span><span className="num">Date</span></div>
            {rows.map(x => {
              const h = model.history.get(x.id) ?? [], p = h[h.length - 1], prev = h[h.length - 2];
              if (!p) return null;
              const fl = flagged(p), tone = p.flag === 'high' ? 'var(--bad)' : 'var(--warn)';
              return (
                <a key={x.id} className="labgrid" href={href('/compare', { m: x.id, r: 'all' })}>
                  <span className="labname"><b>{x.label}</b>{x.source?.startsWith('Calculated') && <span className="pill follow" title="Worked out from other results; not printed on a report">calculated</span>}</span>
                  <span className="num labval"><b>{fmtNum(p.value, x.decimals)}</b><small>{x.unit}</small>{fl && <span className={`pill ${p.flag}`}>{p.flag === 'high' ? '▲ High' : '▼ Low'}</span>}</span>
                  <span className="labrange">{p.ref_low != null || p.ref_high != null ? <><RangeBar value={p.value} lo={p.ref_low} hi={p.ref_high} tone={fl ? tone : 'var(--ok)'} /><small>{refText(p, x.decimals)}</small></> : <small>No range on the report</small>}</span>
                  <span className="num labprev">{prev ? <><span aria-hidden>{p.value > prev.value ? '▲' : p.value < prev.value ? '▼' : '•'}</span> {fmtNum(prev.value, x.decimals)}<small>{fmtMonth(prev.date)}</small></> : <small>First result</small>}</span>
                  <Spark h={h} />
                  <span className="num labdate">{fmtDate(p.date)}<small>{ago(p.date, overview.today)} · {h.length} result{h.length === 1 ? '' : 's'}</small></span>
                </a>
              );
            })}
          </section>
        );
      })}
      {view === 'latest' && !tests.length && <section className="surface empty">No tests match.</section>}

      {view === 'draws' && (
      <section className="surface" style={{ padding: 0, overflow: 'hidden' }}>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 160px)', overflow: 'auto' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, top: 0, zIndex: 3, background: 'var(--card-solid)', minWidth: 220, padding: '14px 10px 9px 20px' }}>Test</th>
                <th style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--card-solid)', paddingTop: 14 }}>Range</th>
                <th style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--card-solid)', paddingTop: 14 }}>Last tested</th>
                {usedDates.map(d => <th key={d} className="num" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--card-solid)', textAlign: 'center', lineHeight: 1.2, paddingTop: 14 }}>{fmtShort(d)}<br /><span style={{ fontWeight: 500 }}>{d.slice(0, 4)}</span></th>)}
              </tr>
            </thead>
            <tbody>
              {model.groups.filter(g => tests.some(x => x.group === g)).map(g => (
                <GroupRows key={g} g={g} tests={tests.filter(x => x.group === g)} dates={usedDates} by={model.by} today={overview.today} />
              ))}
            </tbody>
          </table>
          {!tests.length && <div className="empty">No tests match.</div>}
        </div>
      </section>
      )}

      {(data.panels ?? []).map(p => p.kind === 'markers'
        ? <MarkerPanel key={p.name} name={p.name} panel={p} />
        : <WordPanel key={p.name} name={p.name} rows={p.rows} />)}
      {data.words.length > 0 && (
        <section className="surface">
          <div className="surface-head"><h2>Results in words</h2><span>{data.words.length}</span></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Test</th><th>Result</th><th>Reference</th><th></th></tr></thead>
            <tbody>{[...data.words].reverse().filter(w => !qq || nf(`${w.test} ${w.panel}`).includes(qq)).map((w, k) => (
              <tr key={k}>
                <td className="num" style={{ whiteSpace: 'nowrap', textAlign: 'left' }}>{fmtDate(w.date)}</td>
                <td>{w.test}<div className="small muted">{w.panel}</div></td>
                <td><b>{w.value_text}</b> {w.flag && w.flag !== 'normal' ? <span className={`pill ${w.flag === 'high' || w.flag === 'abnormal' || w.flag === 'reactive' ? 'high' : 'follow'}`}>{w.flag}</span> : null}</td>
                <td className="small muted">{w.ref}</td>
                <td className="small"><DocLink file={w.source_file} /></td>
              </tr>
            ))}</tbody>
          </table></div>
        </section>
      )}
    </div>
  );
}

/** Every result of one test in date order: a dot per result at its date, joined by straight segments. Results outside their range are ringed in the warning colour. */
function Spark({ h }: { h: P[] }) {
  const W = 132, H = 30;
  if (h.length < 2) return <span className="labspark"><svg width={W} height={H} aria-hidden><circle cx={W - 6} cy={H / 2} r="3" fill={flagged(h[0]) ? 'var(--bad)' : 'var(--brand)'} /></svg></span>;
  const ts = h.map(p => Date.parse(p.date)), vs = h.map(p => p.value), lo = Math.min(...vs), hi = Math.max(...vs);
  const x = (i: number) => 6 + ((ts[i] - ts[0]) / (ts[h.length - 1] - ts[0] || 1)) * (W - 12), y = (v: number) => (hi === lo ? H / 2 : H - 6 - ((v - lo) / (hi - lo)) * (H - 12));
  return (
    <span className="labspark">
      <svg width={W} height={H} role="img" aria-label={`${h.length} results, from ${fmtNum(lo)} to ${fmtNum(hi)}`}>
        <path d={h.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join('')} fill="none" stroke="var(--text-3)" strokeWidth="1.25" />
        {h.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r={i === h.length - 1 ? 3.5 : 2.5} fill={flagged(p) ? 'var(--bad)' : i === h.length - 1 ? 'var(--brand)' : 'var(--text-3)'} stroke="var(--card-solid)" strokeWidth="1"><title>{`${fmtDate(p.date)}: ${fmtNum(p.value)}${flagged(p) ? (p.flag === 'high' ? ' (high)' : ' (low)') : ''}`}</title></circle>)}
      </svg>
    </span>
  );
}

function GroupRows({ g, tests, dates, by, today }: { g: string; tests: LabsData['tests']; dates: string[]; by: Map<string, Map<string, LabsData['points'][number]>>; today: string }) {
  return (
    <>
      <tr><td colSpan={dates.length + 3} style={{ position: 'sticky', left: 0, background: 'var(--card-solid)', padding: '16px 10px 8px 20px' }}><h3>{g}</h3></td></tr>
      {tests.map(x => {
        const row = by.get(x.id)!;
        const last = [...row.values()].pop();
        const ref = last ? `${last.ref_low ?? ''}${last.ref_low != null && last.ref_high != null ? '–' : last.ref_high != null ? '≤ ' : last.ref_low != null ? ' ≤' : ''}${last.ref_high ?? ''}` : '';
        return (
          <tr key={x.id}>
            <td style={{ position: 'sticky', left: 0, background: 'var(--card-solid)', zIndex: 1, maxWidth: 260, paddingLeft: 20 }}>
              <a href={href('/compare', { m: x.id, r: 'all' })} title="Chart this test">{x.label}</a> <span className="muted">{x.unit}</span>
              {x.source?.startsWith('Calculated') && <span className="pill follow" style={{ marginLeft: 6, fontWeight: 600 }} title="Computed from other results, not printed on a report">calculated</span>}
            </td>
            <td className="num muted" style={{ whiteSpace: 'nowrap' }}>{ref}</td>
            <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{x.last ? ago(x.last, today) : ''}</td>
            {dates.map(d => {
              const p = row.get(d);
              if (!p) return <td key={d} style={{ padding: 2 }} />;
              const dev = deviation(p.value, p.ref_low, p.ref_high);
              const fl = p.flag === 'high' || p.flag === 'low';
              return (
                <td key={d} style={{ padding: 2 }}>
                  <button onClick={() => p.source_file && openDoc(p.source_file)} title={`${x.label}: ${fmtNum(p.value, x.decimals)} ${x.unit} on ${fmtDate(d)}${fl ? (p.flag === 'high' ? ' — above range' : ' — below range') : ''}. Click for the report.`}
                    style={{ ...cellStyle(dev, fl), border: 0, borderRadius: 5, width: '100%', minWidth: 48, padding: '4px 6px', fontSize: 12, fontVariantNumeric: 'tabular-nums', cursor: p.source_file ? 'pointer' : 'default', whiteSpace: 'nowrap' }}>
                    {fmtNum(p.value, x.decimals)}{fl ? (p.flag === 'high' ? ' ▲' : ' ▼') : ''}
                  </button>
                </td>
              );
            })}
          </tr>
        );
      })}
    </>
  );
}

function Legend() {
  const sw = (s: React.CSSProperties, l: string) => <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><span style={{ ...s, width: 18, height: 12, borderRadius: 3, display: 'inline-block' }} />{l}</span>;
  return (
    <div className="legend">
      {sw(cellStyle(-0.8, true), '▼ Below range')}{sw(cellStyle(0, false), 'In range')}{sw(cellStyle(0.15, true), '▲ Just above')}{sw(cellStyle(0.9, true), '▲ Far above')}
    </div>
  );
}
