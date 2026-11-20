import { useMemo, useState } from 'react';
import { Badge, Delta, fmtDate, fmtMonth, fmtNum, href, PageHead, Segmented, t, timeTicks, useApi, useWidth, type IconName } from 'vault-kit/ui';
import { DocLink } from '../components/DocPanel';

interface Course { name: string; kind: string; start: string; end: string | null; startApprox: boolean; endApprox: boolean; basis: string; note: string | null; current: boolean }
interface Contact { date: string; who: string; kind: string; status: string; sure: 'held' | 'planned' | 'cancelled' | 'moved'; source: string }
interface Clinician { who: string; kind: string; first: string; last: string; held: number; planned: number; cancelled: number; moved: number }
interface Month { month: string; total: number; health: number; share: number; serious: number; night: number }
interface Run { start: string; last: string; days: number; searches: number; peak: string; peakN: number; themes: string | null; illnesses: string | null; medicines: string | null; examples: string | null }
interface Tally { year: string; name: string; n: number }
interface Night { month: string; nights: number; good: number; last: string; first: string; quiet: number; late: number; short: number }
interface Measured { device: string; nights: number; first: string; last: string; onset: number | null; wake: number | null }
interface Word { date: string; period: string | null; text: string; source: string }
interface Excluded { what: string; text: string; first: string; last: string; file: string; letters: number }
interface Medicine { medicine: string; searches: number; first: string | null; last: string | null; months: number | null; busiest: string | null; record: string | null }
interface Hour { year: string; hour: number; strong: number; weak: number }
interface MindData { today: string; courses: Course[]; contacts: Contact[]; clinicians: Clinician[]; months: Month[]; runs: Run[]; themes: Tally[]; illnesses: Tally[]; medicineYears: Tally[]; medicines: Medicine[]; hours: Hour[]; nights: Night[]; measured: Measured[]; words: Word[]; excluded: Excluded[] }

const FEW = 200; // a month with fewer searches than this is drawn faint: a share of so few says little
const mid = (m: string) => t(m + '-15');
const pct = (v: number, d = 1) => `${fmtNum(v * 100, d)}%`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, Math.max(1, n - 1)).trimEnd() + '…' : s);

