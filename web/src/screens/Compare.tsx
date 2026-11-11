import { useEffect, useMemo, useState } from 'react';
import { useApi, type Metric, type Overview, type Series, type Spans, type Treatment, type DailyRow, type PointRow } from '../lib/api';
import { DAY, fmtDate, fmtNum, iso, t, SLOTS } from '../lib/format';
import { go, type Route } from '../lib/router';
import { Lanes } from '../charts/Lanes';
import { MetricPicker } from '../components/MetricPicker';
import { openDoc } from '../components/DocPanel';

const MAX = 8;
export const VIEWS: { name: string; ids: string[]; range?: string }[] = [
  { name: 'Heart', ids: ['apple:RestingHeartRate', 'apple:HeartRateVariabilitySDNN', 'apple:WalkingHeartRateAverage', 'apple:VO2Max'] },
  { name: 'Sleep and breathing', ids: ['sleep:asleep', 'cpap:hours', 'cpap:ahi', 'apple:OxygenSaturation', 'apple:RespiratoryRate'] },
  { name: 'Weight and metabolism', ids: ['apple:BodyMass', 'lab:glucose', 'lab:insulin', 'lab:a1c', 'lab:tg'], range: 'all' },
  { name: 'Lipids', ids: ['lab:chol', 'lab:ldl', 'lab:hdl', 'lab:tg'], range: 'all' },
  { name: 'Liver', ids: ['lab:alt', 'lab:ast', 'lab:ggt', 'lab:alp'], range: 'all' },
  { name: 'Activity', ids: ['apple:StepCount', 'apple:AppleExerciseTime', 'apple:ActiveEnergyBurned', 'apple:TimeInDaylight'] },
];
const RANGES: [string, string, number][] = [['3m', '3M', 91], ['6m', '6M', 182], ['1y', '1Y', 365], ['2y', '2Y', 730], ['5y', '5Y', 1826], ['all', 'All', 0]];

