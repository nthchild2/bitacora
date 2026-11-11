import { Fragment, useId, useMemo, useRef, useState } from 'react';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { line as d3line, area as d3area, curveLinear } from 'd3-shape';
import type { Series, Spans, Treatment, LifeEvent } from '../lib/api';
import { DAY, fmtDate, fmtNum, iso, t } from '../lib/format';
import { medianGap, nearest, rolling, segments, toPoints, type Pt } from '../lib/series';
import { timeTicks } from './axis';
import { useWidth } from './useWidth';
import { groupColor } from '../components/ui';

const GL = 52, GR = 72;

interface Props {
  series: Series[];
  colors: Record<string, string>;
  from: number; to: number; today: number;
  smoothing: number; showRange: boolean;
  spans?: Spans;
  highlight: Treatment | null;
  onHighlight: (tr: Treatment | null) => void;
  onZoom: (from: number, to: number) => void;
  onRemove: (id: string) => void;
  onOpenDoc: (file: string) => void;
}

interface Lane { s: Series; color: string; raw: Pt[]; line: Pt[]; h: number; smooth: number }

export function Lanes(p: Props) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const pw = Math.max(100, w - GL - GR);
  const x = useMemo(() => scaleUtc().domain([p.from, p.to]).range([0, pw]), [p.from, p.to, pw]);
  const [hover, setHover] = useState<{ t: number; cx: number; cy: number } | null>(null);
  const [drag, setDrag] = useState<{ a: number; b: number } | null>(null);
  const dragging = useRef(false);

  const lanes: Lane[] = useMemo(() => p.series.filter(s => !s.missing).map(s => {
    const raw = toPoints(s).filter(q => q.t >= p.from - 40 * DAY && q.t <= p.to + 40 * DAY);
    // sparse measures (a reading every few days or less) are shown as they are, not averaged
    const gap = medianGap(raw);
    const smooth = s.kind === 'daily' && p.smoothing > 1 && gap * 2.5 <= p.smoothing ? p.smoothing : 1;
    const line = smooth > 1 ? rolling(raw, smooth, Math.max(2, Math.floor(smooth / (3 * Math.max(1, gap))))) : raw;
    return { s, color: p.colors[s.id] ?? 'var(--s1)', raw, line, h: s.kind === 'points' ? 126 : 156, smooth };
  }), [p.series, p.colors, p.from, p.to, p.smoothing]);

  const toT = (clientX: number, el: Element) => {
    const r = el.getBoundingClientRect();
    return +x.invert(Math.max(0, Math.min(pw, clientX - r.left)));
  };
  const handlers = (el: () => Element | null) => ({
    onPointerDown: (e: React.PointerEvent) => { const n = el(); if (!n || e.button !== 0) return; (e.target as Element).setPointerCapture(e.pointerId); dragging.current = true; const tt = toT(e.clientX, n); setDrag({ a: tt, b: tt }); },
    onPointerMove: (e: React.PointerEvent) => {
      const n = el(); if (!n) return;
      const tt = toT(e.clientX, n);
      setHover({ t: tt, cx: e.clientX, cy: e.clientY });
      if (dragging.current) setDrag(d => (d ? { ...d, b: tt } : d));
    },
    onPointerUp: () => {
      dragging.current = false;
      if (drag && Math.abs(x(drag.b) - x(drag.a)) > 8) p.onZoom(Math.min(drag.a, drag.b), Math.max(drag.a, drag.b));
      setDrag(null);
    },
    onPointerLeave: () => { if (!dragging.current) setHover(null); },
    onDoubleClick: () => p.onZoom(NaN, NaN),
  });

  const hx = hover ? x(hover.t) : null;
  const overlays = (h: number) => (
    <>
      {p.highlight && <SpanWash tr={p.highlight} x={x} h={h} today={p.today} />}
      {drag && <rect x={Math.min(x(drag.a), x(drag.b))} width={Math.abs(x(drag.b) - x(drag.a))} y={0} height={h} fill="var(--accent-wash)" stroke="var(--accent)" strokeOpacity={0.35} />}
      {hx != null && <line className="crosshair" x1={hx} x2={hx} y1={0} y2={h} />}
    </>
  );

  return (
    <div ref={ref} style={{ position: 'relative', userSelect: drag ? 'none' : undefined }}>
      {w > 0 && p.spans && <CareRows spans={p.spans} x={x} pw={pw} from={p.from} to={p.to} today={p.today} highlight={p.highlight} onHighlight={p.onHighlight} handlers={handlers} overlays={overlays} />}
      {w > 0 && lanes.map(l => <LaneView key={l.s.id} lane={l} x={x} pw={pw} smoothing={l.smooth} showRange={p.showRange} from={p.from} to={p.to} handlers={handlers} overlays={overlays} onRemove={p.onRemove} />)}
      {w > 0 && lanes.length > 0 && <XAxis x={x} from={p.from} to={p.to} pw={pw} />}
      {hover && !drag && lanes.length > 0 && <Tooltip at={hover} lanes={lanes} />}
    </div>
  );
}