/** Mental health on one time line: medicines, sessions and visits, health searches as a measure of worry, the quiet stretch of each night, and your own words. */
export function Mind() {
  const { data } = useApi<MindData>('/api/mind');
  if (!data) return <><PageHead title="Mind" /><p className="muted">Loading…</p></>;
  const { courses, contacts, months, nights } = data;
  const nothing = !courses.length && !contacts.length && !months.length && !nights.length && !data.words.length;
  const held = contacts.filter(c => c.sure === 'held');
  // health searches as a share of all searches over the last twelve months, against the twelve before
  const yearShare = (from: number, to: number) => { const ms = months.filter(m => mid(m.month) > from && mid(m.month) <= to), all = ms.reduce((a, m) => a + m.total, 0); return all ? ms.reduce((a, m) => a + m.health, 0) / all : null; };
  const T = t(data.today), Y = 365 * 864e5, now = yearShare(T - Y, T), before = yearShare(T - 2 * Y, T - Y);
  const lastNight = [...nights].reverse().find(n => n.nights >= 8);
  return (
    <div className="page">
      <PageHead title="Mind" />
      {nothing && <section className="surface empty">Nothing about mental health in this record.</section>}
      <div className="cols-4">
        {courses.length > 0 && <Tile icon="pill" color="var(--c-sleep)" label="Psychiatric treatment" figure={String(courses.length)} unit={courses.length === 1 ? 'course' : 'courses'} line={`${courses.filter(c => c.current).length} now`} foot={`${fmtMonth(courses[0].start)} – ${fmtMonth(data.today)}`} />}
        {contacts.length > 0 && <Tile icon="visit" color="var(--c-air)" label="Sessions and visits held" figure={String(held.length)} line={`${data.clinicians.length} ${data.clinicians.length === 1 ? 'clinician' : 'clinicians'}`} foot={`${fmtMonth(contacts[0].date)} – ${fmtMonth(contacts[contacts.length - 1].date)}`} />}
        {now != null && <Tile icon="search" color="var(--c-lab)" label="Health searches, last 12 months" figure={fmtNum(now * 100, 1)} unit="% of all searches" line={before != null ? <Delta diff={Number(((now - before) * 100).toFixed(1))} text={`${fmtNum(Math.abs(now - before) * 100, 1)} points vs the year before`} tone="var(--c)" /> : null} foot={`${data.runs.length} runs of heavy searching on record`} />}
        {lastNight && <Tile icon="moon" color="var(--c-body)" label="Quiet stretch at night" figure={fmtNum(lastNight.quiet, 1)} unit="hours" line={`${lastNight.last} to ${lastNight.first}`} foot={`${fmtMonth(lastNight.month + '-15')} · median of ${lastNight.nights} nights`} />}
      </div>

      {(courses.length > 0 || contacts.length > 0 || months.length > 0) && <Lanes data={data} />}

      {data.clinicians.length > 0 && (
        <section className="surface" style={{ ['--c' as string]: 'var(--c-air)' }}>
          <header><h2>Sessions and visits</h2><span>{contacts.length} on record · {held.length} held</span></header>
          <div className="table-wrap"><table>
            <thead><tr><th>With</th><th>Care</th><th>From</th><th>To</th><th className="num">Held</th><th className="num">Planned, outcome not known</th><th className="num">Moved</th><th className="num">Cancelled</th></tr></thead>
            <tbody>{data.clinicians.map(c => (
              <tr key={c.who}><td><b style={{ fontWeight: 650 }}>{c.who}</b></td><td>{c.kind}</td><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.first)}</td><td style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.last)}</td>
                <td className="num"><b style={{ fontWeight: 650 }}>{c.held || ''}</b></td><td className="num">{c.planned || ''}</td><td className="num">{c.moved || ''}</td><td className="num">{c.cancelled || ''}</td></tr>
            ))}</tbody>
          </table></div>
          <a className="chipbtn" style={{ marginTop: 12 }} href={href('/records', { tab: 'appointments' })}>Every appointment →</a>
        </section>
      )}

      {data.runs.length > 0 && <Runs runs={data.runs} />}
      {(data.themes.length > 0 || data.illnesses.length > 0) && (
        <div className="grid mn-heatgrid" style={{ alignItems: 'start' }}>
          {data.themes.length > 0 && <YearTable title="Health searches by theme" rows={data.themes} color="var(--c-lab)" />}
          {data.illnesses.length > 0 && <YearTable title="Searches naming a serious illness" rows={data.illnesses} color="var(--c-heart)" />}
        </div>
      )}

      {((data.medicines?.length ?? 0) > 0 || (data.medicineYears?.length ?? 0) > 0) && (
        <div className="grid mn-heatgrid" style={{ alignItems: 'start' }}>
          {(data.medicines?.length ?? 0) > 0 && <Medicines rows={data.medicines} />}
          {(data.medicineYears?.length ?? 0) > 0 && <YearTable title="Medicines searched for, by year" rows={data.medicineYears} color="var(--c-lab)" />}
        </div>
      )}

      {nights.length > 1 && <Quiet nights={nights} measured={data.measured} />}
      {(data.hours?.length ?? 0) > 0 && <Hours rows={data.hours} />}

      {data.words.length > 0 && (
        <section className="surface">
          <header><h2>In your own words</h2><span>{data.words.length}</span></header>
          <div className="mn-words">
            {data.words.map((w, i) => <div key={i}><time>{w.period ?? fmtDate(w.date)}</time><p>{w.text}</p><small>{cap(w.source)}</small></div>)}
          </div>
        </section>
      )}

      {data.excluded.length > 0 && (
        <section className="surface">
          <header><h2>Excluded by your insurer</h2><span>{data.excluded.length}</span></header>
          {data.excluded.map(x => (
            <div key={x.what} className="kv-row"><span><b style={{ fontWeight: 650 }}>{cap(x.what)}</b><span className="muted"> · {x.text.split(': ')[1] ?? x.text}</span></span>
              <span className="kv-right">since {fmtDate(x.first)}&nbsp;· <DocLink file={x.file}>{x.letters === 1 ? 'Letter' : `Latest of ${x.letters} letters`}</DocLink></span></div>
          ))}
        </section>
      )}
    </div>
  );
}

