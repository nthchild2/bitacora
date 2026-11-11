import { useMemo, useState } from 'react';
import { useApi } from '../lib/api';
import { DAY, fmtDate, fmtMonth, fmtNum, iso, t } from '../lib/format';
import { go, type Route } from '../lib/router';
import { Badge, PageHead, Segmented } from '../components/ui';
import { useWidth } from '../charts/useWidth';
import { FitDay, StoodByHour } from './ActivityExtras';

/** [date, move, move goal, exercise minutes, exercise goal, stand hours, stand goal] */
type Day = [string, number | null, number | null, number | null, number | null, number | null, number | null];
interface ActivityData { unit: string; days: Day[]; stood?: [number, number, number][] }
type Span = 'month' | 'quarter' | 'year' | 'all';
type Show = 'closed' | '0' | '1' | '2';

const RINGS = [
  { label: 'Move', color: 'var(--ring-move)' },
  { label: 'Exercise', color: 'var(--ring-exercise)' },
  { label: 'Stand', color: 'var(--ring-stand)' },
] as const;
const SPANS: [Span, string, number | null][] = [['month', 'Month', 30], ['quarter', '3 months', 91], ['year', 'Year', 365], ['all', 'All', null]];
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const val = (d: Day, k: number) => d[1 + k * 2] as number | null, goal = (d: Day, k: number) => d[2 + k * 2] as number | null;
const part = (d: Day, k: number) => { const g = goal(d, k), x = val(d, k); return g == null || x == null ? null : x / g; };
const closed = (d: Day, k: number) => { const p = part(d, k); return p == null ? null : p >= 1; };