function LaneView({ lane, x, pw, smoothing, showRange, from, to, handlers, overlays, onRemove }: {
  lane: Lane; x: ReturnType<typeof scaleUtc<number, number>>; pw: number; smoothing: number; showRange: boolean; from: number; to: number;
  handlers: (el: () => Element | null) => object; overlays: (h: number) => React.ReactNode; onRemove: (id: string) => void;
}) {
  const { s, color, raw, line, h } = lane;
  const svgRef = useRef<SVGRectElement>(null);
  const clip = useId().replace(/:/g, '');
  const vis = raw.filter(q => q.t >= from && q.t <= to);
  const visLine = line.filter(q => q.t >= from && q.t <= to);
  const isPts = s.kind === 'points';
  const vals: number[] = [];
  for (const q of (smoothing > 1 && !isPts ? visLine : vis)) vals.push(q.v);
  // with an average drawn, the scale follows the average; a reading the average does not reach (one on its own, far from the others) still has to fit
  if (smoothing > 1 && !isPts) { const reached = new Set(visLine.map(q => q.t)); for (const q of vis) if (!reached.has(q.t)) vals.push(q.v); }
  if (isPts) for (const q of vis) { if (q.lo != null) vals.push(q.lo); if (q.hi != null) vals.push(q.hi); }
  if (!isPts && showRange) for (const q of vis) { if (q.lo != null) vals.push(q.lo); if (q.hi != null) vals.push(q.hi); }
  let lo = Math.min(...vals), hi = Math.max(...vals);
  if (!vals.length) { lo = 0; hi = 1; }
  if (lo === hi) { lo -= Math.abs(lo) * 0.1 || 1; hi += Math.abs(hi) * 0.1 || 1; }
  const pad = (hi - lo) * 0.08;
  const y = scaleLinear().domain([lo - pad, hi + pad]).nice(4).range([h - 8, 8]);
  const ticks = y.ticks(3);
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const tickDec = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  // the daily line stops where readings are missing for longer than a few times their usual spacing.
  // An average is already taken over its window of days, so its line only stops where a gap is longer than that window.
  const dayGap = Math.max(3, Math.min(14, medianGap(vis) * 3.5));
  const gap = isPts ? 100000 : smoothing > 1 ? Math.max(dayGap, smoothing) : dayGap;
  // straight segments from value to value: nothing is drawn that was not measured or averaged from measurements
  const mk = d3line<Pt>().x(q => x(q.t)).y(q => y(q.v)).curve(curveLinear);
  const band = d3area<Pt>().x(q => x(q.t)).y0(q => y(q.lo ?? q.v)).y1(q => y(q.hi ?? q.v)).curve(curveLinear);
  const last = (isPts ? vis : visLine)[(isPts ? vis : visLine).length - 1];
  const rawFaint = smoothing > 1 && !isPts;
  // the printed reference range changes between labs, so it is drawn as steps from each result to the next
  const refSteps = isPts ? vis.map((q, i) => ({ a: i === 0 ? from : q.t, b: i < vis.length - 1 ? vis[i + 1].t : to, lo: q.lo, hi: q.hi })).filter(r => r.lo != null || r.hi != null) : [];
  const flagged = vis.filter(q => q.flag === 'high' || q.flag === 'low').length;

  return (
    <div className="lane">
      <div className="lane-head" style={{ padding: `0 ${GR}px 4px ${GL}px` }} title={s.source}>
        <span className="lane-title"><i className="swatch" style={{ background: color }} /><b>{s.label}</b>
          <span className="muted small">{s.unit}{isPts ? ` · ${vis.length} result${vis.length === 1 ? '' : 's'}${flagged ? ` · ${flagged} out of range` : ''}` : smoothing > 1 ? ` · daily, with ${smoothing}-day average` : ' · daily'}</span></span>
        {vis.length > 0 && (
          <span className="lane-stats">
            <span>Latest<b>{fmtNum(vis[vis.length - 1].v, s.decimals)}</b></span>
            {vis.length > 1 && <span>Average<b>{fmtNum(vis.reduce((a, q) => a + q.v, 0) / vis.length, s.decimals)}</b></span>}
            {vis.length > 1 && <span>Low<b>{fmtNum(Math.min(...vis.map(q => q.v)), s.decimals)}</b></span>}
            {vis.length > 1 && <span>High<b>{fmtNum(Math.max(...vis.map(q => q.v)), s.decimals)}</b></span>}
          </span>
        )}
        <button className="chipbtn ghost lane-x" aria-label={`Remove ${s.label}`} onClick={() => onRemove(s.id)}>×</button>
      </div>
      <svg className="chart-svg" width={pw + GL + GR} height={h} role="img" aria-label={`${s.label}, ${vis.length} values`}>
        <g transform={`translate(${GL},0)`}>
          {ticks.map(v => <Fragment key={v}><line className="gridline" x1={0} x2={pw} y1={y(v)} y2={y(v)} /><text x={-8} y={y(v)} dy="0.32em" textAnchor="end">{fmtNum(v, tickDec)}</text></Fragment>)}
          {refSteps.map((r, i) => {
            const y0 = y(r.hi ?? y.domain()[1]), y1 = y(r.lo ?? y.domain()[0]);
            return <rect key={i} x={x(r.a)} width={Math.max(0, x(r.b) - x(r.a))} y={Math.min(y0, y1)} height={Math.abs(y1 - y0)} fill="var(--band)" />;
          })}
          {!isPts && showRange && segments(vis, 3).map((seg, i) => <path key={'b' + i} d={band(seg) ?? ''} fill={color} opacity={0.12} />)}
          <clipPath id={clip}><rect x={0} y={0} width={pw} height={h} /></clipPath>
          <g clipPath={`url(#${clip})`}>{rawFaint && (vis.length > 900
            ? segments(vis, dayGap).map((seg, i) => <path key={'r' + i} d={mk(seg) ?? ''} fill="none" stroke={color} strokeWidth={1} opacity={0.22} />)
            : vis.map((q, i) => <circle key={'r' + i} cx={x(q.t)} cy={y(q.v)} r={1.5} fill={color} opacity={0.3} />))}</g>
          {isPts
            ? <path d={d3line<Pt>().x(q => x(q.t)).y(q => y(q.v)).curve(curveLinear)(vis) ?? ''} fill="none" stroke={color} strokeWidth={1.25} opacity={0.45} />
            : segments(rawFaint ? visLine : vis, gap).map((seg, i) => seg.length === 1
              ? <circle key={'s' + i} cx={x(seg[0].t)} cy={y(seg[0].v)} r={2.5} fill={color} />
              : <path key={'s' + i} d={mk(seg) ?? ''} fill="none" stroke={color} strokeWidth={rawFaint ? 2.25 : 1.6} strokeLinejoin="round" strokeLinecap="round" />)}
          {!isPts && !rawFaint && vis.length <= 130 && vis.map((q, i) => <circle key={'d' + i} cx={x(q.t)} cy={y(q.v)} r={2} fill={color} />)}
          {isPts && vis.map((q, i) => (
            <g key={'p' + i}>
              <circle cx={x(q.t)} cy={y(q.v)} r={4.5} fill={color} stroke="var(--surface)" strokeWidth={2} />
              {(q.flag === 'high' || q.flag === 'low') && <text x={x(q.t)} y={y(q.v) + (q.flag === 'high' ? -10 : 17)} textAnchor="middle" style={{ fill: 'var(--critical)', fontSize: 10, fontWeight: 700 }}>{q.flag === 'high' ? '▲' : '▼'}</text>}
            </g>
          ))}
          {last && (
            <g>
              {!isPts && <circle cx={x(last.t)} cy={y(last.v)} r={4} fill={color} stroke="var(--surface)" strokeWidth={2} />}
              <text x={pw + 8} y={y(last.v)} dy="0.32em" style={{ fill: 'var(--ink)', fontSize: 12, fontWeight: 650 }}>{fmtNum(last.v, s.decimals)}</text>
            </g>
          )}
          {!vis.length && <text x={pw / 2} y={h / 2} textAnchor="middle" style={{ fill: 'var(--ink-3)', fontSize: 13 }}>No data in this period. {s.first ? `Recorded ${fmtDate(s.first)} to ${fmtDate(s.last)}.` : ''}</text>}
          {overlays(h)}
          <rect ref={svgRef} x={0} y={0} width={pw} height={h} fill="transparent" style={{ cursor: 'crosshair', touchAction: 'pan-y' }} {...handlers(() => svgRef.current)} />
        </g>
      </svg>
    </div>
  );
}