export function Compare({ route, overview }: { route: Route; overview: Overview }) {
  const q = route.q;
  const { data: metrics } = useApi<Metric[]>('/api/metrics');
  const { data: spans } = useApi<Spans>('/api/spans');
  const byId = useMemo(() => new Map((metrics ?? []).map(m => [m.id, m])), [metrics]);
  const ids = (q.get('m') ?? VIEWS[0].ids.join(',')).split(',').filter(Boolean).filter(id => !metrics || byId.has(id)).slice(0, MAX);
  // colour follows the measure, not its position: slots are kept in the URL next to the ids
  const slots = (q.get('c') ?? '').split(',').map(Number);
  const colors: Record<string, string> = {};
  const used = new Set<number>();
  ids.forEach((id, i) => { const s = slots[i]; if (Number.isInteger(s) && s >= 0 && s < 8 && !used.has(s)) { colors[id] = SLOTS[s]; used.add(s); } });
  ids.forEach(id => { if (!colors[id]) { const s = [0, 1, 2, 3, 4, 5, 6, 7].find(k => !used.has(k))!; colors[id] = SLOTS[s]; used.add(s); } });
  const slotOf = (id: string) => SLOTS.indexOf(colors[id]);

  const today = t(overview.today);
  const range = q.get('r') ?? (q.get('from') ? 'custom' : '1y');
  const sel = ids.map(id => byId.get(id)).filter(Boolean) as Metric[];
  let from: number, to: number;
  if (range === 'custom') { from = t(q.get('from')!); to = q.get('to') ? t(q.get('to')!) : today; }
  else if (range === 'all') { from = sel.length ? Math.min(...sel.map(m => t(m.first))) - 20 * DAY : today - 5 * 365 * DAY; to = today + 10 * DAY; }
  else { const d = RANGES.find(r => r[0] === range)?.[2] ?? 365; from = today - d * DAY; to = today + 3 * DAY; }
  const spanDays = (to - from) / DAY;
  const smoothParam = q.get('s');
  const smoothing = smoothParam != null ? +smoothParam : spanDays > 800 ? 30 : spanDays > 200 ? 7 : 1;
  const showRange = q.get('band') === '1';
  const view = q.get('view') ?? 'chart';
  const [highlight, setHighlight] = useState<Treatment | null>(null);
  // a link from Medications names the treatment to shade
  const hl = q.get('hl');
  useEffect(() => { if (hl && spans) setHighlight(spans.treatments.find(x => x.name === hl) ?? null); }, [hl, spans]);
  const [pickerOpen, setPickerOpen] = useState(() => innerWidth >= 1280);

  const set = (patch: Record<string, string | undefined>, replace = true) => {
    const cur: Record<string, string> = Object.fromEntries(q.entries());
    go('/compare', { ...cur, ...patch }, replace);
  };
  const setIds = (next: string[]) => set({ m: next.join(','), c: next.map(id => String(colors[id] ? slotOf(id) : -1)).join(',') });
  const toggle = (id: string) => {
    if (ids.includes(id)) setIds(ids.filter(x => x !== id));
    else if (ids.length < MAX) {
      const free = [0, 1, 2, 3, 4, 5, 6, 7].find(k => !ids.some(x => slotOf(x) === k))!;
      const next = [...ids, id];
      set({ m: next.join(','), c: next.map(x => String(x === id ? free : slotOf(x))).join(',') });
    }
  };

  const seriesUrl = ids.length ? `/api/series?ids=${encodeURIComponent(ids.join(','))}` : null;
  const { data: series, loading } = useApi<Series[]>(seriesUrl);
  const shown = (series ?? []).filter(s => ids.includes(s.id));
  const ordered = ids.map(id => shown.find(s => s.id === id)).filter(Boolean) as Series[];

  return (
    <div className="page" style={{ maxWidth: 1480 }}>
      <div className="page-head">
        <div>
          <h1>Compare</h1>
          <p>Any measures on one time axis, with what you were taking at the time. Drag across a chart to zoom in, double-click to zoom out.</p>
        </div>
      </div>
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Time range">
          {RANGES.map(([k, l]) => <button key={k} aria-pressed={range === k} onClick={() => set({ r: k, from: undefined, to: undefined })}>{l}</button>)}
          {range === 'custom' && <button aria-pressed>{fmtDate(iso(from))} – {fmtDate(iso(to))}</button>}
        </div>
        <div className="seg" role="group" aria-label="Smoothing">
          {[[1, 'Daily'], [7, '7-day'], [30, '30-day']].map(([k, l]) => <button key={k} aria-pressed={smoothing === k} onClick={() => set({ s: String(k) })}>{l}</button>)}
        </div>
        <label className="small" style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--ink-2)' }}>
          <input type="checkbox" checked={showRange} onChange={e => set({ band: e.target.checked ? '1' : undefined })} /> Daily low–high
        </label>
        <div className="seg" role="group" aria-label="Show as" style={{ marginLeft: 'auto' }}>
          <button aria-pressed={view === 'chart'} onClick={() => set({ view: undefined })}>Chart</button>
          <button aria-pressed={view === 'table'} onClick={() => set({ view: 'table' })}>Table</button>
        </div>
        <button className="btn" onClick={() => setPickerOpen(o => !o)} aria-expanded={pickerOpen}>{pickerOpen ? 'Hide measures' : 'Add measures'}</button>
      </div>
      <div className="toolbar" style={{ gap: 6 }}>
        <span className="small muted" style={{ marginRight: 4 }}>Saved views</span>
        {VIEWS.map(v => {
          const avail = v.ids.filter(id => byId.has(id));
          if (!avail.length) return null;
          const active = avail.join(',') === ids.join(',');
          return <button key={v.name} className="btn" aria-pressed={active} style={active ? { background: 'var(--surface)', color: 'var(--ink)', boxShadow: 'inset 0 0 0 1.5px var(--ink-3)' } : undefined}
            onClick={() => go('/compare', { m: avail.join(','), c: avail.map((_, i) => String(i)).join(','), r: v.range ?? (range === 'custom' ? '1y' : range) }, true)}>{v.name}</button>;
        })}
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: pickerOpen ? 'minmax(0,1fr) 300px' : 'minmax(0,1fr)', gap: 16, alignItems: 'start' }}>
        <div className={`card${loading ? ' loading' : ''}`} style={{ padding: '14px 8px 10px' }}>
          {!ids.length && <div className="empty">Pick measures on the right to put them on one timeline.</div>}
          {ids.length > 0 && view === 'chart' && (
            <Lanes series={ordered} colors={colors} from={from} to={to} today={today} smoothing={smoothing} showRange={showRange}
              spans={spans} highlight={highlight} onHighlight={setHighlight}
              onZoom={(a, b) => Number.isNaN(a) ? set({ r: '1y', from: undefined, to: undefined }) : set({ r: undefined, from: iso(a), to: iso(b) })}
              onRemove={id => setIds(ids.filter(x => x !== id))} onOpenDoc={openDoc} />
          )}
          {ids.length > 0 && view === 'table' && <SeriesTable series={ordered} colors={colors} from={from} to={to} />}
          {highlight && (
            <div className="small" style={{ padding: '6px 52px 0', color: 'var(--ink-2)' }}>
              Shaded: <b>{highlight.name}</b>, {highlight.start ? fmtDate(highlight.start) : '?'} – {highlight.end ? fmtDate(highlight.end) : 'ongoing'}. <a href="#" onClick={e => { e.preventDefault(); setHighlight(null); }}>Clear</a>
            </div>
          )}
        </div>
        {pickerOpen && (
          <aside className="card" style={{ position: 'sticky', top: 16, maxHeight: 'calc(100vh - 32px)', display: 'flex', flexDirection: 'column', gap: 10, padding: 12 }}>
            <h2 style={{ fontSize: 15 }}>Measures</h2>
            {metrics ? <MetricPicker metrics={metrics} selected={ids} colors={colors} onToggle={toggle} max={MAX} /> : <p className="muted">Loading…</p>}
          </aside>
        )}
      </div>
    </div>
  );
}

