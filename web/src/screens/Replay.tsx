import { useEffect, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtMonth, fmtNum } from '../lib/format';
import { href } from '../lib/router';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';
import { PageHead, Segmented } from '../components/ui';

type LabPt = [string, number, number | null, number | null, 'high' | 'low' | null];
interface Lab { id: string; label: string; group: string; unit: string | null; decimals: number | null; pts: LabPt[] }
interface Wear { id: string; label: string; group: string; unit: string | null; decimals: number | null; first: string; lo: number; hi: number; w: (number | null)[] }
interface ReplayData { start: string | null; weeks: number; labs: Lab[]; wear: Wear[]; draws: { date: string; out: number; n: number }[]; events: { date: string; category: string; title: string; reported: boolean }[]; birth: string | null }
type Speed = 'slow' | 'normal' | 'fast';

const WEEK = 7 * 864e5, MONTH = 30.44 * 864e5;
const ms = (d: string) => Date.parse(d.slice(0, 10) + 'T12:00:00Z');
const STEP: Record<Speed, number> = { slow: 340, normal: 170, fast: 68 };
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));
/** Where a result sits on its strip: the printed range fills the middle 40%, and results outside it approach the ends without ever leaving the strip. */
function rangePos(v: number, lo: number | null, hi: number | null) {
  let a = 0.3, b = 0.7;
  if (lo == null && hi == null) return 0.5;
  if (lo == null) { a = 0; lo = 0; } else if (hi == null) { b = 1; hi = lo * 2 || 1; }
  const z = (v - lo) / ((hi! - lo) || 1);
  if (z >= 0 && z <= 1) return a + z * (b - a);
  return z > 1 ? b + (1 - b) * (1 - 1 / (1 + (z - 1) * 1.3)) : a / (1 - z * 1.3);
}
const groups = <T extends { group: string }>(xs: T[]) => [...new Set(xs.map(x => x.group))].map(g => [g, xs.filter(x => x.group === g)] as [string, T[]]);