function SpanWash({ tr, x, h, today }: { tr: Treatment; x: ReturnType<typeof scaleUtc<number, number>>; h: number; today: number }) {
  if (!tr.start) return null;
  const [r0, r1] = x.range();
  const a0 = x(t(tr.start)), b0 = tr.kind === 'point' ? a0 + 2 : x(tr.end ? t(tr.end) : today);
  const a = Math.max(r0, a0), b = Math.min(r1, b0);
  if (b <= a) return null;
  return <rect x={a} width={Math.max(2, b - a)} y={0} height={h} fill="var(--span-wash)" style={{ pointerEvents: 'none' }} />;
}

function XAxis({ x, from, to, pw }: { x: ReturnType<typeof scaleUtc<number, number>>; from: number; to: number; pw: number }) {
  return (
    <svg className="chart-svg" width={pw + GL + GR} height={24} aria-hidden>
      <g transform={`translate(${GL},0)`}>
        <line className="baseline" x1={0} x2={pw} y1={0.5} y2={0.5} />
        {timeTicks(from, to, pw).map(k => <g key={k.t}><line className="baseline" x1={x(k.t)} x2={x(k.t)} y1={0} y2={4} /><text x={x(k.t)} y={17} textAnchor="middle" style={k.major ? { fill: 'var(--ink-2)', fontWeight: 600 } : undefined}>{k.label}</text></g>)}
      </g>
    </svg>
  );
}

