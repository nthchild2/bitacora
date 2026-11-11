import { useState } from 'react';
import { scaleUtc } from 'd3-scale';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum, t } from '../lib/format';
import { href } from '../lib/router';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';

interface Part { name: string; detail: string | null; first: string | null; last: string | null; items: number | null; unit: string | null }
export interface Source {
  id: string; kind: string; name: string; detail: string | null; first: string | null; last: string | null; items: number; unit: string;
  measures: number; archive: { collection: string; files: number; bytes: number; verified: string | null } | null; parts: Part[];
}
interface VaultFacts { times: { basis: string; note: string; tables: string[] }[]; notes: { kind: string; text: string }[]; files: { archive: number; cpap: number; dicom: number } }

const KIND_ORDER = ['Device export', 'Device memory card', 'Documents', 'Email', 'Chat export', 'Scan (DICOM)', 'Your notes'];
const count = (n: number | null, unit: string | null) => (n == null ? '' : `${n.toLocaleString('en-US')} ${unit ?? ''}`.trim());
const size = (b: number) => (b >= 1e9 ? `${fmtNum(b / 1e9, 1)} GB` : `${fmtNum(b / 1e6, 0)} MB`);
const span = (a: string | null, b: string | null) => (!a ? '' : a === b || !b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Where the data comes from: when each source covers, what it holds, whether its original files are archived, and how its times are known. */
export function Sources() {
  const { data } = useApi<Source[]>('/api/sources');
  const { data: vault } = useApi<VaultFacts>('/api/vault');
  if (!data) return <p className="muted">Loading…</p>;
  const sorted = [...data].sort((a, b) => (KIND_ORDER.indexOf(a.kind) + 1 || 99) - (KIND_ORDER.indexOf(b.kind) + 1 || 99) || (a.first ?? '').localeCompare(b.first ?? ''));
  const archived = data.filter(s => s.archive).length;
  return (
    <>
      <section className="surface">
        <div className="statline">
          <div><span className="caption">Sources</span><b>{data.length}</b></div>
          <div><span className="caption">Originals archived</span><b>{archived} of {data.length}</b></div>
          <div><span className="caption">Measures charted</span><b>{data.reduce((s, x) => s + x.measures, 0)}</b></div>
          {vault && <div><span className="caption">Archived files</span><b>{vault.files.archive.toLocaleString('en-US')}</b><a className="small" href={href('/data', { t: 'archive_files' })}>See every file</a></div>}
        </div>
      </section>
      <section className="surface"><Coverage sources={sorted.filter(s => s.first)} /></section>
      <div className="sr-grid">{sorted.map(s => <SourceCard key={s.id} s={s} />)}</div>
      {vault && vault.times.length > 0 && (
        <section className="surface">
          <header><h2>How each time is known</h2><a href={href('/data', { t: 'time_basis' })}>Every time column</a></header>
          <div className="table-wrap"><table>
            <thead><tr><th>Basis</th><th>Source</th><th>Tables</th></tr></thead>
            <tbody>{vault.times.map((r, i) => <tr key={i}><td style={{ whiteSpace: 'nowrap' }}><b style={{ fontWeight: 650 }}>{cap(r.basis)}</b></td><td>{cap(r.note)}</td><td className="muted small">{r.tables.join(', ')}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
      {vault && (vault.notes.length > 0 || vault.files.cpap > 0 || vault.files.dicom > 0) && (
        <div className="grid g2">
          {vault.notes.length > 0 && (
            <section className="surface">
              <header><h2>Left out of the record</h2><span>{vault.notes.length}</span></header>
              {vault.notes.map((n, i) => <div key={i} className="kv-row"><span>{n.text}</span></div>)}
            </section>
          )}
          <section className="surface">
            <header><h2>File lists</h2></header>
            {vault.files.cpap > 0 && <a className="kv-row" href={href('/data', { t: 'cpap_files' })}><span>CPAP machine settings and logs</span><b>{vault.files.cpap} files ›</b></a>}
            {vault.files.dicom > 0 && <a className="kv-row" href={href('/data', { t: 'dicom_files' })}><span>Scan image files</span><b>{vault.files.dicom.toLocaleString('en-US')} files ›</b></a>}
            {vault.files.archive > 0 && <a className="kv-row" href={href('/data', { t: 'archive_files' })}><span>Archived originals, with checksums</span><b>{vault.files.archive.toLocaleString('en-US')} files ›</b></a>}
          </section>
        </div>
      )}
    </>
  );
}

function SourceCard({ s }: { s: Source }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="surface sr-card">
      <div className="sr-head">
        <div><span className="caption">{s.kind}</span><h3>{s.name}</h3><p>{[span(s.first, s.last), s.detail].filter(Boolean).join(' · ')}</p></div>
        {s.archive ? <a className="sr-badge ok" href={href('/data', { t: 'archive_files', q: s.archive.collection })} title={`${s.archive.collection}.zip · ${s.archive.files.toLocaleString('en-US')} files · ${size(s.archive.bytes)}`}>Archived{s.archive.verified ? ' ✓' : ''}</a> : <span className="sr-badge">Not archived</span>}
      </div>
      <div className="sr-figs">
        <div><b>{s.items.toLocaleString('en-US')}</b><span>{s.unit}</span></div>
        {s.measures > 0 && <div><b>{s.measures}</b><span>measures charted</span></div>}
        {s.archive && <div><b>{size(s.archive.bytes)}</b><span>{s.archive.files.toLocaleString('en-US')} files kept</span></div>}
      </div>
      {s.parts.length > 0 && (
        <>
          <button className="chipbtn" onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? 'Hide' : 'Show'} {s.parts.length} parts</button>
          {open && <div className="table-wrap"><table><tbody>{s.parts.map(p => (
            <tr key={p.name}><td>{p.name}{p.detail && <span className="muted small"> · {p.detail}</span>}</td><td className="small muted" style={{ whiteSpace: 'nowrap' }}>{span(p.first, p.last)}</td><td className="num small" style={{ whiteSpace: 'nowrap' }}>{count(p.items, p.unit)}</td></tr>
          ))}</tbody></table></div>}
        </>
      )}
    </section>
  );
}

/** When each source has data: a bar for a period, a dot for a single date. */
function Coverage({ sources }: { sources: Source[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const lw = Math.min(220, Math.max(140, w * 0.24)), pw = Math.max(80, w - lw - 8), rh = 26;
  const a = Math.min(...sources.map(s => t(s.first!))), b = Math.max(...sources.map(s => t(s.last ?? s.first!)));
  const x = scaleUtc().domain([a - 30 * 864e5, b + 30 * 864e5]).range([0, pw]);
  return (
    <div ref={ref}>
      <div className="surface-head"><h2>When each source has data</h2></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={sources.length * rh + 22} role="img" aria-label="When each data source has data">
          {sources.map((s, i) => {
            const x0 = x(t(s.first!)), x1 = x(t(s.last ?? s.first!)), y = i * rh + rh / 2;
            return (
              <g key={s.id}>
                <title>{`${s.name}: ${span(s.first, s.last)}`}</title>
                <text x={0} y={y} dy="0.32em" style={{ fill: 'var(--text-2)', fontSize: 12.5 }}>{s.name.length > 30 ? s.name.slice(0, 29) + '…' : s.name}</text>
                <line className="gridline" x1={lw} x2={lw + pw} y1={y} y2={y} />
                {x1 - x0 < 4
                  ? <circle cx={lw + x0} cy={y} r={5} fill="var(--brand)" stroke="var(--card-solid)" strokeWidth={2} />
                  : <rect x={lw + x0} y={y - 5} width={x1 - x0} height={10} rx={5} fill="var(--brand)" />}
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