/** Move, exercise and stand for every day against that day's goals: one day's rings, how often each was closed, and the whole record as a calendar. */
export function Activity({ route }: { route: Route }) {
  const { data } = useApi<ActivityData>('/api/activity');
  const span = (route.q.get('p') as Span) || 'year', show = (route.q.get('c') as Show) || 'closed';
  const set = (next: { p?: Span; c?: Show; d?: string }) => {
    const s = { p: span, c: show, d: route.q.get('d') ?? undefined, ...next };
    go('/activity', { p: s.p === 'year' ? undefined : s.p, c: s.c === 'closed' ? undefined : s.c, d: s.d }, true);
  };
  if (!data) return <><PageHead title="Activity" /><p className="muted">Loading…</p></>;
  if (!data.days.length) return <div className="page"><PageHead title="Activity" /><section className="surface empty">No activity rings in this record.</section></div>;
  const days = data.days, lastDay = days[days.length - 1][0];
  const found = days.findIndex(d => d[0] === (route.q.get('d') ?? lastDay)), i = found < 0 ? days.length - 1 : found, day = days[i];
  const n = SPANS.find(s => s[0] === span)![2];
  const from = n == null ? days[0][0] : iso(t(lastDay) - (n - 1) * DAY);
  const period = days.filter(d => d[0] >= from);
  const units = [data.unit, 'min', 'h'];
  return (
    <div className="page">
      <PageHead title="Activity" sub={`${days.length.toLocaleString('en-US')} days · ${fmtDate(days[0][0])} – ${fmtDate(lastDay)}`}>
        <Segmented label="Period" value={span} options={SPANS.map(s => [s[0], s[1]] as [Span, string])} onChange={p => set({ p })} />
      </PageHead>
      <div className="cols-hero">
        <section className="surface ac-day">
          <div className="surface-head">
            <div className="caption"><Badge icon="steps" color="var(--c-move)" />{WEEKDAY[new Date(t(day[0])).getUTCDay()]} {fmtDate(day[0])}</div>
            <div className="pager">
              <button className="chipbtn" disabled={i <= 0} onClick={() => set({ d: days[i - 1][0] })} aria-label="Previous day">←</button>
              <button className="chipbtn" disabled={i >= days.length - 1} onClick={() => set({ d: days[i + 1][0] })} aria-label="Next day">→</button>
            </div>
          </div>
          <div className="ac-rings">
            <Rings day={day} />
            <div className="ac-figs">
              {RINGS.map((r, k) => (
                <div key={r.label} style={{ ['--c' as string]: r.color }}>
                  <span><i className="swatch" style={{ background: r.color }} />{r.label}</span>
                  <b>{val(day, k) == null ? '–' : fmtNum(val(day, k), 0)}{goal(day, k) != null && <small> / {fmtNum(goal(day, k), 0)} {units[k]}</small>}{goal(day, k) == null && <small> {units[k]} · no goal set</small>}</b>
                  {part(day, k) != null && <em>{Math.round(part(day, k)! * 100)}%</em>}
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="surface">
          <header><h2>Goals met</h2><span>{period.length} days · from {fmtDate(from < days[0][0] ? days[0][0] : from)}</span></header>
          {RINGS.map((r, k) => {
            const withGoal = period.filter(d => closed(d, k) != null), met = withGoal.filter(d => closed(d, k)).length;
            const mean = withGoal.length ? withGoal.reduce((s, d) => s + (val(d, k) ?? 0), 0) / withGoal.length : null;
            return (
              <div key={r.label} className="ac-met">
                <span><i className="swatch" style={{ background: r.color }} />{r.label}</span>
                <div className="ac-bar" role="img" aria-label={`${r.label}: goal met on ${met} of ${withGoal.length} days`}><i style={{ width: `${withGoal.length ? (met / withGoal.length) * 100 : 0}%`, background: r.color }} /></div>
                <b>{withGoal.length ? `${met} of ${withGoal.length}` : '–'}</b>
                <small>{mean != null ? `${fmtNum(mean, 0)} ${units[k]} a day` : 'no goal set'}</small>
              </div>
            );
          })}
          {(() => { const full = period.filter(d => [0, 1, 2].every(k => closed(d, k) != null)), all3 = full.filter(d => [0, 1, 2].every(k => closed(d, k))).length;
            return <div className="kv-row"><span className="muted">All three on the same day</span><b>{full.length ? `${all3} of ${full.length}` : '–'}</b></div>; })()}
        </section>
      </div>
      <section className="surface">
        <div className="surface-head">
          <h2>Every day</h2>
          <Segmented label="Colour days by" value={show} options={[['closed', 'Rings closed'], ['0', 'Move'], ['1', 'Exercise'], ['2', 'Stand']]} onChange={c => set({ c })} />
        </div>
        <Calendar days={period} show={show} picked={day[0]} units={units} onPick={d => set({ d })} />
      </section>
      <section className="surface"><Months days={days} /></section>
      <StoodByHour rows={data.stood ?? []} />
      <FitDay />
    </div>
  );
}

/** Three rings, each filled to the share of its goal reached. Past the goal the ring stays full and the figure beside it says how far. */
function Rings({ day }: { day: Day }) {
  const S = 190, c = S / 2;
  return (
    <svg className="ac-ringsvg" width={S} height={S} viewBox={`0 0 ${S} ${S}`} role="img" aria-label={RINGS.map((r, k) => `${r.label} ${part(day, k) == null ? 'no goal' : Math.round(part(day, k)! * 100) + '% of goal'}`).join(', ')}>
      {RINGS.map((r, k) => {
        const rad = 82 - k * 24, len = 2 * Math.PI * rad, p = Math.min(1, part(day, k) ?? 0);
        return (
          <g key={r.label} transform={`rotate(-90 ${c} ${c})`}>
            <circle cx={c} cy={c} r={rad} fill="none" stroke={r.color} strokeWidth={18} opacity={0.18} />
            {p > 0 && <circle cx={c} cy={c} r={rad} fill="none" stroke={r.color} strokeWidth={18} strokeLinecap="round" strokeDasharray={`${p * len} ${len}`} />}
          </g>
        );
      })}
    </svg>
  );
}

/** One square per day, a column per week. Coloured by how many rings were closed, or by how far one ring got towards its goal. */
function Calendar({ days, show, picked, units, onPick }: { days: Day[]; show: Show; picked: string; units: string[]; onPick: (d: string) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ d: Day; x: number; y: number } | null>(null);
  const first = t(days[0][0]), start = first - new Date(first).getUTCDay() * DAY, weeks = Math.ceil((t(days[days.length - 1][0]) - start + DAY) / (7 * DAY));
  const L = 34, cell = Math.max(4, Math.min(22, Math.floor((w - L) / weeks))), gap = cell > 9 ? 3 : cell > 5 ? 2 : 1, H = 7 * cell + 22;
  const by = useMemo(() => new Map(days.map(d => [d[0], d])), [days]);
  const k = show === 'closed' ? -1 : Number(show);
  const fill = (d: Day): { color: string; opacity: number } => {
    if (k < 0) { const c3 = [0, 1, 2].filter(j => closed(d, j)).length; return { color: 'var(--brand)', opacity: c3 === 0 ? 0.08 : 0.25 + c3 * 0.25 }; }
    const p = part(d, k);
    return p == null ? { color: 'var(--text-3)', opacity: 0.08 } : { color: RINGS[k].color, opacity: 0.12 + 0.88 * Math.min(1, p) };
  };
  const months: { x: number; label: string }[] = [];
  for (let wk = 0; wk < weeks; wk++) { const d = new Date(start + wk * 7 * DAY); if (d.getUTCDate() <= 7) months.push({ x: L + wk * cell, label: d.getUTCMonth() === 0 ? String(d.getUTCFullYear()) : weeks < 60 || d.getUTCMonth() % 3 === 0 ? fmtMonth(iso(d.getTime())).slice(0, 3) : '' }); }
  return (
    <div ref={ref} className="ac-cal" onPointerLeave={() => setTip(null)}>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H} role="img" aria-label="Each day of the period, coloured by activity">
          {['Mon', 'Wed', 'Fri'].map((l, j) => <text key={l} x={0} y={(1 + j * 2) * cell + cell * 0.75}>{l}</text>)}
          {Array.from({ length: weeks * 7 }, (_, j) => {
            const date = iso(start + j * DAY), d = by.get(date);
            if (!d) return null;
            const f = fill(d), x = L + Math.floor(j / 7) * cell, y = (j % 7) * cell, met = k >= 0 && closed(d, k);
            return <rect key={date} x={x} y={y} width={cell - gap} height={cell - gap} rx={Math.min(4, cell / 4)} fill={f.color} opacity={f.opacity}
              stroke={date === picked ? 'var(--text)' : met && cell > 9 ? RINGS[k].color : 'none'} strokeWidth={date === picked ? 2 : 1} style={{ cursor: 'pointer' }}
              onPointerEnter={() => setTip({ d, x: x + cell / 2, y })} onClick={() => onPick(date)} />;
          })}
          {months.map((m, j) => m.label && <text key={j} x={m.x} y={H - 6}>{m.label}</text>)}
        </svg>
      )}
      {tip && (
        <div className="tip" style={{ left: Math.min(Math.max(tip.x, 90), w - 90), top: tip.y - 8, transform: 'translate(-50%, -100%)' }}>
          <div className="t-date">{WEEKDAY[new Date(t(tip.d[0])).getUTCDay()].slice(0, 3)} {fmtDate(tip.d[0])}</div>
          {RINGS.map((r, j) => <div key={r.label} className="t-row"><i className="swatch" style={{ background: r.color }} /><span>{r.label}</span><b>{val(tip.d, j) == null ? '–' : fmtNum(val(tip.d, j), 0)}{goal(tip.d, j) != null ? ` / ${fmtNum(goal(tip.d, j), 0)}` : ''} {units[j]}</b></div>)}
        </div>
      )}
      <div className="legend" style={{ marginTop: 6 }}>
        {k < 0
          ? [0, 1, 2, 3].map(c3 => <span key={c3}><i className="swatch" style={{ background: 'var(--brand)', opacity: c3 === 0 ? 0.08 : 0.25 + c3 * 0.25 }} />{c3 === 0 ? 'None closed' : c3 === 3 ? 'All three' : `${c3} closed`}</span>)
          : [[0.25, 'A quarter of the goal'], [0.5, 'Half'], [1, 'Goal met or passed']].map(([p, l]) => <span key={l}><i className="swatch" style={{ background: RINGS[k].color, opacity: 0.12 + 0.88 * (p as number) }} />{l}</span>)}
      </div>
    </div>
  );
}

