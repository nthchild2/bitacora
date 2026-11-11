import { useState } from 'react';
import { scaleUtc } from 'd3-scale';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum, t } from '../lib/format';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';

interface Part { name: string; detail: string | null; first: string | null; last: string | null; items: number | null; unit: string | null }
export interface Source {
  id: string; kind: string; name: string; detail: string | null; first: string | null; last: string | null; items: number; unit: string;
  measures: number; archive: { collection: string; files: number; bytes: number; verified: string | null } | null; parts: Part[];
}

const KIND_ORDER = ['Device export', 'Device memory card', 'Documents', 'Email', 'Chat export', 'Scan (DICOM)', 'Your notes'];
const count = (n: number | null, unit: string | null) => (n == null ? '' : `${n.toLocaleString('en-US')} ${unit ?? ''}`.trim());
const size = (b: number) => (b >= 1e9 ? `${fmtNum(b / 1e9, 1)} GB` : `${fmtNum(b / 1e6, 0)} MB`);
const span = (a: string | null, b: string | null) => (!a ? '' : a === b || !b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);

export function Sources() {
  const { data } = useApi<Source[]>('/api/sources');
  if (!data) return <p className="muted">Loading…</p>;
  const sorted = [...data].sort((a, b) => (KIND_ORDER.indexOf(a.kind) + 1 || 99) - (KIND_ORDER.indexOf(b.kind) + 1 || 99) || (a.first ?? '').localeCompare(b.first ?? ''));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <section className="surface"><Coverage sources={sorted.filter(s => s.first)} /></section>
      <section className="surface" style={{ padding: '4px 18px' }}>
        {sorted.map(s => <SourceRow key={s.id} s={s} />)}
      </section>
    </div>
  );
}

function SourceRow({ s }: { s: Source }) {
  const [open, setOpen] = useState(false);
  const can = s.parts.length > 0;
  return (
    <div className="src-row">
      <button className="src-head" onClick={() => can && setOpen(o => !o)} aria-expanded={can ? open : undefined} style={{ cursor: can ? 'pointer' : 'default' }}>
        <span className="cond-caret" aria-hidden>{can ? (open ? '▾' : '▸') : ''}</span>
        <span style={{ minWidth: 0 }}>
          <b style={{ fontWeight: 600 }}>{s.name}</b>
          <span className="small" style={{ display: 'block', color: 'var(--ink-2)' }}>{[s.kind, s.detail, span(s.first, s.last)].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="src-stat num">{count(s.items, s.unit)}</span>
        <span className="src-stat">{s.measures ? `${s.measures} measures` : ''}</span>
        <span className="src-stat" title={s.archive ? `${s.archive.collection}.zip, ${size(s.archive.bytes)}` : undefined}>{s.archive ? `Archived${s.archive.verified ? ' ✓' : ''}` : <span className="muted">Not archived</span>}</span>
      </button>
      {open && (
        <table className="src-parts"><tbody>{s.parts.map(p => (
          <tr key={p.name}>
            <td>{p.name}{p.detail && <span className="muted small"> · {p.detail}</span>}</td>
            <td className="small muted" style={{ whiteSpace: 'nowrap' }}>{span(p.first, p.last)}</td>
            <td className="num small" style={{ whiteSpace: 'nowrap' }}>{count(p.items, p.unit)}</td>
          </tr>
        ))}</tbody></table>
      )}
    </div>
  );
}

/** When each source has data: a bar for a period, a dot for a single date. */
function Coverage({ sources }: { sources: Source[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const lw = Math.min(220, Math.max(140, w * 0.24)), pw = Math.max(80, w - lw - 8), rh = 24;
  const a = Math.min(...sources.map(s => t(s.first!))), b = Math.max(...sources.map(s => t(s.last ?? s.first!)));
  const x = scaleUtc().domain([a - 30 * 864e5, b + 30 * 864e5]).range([0, pw]);
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>Coverage</h2></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={sources.length * rh + 22} role="img" aria-label="When each data source has data">
          {sources.map((s, i) => {
            const x0 = x(t(s.first!)), x1 = x(t(s.last ?? s.first!)), y = i * rh + rh / 2;
            return (
              <g key={s.id}>
                <title>{`${s.name}: ${span(s.first, s.last)}`}</title>
                <text x={0} y={y} dy="0.32em" style={{ fill: 'var(--ink-2)', fontSize: 12 }}>{s.name.length > 30 ? s.name.slice(0, 29) + '…' : s.name}</text>
                <line className="gridline" x1={lw} x2={lw + pw} y1={y} y2={y} />
                {x1 - x0 < 4
                  ? <circle cx={lw + x0} cy={y} r={4.5} fill="var(--s1)" stroke="var(--surface)" strokeWidth={2} />
                  : <rect x={lw + x0} y={y - 4} width={x1 - x0} height={8} rx={4} fill="var(--s1)" />}
              </g>
            );
          })}
          <g transform={`translate(${lw},${sources.length * rh + 4})`}>
            {timeTicks(x.domain()[0].getTime(), x.domain()[1].getTime(), pw).map(k => <text key={k.t} x={x(k.t)} y={12} textAnchor="middle">{k.label}</text>)}
          </g>
        </svg>
      )}
    </div>
  );
}
