import { useMemo, useState } from 'react';
import { useApi, type LabsData, type Overview } from '../lib/api';
import { ago, fmtDate, fmtNum, fmtShort } from '../lib/format';
import { href } from '../lib/router';
import { openDoc, DocLink } from '../components/DocPanel';

const ORDER = ['Metabolic', 'Lipids', 'Liver', 'Kidney', 'Blood count', 'Hormones', 'Minerals', 'Pancreas', 'Immune', 'Clotting'];

/** How far outside its range a value sits: 0 inside, up to 1 when it is a full range-width outside. */
function deviation(v: number, lo: number | null, hi: number | null): number {
  const w = lo != null && hi != null ? Math.max(hi - lo, 1e-9) : Math.abs(hi ?? lo ?? 1) || 1;
  if (hi != null && v > hi) return Math.min(1, (v - hi) / w);
  if (lo != null && v < lo) return -Math.min(1, (lo - v) / w);
  return 0;
}
function cellStyle(d: number, flagged: boolean): React.CSSProperties {
  if (!flagged && d === 0) return { background: 'var(--surface-2)', color: 'var(--ink-2)' };
  const pct = Math.round(22 + Math.abs(d) * 50);
  return { background: `color-mix(in srgb, ${d < 0 ? 'var(--div-lo)' : 'var(--div-hi)'} ${pct}%, var(--surface))`, color: 'var(--ink)', fontWeight: 650 };
}

export function Labs({ overview }: { overview: Overview }) {
  const { data } = useApi<LabsData>('/api/labs');
  const [q, setQ] = useState('');
  const [onlyOut, setOnlyOut] = useState(false);
  const [group, setGroup] = useState('All');
  const nf = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  const model = useMemo(() => {
    if (!data) return null;
    const dates = [...new Set(data.points.map(p => p.date))].sort();
    const by = new Map<string, Map<string, LabsData['points'][number]>>();
    for (const p of data.points) { const m = by.get(p.metric) ?? by.set(p.metric, new Map()).get(p.metric)!; if (!m.has(p.date)) m.set(p.date, p); }
    const groups = [...new Set(data.tests.map(x => x.group))].sort((a, b) => (ORDER.indexOf(a) + 1 || 99) - (ORDER.indexOf(b) + 1 || 99) || a.localeCompare(b));
    return { dates, by, groups };
  }, [data]);
  if (!data || !model) return <div className="page"><h1>Labs</h1><p className="muted">Loading…</p></div>;

  const qq = nf(q.trim());
  const tests = data.tests.filter(x => (group === 'All' || x.group === group) && (!qq || nf(`${x.label} ${x.group}`).includes(qq))
    && (!onlyOut || [...(model.by.get(x.id)?.values() ?? [])].some(p => p.flag === 'high' || p.flag === 'low')));
  const usedDates = model.dates.filter(d => tests.some(x => model.by.get(x.id)?.has(d))).reverse();
  const flaggedTotal = data.points.filter(p => p.flag === 'high' || p.flag === 'low').length;

  return (
    <div className="page" style={{ maxWidth: 1480 }}>
      <div className="page-head">
        <div>
          <h1>Labs</h1>
          <p>{data.tests.length} tests across {model.dates.length} draws, {fmtDate(model.dates[0])} to {fmtDate(model.dates[model.dates.length - 1])}. {flaggedTotal} values fell outside the range printed on their report.</p>
        </div>
      </div>
      <div className="toolbar">
        <input className="input" type="search" placeholder="Find a test" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} aria-label="Find a test" />
        <select className="input" value={group} onChange={e => setGroup(e.target.value)} aria-label="Group">
          {['All', ...model.groups].map(g => <option key={g} value={g}>{g === 'All' ? 'All groups' : g}</option>)}
        </select>
        <label className="small" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--ink-2)' }}>
          <input type="checkbox" checked={onlyOut} onChange={e => setOnlyOut(e.target.checked)} /> Only tests ever out of range
        </label>
        <Legend />
      </div>

      <section className="card" style={{ padding: 0 }}>
        <div className="table-wrap" style={{ maxHeight: 'calc(100vh - 230px)', overflow: 'auto' }}>
          <table style={{ borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5 }}>
            <thead>
              <tr>
                <th style={{ position: 'sticky', left: 0, top: 0, zIndex: 3, background: 'var(--surface)', minWidth: 220 }}>Test</th>
                <th style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--surface)' }}>Range</th>
                <th style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--surface)' }}>Last tested</th>
                {usedDates.map(d => <th key={d} className="num" style={{ position: 'sticky', top: 0, zIndex: 2, background: 'var(--surface)', textAlign: 'center', lineHeight: 1.2 }}>{fmtShort(d)}<br /><span style={{ fontWeight: 500 }}>{d.slice(0, 4)}</span></th>)}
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

      {data.words.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Results in words</h2><span className="small muted">Urinalysis, infection tests, cultures and other results without a number</span></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Date</th><th>Test</th><th>Result</th><th>Reference</th><th></th></tr></thead>
            <tbody>{[...data.words].reverse().filter(w => !qq || nf(`${w.test} ${w.panel}`).includes(qq)).map((w, i) => (
              <tr key={i}>
                <td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(w.date)}</td>
                <td>{w.test}<div className="small muted">{w.panel}</div></td>
                <td><b style={{ fontWeight: 600 }}>{w.value_text}</b> {w.flag && w.flag !== 'normal' ? <span className={`pill ${w.flag === 'high' || w.flag === 'abnormal' || w.flag === 'reactive' ? 'high' : 'follow'}`}>{w.flag}</span> : null}</td>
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

function GroupRows({ g, tests, dates, by, today }: { g: string; tests: LabsData['tests']; dates: string[]; by: Map<string, Map<string, LabsData['points'][number]>>; today: string }) {
  return (
    <>
      <tr><td colSpan={dates.length + 3} style={{ position: 'sticky', left: 0, background: 'var(--surface)', paddingTop: 14 }}><h3>{g}</h3></td></tr>
      {tests.map(x => {
        const row = by.get(x.id)!;
        const last = [...row.values()].pop();
        const ref = last ? `${last.ref_low ?? ''}${last.ref_low != null && last.ref_high != null ? '–' : last.ref_high != null ? '≤ ' : last.ref_low != null ? ' ≤' : ''}${last.ref_high ?? ''}` : '';
        return (
          <tr key={x.id}>
            <td style={{ position: 'sticky', left: 0, background: 'var(--surface)', zIndex: 1, maxWidth: 260 }}>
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
    <div className="small" style={{ display: 'flex', gap: 12, marginLeft: 'auto', color: 'var(--ink-2)', flexWrap: 'wrap' }}>
      {sw(cellStyle(-0.8, true), '▼ Below range')}{sw(cellStyle(0, false), 'In range')}{sw(cellStyle(0.15, true), '▲ Just above')}{sw(cellStyle(0.9, true), '▲ Far above')}
    </div>
  );
}