function Tooltip({ at, lanes }: { at: { t: number; cx: number; cy: number }; lanes: Lane[] }) {
  const day = Math.round((at.t - 12 * 3600e3) / DAY) * DAY + 12 * 3600e3;
  const rows = lanes.map(l => {
    if (l.s.kind === 'points') {
      const q = nearest(l.raw, day, 31 * DAY);
      return { l, v: q ? fmtNum(q.v, l.s.decimals) : '–', note: q ? (q.flag === 'high' ? '▲ High · ' : q.flag === 'low' ? '▼ Low · ' : '') + (iso(q.t) !== iso(day) ? fmtDate(q.date) : 'this day') : 'no result within a month' };
    }
    const smoothing = l.smooth;
    const sm = smoothing > 1 ? nearest(l.line, day, DAY) : null;
    const rq = nearest(l.raw, day, smoothing > 1 ? 0.6 * DAY : 3.5 * DAY);
    const v = smoothing > 1 ? sm?.v : rq?.v;
    return { l, v: v != null ? fmtNum(v, l.s.decimals) : '–', note: smoothing > 1 ? (rq ? `${smoothing}-day avg · day ${fmtNum(rq.v, l.s.decimals)}` : `${smoothing}-day avg · no data this day`) : rq ? (iso(rq.t) !== iso(day) ? fmtDate(rq.date) : '') : 'no reading within 3 days' };
  });
  const left = at.cx + 16 + 300 > innerWidth ? at.cx - 316 : at.cx + 16;
  return (
    <div className="tip" style={{ left, top: Math.min(at.cy + 12, innerHeight - 40 - rows.length * 22) }}>
      <div className="t-date">{fmtDate(day)}</div>
      {rows.map(r => (
        <div className="t-row" key={r.l.s.id}>
          <span className="key" style={{ background: r.l.color }} />
          <b>{r.v} <small style={{ fontWeight: 500, color: 'var(--ink-3)' }}>{r.l.s.unit}</small></b>
          <span title={r.l.s.label}>{r.l.s.label}{r.note ? ` · ${r.note}` : ''}</span>
        </div>
      ))}
    </div>
  );
}

