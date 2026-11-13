// The building blocks of the Night and Daylight design. Screens are composed from these and from ui.css; nothing here knows about any one person's data.
import { createContext, useContext, useId, useState } from 'react';
import { useWidth } from '../charts/useWidth';
import { timeTicks } from '../charts/axis';
import { t } from '../lib/format';

const PATHS = {
  home: <path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" />,
  trends: <path d="M3 17l5-6 4 3 5-7 4 4M3 21h18" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  bulb: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3z" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />,
  heart: <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />,
  flask: <><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4a2 2 0 0 0 1.8-3l-5-9V3" /><path d="M7.5 14h9" /></>,
  pill: <><rect x="3" y="9" width="18" height="6" rx="3" transform="rotate(-35 12 12)" /><path d="M9.5 8.5l5 7" /></>,
  scan: <><rect x="3" y="4" width="18" height="16" rx="3" /><circle cx="12" cy="12" r="4" /></>,
  doc: <><path d="M6 3h9l4 4v14H6z" /><path d="M14 3v5h5M9 13h6M9 17h4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  search: <><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></>,
  auto: <><circle cx="12" cy="12" r="9" /><path d="M12 3v18" /><path d="M12 7a5 5 0 0 1 0 10z" fill="currentColor" stroke="none" /></>,
  alert: <path d="M12 4v9M12 18v.5" />,
  pulse: <path d="M3 12h4l3-8 4 16 3-8h4" />,
  steps: <path d="M13 4l-2 6 4 2-2 8M7 20l3-6M17 8l2 3" />,
  scale: <><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M9 9l3 3 3-4" /></>,
  wind: <path d="M3 8h10a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7a2.5 2.5 0 1 1-2.5 2.5" />,
  visit: <><rect x="4" y="4" width="16" height="17" rx="3" /><path d="M8 2v4M16 2v4M4 10h16" /></>,
  chevron: <path d="M9 6l6 6-6 6" />,
  table: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M3 10h18M3 15h18M10 4v16" /></>,
  rings: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /></>,
  mind: <><path d="M12 5a3.5 3.5 0 0 0-6.4 1.6A3.6 3.6 0 0 0 4 12.5 3.6 3.6 0 0 0 7 18a3 3 0 0 0 5 .6z" /><path d="M12 5a3.5 3.5 0 0 1 6.4 1.6A3.6 3.6 0 0 1 20 12.5 3.6 3.6 0 0 1 17 18a3 3 0 0 1-5 .6" /></>,
  play: <><circle cx="12" cy="12" r="9" /><path d="M10 8.5l5.5 3.5-5.5 3.5z" /></>,
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ name }: { name: IconName }) => <svg className="ico" viewBox="0 0 24 24" aria-hidden>{PATHS[name]}</svg>;

const vars = (o: Record<string, string>) => o as React.CSSProperties;

const GROUP_PALETTE = [1, 2, 3, 4, 5, 6, 7, 8].map(k => `var(--grp-${k})`);
/** The colour a treatment group wears on every screen. It is worked out from the group's name alone, so it never depends on which other groups happen to be on screen. */
export function groupColor(group: string | null | undefined): string {
  if (!group) return 'var(--grp-8)';
  let h = 5381;
  for (const c of group.toLowerCase()) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return GROUP_PALETTE[h % GROUP_PALETTE.length];
}