function SeriesTable({ series, colors, from, to }: { series: Series[]; colors: Record<string, string>; from: number; to: number }) {
  const a = iso(from), b = iso(to);
  const dates = new Set<string>();
  const val = new Map<string, Map<string, string>>();
  for (const s of series) {
    const m = new Map<string, string>(); val.set(s.id, m);
    for (const r of s.rows as (DailyRow | PointRow)[]) {
      if (r[0] < a || r[0] > b) continue;
      dates.add(r[0]);
      const flag = s.kind === 'points' ? (r as PointRow)[4] : null;
      m.set(r[0], fmtNum(r[1], s.decimals) + (flag === 'high' ? ' ▲' : flag === 'low' ? ' ▼' : ''));
    }
  }
  const rows = [...dates].sort().reverse();
  return (
    <div className="table-wrap" style={{ maxHeight: 640, overflow: 'auto', padding: '0 8px' }}>
      <table>
        <thead><tr><th style={{ position: 'sticky', top: 0, background: 'var(--surface)' }}>Date</th>{series.map(s => (
          <th key={s.id} className="num" style={{ position: 'sticky', top: 0, background: 'var(--surface)' }}><span className="key" style={{ display: 'inline-block', background: colors[s.id], marginRight: 6, verticalAlign: 'middle' }} />{s.label} <span className="muted">({s.unit})</span></th>
        ))}</tr></thead>
        <tbody>{rows.slice(0, 1500).map(d => <tr key={d}><td className="num" style={{ textAlign: 'left' }}>{fmtDate(d)}</td>{series.map(s => <td key={s.id} className="num">{val.get(s.id)?.get(d) ?? ''}</td>)}</tr>)}</tbody>
      </table>
      {rows.length > 1500 && <p className="small muted">Showing the latest 1,500 of {rows.length.toLocaleString('en-US')} dates. Narrow the range to see the rest.</p>}
    </div>
  );
}