function Tile({ icon, color, label, figure, unit, line, foot }: { icon: IconName; color: string; label: string; figure: string; unit?: string; line: React.ReactNode; foot: string }) {
  return (
    <div className="surface stat mn-tile" style={{ ['--c' as string]: color }}>
      <div className="caption"><Badge icon={icon} color={color} />{label}</div>
      <div className="figure">{figure}{unit && <small>{unit}</small>}</div>
      {typeof line === 'string' ? <span className="delta">{line}</span> : line}
      <div className="stat-foot" style={{ marginTop: 12 }}>{foot}</div>
    </div>
  );
}

/** One time axis for everything dated: the share of searches that were about health, searches naming a serious illness, sessions and visits, and each course of medicine. */
function Lanes({ data }: { data: MindData }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  const { courses, contacts, today } = data;
  const firstDay = [courses[0]?.start, contacts[0]?.date].filter(Boolean).sort()[0] ?? (data.months[0] ? data.months[0].month + '-01' : today);
  const from = t(firstDay.slice(0, 4) + '-01-01'), to = t(today);
  const months = useMemo(() => data.months.filter(m => mid(m.month) >= from && mid(m.month) <= to + 16 * 864e5), [data.months, from, to]);
  const kinds = [...new Set(contacts.map(c => c.kind))];
  const wide = w >= 760, L = wide ? (w >= 1040 ? 300 : 214) : 4, R = 10, pw = Math.max(40, w - L - R);
  const x = (ms: number) => L + ((ms - from) / (to - from || 1)) * pw;
  const mw = Math.max(1, pw / Math.max(1, (to - from) / (30.44 * 864e5)) - 1);
  const maxShare = Math.max(0.01, ...months.map(m => m.share)), maxSerious = Math.max(1, ...months.map(m => m.serious));
  // panels from the top: each has a title line and a plot
  const H1 = 92, H2 = 52, rowC = wide ? 20 : 30, rowT = wide ? 22 : 36, head = 22, gap = 16;
  let y0 = 0;
  const top1 = (y0 += head); y0 += months.length ? H1 + gap : -head;
  const top2 = (y0 += head); y0 += months.length ? H2 + gap : -head;
  const top3 = (y0 += head); y0 += contacts.length ? kinds.length * rowC + gap : -head;
  const top4 = (y0 += head); y0 += courses.length ? courses.length * rowT : -head;
  const H = y0 + 6;
  const ticks = timeTicks(from, to, pw).filter(k => x(k.t) > L + 14 && x(k.t) < L + pw - 14);
  const pick = (e: React.PointerEvent) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; if (px < L - 4) return setHover(null); const d = new Date(from + ((Math.min(Math.max(px, L), L + pw) - L) / pw) * (to - from)); setHover(d.toISOString().slice(0, 7)); };
  const at = hover ? months.find(m => m.month === hover) : null;
  const hx = hover ? x(mid(hover)) : 0;
  const active = hover ? courses.filter(c => c.start.slice(0, 7) <= hover && (c.kind === 'span' ? (c.end ?? today).slice(0, 7) >= hover : c.start.slice(0, 7) === hover)) : [];
  const met = hover ? contacts.filter(c => c.date.slice(0, 7) === hover && c.sure === 'held').length : 0;
  const chars = Math.floor(((wide ? L - 14 : w - 8)) / 6.4);
  return (
    <section className="surface">
      <div className="surface-head"><h2>Over time</h2>
        <div className="legend" style={{ margin: 0 }}>
          {months.some(m => m.total < FEW) && <span><i className="swatch" style={{ background: 'var(--c-lab)', opacity: 0.3 }} />Under {FEW} searches that month</span>}
          {contacts.length > 0 && <><span><i className="swatch" style={{ background: 'var(--c-air)', width: 3, borderRadius: 1 }} />Held</span><span><i className="swatch" style={{ background: 'transparent', boxShadow: 'inset 0 0 0 1.5px var(--c-air)', borderRadius: 99 }} />Planned, outcome not known</span></>}
        </div>
      </div>
      <div ref={ref} onPointerMove={pick} onPointerLeave={() => setHover(null)} style={{ cursor: 'crosshair', touchAction: 'pan-y' }}>
        {w > 0 && (
          <svg className="chart-svg mn-lanes" width={w} height={H + 18} role="img" aria-label={`Health searches, sessions and visits, and courses of psychiatric treatment from ${fmtMonth(from)} to ${fmtMonth(to)}`}>
            {ticks.map(k => <g key={k.t}><line className="gridline" x1={x(k.t)} x2={x(k.t)} y1={8} y2={H} /><text x={x(k.t)} y={H + 14} textAnchor="middle">{k.label}</text></g>)}
            {months.length > 0 && <>
              <text className="mn-h" x={L} y={top1 - 8}>Health searches · share of all searches</text>
              <text x={L + pw} y={top1 - 8} textAnchor="end">peak {pct(maxShare, 0)}</text>
              <line x1={L} x2={L + pw} y1={top1 + H1} y2={top1 + H1} stroke="var(--line-2)" />
              {months.map(m => { const h = (m.share / maxShare) * H1; return h > 0 && <rect key={m.month} x={x(mid(m.month)) - mw / 2} y={top1 + H1 - h} width={mw} height={h} rx={Math.min(2, mw / 2)} fill="var(--c-lab)" opacity={m.total < FEW ? 0.3 : hover && hover !== m.month ? 0.55 : 1} />; })}
              <text className="mn-h" x={L} y={top2 - 8}>Searches naming a serious illness</text>
              <text x={L + pw} y={top2 - 8} textAnchor="end">peak {maxSerious}</text>
              <line x1={L} x2={L + pw} y1={top2 + H2} y2={top2 + H2} stroke="var(--line-2)" />
              {months.map(m => { const h = (m.serious / maxSerious) * H2; return h > 0 && <rect key={m.month} x={x(mid(m.month)) - mw / 2} y={top2 + H2 - h} width={mw} height={h} rx={Math.min(2, mw / 2)} fill="var(--c-heart)" opacity={hover && hover !== m.month ? 0.55 : 1} />; })}
            </>}
            {contacts.length > 0 && <>
              <text className="mn-h" x={L} y={top3 - 8}>Sessions and visits</text>
              {kinds.map((k, i) => { const cy = top3 + i * rowC + (wide ? rowC / 2 : rowC - 9); return (
                <g key={k}>
                  {wide ? <text x={L - 12} y={cy} dy="0.32em" textAnchor="end">{k}</text> : <text x={L} y={cy - 10}>{k}</text>}
                  <line x1={L} x2={L + pw} y1={cy} y2={cy} stroke="var(--line)" />
                  {contacts.filter(c => c.kind === k && c.sure !== 'cancelled').map((c, j) => c.sure === 'held'
                    ? <rect key={j} x={x(t(c.date)) - 1} y={cy - 6} width={2} height={12} rx={1} fill="var(--c-air)"><title>{`${fmtDate(c.date)} · ${c.who}`}</title></rect>
                    : <circle key={j} cx={x(t(c.date))} cy={cy} r={3.5} fill="var(--card-solid)" stroke="var(--c-air)" strokeWidth={1.5}><title>{`${fmtDate(c.date)} · ${c.who} · ${c.status}`}</title></circle>)}
                </g>); })}
            </>}
            {courses.length > 0 && <>
              <text className="mn-h" x={L} y={top4 - 8}>Psychiatric treatment</text>
              {courses.map((c, i) => {
                const cy = top4 + i * rowT + (wide ? rowT / 2 : rowT - 9), a = x(Math.max(from, t(c.start))), b = x(Math.min(to, t(c.end ?? today)));
                const lit = !hover || active.includes(c);
                return (
                  <g key={i} opacity={lit ? 1 : 0.4}>
                    <title>{`${c.name} · ${fmtDate(c.start)}${c.kind === 'span' ? ` – ${c.end && !c.current ? fmtDate(c.end) : 'now'}` : ''}${c.startApprox || c.endApprox ? ' · dates approximate' : ''}`}</title>
                    {wide ? <text x={L - 12} y={cy} dy="0.32em" textAnchor="end" fill="var(--text-2)">{clip(c.name, chars)}</text> : <text x={L} y={cy - 9} fill="var(--text-2)">{clip(c.name, chars)}</text>}
                    {wide && <line x1={L} x2={L + pw} y1={cy} y2={cy} stroke="var(--line)" />}
                    {c.kind === 'span'
                      ? <rect x={a} y={cy - 5} width={Math.max(4, b - a)} height={10} rx={4} fill="var(--c-sleep)" />
                      : <circle cx={a} cy={cy} r={4.5} fill="var(--c-sleep)" stroke="var(--card-solid)" strokeWidth={2} />}
                  </g>
                );
              })}
            </>}
            {hover && <line x1={hx} x2={hx} y1={8} y2={H} stroke="var(--text-3)" />}
          </svg>
        )}
      </div>
      <div className="axisrow"><span>{fmtMonth(from)}</span>
        <span className="readout">{hover ? <><b>{fmtMonth(hover + '-15')}</b>{at ? ` · ${at.health} of ${at.total.toLocaleString('en-US')} searches about health (${pct(at.share)}) · ${at.serious} naming a serious illness` : ''}{met ? ` · ${met} ${met === 1 ? 'session' : 'sessions'} held` : ''}{active.length ? ` · ${active.map(c => c.name.split(/[:,(]/)[0].trim()).join(', ')}` : ''}</> : ''}</span>
        <span>{fmtMonth(to)}</span></div>
      {courses.length > 0 && <a className="chipbtn" style={{ marginTop: 12 }} href={href('/medications')}>Every treatment, with notes →</a>}
    </section>
  );
}