/** The record played through time: every lab result and device measure as it stood on the chosen date. */
export function Replay() {
  const { data } = useApi<ReplayData>('/api/replay');
  const [frame, setFrame] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>('normal');
  const last = (data?.weeks ?? 1) - 1, i = frame ?? last;
  useEffect(() => {
    if (!playing || !data) return;
    const id = setInterval(() => setFrame(f => { const n = (f ?? last) + 1; if (n >= last) { setPlaying(false); return last; } return n; }), STEP[speed]);
    return () => clearInterval(id);
  }, [playing, speed, data, last]);
  if (!data) return <><PageHead title="Replay" /><p className="muted">Loading…</p></>;
  if (!data.start || (!data.labs.length && !data.wear.length)) return <div className="page"><PageHead title="Replay" /><section className="surface empty">Nothing dated in this record to play through.</section></div>;

  const start = ms(data.start), T = start + i * WEEK, end = start + last * WEEK;
  const frameOf = (d: string) => clamp(Math.round((ms(d) - start) / WEEK), 0, last);
  const firstDraw = data.draws[0]?.date ?? data.labs.map(l => l.pts[0][0]).sort()[0];
  const play = () => { if (playing) { setPlaying(false); return; } if (i >= last) setFrame(firstDraw ? Math.max(0, frameOf(firstDraw) - 4) : 0); setPlaying(true); };
  const years = [...new Set([...data.draws.map(d => d.date.slice(0, 4)), ...data.events.map(e => e.date.slice(0, 4))])].sort();
  const story = data.events.filter(e => ms(e.date) <= T).slice(-4).reverse();
  const at = data.labs.map(l => { let k = -1; for (let j = 0; j < l.pts.length && ms(l.pts[j][0]) <= T; j++) k = j; return k; });
  const seen = at.filter(k => k >= 0).length, out = data.labs.filter((l, j) => at[j] >= 0 && l.pts[at[j]][4]).length;
  const age = data.birth ? Math.floor((T - ms(data.birth)) / (365.25 * 864e5)) : null;

  return (
    <div className="page">
      <PageHead title="Replay" sub={`${fmtDate(data.start)} – ${fmtDate(end)}`} />

      <section className="surface rp-top">
        <div className="rp-head">
          <div>
            <div className="rp-date">{fmtMonth(T)}{age != null && age >= 0 && <small>Age {age}</small>}</div>
            <div className="rp-flag">{seen ? <><b>{out}</b> of {seen} tests outside range at their last result</> : 'No lab results yet'}</div>
          </div>
          <div className="rp-story" aria-live="off">
            {story.length ? story.map((e, k) => <div key={e.date + e.title} style={{ opacity: 1 - k * 0.22 }}><span>{fmtMonth(e.date)}</span><b>{e.title}</b></div>) : <div><span>Nothing on record yet</span></div>}
          </div>
        </div>
        <div className="rp-ctl">
          <button className="chipbtn" onClick={play} aria-pressed={playing}>{playing ? '❚❚ Pause' : '▶ Play'}</button>
          <Segmented label="Speed" value={speed} options={[['slow', 'Slow'], ['normal', 'Normal'], ['fast', 'Fast']]} onChange={setSpeed} />
          <select className="chipbtn" aria-label="Jump to a year" value="" onChange={e => { if (!e.target.value) return; setPlaying(false); setFrame(e.target.value === 'latest' ? last : frameOf(e.target.value + '-01-01')); }}>
            <option value="">Jump to…</option>{years.map(y => <option key={y} value={y}>{y}</option>)}<option value="latest">Latest</option>
          </select>
        </div>
        <div className="rp-ticks" aria-hidden>
          {data.events.map((e, k) => <i key={'e' + k} style={{ left: `${((ms(e.date) - start) / (end - start || 1)) * 100}%` }} />)}
          {data.draws.map(d => <i key={d.date} className="lab" style={{ left: `${((ms(d.date) - start) / (end - start || 1)) * 100}%` }} />)}
        </div>
        <input className="rp-range" type="range" min={0} max={last} value={i} onChange={e => { setPlaying(false); setFrame(+e.target.value); }} aria-label="Date" aria-valuetext={fmtDate(T)} />
        <div className="legend rp-legend"><span><i className="swatch" style={{ background: 'var(--c-lab)' }} />Lab visit</span><span><i className="swatch" style={{ background: 'var(--text-3)' }} />Event on the timeline</span></div>
      </section>

      <div className="rp-cols">
        {data.labs.length > 0 && (
          <section className="surface">
            <div className="surface-head"><h2>Lab results</h2><div className="legend" style={{ margin: 0 }}><span><i className="rp-key band" />Range on the report</span><span><i className="rp-key dot" />In range</span><span><i className="rp-key dot out" />Outside</span></div></div>
            <div className="rp-rows">
              {groups(data.labs).map(([g, rows]) => (
                <div key={g} className="rp-group">
                  <h3>{g}</h3>
                  {rows.map(l => {
                    const k = at[data.labs.indexOf(l)], p = k >= 0 ? l.pts[k] : null, months = p ? (T - ms(p[0])) / MONTH : 0;
                    return (
                      <div key={l.id} className="rp-row">
                        <a href={href('/compare', { m: l.id, r: 'all' })} title={l.label}>{l.label}</a>
                        <div className="rp-strip">
                          {p && (p[2] != null || p[3] != null) && <span className="band" style={{ left: p[2] == null ? 0 : '30%', right: p[3] == null ? 0 : '30%' }} />}
                          {p && [2, 1].map(b => { const q = l.pts[k - b]; return q && <span key={b} className="dot ghost" style={{ left: `${rangePos(q[1], q[2], q[3]) * 100}%` }} />; })}
                          {p && <span className={`dot${p[4] ? ' out' : ''}`} style={{ left: `${rangePos(p[1], p[2], p[3]) * 100}%`, opacity: clamp(1 - months / 30, 0.3, 1) }} />}
                        </div>
                        <span className="rp-val" title={p ? `${fmtDate(p[0])}${l.unit ? ` · ${l.unit}` : ''}` : undefined}>{p ? <>{fmtNum(p[1], l.decimals ?? undefined)}{months >= 12 && <small>{Math.round(months)} mo</small>}</> : <small>not yet</small>}</span>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="rp-side">
          {data.wear.length > 0 && (
            <section className="surface">
              <div className="surface-head"><h2>Body and devices</h2><span>28-day average, between its own lowest and highest</span></div>
              <div className="rp-rows">
                {groups(data.wear).map(([g, rows]) => (
                  <div key={g} className="rp-group">
                    <h3>{g}</h3>
                    {rows.map(m => {
                      const v = m.w[i], before = ms(m.first) > T;
                      return (
                        <div key={m.id} className="rp-row">
                          <a href={href('/compare', { m: m.id, r: 'all' })} title={m.label}>{m.label}</a>
                          <div className="rp-strip">{v != null && <span className="dot wear" style={{ left: `${clamp((v - m.lo) / ((m.hi - m.lo) || 1), 0, 1) * 100}%` }} />}</div>
                          <span className="rp-val" title={m.unit ?? undefined}>{v != null ? fmtNum(v, m.decimals ?? undefined) : <small>{before ? 'not yet' : 'no data'}</small>}</span>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </section>
          )}
          {data.draws.length > 1 && <section className="surface"><Draws draws={data.draws} T={T} to={end} /></section>}
          {data.wear.length > 0 && <section className="surface"><Paths wear={groups(data.wear).map(([, rows]) => rows[0])} i={i} start={start} /></section>}
        </div>
      </div>
    </div>
  );
}

/** Results outside their range at each lab visit; visits after the chosen date are greyed. */
function Draws({ draws, T, to }: { draws: ReplayData['draws']; T: number; to: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const H = 96, from = ms(draws[0].date) - 60 * 864e5, top = Math.max(...draws.map(d => d.out), 1);
  const x = (t: number) => 8 + ((t - from) / (to - from || 1)) * Math.max(40, w - 16), y = (n: number) => H - 22 - (n / top) * (H - 40);
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>Results outside range, visit by visit</h2></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H} role="img" aria-label={`Number of lab results outside their range at each of ${draws.length} lab visits`}>
          {draws.map(d => { const on = ms(d.date) <= T; return (
            <g key={d.date}><title>{`${fmtDate(d.date)}: ${d.out} of ${d.n} outside range`}</title>
              <line x1={x(ms(d.date))} x2={x(ms(d.date))} y1={H - 22} y2={y(d.out)} stroke={on ? 'var(--c-lab)' : 'var(--line)'} strokeWidth={6} strokeLinecap="round" />
              {on && <text x={x(ms(d.date))} y={y(d.out) - 6} textAnchor="middle">{d.out}</text>}
            </g>
          ); })}
          {timeTicks(from, to, w - 16).filter(k => x(k.t) > 20 && x(k.t) < w - 20).map(k => <text key={k.t} x={x(k.t)} y={H - 4} textAnchor="middle">{k.label}</text>)}
        </svg>
      )}
    </div>
  );
}

/** One measure from each group as a line that grows with the date. */
function Paths({ wear, i, start }: { wear: Wear[]; i: number; start: number }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const L = 150, R = 104, H = 44, n = wear[0]?.w.length ?? 1;
  const from = Math.min(...wear.map(m => { const k = m.w.findIndex(v => v != null); return k < 0 ? n : k; }));
  const x = (k: number) => L + ((k - from) / Math.max(1, n - 1 - from)) * Math.max(40, w - L - R);
  const path = (m: Wear, upTo: number) => { let d = '', open = false; const y = (v: number) => H - 6 - ((v - m.lo) / ((m.hi - m.lo) || 1)) * (H - 12); for (let k = from; k <= upTo; k++) { const v = m.w[k]; if (v == null) { open = false; continue; } d += `${open ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`; open = true; } return d; };
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>Path so far</h2><span>{fmtMonth(start + from * WEEK)} – {fmtMonth(start + i * WEEK)}</span></div>
      {w > 0 && wear.map(m => {
        const v = m.w[i], y = v != null ? H - 6 - ((v - m.lo) / ((m.hi - m.lo) || 1)) * (H - 12) : null;
        return (
          <svg key={m.id} className="chart-svg rp-path" width={w} height={H} role="img" aria-label={`${m.label} from its first reading to ${fmtMonth(start + i * WEEK)}`}>
            <text x={0} y={H / 2} dy="0.32em" className="name">{m.label}</text>
            <path d={path(m, n - 1)} fill="none" stroke="var(--line)" strokeWidth={1.2} />
            {i >= from && <path d={path(m, i)} fill="none" stroke="var(--brand)" strokeWidth={2} strokeLinejoin="round" />}
            {y != null && <circle cx={x(i)} cy={y} r={3.5} fill="var(--brand)" />}
            <text x={w} y={H / 2} dy="0.32em" textAnchor="end" className="val">{v != null ? `${fmtNum(v, m.decimals ?? undefined)}${m.unit ? ` ${m.unit}` : ''}` : ''}</text>
          </svg>
        );
      })}
    </div>
  );
}