/** An icon on a tint of its own colour. */
export const Badge = ({ icon, color, large }: { icon: IconName; color: string; large?: boolean }) => <span className={`badge${large ? ' lg' : ''}`} style={vars({ '--c': color })}><Icon name={icon} /></span>;

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map(([k, l]) => <button key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

/** How a figure moved against the period before it. An arrow and a number: the direction is not judged good or bad. */
export function Delta({ diff, text, tone }: { diff: number; text: string; tone?: string }) {
  return <span className="delta" style={tone ? vars({ '--d': tone }) : undefined}><span aria-hidden>{diff > 0 ? '▲' : diff < 0 ? '▼' : '•'}</span>{text}</span>;
}

export interface MiniPoint { date: string; v: number }

const DAYMS = 864e5;
/** Straight segments from reading to reading. Nothing is drawn that was not measured, and nothing is rounded off. */
const joined = (pts: [number, number][]) => pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');

/** What a line chart needs to stay true to its readings: where each one sits in time, which stretches are unbroken (a gap of several missing readings ends a stretch),
 *  and a running average for the trend. The average is over a window of days, is left out where the window holds too few readings, and is never carried across a gap. */
export function readings(points: MiniPoint[]) {
  const ts = points.map(p => t(p.date)), vs = points.map(p => p.v), n = points.length;
  const gaps = ts.slice(1).map((v, i) => v - ts[i]).sort((a, b) => a - b), usual = gaps.length ? gaps[gaps.length >> 1] : DAYMS;
  const runs: number[][] = [];
  ts.forEach((v, i) => { if (i === 0 || v - ts[i - 1] > usual * 3.5) runs.push([]); runs[runs.length - 1].push(i); });
  const spanDays = n ? (ts[n - 1] - ts[0]) / DAYMS : 0;
  let win = spanDays < 45 ? 0 : spanDays <= 200 ? 7 : spanDays <= 400 ? 14 : 30;
  if (usual / DAYMS * 2.5 > win) win = 0;   // readings every few days or less are shown as they are, not averaged
  const avg: (number | null)[] = vs.map(() => null);
  if (win) for (const r of runs) {
    let a = 0, b = 0, sum = 0;
    for (let k = 0; k < r.length; k++) {
      const i = r[k], half = (win / 2) * DAYMS;
      while (b < r.length && ts[r[b]] <= ts[i] + half) sum += vs[r[b++]];
      while (ts[r[a]] < ts[i] - half) sum -= vs[r[a++]];
      if (b - a >= Math.max(3, win / 3 / (usual / DAYMS))) avg[i] = sum / (b - a);
    }
  }
  /** The averaged stretches as lists of reading indexes, split wherever the average is missing. */
  const trend: number[][] = [];
  for (const r of runs) { let cur: number[] = []; for (const i of r) { if (avg[i] == null) { if (cur.length > 1) trend.push(cur); cur = []; } else cur.push(i); } if (cur.length > 1) trend.push(cur); }
  return { ts, vs, n, runs, win, avg, trend };
}

/** One measure over one period at tile size. Every reading sits at its own date and is joined to the next by a straight segment, with a dot on each when there is room.
 *  With enough readings a running average is drawn over them as the trend. Totals over a short period are one bar per day.
 *  Dashed guides mark the highest and lowest reading, and the reading under the pointer is named below. */
export function MiniChart({ points, kind, label, fmt, dateFmt }: { points: MiniPoint[]; kind: 'line' | 'bars'; label: string; fmt: (v: number) => string; dateFmt: (d: string) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const id = useId().replace(/:/g, '');
  const R = readings(points), { ts, vs, n } = R, win = kind === 'line' ? R.win : 0;
  const H = 84, top = Math.max(...vs), low = Math.min(...vs), base = kind === 'bars' ? 0 : low, span = top - base || 1;
  const t0 = ts[0], t1 = ts[n - 1] === t0 ? t0 + DAYMS : ts[n - 1];
  const x = (i: number) => (kind === 'bars' ? ((i + 0.5) / n) * w : n > 1 ? 3 + ((ts[i] - t0) / (t1 - t0)) * (w - 6) : w / 2), y = (v: number) => H - 3 - ((v - base) / span) * (H - 12);
  const at = hover ?? n - 1, bw = Math.max(1.5, w / n - (n > 20 ? 2 : 5));
  const pick = (e: React.MouseEvent) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; let best = 0; for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i; setHover(best); };
  return (
    <>
      <div ref={ref} className="plot" onMouseMove={pick} onMouseLeave={() => setHover(null)}>
        {w > 0 && n > 0 && (
          <svg width={w} height={H} role="img" aria-label={label}>
            <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--c)" stopOpacity="0.22" /><stop offset="1" stopColor="var(--c)" stopOpacity="0" /></linearGradient></defs>
            <line className="guide" x1={0} x2={w} y1={y(top)} y2={y(top)} />
            {kind === 'line' && top !== low && <line className="guide" x1={0} x2={w} y1={y(low)} y2={y(low)} />}
            {kind === 'bars'
              ? points.map((p, i) => <rect key={i} x={x(i) - bw / 2} width={bw} y={y(p.v)} height={Math.max(1, H - 3 - y(p.v))} rx={Math.min(3, bw / 2)} fill="var(--c)" opacity={i === at ? 1 : 0.38} />)
              : <>
                {R.runs.map((r, k) => r.length > 1 && <path key={'a' + k} d={`${joined(r.map(i => [x(i), y(vs[i])]))}L${x(r[r.length - 1])},${H}L${x(r[0])},${H}Z`} fill={`url(#${id})`} />)}
                {R.runs.map((r, k) => <path key={'d' + k} d={joined(r.map(i => [x(i), y(vs[i])]))} fill="none" stroke="var(--c)" strokeWidth={win ? 1 : 1.5} strokeOpacity={win ? 0.5 : 1} strokeLinejoin="round" />)}
                {win > 0 && R.trend.map((r, k) => <path key={'t' + k} d={joined(r.map(i => [x(i), y(R.avg[i]!)]))} fill="none" stroke="var(--c)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
                {n <= 45 && points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.v)} r="1.9" fill="var(--c)" />)}
                {hover != null && <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="var(--text-3)" strokeWidth="1" />}
                <circle cx={x(at)} cy={y(points[at].v)} r="4" fill="var(--c)" stroke="var(--card-solid)" strokeWidth="2" />
              </>}
          </svg>
        )}
      </div>
      {n > 0 && (
        <div className="axisrow">
          <span>{dateFmt(points[0].date)}</span>
          <span className="readout">{hover != null ? <><b>{fmt(points[at].v)}</b> · {dateFmt(points[at].date)}</> : kind === 'bars' ? <>highest {fmt(top)}</> : <>{fmt(low).split(' ')[0]} – {fmt(top)}</>}</span>
          <span>{dateFmt(points[n - 1].date)}</span>
        </div>
      )}
    </>
  );
}