/** Runs of days with heavy health searching: when, how much, about what. */
function Runs({ runs }: { runs: Run[] }) {
  const [sort, setSort] = useState<'latest' | 'largest'>('latest');
  const [all, setAll] = useState(false);
  const rows = useMemo(() => (sort === 'largest' ? [...runs].sort((a, b) => b.searches - a.searches) : runs), [runs, sort]);
  const shown = all ? rows : rows.slice(0, 12);
  const list = (s: string | null) => (s ?? '').split('; ').filter(Boolean);
  return (
    <section className="surface" style={{ ['--c' as string]: 'var(--c-lab)' }}>
      <div className="surface-head"><h2>Runs of heavy health searching</h2><Segmented label="Order" value={sort} options={[['latest', 'Latest'], ['largest', 'Largest']]} onChange={setSort} /></div>
      <div className="table-wrap"><table className="mn-runs">
        <thead><tr><th>When</th><th className="num">Days</th><th className="num">Searches</th><th>Busiest day</th><th>About</th><th>Illnesses named</th><th>Examples</th></tr></thead>
        <tbody>{shown.map(r => (
          <tr key={r.start}>
            <td style={{ whiteSpace: 'nowrap' }}><b style={{ fontWeight: 650 }}>{fmtDate(r.start)}</b>{r.last !== r.start && <span className="muted"> – {fmtDate(r.last)}</span>}</td>
            <td className="num">{r.days}</td><td className="num"><b style={{ fontWeight: 650 }}>{r.searches}</b></td>
            <td style={{ whiteSpace: 'nowrap' }}>{fmtDate(r.peak)} <span className="muted">· {r.peakN}</span></td>
            <td>{list(r.themes).slice(0, 3).join(', ')}</td><td>{list(r.illnesses).join(', ')}</td>
            <td className="muted">{list(r.examples).join(' · ')}</td>
          </tr>
        ))}</tbody>
      </table></div>
      {rows.length > 12 && <button className="chipbtn" style={{ marginTop: 12 }} onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </section>
  );
}

/** Each medicine searched for, how often and when, set beside what the record holds about taking it. */
function Medicines({ rows }: { rows: Medicine[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, 12);
  return (
    <section className="surface" style={{ ['--c' as string]: 'var(--c-lab)' }}>
      <header><h2>Medicines searched for, against your record</h2><span>{rows.length}</span></header>
      <div className="table-wrap"><table>
        <thead><tr><th>Medicine</th><th className="num">Searches</th><th>First</th><th>Latest</th><th>Busiest month</th><th>In your record</th></tr></thead>
        <tbody>{shown.map(m => (
          <tr key={m.medicine}><td><b style={{ fontWeight: 650 }}>{cap(m.medicine)}</b></td><td className="num">{m.searches.toLocaleString('en-US')}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{m.first ? fmtDate(m.first) : ''}</td><td style={{ whiteSpace: 'nowrap' }}>{m.last ? fmtDate(m.last) : ''}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{m.busiest ? fmtMonth(m.busiest + '-15') : ''}</td><td className="muted small">{m.record ? <Courses text={m.record} /> : 'Not in the record'}</td></tr>
        ))}</tbody>
      </table></div>
      {rows.length > 12 && <button className="chipbtn" style={{ marginTop: 12 }} onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </section>
  );
}

/** The record's courses of a medicine, one a line: "Name [2024-05-15 to 2026-06-15]" becomes "Name · 15 May 2024 – 15 Jun 2026". */
function Courses({ text }: { text: string }) {
  const day = (x: string) => (/^\d{4}-\d{2}-\d{2}$/.test(x) ? fmtDate(x) : x === 'ongoing or undated' ? 'no end on record' : x === 'start unknown' ? 'start unknown' : x);
  const lines = text.split('; ').map(c => { const m = c.match(/^(.*) \[(.+?) to (.+?)\]$/); return m ? `${m[1]} · ${day(m[2])} – ${day(m[3])}` : c; });
  return <>{lines.map((l, i) => <div key={i}>{l}</div>)}</>;
}

/** Activity online by hour of the day, for one year or all of them: strong is something done (a search, a visit), weak only shows presence. */
function Hours({ rows }: { rows: Hour[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const years = [...new Set(rows.map(r => r.year))].sort();
  const [year, setYear] = useState(years[years.length - 1]);
  const [hover, setHover] = useState<number | null>(null);
  const pick = year === 'all' ? rows : rows.filter(r => r.year === year);
  const by = Array.from({ length: 24 }, (_, h) => { const rs = pick.filter(r => r.hour === h); return { h, strong: rs.reduce((a, r) => a + r.strong, 0), weak: rs.reduce((a, r) => a + r.weak, 0) }; });
  const total = by.reduce((a, b) => a + b.strong + b.weak, 0) || 1, max = Math.max(1, ...by.map(b => b.strong + b.weak)) / total;
  const L = 44, H = 170, pw = Math.max(60, w - L - 6), bw = pw / 24, y = (share: number) => H - (share / max) * (H - 8);
  const at = by[hover ?? 0];
  return (
    <section className="surface" style={{ ['--c' as string]: 'var(--c-body)' }}>
      <div className="surface-head"><h2>Hours online</h2>
        <Segmented label="Year" value={year} options={[...years.slice(-5).map(y => [y, y] as [string, string]), ['all', 'All years']]} onChange={setYear} /></div>
      <div ref={ref} onPointerLeave={() => setHover(null)}>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H + 22} role="img" aria-label={`Share of online activity in each hour of the day, ${year === 'all' ? 'all years' : year}`}>
            {[0, max / 2, max].map(k => <g key={k}><line className="gridline" x1={L} x2={L + pw} y1={y(k)} y2={y(k)} /><text x={L - 8} y={y(k)} dy="0.32em" textAnchor="end">{pct(k, 0)}</text></g>)}
            {by.map(b => (
              <g key={b.h} onPointerMove={() => setHover(b.h)}>
                <rect x={L + b.h * bw} width={bw} y={0} height={H} fill="transparent" />
                <rect x={L + b.h * bw + 1} width={Math.max(1, bw - 2)} y={y((b.strong + b.weak) / total)} height={H - y((b.strong + b.weak) / total)} rx={2} fill="var(--c)" opacity={0.35} />
                <rect x={L + b.h * bw + 1} width={Math.max(1, bw - 2)} y={y(b.strong / total)} height={H - y(b.strong / total)} rx={2} fill="var(--c)" />
                {b.h % 3 === 0 && <text x={L + b.h * bw + bw / 2} y={H + 15} textAnchor="middle">{String(b.h).padStart(2, '0')}</text>}
              </g>
            ))}
          </svg>
        )}
      </div>
      <div className="axisrow"><span className="legend" style={{ margin: 0 }}><span><i className="swatch" style={{ background: 'var(--c-body)' }} />Something done</span><span><i className="swatch" style={{ background: 'var(--c-body)', opacity: 0.35 }} />Only present</span></span>
        {hover != null && <span className="readout"><b>{String(at.h).padStart(2, '0')}:00</b> · {pct((at.strong + at.weak) / total, 1)} of activity · {(at.strong + at.weak).toLocaleString('en-US')} moments</span>}</div>
    </section>
  );
}

/** Counts by year, one row per name, shaded by size so a heavy year stands out. */
function YearTable({ title, rows, color }: { title: string; rows: Tally[]; color: string }) {
  const years = [...new Set(rows.map(r => r.year))].sort();
  const names = [...new Set(rows.map(r => r.name))].map(n => ({ n, total: rows.filter(r => r.name === n).reduce((a, r) => a + r.n, 0) })).sort((a, b) => b.total - a.total);
  const cell = new Map(rows.map(r => [`${r.name}|${r.year}`, r.n])), max = Math.max(1, ...rows.map(r => r.n));
  return (
    <section className="surface" style={{ ['--c' as string]: color }}>
      <header><h2>{title}</h2><span>{names.reduce((a, x) => a + x.total, 0).toLocaleString('en-US')} · {years[0]}–{years[years.length - 1]}</span></header>
      <div className="table-wrap"><table className="mn-heat">
        <thead><tr><th />{years.map(y => <th key={y} className="num">{`’${y.slice(2)}`}</th>)}<th className="num">All</th></tr></thead>
        <tbody>{names.map(x => (
          <tr key={x.n}><th scope="row">{cap(x.n)}</th>
            {years.map(y => { const v = cell.get(`${x.n}|${y}`); return <td key={y} className="num" style={v ? { background: `color-mix(in srgb, var(--c) ${Math.round(6 + 38 * Math.sqrt(v / max))}%, transparent)` } : undefined}>{v ?? ''}</td>; })}
            <td className="num"><b style={{ fontWeight: 650 }}>{x.total.toLocaleString('en-US')}</b></td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

const clock = (s: string, next: boolean) => { const h = +s.slice(0, 2) + +s.slice(3, 5) / 60; return next || h < 15 ? h + 24 : h; };
const hhmm = (h: number) => `${String(Math.floor(h) % 24).padStart(2, '0')}:00`;
/** The quiet stretch of the night, month by month: the median last activity on a device before it and the median first activity after it. Bounds on being awake, not sleep. */
function Quiet({ nights, measured }: { nights: Night[]; measured: Measured[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const rows = useMemo(() => nights.filter(n => n.nights >= 8).map(n => ({ ...n, t: mid(n.month), a: clock(n.last, false), b: clock(n.first, true) })), [nights]);
  if (rows.length < 2) return null;
  const from = rows[0].t, to = rows[rows.length - 1].t;
  const lo = Math.floor(Math.min(...rows.map(r => r.a)) / 2) * 2, hi = Math.ceil(Math.max(...rows.map(r => r.b)) / 2) * 2;
  const L = 46, R = 10, H = 230, pw = Math.max(40, w - L - R);
  const x = (ms: number) => L + ((ms - from) / (to - from || 1)) * pw, y = (h: number) => 8 + ((h - lo) / (hi - lo || 1)) * (H - 16);
  // stretches of months in a row: a gap of more than two months ends a stretch
  const runs: typeof rows[] = []; for (const r of rows) { const last = runs[runs.length - 1]; if (last && r.t - last[last.length - 1].t < 70 * 864e5) last.push(r); else runs.push([r]); }
  const line = (rs: typeof rows, k: 'a' | 'b') => rs.map((r, i) => `${i ? 'L' : 'M'}${x(r.t).toFixed(1)} ${y(r[k]).toFixed(1)}`).join('');
  const at = hover ?? rows.length - 1, r = rows[at];
  const pick = (e: React.PointerEvent) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left, ms = from + ((px - L) / pw) * (to - from); let best = 0; for (let i = 1; i < rows.length; i++) if (Math.abs(rows[i].t - ms) < Math.abs(rows[best].t - ms)) best = i; setHover(best); };
  const hours: number[] = []; for (let h = lo; h <= hi; h += 2) hours.push(h);
  return (
    <div className="grid mn-quiet" style={{ alignItems: 'start' }}>
      <section className="surface">
        <div className="surface-head"><h2>Quiet stretch at night</h2>
          <div className="legend" style={{ margin: 0 }}><span><i className="swatch" style={{ background: 'var(--c-sleep)' }} />Last activity on a device</span><span><i className="swatch" style={{ background: 'var(--c-body)' }} />First activity after it</span></div></div>
        <div ref={ref} onPointerMove={pick} onPointerLeave={() => setHover(null)} style={{ cursor: 'crosshair', touchAction: 'pan-y' }}>
          {w > 0 && (
            <svg className="chart-svg" width={w} height={H + 20} role="img" aria-label={`Median last and first device activity around the night's quiet stretch, by month, ${fmtMonth(from)} to ${fmtMonth(to)}`}>
              {hours.map(h => <g key={h}><line className="gridline" x1={L} x2={L + pw} y1={y(h)} y2={y(h)} /><text x={L - 8} y={y(h)} dy="0.32em" textAnchor="end">{hhmm(h)}</text></g>)}
              {timeTicks(from, to, pw).filter(k => x(k.t) > L + 16 && x(k.t) < L + pw - 16).map(k => <text key={k.t} x={x(k.t)} y={H + 15} textAnchor="middle">{k.label}</text>)}
              {runs.map((rs, i) => rs.length > 1 && <path key={`f${i}`} d={`${line(rs, 'a')}${[...rs].reverse().map(q => `L${x(q.t).toFixed(1)} ${y(q.b).toFixed(1)}`).join('')}Z`} fill="var(--c-sleep)" opacity={0.1} />)}
              {runs.map((rs, i) => <g key={i}><path d={line(rs, 'a')} fill="none" stroke="var(--c-sleep)" strokeWidth={2} strokeLinejoin="round" /><path d={line(rs, 'b')} fill="none" stroke="var(--c-body)" strokeWidth={2} strokeLinejoin="round" /></g>)}
              {hover != null && <line x1={x(r.t)} x2={x(r.t)} y1={6} y2={H} stroke="var(--text-3)" />}
              <circle cx={x(r.t)} cy={y(r.a)} r={4} fill="var(--c-sleep)" stroke="var(--card-solid)" strokeWidth={2} /><circle cx={x(r.t)} cy={y(r.b)} r={4} fill="var(--c-body)" stroke="var(--card-solid)" strokeWidth={2} />
            </svg>
          )}
        </div>
        <div className="axisrow"><span>{fmtMonth(from)}</span>
          <span className="readout"><b>{fmtMonth(r.t)}</b> · last {r.last} · first {r.first} · quiet {fmtNum(r.quiet, 1)} h · {r.good} of {r.nights} nights well bounded{hover == null ? ' · latest' : ''}</span>
          <span>{fmtMonth(to)}</span></div>
      </section>
      {measured.length > 0 && (
        <section className="surface">
          <header><h2>Against measured sleep</h2><span>{measured.reduce((a, m) => a + m.nights, 0).toLocaleString('en-US')} nights</span></header>
          <div className="table-wrap"><table>
            <thead><tr><th>Measured by</th><th className="num">Nights</th><th className="num">Last activity to asleep</th><th className="num">Awake to first activity</th></tr></thead>
            <tbody>{measured.map(m => (
              <tr key={m.device}><td><b style={{ fontWeight: 650 }}>{m.device}</b><div className="muted small">{fmtMonth(m.first)} – {fmtMonth(m.last)}</div></td><td className="num">{m.nights}</td>
                <td className="num">{m.onset != null ? `${fmtNum(m.onset, 0)} min` : ''}</td><td className="num">{m.wake != null ? `${fmtNum(m.wake, 0)} min` : ''}</td></tr>
            ))}</tbody>
          </table></div>
          <div className="stat-foot" style={{ marginTop: 10 }}>Medians, on nights with activity on both sides of the quiet stretch</div>
        </section>
      )}
    </div>
  );
}
