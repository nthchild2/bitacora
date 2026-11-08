import { scaleLinear } from 'd3-scale';
import { line as d3line, curveMonotoneX } from 'd3-shape';
import type { Pt } from '../lib/series';

/** Small trend line: muted history, the latest point in the accent. Context, not a chart to read values from. */
export function Sparkline({ pts, w = 120, h = 30, band }: { pts: Pt[]; w?: number; h?: number; band?: [number | null, number | null] }) {
  if (pts.length < 2) return <svg width={w} height={h} aria-hidden />;
  const xs = pts.map(p => p.t), vs = pts.map(p => p.v);
  const x = scaleLinear().domain([Math.min(...xs), Math.max(...xs)]).range([3, w - 4]);
  const lo = Math.min(...vs, band?.[0] ?? Infinity), hi = Math.max(...vs, band?.[1] ?? -Infinity);
  const y = scaleLinear().domain(lo === hi ? [lo - 1, hi + 1] : [lo, hi]).range([h - 4, 4]);
  const last = pts[pts.length - 1];
  return (
    <svg width={w} height={h} aria-hidden style={{ display: 'block', overflow: 'visible' }}>
      {band && (band[0] != null || band[1] != null) && <rect x={0} width={w} y={y(band[1] ?? hi)} height={Math.max(0, y(band[0] ?? lo) - y(band[1] ?? hi))} fill="var(--band)" />}
      <path d={d3line<Pt>().x(p => x(p.t)).y(p => y(p.v)).curve(curveMonotoneX)(pts) ?? ''} fill="none" stroke="var(--muted)" strokeWidth={1.5} strokeLinejoin="round" />
      <circle cx={x(last.t)} cy={y(last.v)} r={3.5} fill="var(--accent)" stroke="var(--surface)" strokeWidth={1.5} />
    </svg>
  );
}