/* medication and care rows: what was being taken or done, on the same time axis */

/** What was being taken or done in the period, on the same time axis as the charts below. Each treatment is a pill tinted by its group, with its name on it;
 *  pills that don't overlap share a row. A filled pill is documented or measured, an outlined one is what the person said. Picking one shades its period on every chart. */
function CareRows({ spans, x, pw, from, to, today, highlight, onHighlight, handlers, overlays }: {
  spans: Spans; x: ReturnType<typeof scaleUtc<number, number>>; pw: number; from: number; to: number; today: number;
  highlight: Treatment | null; onHighlight: (t: Treatment | null) => void; handlers: (el: () => Element | null) => object; overlays: (h: number) => React.ReactNode;
}) {
  const [shown, setShown] = useState(() => { try { return localStorage.getItem('trends.care') !== 'hidden'; } catch { return true; } });
  const [tip, setTip] = useState<{ cx: number; cy: number; text: string; sub: string } | null>(null);
  const body = useRef<HTMLDivElement>(null);
  const flip = () => setShown(v => { try { localStorage.setItem('trends.care', v ? 'hidden' : 'shown'); } catch { /* private mode */ } return !v; });
  const inRange = (tr: Treatment) => { if (!tr.start) return false; const a = t(tr.start), b = tr.kind === 'point' ? a : tr.end ? t(tr.end) : today; return b >= from && a <= to; };
  const items = spans.treatments.filter(inRange);
  const events = spans.events.filter(e => { const v = t(e.date); return v >= from && v <= to; });
  if (!items.length && !events.length) return null;
  const groups = [...new Set(items.map(tr => tr.group || 'Other'))].sort();
  const ROW = 26, clampX = (v: number) => Math.max(0, Math.min(pw, v));
  // pack each group's treatments into as few rows as fit without touching, counting the room each name needs
  let rowCount = 0;
  const placed: { tr: Treatment; a: number; w: number; tx: number; row: number; color: string; point: boolean; open: boolean }[] = [];
  groups.forEach(g => {
    const ends: number[] = [];
    for (const tr of items.filter(q => (q.group || 'Other') === g).sort((p, q) => (p.start ?? '').localeCompare(q.start ?? ''))) {
      const point = tr.kind === 'point', a = clampX(x(t(tr.start!))), b = point ? a : clampX(x(tr.end ? t(tr.end) : today));
      const textW = tr.name.length * 6.5 + 18;
      // the name sits on the pill; when it would run off the right edge it sits just before the pill instead
      const tx = (point ? a + 9 : a) + textW <= pw || b - a >= textW ? (point ? a + 9 : a) : Math.max(0, a - textW - (point ? 6 : 0));
      const left = Math.min(a - (point ? 6 : 0), tx), right = Math.max(b, tx + textW);
      let r = ends.findIndex(e => e + 10 <= left);
      if (r < 0) { r = ends.length; ends.push(right); } else ends[r] = right;
      placed.push({ tr, a, w: Math.max(point ? 0 : 6, b - a), tx, row: rowCount + r, color: groupColor(tr.group), point, open: !point && (!tr.end || t(tr.end) >= today - 8 * DAY) });
    }
    rowCount += ends.length;
  });
  const h = rowCount * ROW + (events.length ? 22 : 0);
  const { onPointerMove, onPointerLeave } = handlers(() => body.current) as { onPointerMove: React.PointerEventHandler; onPointerLeave: React.PointerEventHandler };
  return (
    <div className="care">
      <div className="care-head" style={{ padding: `0 ${GR}px 0 ${GL}px` }}>
        <h3>Treatment in this period</h3>
        <button className="chipbtn ghost" onClick={flip} aria-expanded={shown}>{shown ? 'Hide' : `Show ${items.length}`}</button>
        {shown && <div className="legend">{groups.map(g => <span key={g}><i className="swatch" style={{ background: groupColor(g === 'Other' ? null : g) }} />{g}</span>)}{events.length > 0 && <span><i className="care-tick" />Visits, tests and events · {events.length}</span>}</div>}
      </div>
      {shown && (
        <div ref={body} className="care-body" style={{ marginLeft: GL, width: pw, height: h }} onPointerMove={onPointerMove} onPointerLeave={e => { onPointerLeave(e); setTip(null); }}>
          {placed.map(q => {
            const on = highlight === q.tr, said = q.tr.basis === 'reported';
            return (
              <button key={q.tr.name + q.tr.start} className={`care-pill${q.point ? ' point' : ''}${said ? ' said' : ''}${on ? ' on' : ''}${q.open ? ' open' : ''}`} aria-pressed={on}
                style={{ left: q.a, width: q.w, top: q.row * ROW + 2, ['--c' as string]: q.color }} onClick={() => onHighlight(on ? null : q.tr)}
                onPointerMove={e => setTip({ cx: e.clientX, cy: e.clientY, text: q.tr.name, sub: `${q.tr.start ? fmtDate(q.tr.start) : '?'}${q.point ? '' : ' – ' + (q.tr.end && !q.open ? fmtDate(q.tr.end) : 'now')} · ${q.tr.group || 'Other'} · ${said ? 'You said' : q.tr.basis === 'device' ? 'Device' : 'Documented'}` })}>
                <span style={{ marginLeft: q.tx - q.a }}>{q.tr.name}</span>
              </button>
            );
          })}
          {events.map((e, k) => (
            <i key={k} className="care-event" style={{ left: x(t(e.date)), top: rowCount * ROW + 6 }}
              onPointerMove={ev => { ev.stopPropagation(); setTip({ cx: ev.clientX, cy: ev.clientY, text: e.title, sub: `${fmtDate(e.date)} · ${e.category}${e.reported ? ' · You said' : ''}` }); }} />
          ))}
          <svg className="care-overlay" width={pw} height={h} aria-hidden>{overlays(h)}</svg>
        </div>
      )}
      {tip && <div className="tip" style={{ left: Math.min(tip.cx + 14, innerWidth - 330), top: tip.cy + 14 }}><b>{tip.text}</b><div className="t-date" style={{ margin: 0 }}>{tip.sub}</div></div>}
    </div>
  );
}

export type { LifeEvent };