/** For each month, the share of days on which each goal was met: a dot per month, joined month to month. */
function Months({ days }: { days: Day[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const months = useMemo(() => {
    const m = new Map<string, Day[]>();
    for (const d of days) (m.get(d[0].slice(0, 7)) ?? m.set(d[0].slice(0, 7), []).get(d[0].slice(0, 7))!).push(d);
    return [...m].map(([month, ds]) => ({ month, n: ds.length, share: [0, 1, 2].map(k => { const g = ds.filter(d => closed(d, k) != null); return g.length >= 5 ? g.filter(d => closed(d, k)).length / g.length : null; }) }));
  }, [days]);
  const L = 40, R = 14, H = 190, pw = Math.max(40, w - L - R);
  const x = (i: number) => L + (months.length > 1 ? (i / (months.length - 1)) * pw : pw / 2), y = (s: number) => 12 + (1 - s) * (H - 40);
  return (
    <div ref={ref} style={{ position: 'relative' }} onPointerLeave={() => setAt(null)}
      onPointerMove={e => { const b = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(months.length - 1, Math.round(((e.clientX - b.left - L) / pw) * (months.length - 1))))); }}>
      <div className="surface-head"><h2>Goals met by month</h2><div className="legend" style={{ margin: 0 }}>{RINGS.map(r => <span key={r.label}><i className="swatch" style={{ background: r.color }} />{r.label}</span>)}</div></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H} role="img" aria-label="Share of days each goal was met, month by month">
          {[0, 0.5, 1].map(s => <g key={s}><line className="gridline" x1={L} x2={L + pw} y1={y(s)} y2={y(s)} /><text x={L - 8} y={y(s)} dy="0.32em" textAnchor="end">{s * 100}%</text></g>)}
          {RINGS.map((r, k) => {
            let path = '', open = false;
            months.forEach((m, i) => { const s = m.share[k]; if (s == null) { open = false; return; } path += `${open ? 'L' : 'M'}${x(i).toFixed(1)} ${y(s).toFixed(1)}`; open = true; });
            return <g key={r.label}><path d={path} fill="none" stroke={r.color} strokeWidth={2} strokeLinejoin="round" />{months.map((m, i) => m.share[k] != null && <circle key={i} cx={x(i)} cy={y(m.share[k]!)} r={months.length > 30 ? 2.4 : 3.2} fill={r.color} />)}</g>;
          })}
          {months.map((m, i) => (m.month.endsWith('-01') || i === 0) && <text key={m.month} x={x(i)} y={H - 6} textAnchor={i === 0 ? 'start' : 'middle'}>{m.month.endsWith('-01') ? m.month.slice(0, 4) : fmtMonth(m.month + '-15')}</text>)}
          {at != null && <line className="wk-cursor" x1={x(at)} x2={x(at)} y1={8} y2={H - 24} />}
        </svg>
      )}
      {at != null && w > 0 && (
        <div className="tip" style={{ left: Math.min(Math.max(x(at), 100), w - 100), top: 44, transform: 'translate(-50%, 0)' }}>
          <div className="t-date">{fmtMonth(months[at].month + '-15')} · {months[at].n} days</div>
          {RINGS.map((r, k) => <div key={r.label} className="t-row"><i className="swatch" style={{ background: r.color }} /><span>{r.label}</span><b>{months[at].share[k] == null ? '–' : `${Math.round(months[at].share[k]! * 100)}%`}</b></div>)}
        </div>
      )}
    </div>
  );
}
