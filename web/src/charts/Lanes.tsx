import { Fragment, useMemo, useRef, useState } from 'react';
import { scaleLinear, scaleUtc } from 'd3-scale';
import { line as d3line, area as d3area, curveMonotoneX, curveLinear } from 'd3-shape';
import type { Series, Spans, Treatment, LifeEvent } from '../lib/api';
import { DAY, fmtDate, fmtNum, iso, t } from '../lib/format';
import { medianGap, nearest, rolling, segments, toPoints, type Pt } from '../lib/series';
import { timeTicks } from './axis';
import { useWidth } from './useWidth';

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
    return { s, color: p.colors[s.id] ?? 'var(--s1)', raw, line, h: s.kind === 'points' ? 118 : 138, smooth };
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
  const vis = raw.filter(q => q.t >= from && q.t <= to);
  const visLine = line.filter(q => q.t >= from && q.t <= to);
  const isPts = s.kind === 'points';
  const vals: number[] = [];
  for (const q of (smoothing > 1 && !isPts ? visLine : vis)) vals.push(q.v);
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
  const gap = isPts ? 100000 : Math.max(4, smoothing, Math.min(21, medianGap(vis) * 3));
  const mk = d3line<Pt>().x(q => x(q.t)).y(q => y(q.v)).curve(curveMonotoneX);
  const band = d3area<Pt>().x(q => x(q.t)).y0(q => y(q.lo ?? q.v)).y1(q => y(q.hi ?? q.v)).curve(curveMonotoneX);
  const last = (isPts ? vis : visLine)[(isPts ? vis : visLine).length - 1];
  const rawFaint = smoothing > 1 && !isPts;
  // the printed reference range changes between labs, so it is drawn as steps from each result to the next
  const refSteps = isPts ? vis.map((q, i) => ({ a: i === 0 ? from : q.t, b: i < vis.length - 1 ? vis[i + 1].t : to, lo: q.lo, hi: q.hi })).filter(r => r.lo != null || r.hi != null) : [];
  const flagged = vis.filter(q => q.flag === 'high' || q.flag === 'low').length;

  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, padding: `0 ${GR}px 2px ${GL}px`, minWidth: 0 }}>
        <span className="key" style={{ background: color, alignSelf: 'center' }} />
        <b style={{ fontWeight: 650 }}>{s.label}</b>
        <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{s.unit}{isPts ? ` · ${vis.length} result${vis.length === 1 ? '' : 's'}${flagged ? ` · ${flagged} out of range` : ''}` : smoothing > 1 ? ` · ${smoothing}-day average` : ' · daily'}</span>
        <span className="muted small" style={{ marginLeft: 'auto', whiteSpace: 'nowrap' }}>{s.source}</span>
        <button className="btn ghost" style={{ padding: '0 6px' }} aria-label={`Remove ${s.label}`} onClick={() => onRemove(s.id)}>×</button>
      </div>
      <svg className="chart-svg" width={pw + GL + GR} height={h} role="img" aria-label={`${s.label}, ${vis.length} values`}>
        <g transform={`translate(${GL},0)`}>
          {ticks.map(v => <Fragment key={v}><line className="gridline" x1={0} x2={pw} y1={y(v)} y2={y(v)} /><text x={-8} y={y(v)} dy="0.32em" textAnchor="end">{fmtNum(v, tickDec)}</text></Fragment>)}
          {refSteps.map((r, i) => {
            const y0 = y(r.hi ?? y.domain()[1]), y1 = y(r.lo ?? y.domain()[0]);
            return <rect key={i} x={x(r.a)} width={Math.max(0, x(r.b) - x(r.a))} y={Math.min(y0, y1)} height={Math.abs(y1 - y0)} fill="var(--band)" />;
          })}
          {!isPts && showRange && segments(vis, 3).map((seg, i) => <path key={'b' + i} d={band(seg) ?? ''} fill={color} opacity={0.12} />)}
          {rawFaint && (vis.length > 900
            ? segments(vis, 3).map((seg, i) => <path key={'r' + i} d={mk(seg) ?? ''} fill="none" stroke={color} strokeWidth={1} opacity={0.18} />)
            : vis.map((q, i) => <circle key={'r' + i} cx={x(q.t)} cy={y(q.v)} r={1.4} fill={color} opacity={0.2} />))}
          {isPts
            ? <path d={d3line<Pt>().x(q => x(q.t)).y(q => y(q.v)).curve(curveLinear)(vis) ?? ''} fill="none" stroke={color} strokeWidth={1.25} opacity={0.45} />
            : segments(rawFaint ? visLine : vis, gap).map((seg, i) => seg.length === 1
              ? <circle key={'s' + i} cx={x(seg[0].t)} cy={y(seg[0].v)} r={2.5} fill={color} />
              : <path key={'s' + i} d={mk(seg) ?? ''} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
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
function CareRows({ spans, x, pw, from, to, today, highlight, onHighlight, handlers, overlays }: {
  spans: Spans; x: ReturnType<typeof scaleUtc<number, number>>; pw: number; from: number; to: number; today: number;
  highlight: Treatment | null; onHighlight: (t: Treatment | null) => void; handlers: (el: () => Element | null) => object; overlays: (h: number) => React.ReactNode;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>(() => { try { return JSON.parse(localStorage.getItem('compare.careOpen') ?? '{}'); } catch { return {}; } });
  const [tip, setTip] = useState<{ cx: number; cy: number; text: string; sub: string } | null>(null);
  const toggle = (g: string) => setOpen(o => { const n = { ...o, [g]: !o[g] }; try { localStorage.setItem('compare.careOpen', JSON.stringify(n)); } catch { /* private mode */ } return n; });
  const inRange = (tr: Treatment) => {
    if (!tr.start) return false;
    const a = t(tr.start), b = tr.kind === 'point' ? a : tr.end ? t(tr.end) : today;
    return b >= from && a <= to;
  };
  const groups = new Map<string, Treatment[]>();
  for (const tr of spans.treatments.filter(inRange)) (groups.get(tr.group || 'Other') ?? groups.set(tr.group || 'Other', []).get(tr.group || 'Other')!).push(tr);
  const events = spans.events.filter(e => { const v = t(e.date); return v >= from && v <= to; });
  const rowH = 26, ref = useRef<SVGRectElement>(null);
  const rows: { kind: 'group' | 'item' | 'events'; g?: string; tr?: Treatment; items?: Treatment[] }[] = [];
  for (const [g, items] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    rows.push({ kind: 'group', g, items });
    if (open[g]) for (const tr of items.sort((a, b) => (a.start ?? '').localeCompare(b.start ?? ''))) rows.push({ kind: 'item', tr });
  }
  if (events.length) rows.push({ kind: 'events' });
  if (!rows.length) return null;
  const h = rows.length * rowH + 4;
  const bar = (tr: Treatment, yy: number, hh: number, isHi: boolean) => {
    const a = x(t(tr.start!)), b = tr.kind === 'point' ? a : x(tr.end ? t(tr.end) : today);
    const fill = isHi ? 'var(--accent)' : 'var(--span)';
    return tr.kind === 'point'
      ? <path key={tr.name + tr.start} d={`M${a},${yy - 1} l4,${hh / 2 + 1} l-4,${hh / 2 + 1} l-4,${-hh / 2 - 1}z`} fill={fill} />
      : <rect key={tr.name + tr.start} x={Math.max(-2, a)} y={yy} width={Math.max(3, Math.min(pw + 2, b) - Math.max(-2, a))} height={hh} rx={hh / 2} fill={fill} />;
  };
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ padding: `0 ${GR}px 2px ${GL}px` }}><h3>Medications and care</h3></div>
      <svg className="chart-svg" width={pw + GL + GR} height={h}>
        <g transform={`translate(${GL},2)`}>
          {overlays(h)}
          <rect ref={ref} x={0} y={0} width={pw} height={h} fill="transparent" {...handlers(() => ref.current)} style={{ cursor: 'crosshair' }} />
          {rows.map((r, i) => {
            const y0 = i * rowH;
            if (r.kind === 'group') return (
              <g key={'g' + r.g} style={{ cursor: 'pointer' }} onClick={() => toggle(r.g!)}>
                <rect x={-GL} y={y0} width={pw + GL + GR} height={rowH} fill="transparent" />
                <text x={-14} y={y0 + 11} textAnchor="middle" style={{ fill: 'var(--ink-3)', fontSize: 10 }}>{open[r.g!] ? '▼' : '▶'}</text>
                <text x={0} y={y0 + 11} style={{ fill: 'var(--ink-2)', fontSize: 11.5, fontWeight: 650 }}>{r.g} <tspan style={{ fill: 'var(--muted)', fontWeight: 500 }}>· {r.items!.length}</tspan></text>
                {r.items!.map(tr => bar(tr, y0 + 15, 6, highlight === tr))}
              </g>
            );
            if (r.kind === 'item') {
              const tr = r.tr!, a = Math.max(0, x(t(tr.start!)));
              const isHi = highlight === tr;
              return (
                <g key={'i' + tr.name + tr.start} style={{ cursor: 'pointer' }} onClick={() => onHighlight(isHi ? null : tr)}
                  onPointerMove={e => setTip({ cx: e.clientX, cy: e.clientY, text: tr.name, sub: `${tr.start ? fmtDate(tr.start) : '?'}${tr.kind === 'point' ? '' : ' – ' + (tr.end ? fmtDate(tr.end) : 'ongoing')}${tr.basis ? ' · ' + tr.basis : ''}` })}
                  onPointerLeave={() => setTip(null)}>
                  <rect x={0} y={y0} width={pw} height={rowH} fill="transparent" />
                  {bar(tr, y0 + 15, 6, isHi)}
                  <text x={Math.min(a, pw - 120)} y={y0 + 11} style={{ fill: isHi ? 'var(--ink)' : 'var(--ink-2)', fontSize: 11.5, fontWeight: isHi ? 650 : 500 }}>{tr.name}</text>
                </g>
              );
            }
            return (
              <g key="ev">
                <text x={0} y={y0 + 10} style={{ fill: 'var(--ink-2)', fontSize: 11.5, fontWeight: 650 }}>Visits, tests and events <tspan style={{ fill: 'var(--muted)', fontWeight: 500 }}>· {events.length}</tspan></text>
                {events.map((e, k) => {
                  const ex = x(t(e.date));
                  return <rect key={k} x={ex - 4} y={y0 + 11} width={8} height={13} fill="transparent" style={{ cursor: 'default' }}
                    onPointerMove={ev => setTip({ cx: ev.clientX, cy: ev.clientY, text: e.title, sub: `${fmtDate(e.date)} · ${e.category}${e.reported ? ' · reported' : ''}` })} onPointerLeave={() => setTip(null)} />;
                })}
                {events.map((e, k) => <line key={'l' + k} x1={x(t(e.date))} x2={x(t(e.date))} y1={y0 + 13} y2={y0 + 22} stroke="var(--ink-3)" strokeWidth={1.5} strokeLinecap="round" style={{ pointerEvents: 'none' }} />)}
              </g>
            );
          })}
        </g>
      </svg>
      {tip && <div className="tip" style={{ left: tip.cx + 14, top: tip.cy + 12 }}><b style={{ fontWeight: 650 }}>{tip.text}</b><div className="t-date" style={{ margin: 0 }}>{tip.sub}</div></div>}
    </div>
  );
}

export type { LifeEvent };
