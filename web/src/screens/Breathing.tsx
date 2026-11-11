import { useEffect, useMemo, useState, type PointerEvent } from 'react';
import { useApi } from '../lib/api';
import { fmtNum } from '../lib/format';
import { useWidth } from '../charts/useWidth';
import { Segmented } from '../components/ui';

interface Session { t: number; seconds: number; hz: number; lo: number[]; hi: number[]; press: number[] }
interface Flag { end: number; seconds: number; type: string }
interface NightBreath { d: string; bucket: number; sessions: Session[]; events: Flag[] }
interface Part { t: number; hz: number; flow: number[]; press: number[] }
interface WindowData { d: string; from: number; to: number; parts: Part[] }

const KINDS: Record<string, { label: string; color: string }> = {
  'Central Apnea': { label: 'Central apnea', color: 'var(--c-sleep)' },
  'Obstructive Apnea': { label: 'Obstructive apnea', color: 'var(--c-heart)' },
  'Hypopnea': { label: 'Hypopnea', color: 'var(--c-body)' },
  'Apnea': { label: 'Apnea, kind not recorded', color: 'var(--text-2)' },
  'Arousal': { label: 'Arousal', color: 'var(--c-air)' },
};
const kind = (type: string) => KINDS[type] ?? { label: type, color: 'var(--text-3)' };
const LENGTHS: [string, string][] = [['60', '1 min'], ['120', '2 min'], ['300', '5 min'], ['600', '10 min']];
/** Seconds after noon -> clock time. */
const clock = (s: number, withSeconds = false) => {
  const h = (12 + Math.floor(s / 3600)) % 24, m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}${withSeconds ? ':' + String(ss).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
};

/** A night's breathing as the machine recorded it: the whole night at a glance, and any stretch of it sample by sample. */
export function Breathing({ d }: { d: string }) {
  const { data } = useApi<NightBreath>(`/api/sleep/breath?d=${d}`);
  // the view measures its own width when it appears, so it is only put on the page once there is a recording to show
  return data && data.d === d && data.sessions.length > 0 ? <View d={d} night={data} /> : null;
}

