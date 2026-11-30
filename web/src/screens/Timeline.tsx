import { useEffect, useMemo, useRef, useState } from 'react';
import { DAY, fmtDate, fmtMonth, fmtShort, go, href, iso, PageHead, t, timeTicks, useApi, useWidth, type Route } from 'vault-kit/ui';
import type { Spans, Treatment } from '../lib/api';
import { BasisIcon } from '../components/Basis';
import { DocLink } from '../components/DocPanel';

interface Raw { date: string; kind: string; title: string; text: string | null; file?: string | null; reported: number }
interface Item extends Raw { t: number; g: number; key: string }
type Win = { from: number; to: number };

// eight groups at most, in a fixed order, so each keeps its colour and its lane whatever is filtered
const GROUPS: { key: string; label: string; kinds: string[] }[] = [
  { key: 'visits', label: 'Visits', kinds: ['visit'] },
  { key: 'labs', label: 'Tests and labs', kinds: ['lab'] },
  { key: 'imaging', label: 'Imaging', kinds: ['imaging'] },
  { key: 'meds', label: 'Medications', kinds: ['medication', 'treatment'] },
  { key: 'health', label: 'Diagnoses and events', kinds: ['diagnosis', 'illness', 'injury', 'procedure', 'other'] },
  { key: 'sleep', label: 'Sleep', kinds: ['sleep'] },
  { key: 'docs', label: 'Other documents', kinds: ['document'] },
  { key: 'paper', label: 'Insurance and invoices', kinds: ['paperwork'] },
];
// each kind of entry wears the colour of the part of the record it belongs to, deepened so small marks hold on a light card
const deep = (c: string) => `color-mix(in srgb, var(${c}) 82%, var(--text))`;
const SLOTS = [deep('--c-move'), deep('--c-lab'), deep('--c-air'), deep('--c-body'), deep('--c-heart'), deep('--c-sleep'), 'var(--text-2)', 'var(--text-3)'];
const groupOf = (kind: string) => GROUPS.findIndex(g => g.kinds.includes(kind));
const WEEKDAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const PRESETS: [string, string, number | null][] = [['1y', '1 year', 365], ['2y', '2 years', 730], ['5y', '5 years', 1826], ['all', 'All', null]];
const nf = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === 'entry' ? 'entries' : w + 's'}`;
const period = (w: Win) => (fmtMonth(w.from) === fmtMonth(w.to) ? fmtMonth(w.from) : `${fmtMonth(w.from)} – ${fmtMonth(w.to)}`);

export function Timeline({ route }: { route: Route }) {
  const { data } = useApi<Raw[]>('/api/timeline');
  const { data: spans } = useApi<Spans>('/api/spans');
  const [on, setOn] = useState<Set<string>>(() => new Set(GROUPS.filter(g => g.key !== 'paper').map(g => g.key)));
  const [basis, setBasis] = useState<'all' | 'doc' | 'rep'>('all');
  const [q, setQ] = useState('');
  const [newest, setNewest] = useState(true);
  const [sel, setSel] = useState<string | null>(null);

  const all = useMemo<Item[]>(() => (data ?? []).map(it => ({ ...it, t: t(it.date), g: groupOf(it.kind), key: `${it.date}|${it.kind}|${it.title}` })).filter(it => it.g >= 0).sort((a, b) => a.t - b.t), [data]);
  const ext = useMemo<Win>(() => (all.length ? { from: all[0].t - 20 * DAY, to: all[all.length - 1].t + 7 * DAY } : { from: Date.now() - 365 * DAY, to: Date.now() }), [all]);
  const [win, setWinState] = useState<Win | null>(null);
  // the period in view lives in the URL, so a link or the back button returns to the same stretch of time
  useEffect(() => {
    if (!all.length) return;
    const f = route.q.get('from'), to = route.q.get('to');
    setWinState(f && to ? { from: t(f), to: t(to) } : { from: Math.max(ext.from, ext.to - 730 * DAY), to: ext.to });
  }, [all.length, ext, route.q]);
  const setWin = (w: Win, commit = true) => {
    const span = Math.min(ext.to - ext.from, Math.max(20 * DAY, w.to - w.from));
    const from = Math.min(Math.max(w.from, ext.from), ext.to - span), next = { from, to: from + span };
    setWinState(next);
    if (commit) go('/timeline', { from: iso(next.from), to: iso(next.to) }, true);
  };

  const items = useMemo(() => {
    const qq = nf(q.trim());
    return all.filter(it => on.has(GROUPS[it.g].key) && (basis === 'all' || (basis === 'rep') === !!it.reported) && (!qq || nf(`${it.title} ${it.text ?? ''}`).includes(qq)));
  }, [all, on, basis, q]);

  if (!data) return <><PageHead title="Timeline" /><p className="muted">Loading…</p></>;
  if (!all.length) return <div className="page"><PageHead title="Timeline" /><section className="surface empty">Nothing dated in this record.</section></div>;
  if (!win) return <><PageHead title="Timeline" /><p className="muted">Loading…</p></>;
  const inView = items.filter(it => it.t >= win.from && it.t <= win.to);
  const picked = sel ? items.find(it => it.key === sel) ?? null : null;
  const present = new Set(all.map(it => it.g));   // a kind of entry this record has none of gets no lane and no switch
  const lanes = GROUPS.map((g, i) => ({ ...g, i })).filter(g => on.has(g.key) && present.has(g.i));
  const toggle = (k: string) => setOn(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const pick = (it: Item | null) => {
    setSel(it?.key ?? null);
    if (it && (it.t < win.from || it.t > win.to)) { const half = (win.to - win.from) / 2; setWin({ from: it.t - half, to: it.t + half }); }
  };
  const span = win.to - win.from;
  const preset = PRESETS.find(p => (p[2] == null ? span >= ext.to - ext.from - DAY : Math.abs(span - p[2] * DAY) < 2 * DAY && Math.abs(win.to - ext.to) < 2 * DAY))?.[0];

  return (
    <div className="page">
      <PageHead title="Timeline" sub={<>{plural(all.length, 'entry')} · {fmtMonth(all[0].t)} – {fmtMonth(all[all.length - 1].t)}</>}>
        <div className="toolbar" style={{ margin: 0 }}>
          <input className="textfield" type="search" placeholder="Search entries" value={q} onChange={e => setQ(e.target.value)} style={{ width: 200 }} aria-label="Search entries" />
          <div className="segmented" role="group" aria-label="How it is known">
            {([['all', 'All'], ['doc', 'Documented'], ['rep', 'You said']] as const).map(([k, l]) => <button key={k} aria-pressed={basis === k} onClick={() => setBasis(k)}>{l}</button>)}
          </div>
        </div>
      </PageHead>

      <section className="surface tl-stage">
        <div className="tl-top">
          <div>
            <div className="tl-period">{period(win)}</div>
            <div className="small muted">{plural(inView.length, 'entry')} in view{q.trim() || basis !== 'all' ? ` · ${items.length} of ${all.length} match` : ''}</div>
          </div>
          <div className="tl-nav">
            <button className="chipbtn" onClick={() => setWin({ from: win.from - span / 2, to: win.to - span / 2 })} disabled={win.from <= ext.from + DAY} aria-label="Earlier">←</button>
            <button className="chipbtn" onClick={() => setWin({ from: win.from + span / 2, to: win.to + span / 2 })} disabled={win.to >= ext.to - DAY} aria-label="Later">→</button>
            <div className="segmented" role="group" aria-label="Length of the period">
              {PRESETS.map(([id, l, d]) => <button key={id} aria-pressed={preset === id} onClick={() => setWin(d == null ? ext : { from: ext.to - d * DAY, to: ext.to })}>{l}</button>)}
            </div>
          </div>
        </div>
        <Scrubber items={items} ext={ext} win={win} onWin={setWin} />
        <Lanes lanes={lanes} items={inView} counts={GROUPS.map((_, i) => inView.filter(it => it.g === i).length)} win={win} ext={ext} picked={picked} onPick={pick} onWin={setWin} />
        <div className="tl-kinds" role="group" aria-label="Kinds of entry shown">
          {GROUPS.map((g, i) => !present.has(i) ? null : (
            <button key={g.key} className="tl-kind" aria-pressed={on.has(g.key)} onClick={() => toggle(g.key)}>
              <i style={{ background: on.has(g.key) ? SLOTS[i] : 'transparent', boxShadow: on.has(g.key) ? 'none' : 'inset 0 0 0 1.5px var(--axis)' }} />{g.label}<span className="muted num">{all.filter(it => it.g === i).length}</span>
            </button>
          ))}
        </div>
      </section>

      <div className="grid tl-split">
        <section className="surface tl-list">
          <div className="surface-head" style={{ alignItems: 'center' }}>
            <h2>Entries <span className="small muted" style={{ fontWeight: 500 }}>{inView.length}</span></h2>
            <div className="segmented" role="group" aria-label="Order"><button aria-pressed={newest} onClick={() => setNewest(true)}>Newest first</button><button aria-pressed={!newest} onClick={() => setNewest(false)}>Oldest first</button></div>
          </div>
          <Entries items={newest ? [...inView].reverse() : inView} picked={picked} onPick={pick} />
          {!inView.length && <div className="empty">Nothing in this period{items.length ? '.' : ' matches the filters.'}</div>}
        </section>
        <aside className="tl-side">
          {picked ? <Detail it={picked} items={items} treatments={spans?.treatments ?? []} onPick={pick} onClose={() => setSel(null)} />
            : <Overview inView={inView} items={items} win={win} onWin={setWin} />}
        </aside>
      </div>
    </div>
  );
}

/** The whole record in one strip. The framed part is the period in view: drag it, drag its edges, or click anywhere to move there. */
function Scrubber({ items, ext, win, onWin }: { items: Item[]; ext: Win; win: Win; onWin: (w: Win, commit?: boolean) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const drag = useRef<{ mode: 'move' | 'l' | 'r'; x0: number; w0: Win } | null>(null);
  const live = useRef(win); live.current = win;
  const H = 44, x = (ms: number) => ((ms - ext.from) / (ext.to - ext.from)) * w, inv = (px: number) => ext.from + (px / w) * (ext.to - ext.from);
  const months = useMemo(() => { const m = new Map<string, number>(); for (const it of items) m.set(it.date.slice(0, 7), (m.get(it.date.slice(0, 7)) ?? 0) + 1); return m; }, [items]);
  const max = Math.max(1, ...months.values()), bw = Math.max(2, (30.4 * DAY / (ext.to - ext.from)) * w - 1.5);
  const x0 = x(win.from), x1 = x(win.to);
  const down = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    let mode: 'move' | 'l' | 'r' = 'move', w0 = win;
    if (Math.abs(px - x0) <= 7) mode = 'l'; else if (Math.abs(px - x1) <= 7) mode = 'r';
    else if (px < x0 || px > x1) { const half = (win.to - win.from) / 2; w0 = { from: inv(px) - half, to: inv(px) + half }; onWin(w0, false); }
    drag.current = { mode, x0: px, w0 }; e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current; if (!d) return;
    const dt = ((e.clientX - e.currentTarget.getBoundingClientRect().left - d.x0) / w) * (ext.to - ext.from);
    if (d.mode === 'move') onWin({ from: d.w0.from + dt, to: d.w0.to + dt }, false);
    else if (d.mode === 'l') onWin({ from: Math.min(Math.max(ext.from, d.w0.from + dt), d.w0.to - 20 * DAY), to: d.w0.to }, false);
    else { const to = Math.min(ext.to, Math.max(d.w0.to + dt, d.w0.from + 20 * DAY)); onWin({ from: to - (to - d.w0.from), to }, false); }
  };
  const up = () => { if (drag.current) { drag.current = null; onWin(live.current, true); } };
  const years: number[] = []; for (let y = new Date(ext.from).getUTCFullYear() + 1; Date.UTC(y, 0, 1) < ext.to; y++) years.push(y);
  return (
    <div ref={ref} className="tl-scrub">
      {w > 0 && (
        <svg width={w} height={H + 18} role="img" aria-label="Entries per month across the whole record, with the period in view framed" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} style={{ touchAction: 'none', display: 'block' }}>
          {years.map(y => <g key={y}><line x1={x(Date.UTC(y, 0, 1))} x2={x(Date.UTC(y, 0, 1))} y1={0} y2={H + 4} stroke="var(--grid)" /><text x={x(Date.UTC(y, 0, 1)) + 5} y={H + 15} className="tl-tick">{y}</text></g>)}
          {[...months].map(([m, n]) => { const mt = Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 15), h = Math.max(2, (n / max) * (H - 8)), inside = mt >= win.from && mt <= win.to;
            return <rect key={m} x={x(mt) - bw / 2} y={H - h} width={bw} height={h} rx={Math.min(2, bw / 2)} fill={inside ? 'var(--ink-2)' : 'var(--axis)'} />; })}
          <line x1={0} x2={w} y1={H + 0.5} y2={H + 0.5} stroke="var(--axis)" />
          <rect x={x0} y={1} width={Math.max(4, x1 - x0)} height={H + 2} rx={5} fill="var(--accent-wash)" stroke="var(--accent)" strokeWidth={1.5} style={{ cursor: 'grab' }} />
          {[x0, x1].map((p, i) => <g key={i} style={{ cursor: 'ew-resize' }}><rect x={p - 7} y={0} width={14} height={H + 4} fill="transparent" /><rect x={p - 2} y={H / 2 - 8} width={4} height={18} rx={2} fill="var(--accent)" /></g>)}
        </svg>
      )}
    </div>
  );
}

interface Mark { x: number; items: Item[] }

/** One lane per kind of entry for the period in view. A filled mark is documented, an outlined one is something you said; a number is several entries close together. */
function Lanes({ lanes, items, counts, win, ext, picked, onPick, onWin }: {
  lanes: { key: string; label: string; i: number }[]; items: Item[]; counts: number[]; win: Win; ext: Win; picked: Item | null; onPick: (it: Item | null) => void; onWin: (w: Win) => void;
}) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ m: Mark; x: number; y: number } | null>(null);
  const [band, setBand] = useState<[number, number] | null>(null);
  const start = useRef<number | null>(null);
  const L = w < 640 ? 118 : 190, R = 14, LH = 38, pw = Math.max(60, w - L - R), H = lanes.length * LH;
  const x = (ms: number) => L + ((ms - win.from) / (win.to - win.from)) * pw, inv = (px: number) => win.from + ((px - L) / pw) * (win.to - win.from);
  const ticks = timeTicks(win.from, win.to, pw).filter(k => k.t > win.from && k.t < win.to);
  // entries too close to draw apart are merged into one numbered mark; merging repeats until no two marks touch
  const marks = useMemo(() => lanes.map(g => {
    const half = (n: number) => (n > 1 ? 10 + String(n).length * 3.5 : 6.5);
    let out: Mark[] = items.filter(it => it.g === g.i).map(it => ({ x: x(it.t), items: [it] }));
    for (let merged = true; merged;) {
      merged = false;
      const next: Mark[] = [];
      for (const m of out) {
        const a = next[next.length - 1];
        if (a && m.x - a.x < half(a.items.length) + half(m.items.length) + 3) { a.items = [...a.items, ...m.items]; a.x = a.items.reduce((sum, it) => sum + x(it.t), 0) / a.items.length; merged = true; } else next.push({ ...m });
      }
      out = next;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [lanes, items, win.from, win.to, pw, L]);
  const open = (m: Mark) => {
    const a = m.items[0].t, b = m.items[m.items.length - 1].t;
    if (m.items.length === 1 || b - a < 3 * DAY) onPick(m.items[0]);
    else { const pad = Math.max(20 * DAY, (b - a) * 0.6); onWin({ from: a - pad, to: b + pad }); }
  };
  const px = (e: React.PointerEvent) => e.clientX - (e.currentTarget as Element).getBoundingClientRect().left;
  return (
    <div ref={ref} className="tl-lanes">
      {w > 0 && (
        <svg width={w} height={H + 26} role="img" aria-label="Entries in the period in view, one lane per kind" style={{ display: 'block', touchAction: 'pan-y' }} onMouseLeave={() => setTip(null)}>
          {lanes.map((g, r) => (
            <g key={g.key}>
              <line x1={0} x2={w} y1={r * LH + 0.5} y2={r * LH + 0.5} stroke="var(--grid)" />
              <circle cx={7} cy={r * LH + LH / 2} r={4.5} fill={SLOTS[g.i]} />
              <text x={20} y={r * LH + LH / 2} dy="0.34em" className="tl-lane">{w < 640 && g.label.length > 13 ? g.label.split(' ')[0] : g.label}</text>
              {w >= 640 && <text x={L - 14} y={r * LH + LH / 2} dy="0.34em" textAnchor="end" className="tl-tick">{counts[g.i] || ''}</text>}
            </g>
          ))}
          <line x1={0} x2={w} y1={H + 0.5} y2={H + 0.5} stroke="var(--axis)" />
          {ticks.map(k => <g key={k.t}><line x1={x(k.t)} x2={x(k.t)} y1={0} y2={H + 5} stroke="var(--grid)" strokeDasharray={k.major ? undefined : '2 3'} /><text x={x(k.t)} y={H + 19} textAnchor="middle" className="tl-tick" style={k.major ? { fill: 'var(--ink-2)', fontWeight: 600 } : undefined}>{k.label}</text></g>)}
          <rect x={L} y={0} width={pw} height={H} fill="transparent" style={{ cursor: 'crosshair' }} onDoubleClick={() => onWin(ext)}
            onPointerDown={e => { start.current = px(e) + 0; (e.currentTarget as Element).setPointerCapture(e.pointerId); }}
            onPointerMove={e => { if (start.current != null) setBand([start.current, Math.min(pw, Math.max(0, px(e)))]); }}
            onPointerUp={() => { if (band && Math.abs(band[1] - band[0]) > 8) onWin({ from: inv(L + Math.min(...band)), to: inv(L + Math.max(...band)) }); start.current = null; setBand(null); }} />
          {band && <rect x={L + Math.min(...band)} y={0} width={Math.abs(band[1] - band[0])} height={H} fill="var(--accent-wash)" stroke="var(--accent)" pointerEvents="none" />}
          {picked && picked.t >= win.from && picked.t <= win.to && <line x1={x(picked.t)} x2={x(picked.t)} y1={0} y2={H} stroke="var(--ink)" strokeWidth={1} pointerEvents="none" />}
          {marks.map((ms, r) => ms.map((m, k) => {
            const g = lanes[r], cy = r * LH + LH / 2, n = m.items.length, on = !!picked && m.items.some(it => it.key === picked.key), said = m.items.every(it => it.reported);
            const hw = n > 1 ? 9 + String(n).length * 3.5 : 0;
            return (
              <g key={`${g.key}-${k}`} style={{ cursor: 'pointer' }} tabIndex={0} role="button" aria-label={n > 1 ? `${n} entries, ${fmtDate(m.items[0].date)} to ${fmtDate(m.items[n - 1].date)}` : `${fmtDate(m.items[0].date)}: ${m.items[0].title}`}
                onClick={() => open(m)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(m); } }}
                onMouseMove={e => setTip({ m, x: e.clientX, y: e.clientY })} onMouseLeave={() => setTip(null)}>
                <rect x={m.x - Math.max(12, hw + 3)} y={cy - 14} width={2 * Math.max(12, hw + 3)} height={28} fill="transparent" />
                {n > 1
                  ? <><rect x={m.x - hw} y={cy - 9} width={2 * hw} height={18} rx={9} fill="var(--surface)" stroke={SLOTS[g.i]} strokeWidth={on ? 2.5 : 1.75} /><text x={m.x} y={cy} dy="0.34em" textAnchor="middle" className="tl-count">{n}</text></>
                  : <circle cx={m.x} cy={cy} r={on ? 7 : 5.5} fill={said ? 'var(--surface)' : SLOTS[g.i]} stroke={said ? SLOTS[g.i] : 'var(--surface)'} strokeWidth={said ? 2.25 : 2} />}
                {on && n === 1 && <circle cx={m.x} cy={cy} r={10.5} fill="none" stroke="var(--ink)" strokeWidth={1.5} />}
              </g>
            );
          }))}
        </svg>
      )}
      {tip && (
        <div className="tip" style={{ left: Math.min(tip.x + 14, innerWidth - 320), top: Math.min(tip.y + 18, innerHeight - 150), maxWidth: 300 }}>
          {tip.m.items.length === 1 ? (
            <><div className="t-date">{fmtDate(tip.m.items[0].date)} · {GROUPS[tip.m.items[0].g].label}{tip.m.items[0].reported ? ' · You said' : ''}</div><div style={{ fontWeight: 650 }}>{tip.m.items[0].title}</div></>
          ) : (
            <><div className="t-date">{tip.m.items.length} entries · {fmtShort(tip.m.items[0].date)} – {fmtDate(tip.m.items[tip.m.items.length - 1].date)}</div>
              {tip.m.items.slice(0, 4).map(it => <div key={it.key} className="tl-tipline">{it.title}</div>)}
              {tip.m.items.length > 4 && <div className="t-date" style={{ margin: 0 }}>and {tip.m.items.length - 4} more</div>}</>
          )}
        </div>
      )}
    </div>
  );
}

function Entries({ items, picked, onPick }: { items: Item[]; picked: Item | null; onPick: (it: Item | null) => void }) {
  let last = '';
  return (
    <div>
      {items.map(it => {
        const m = it.date.slice(0, 7), head = m !== last; last = m;
        const on = picked?.key === it.key;
        return (
          <div key={it.key}>
            {head && <h3 className="tl-month">{MONTH[+m.slice(5) - 1]} {m.slice(0, 4)}</h3>}
            <button className="tl-entry" aria-pressed={on} onClick={() => onPick(on ? null : it)}>
              <time><b>{+it.date.slice(8, 10)}</b>{WEEKDAY[new Date(t(it.date)).getUTCDay()].slice(0, 3)}</time>
              <span className="tl-what">
                <b>{it.title}</b>
                {it.text && <span className="tl-text">{it.text}</span>}
              </span>
              <span className="tl-chip"><i style={{ background: it.reported ? 'transparent' : SLOTS[it.g], boxShadow: it.reported ? `inset 0 0 0 2px ${SLOTS[it.g]}` : 'none' }} aria-hidden />{GROUPS[it.g].label}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** The entry picked, with what surrounded it: the treatments running that day and everything else within a week. */
function Detail({ it, items, treatments, onPick, onClose }: { it: Item; items: Item[]; treatments: Treatment[]; onPick: (it: Item | null) => void; onClose: () => void }) {
  const i = items.findIndex(x => x.key === it.key);
  const near = items.filter(x => x.key !== it.key && Math.abs(x.t - it.t) <= 7 * DAY);
  const running = treatments.filter(x => x.kind === 'span' && x.start && t(x.start) <= it.t && (!x.end || t(x.end) >= it.t)).sort((a, b) => a.start!.localeCompare(b.start!));
  const d = new Date(it.t);
  return (
    <section className="surface tl-detail">
      <div className="tl-detail-head">
        <span className="tl-chip"><i style={{ background: SLOTS[it.g] }} />{GROUPS[it.g].label}</span>
        <span style={{ display: 'flex', gap: 4 }}>
          <button className="chipbtn" disabled={i <= 0} onClick={() => onPick(items[i - 1])} aria-label="Previous entry">←</button>
          <button className="chipbtn" disabled={i < 0 || i >= items.length - 1} onClick={() => onPick(items[i + 1])} aria-label="Next entry">→</button>
          <button className="chipbtn ghost" onClick={onClose} aria-label="Close">✕</button>
        </span>
      </div>
      <div className="small muted">{WEEKDAY[d.getUTCDay()]}, {fmtDate(it.date)}</div>
      <h2 className="tl-title">{it.title}</h2>
      {it.text && <p className="tl-body">{it.text}</p>}
      <div className="tl-basis"><BasisIcon b={it.reported ? 'reported' : 'documented'} size={14} />{it.reported ? 'You said' : 'Documented'}
        {it.file && /\.pdf$/i.test(it.file) && <> · <DocLink file={it.file}>Open the document</DocLink></>}</div>
      {running.length > 0 && (
        <div className="tl-block">
          <h3>Taking at the time</h3>
          {running.map(x => <div key={x.name + x.start} className="tl-line"><span>{x.name}</span><span className="muted num">since {fmtMonth(x.start!)}</span></div>)}
        </div>
      )}
      {near.length > 0 && (
        <div className="tl-block">
          <h3>Within a week</h3>
          {near.map(x => (
            <button key={x.key} className="tl-line tl-linebtn" onClick={() => onPick(x)}>
              <span><i style={{ background: SLOTS[x.g] }} />{x.title}</span><span className="muted num">{fmtShort(x.date)}</span>
            </button>
          ))}
        </div>
      )}
      <a className="chipbtn" style={{ marginTop: 14 }} href={href('/compare', { from: iso(it.t - 45 * DAY), to: iso(it.t + 45 * DAY) })}>Chart the weeks around it →</a>
    </section>
  );
}

/** With nothing picked: what the period in view holds, and the busiest months of the record to jump to. */
function Overview({ inView, items, win, onWin }: { inView: Item[]; items: Item[]; win: Win; onWin: (w: Win) => void }) {
  const counts = GROUPS.map((g, i) => ({ g, i, n: inView.filter(it => it.g === i).length })).filter(c => c.n > 0).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...counts.map(c => c.n));
  const months = new Map<string, number>(); for (const it of items) months.set(it.date.slice(0, 7), (months.get(it.date.slice(0, 7)) ?? 0) + 1);
  const busiest = [...months].sort((a, b) => b[1] - a[1]).slice(0, 6);
  return (
    <section className="surface tl-detail">
      <h3>In this period</h3>
      <div className="tl-period" style={{ fontSize: 17, margin: '2px 0 10px' }}>{period(win)}</div>
      {counts.map(c => (
        <div key={c.g.key} className="tl-bar"><span>{c.g.label}</span><span className="tl-bartrack"><i style={{ width: `${(c.n / max) * 100}%`, background: SLOTS[c.i] }} /></span><b className="num">{c.n}</b></div>
      ))}
      {!counts.length && <p className="muted small">Nothing in this period.</p>}
      {busiest.length > 0 && (
        <div className="tl-block">
          <h3>Busiest months</h3>
          {busiest.map(([m, n]) => { const a = Date.UTC(+m.slice(0, 4), +m.slice(5, 7) - 1, 1), b = Date.UTC(+m.slice(0, 4), +m.slice(5, 7), 0);
            return <button key={m} className="tl-line tl-linebtn" onClick={() => onWin({ from: a - 20 * DAY, to: b + 20 * DAY })}><span>{MONTH[+m.slice(5) - 1]} {m.slice(0, 4)}</span><span className="muted num">{plural(n, 'entry')}</span></button>; })}
        </div>
      )}
    </section>
  );
}
