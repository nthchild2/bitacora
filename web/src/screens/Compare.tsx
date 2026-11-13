import { useEffect, useMemo, useState } from 'react';
import { DAY, fmtDate, fmtNum, go, iso, Lanes, PageHead, Segmented, SLOTS, t, useApi, type LaneSpan, type Route, type SpanRows } from 'vault-kit/ui';
import type { Metric, Overview, Series, Spans, DailyRow, PointRow } from '../lib/api';
import { groupColor } from '../lib/groups';
import { MetricPicker } from '../components/MetricPicker';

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
  // the daily readings are always drawn; from four months in view a running average is drawn over them, which the switch can change or turn off
  const smoothing = smoothParam != null ? +smoothParam : spanDays > 1200 ? 30 : spanDays > 120 ? 7 : 1;
  const showRange = q.get('band') === '1';
  const view = q.get('view') ?? 'chart';
  // what was being taken or done, and what happened, as rows above the lanes: a filled pill is documented or measured, an outlined one is what the person said
  const care = useMemo<SpanRows | undefined>(() => spans && {
    title: 'Treatment in this period', eventsLabel: 'Visits, tests and events', color: groupColor, remember: 'trends.care',
    spans: spans.treatments.filter(tr => tr.start).map(tr => ({ name: tr.name, group: tr.group, start: tr.start!, end: tr.end, point: tr.kind === 'point', outlined: tr.basis === 'reported', note: tr.basis === 'reported' ? 'You said' : tr.basis === 'device' ? 'Device' : 'Documented' })),
    events: spans.events.map(e => ({ date: e.date, title: e.title, note: `${e.category}${e.reported ? ' · You said' : ''}` })),
  }, [spans]);
  const [highlight, setHighlight] = useState<LaneSpan | null>(null);
  // a link from Medications names the treatment to shade
  const hl = q.get('hl');
  useEffect(() => { if (hl && care) setHighlight(care.spans.find(x => x.name === hl) ?? null); }, [hl, care]);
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
    <div className="page">
      <PageHead title="Trends" sub={`${fmtDate(iso(from))} – ${fmtDate(iso(Math.min(to, today)))} · ${ids.length} measure${ids.length === 1 ? '' : 's'}`}>
        <div className="segmented" role="group" aria-label="Period">
          {RANGES.map(([k, l]) => <button key={k} aria-pressed={range === k} onClick={() => set({ r: k, from: undefined, to: undefined })}>{l}</button>)}
          {range === 'custom' && <button aria-pressed>Custom</button>}
        </div>
      </PageHead>

      <section className="surface workbar">
        <div className="viewchips" role="group" aria-label="Saved views">
          {VIEWS.map(v => {
            const avail = v.ids.filter(id => byId.has(id));
            if (!avail.length) return null;
            return <button key={v.name} className="chipbtn" aria-pressed={avail.join(',') === ids.join(',')}
              onClick={() => go('/compare', { m: avail.join(','), c: avail.map((_, k) => String(k)).join(','), r: v.range ?? (range === 'custom' ? '1y' : range) }, true)}>{v.name}</button>;
          })}
        </div>
        <div className="workctl">
          <Segmented label="Readings" value={String(smoothing)} options={[['1', 'Daily only'], ['7', '+ 7-day average'], ['30', '+ 30-day average']]} onChange={k => set({ s: k })} />
          <button className="chipbtn" aria-pressed={showRange} onClick={() => set({ band: showRange ? undefined : '1' })}>Daily low–high</button>
          <Segmented label="Show as" value={view === 'table' ? 'table' : 'chart'} options={[['chart', 'Chart'], ['table', 'Table']]} onChange={k => set({ view: k === 'table' ? 'table' : undefined })} />
          <button className="chipbtn" onClick={() => setPickerOpen(o => !o)} aria-expanded={pickerOpen}>{pickerOpen ? 'Hide measures' : 'Measures'}</button>
        </div>
      </section>

      <div className={`trend-grid${pickerOpen ? ' with-picker' : ''}`}>
        <section className={`surface trend-chart${loading ? ' loading' : ''}`}>
          {!ids.length && <div className="empty">No measures selected.</div>}
          {ids.length > 0 && view === 'chart' && (
            <Lanes series={ordered} colors={colors} from={from} to={to} today={today} smoothing={smoothing} showRange={showRange}
              spans={care} highlight={highlight} onHighlight={setHighlight}
              onZoom={(a, b) => Number.isNaN(a) ? set({ r: '1y', from: undefined, to: undefined }) : set({ r: undefined, from: iso(a), to: iso(b) })}
              onRemove={id => setIds(ids.filter(x => x !== id))} />
          )}
          {ids.length > 0 && view === 'table' && <SeriesTable series={ordered} colors={colors} from={from} to={to} />}
          {highlight && (
            <div className="factchips" style={{ padding: '8px 52px 0' }}>
              <span className="factchip">Shaded: <b>{highlight.name}</b> · {fmtDate(highlight.start)} – {highlight.end ? fmtDate(highlight.end) : 'now'}</span>
              <button className="chipbtn ghost" onClick={() => setHighlight(null)}>Clear</button>
            </div>
          )}
        </section>
        {pickerOpen && (
          <aside className="surface picker">
            <header><h2>Measures</h2><span>{ids.length} of {MAX}</span></header>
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
    <div className="table-wrap" style={{ maxHeight: 640, overflow: 'auto', padding: '0 14px' }}>
      <table>
        <thead><tr><th style={{ position: 'sticky', top: 0, background: 'var(--card-solid)' }}>Date</th>{series.map(s => (
          <th key={s.id} className="num" style={{ position: 'sticky', top: 0, background: 'var(--card-solid)' }}><span className="key" style={{ display: 'inline-block', background: colors[s.id], marginRight: 6, verticalAlign: 'middle' }} />{s.label} <span className="muted">({s.unit})</span></th>
        ))}</tr></thead>
        <tbody>{rows.slice(0, 1500).map(d => <tr key={d}><td className="num" style={{ textAlign: 'left' }}>{fmtDate(d)}</td>{series.map(s => <td key={s.id} className="num">{val.get(s.id)?.get(d) ?? ''}</td>)}</tr>)}</tbody>
      </table>
      {rows.length > 1500 && <p className="small muted">Showing the latest 1,500 of {rows.length.toLocaleString('en-US')} dates. Narrow the range to see the rest.</p>}
    </div>
  );
}