function View({ d, night }: { d: string; night: NightBreath }) {
  const [len, setLen] = useState(120);
  const [t, setT] = useState<number | null>(null);
  const [ref, w] = useWidth<HTMLDivElement>();
  const flags = night.events;
  const bounds = useMemo(() => [Math.min(...night.sessions.map(s => s.t)), Math.max(...night.sessions.map(s => s.t + s.seconds))], [night]);
  // start on the first flagged event, a third of the way into the window, or at the start of the recording
  useEffect(() => { setT(flags.length ? flags[0].end - flags[0].seconds - len / 3 : bounds[0]); }, [night]);
  const from = t == null ? bounds[0] : Math.round(Math.min(Math.max(t, bounds[0]), Math.max(bounds[0], bounds[1] - len)));
  const { data: win } = useApi<WindowData>(t != null ? `/api/sleep/breath/window?d=${d}&t=${from}&len=${len}` : null);

  const R = 46, pw = Math.max(60, w - R);
  const amp = Math.max(0.2, ...night.sessions.flatMap(s => [Math.max(...s.hi), -Math.min(...s.lo)]));
  const goTo = (start: number) => setT(start);
  const before = [...flags].reverse().find(e => e.end - e.seconds - len / 3 < from - 1), after = flags.find(e => e.end - e.seconds - len / 3 > from + 1);
  const counts = new Map<string, number>(); for (const e of flags) counts.set(e.type, (counts.get(e.type) ?? 0) + 1);

  // the night at a glance
  const OH = 96, ox = (s: number) => ((s - bounds[0]) / (bounds[1] - bounds[0])) * pw, oy = (val: number) => 22 + (1 - (val + amp) / (2 * amp)) * (OH - 30);
  const hourTicks: number[] = []; for (let s = Math.ceil(bounds[0] / 3600) * 3600; s <= bounds[1]; s += 3600) hourTicks.push(s);
  const pick = (e: PointerEvent<SVGSVGElement>) => { const b = e.currentTarget.getBoundingClientRect(); goTo(bounds[0] + ((e.clientX - b.left) / pw) * (bounds[1] - bounds[0]) - len / 2); };

  // the stretch in detail
  const FH = 210, PH = 64, to = from + len, x = (s: number) => ((s - from) / len) * pw;
  const fy = (val: number) => 10 + (1 - (val + amp) / (2 * amp)) * (FH - 20);
  const parts = win && win.d === d && Math.abs(win.from - from) < 0.5 ? win.parts : [];
  const pressAll = parts.flatMap(p => p.press), pLo = pressAll.length ? Math.min(...pressAll) : 0, pHi = pressAll.length ? Math.max(...pressAll) : 1;
  const py = (val: number) => 8 + (1 - (val - pLo) / (pHi - pLo || 1)) * (PH - 16);
  const trace = (p: Part, vals: number[], y: (v: number) => number) => { let dd = ''; for (let i = 0; i < vals.length; i++) dd += `${i ? 'L' : 'M'}${x(p.t + i / p.hz).toFixed(1)} ${y(vals[i]).toFixed(1)}`; return dd; };
  const step = len <= 60 ? 10 : len <= 120 ? 20 : len <= 300 ? 60 : 120;
  const ticks: number[] = []; for (let s = Math.ceil(from / step) * step; s <= to; s += step) ticks.push(s);
  const inView = flags.filter(e => e.end > from && e.end - e.seconds < to);

  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Breathing, breath by breath</h2>
        <div className="legend" style={{ margin: 0 }}>{[...counts].map(([type, n]) => <span key={type}><i className="swatch" style={{ background: kind(type).color }} />{kind(type).label} · {n}</span>)}</div>
      </div>
      <div ref={ref} className="br">
        {w > 0 && (
          <svg className="chart-svg br-night" width={w} height={OH + 18} role="img" aria-label="Airflow through the whole night, with the events the machine flagged. Click to look at a moment." onPointerDown={pick}>
            <line className="gridline" x1={0} x2={pw} y1={oy(0)} y2={oy(0)} />
            {night.sessions.map((s, k) => {
              let top = '', bottom = '';
              for (let i = 0; i < s.hi.length; i++) { const px = ox(s.t + (i + 0.5) * night.bucket).toFixed(1); top += `${i ? 'L' : 'M'}${px} ${oy(s.hi[i]).toFixed(1)}`; bottom = `L${px} ${oy(s.lo[i]).toFixed(1)}` + bottom; }
              return <path key={k} className="br-env" d={top + bottom + 'Z'} />;
            })}
            {flags.map((e, i) => <rect key={i} x={ox(e.end - e.seconds)} y={6} width={Math.max(2, ox(e.end) - ox(e.end - e.seconds))} height={10} rx={1} fill={kind(e.type).color} />)}
            <rect className="br-window" x={ox(from)} y={2} width={Math.max(3, ox(to) - ox(from))} height={OH - 4} rx={3} />
            {hourTicks.map(s => <text key={s} x={ox(s)} y={OH + 13} textAnchor="middle">{clock(s)}</text>)}
          </svg>
        )}
        <div className="workbar br-bar">
          <div className="pager">
            <button className="chipbtn" disabled={!before} onClick={() => before && goTo(before.end - before.seconds - len / 3)}>‹ Previous event</button>
            <button className="chipbtn" disabled={!after} onClick={() => after && goTo(after.end - after.seconds - len / 3)}>Next event ›</button>
            <span><b>{clock(from, true)}</b> – {clock(to, true)}</span>
          </div>
          <div className="pager">
            <button className="chipbtn" disabled={from <= bounds[0]} onClick={() => goTo(from - len / 2)} aria-label="Earlier">←</button>
            <button className="chipbtn" disabled={to >= bounds[1]} onClick={() => goTo(from + len / 2)} aria-label="Later">→</button>
            <Segmented label="Length shown" value={String(len)} options={LENGTHS} onChange={v => { const mid = from + len / 2; setLen(+v); setT(mid - +v / 2); }} />
          </div>
        </div>
        {w > 0 && (
          <>
            <div className="wk-lane-head" style={{ ['--c' as string]: 'var(--br-flow)' }}><b>Airflow</b><span>L/s · breathing in is up · 25 readings a second</span></div>
            <svg className="chart-svg" width={w} height={FH} role="img" aria-label={`Airflow from ${clock(from, true)} to ${clock(to, true)}`}>
              {inView.map((e, i) => (
                <g key={i}>
                  <rect x={Math.max(0, x(e.end - e.seconds))} y={0} width={Math.max(2, Math.min(pw, x(e.end)) - Math.max(0, x(e.end - e.seconds)))} height={FH} fill={kind(e.type).color} opacity={0.14} />
                  <rect x={Math.max(0, x(e.end - e.seconds))} y={0} width={Math.max(2, Math.min(pw, x(e.end)) - Math.max(0, x(e.end - e.seconds)))} height={4} fill={kind(e.type).color} />
                  <text className="br-flag" x={Math.max(4, x(e.end - e.seconds) + 4)} y={18}>{kind(e.type).label} · {fmtNum(e.seconds, 0)} s</text>
                </g>
              ))}
              {[-amp, 0, amp].map(val => <g key={val}><line className="gridline" x1={0} x2={pw} y1={fy(val)} y2={fy(val)} /><text x={pw + 8} y={fy(val)} dy="0.32em">{fmtNum(val, 1)}</text></g>)}
              {parts.map((p, i) => <path key={i} d={trace(p, p.flow, fy)} fill="none" stroke="var(--br-flow)" strokeWidth={1.4} strokeLinejoin="round" />)}
            </svg>
            <div className="wk-lane-head" style={{ ['--c' as string]: 'var(--br-press)' }}><b>Mask pressure</b><span>cmH₂O</span></div>
            <svg className="chart-svg" width={w} height={PH + 18} role="img" aria-label={`Mask pressure from ${clock(from, true)} to ${clock(to, true)}`}>
              {pressAll.length > 0 && [pLo, pHi].map((val, i) => <g key={i}><line className="gridline" x1={0} x2={pw} y1={py(val)} y2={py(val)} /><text x={pw + 8} y={py(val)} dy="0.32em">{fmtNum(val, 1)}</text></g>)}
              {parts.map((p, i) => <path key={i} d={trace(p, p.press, py)} fill="none" stroke="var(--br-press)" strokeWidth={1.4} strokeLinejoin="round" />)}
              {ticks.map(s => <text key={s} x={x(s)} y={PH + 14} textAnchor="middle">{clock(s, true)}</text>)}
            </svg>
            {parts.length === 0 && win && <p className="muted small">The machine was not recording in this stretch.</p>}
          </>
        )}
      </div>
    </section>
  );
}