/** One measure over a period at reading size: each reading at its date, joined by straight segments, with a dot on each when there is room, a labelled value axis and dates.
 *  Lines break where readings are missing; with enough readings a running average is drawn over them. The reading under the pointer is named below the chart. */
export function TraceChart({ points, height = 170, label, fmt, dateFmt }: { points: MiniPoint[]; height?: number; label: string; fmt: (v: number) => string; dateFmt: (d: string) => string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const RG = 46, B = 20, H = height, pw = Math.max(40, w - RG), R = readings(points), { ts, vs, n, win } = R;
  if (!n) return <div ref={ref} />;
  const from = ts[0], to = ts[n - 1] === ts[0] ? ts[0] + DAYMS : ts[n - 1];
  const lo = Math.min(...vs), hi = Math.max(...vs), pad = (hi - lo || 1) * 0.08;
  const x = (ms: number) => ((ms - from) / (to - from)) * pw, y = (v: number) => 6 + (1 - (v - (lo - pad)) / (hi - lo + 2 * pad || 1)) * (H - 12);
  const at = hover ?? n - 1;
  const pick = (e: React.MouseEvent) => { const px = e.clientX - e.currentTarget.getBoundingClientRect().left; let best = 0; for (let i = 1; i < n; i++) if (Math.abs(x(ts[i]) - px) < Math.abs(x(ts[best]) - px)) best = i; setHover(best); };
  return (
    <div className="trace">
      <div ref={ref} onMouseMove={pick} onMouseLeave={() => setHover(null)} style={{ cursor: 'crosshair' }}>
        {w > 0 && (
          <svg className="chart-svg" width={w} height={H + B} role="img" aria-label={label}>
            {[hi, (hi + lo) / 2, lo].map((v, i) => <g key={i}><line className="gridline" x1={0} x2={pw} y1={y(v)} y2={y(v)} /><text x={pw + 8} y={y(v)} dy="0.32em">{fmt(v).split(' ')[0]}</text></g>)}
            {timeTicks(from, to, pw).filter(k => x(k.t) > 16 && x(k.t) < pw - 16).map(k => <text key={k.t} x={x(k.t)} y={H + 15} textAnchor="middle">{k.label}</text>)}
            {R.runs.map((r, k) => <path key={'d' + k} d={joined(r.map(i => [x(ts[i]), y(vs[i])]))} fill="none" stroke="var(--c)" strokeWidth={win ? 1 : 1.5} strokeOpacity={win ? 0.55 : 1} strokeLinejoin="round" />)}
            {win > 0 && R.trend.map((r, k) => <path key={'t' + k} d={joined(r.map(i => [x(ts[i]), y(R.avg[i]!)]))} fill="none" stroke="var(--c)" strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />)}
            {n <= 130 && points.map((p, i) => <circle key={i} cx={x(ts[i])} cy={y(p.v)} r={n <= 45 ? 2.2 : 1.6} fill="var(--c)" />)}
            {hover != null && <line x1={x(ts[at])} x2={x(ts[at])} y1={0} y2={H} stroke="var(--text-3)" />}
            <circle cx={x(ts[at])} cy={y(points[at].v)} r="4.5" fill="var(--c)" stroke="var(--ring-bg, var(--card-solid))" strokeWidth="2" />
          </svg>
        )}
      </div>
      <div className="axisrow"><span>{dateFmt(points[0].date)}</span><span className="readout"><b>{fmt(points[at].v)}</b> · {dateFmt(points[at].date)}{hover == null ? ' · latest' : ''}{win ? ` · bold line: ${win}-day average` : ''}</span><span>{dateFmt(points[n - 1].date)}</span></div>
    </div>
  );
}

/** Where a result sits against the range printed on its report: the green stretch is the range, the dot is the result. */
export function RangeBar({ value, lo, hi, tone }: { value: number; lo: number | null; hi: number | null; tone: string }) {
  const a = lo ?? 0, b = hi ?? (Math.max(value, a) * 1.6 || 1), span = b - a || Math.abs(b) || 1;
  let d0 = Math.min(a, value) - span * 0.35, d1 = Math.max(b, value) + span * 0.35;
  if (a >= 0) d0 = Math.max(0, d0);
  d1 = Math.min(d1, b + span * 2.6); d0 = Math.max(d0, a - span * 2.6);
  const pct = (v: number) => Math.min(98, Math.max(2, ((v - d0) / (d1 - d0)) * 100));
  const left = lo == null ? 0 : pct(a), right = hi == null ? 100 : pct(b);
  return <div className="range" style={vars({ '--d': tone })}><span className="ok" style={{ left: `${left}%`, width: `${Math.max(2, right - left)}%` }} /><span className="dot" style={{ left: `${pct(value)}%` }} /></div>;
}

/** What the top bar always carries (search, theme, profile). The shell provides it; each screen's header shows it after its own controls. */
export const ToolsContext = createContext<React.ReactNode>(null);

/** A screen's header: its title, one line of facts, its own controls, then the shared tools. */
export function PageHead({ title, sub, children, className }: { title: React.ReactNode; sub?: React.ReactNode; children?: React.ReactNode; className?: string }) {
  const tools = useContext(ToolsContext);
  return (
    <div className={`topbar${className ? ' ' + className : ''}`}>
      <div><h1>{title}</h1>{sub && <p className="sub">{sub}</p>}</div>
      <div className="tools">{children}{tools}</div>
    </div>
  );
}
