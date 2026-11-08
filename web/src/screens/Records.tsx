import { useEffect, useMemo, useState } from 'react';
import { useApi, type Overview } from '../lib/api';
import { fmtDate, fmtNum } from '../lib/format';
import { go, type Route } from '../lib/router';
import { openDoc } from '../components/DocPanel';
import { AboutYou, BASIS_LABEL, type ProfileData } from './AboutYou';
import { DocLink } from '../components/DocPanel';

interface RecordsData {
  profile: { detail: string; value: string; basis: string; source: string }[];
  conditions: { name: string; since: string; status: string; reported: number }[];
  toConfirm: { title: string; text: string }[];
  excluded: string[];
  archives: { collection: string; what: string; files: number; bytes: number; verified: string | null }[];
  notes: { file: string; chars: number }[];
}
interface DocRow { file: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null; extract: string | null; facts: number; copies: number }
interface DocsData { docs: DocRow[]; hits: { file: string; snippet: string }[] | null }

const TABS: [string, string][] = [['about', 'About you'], ['conditions', 'Conditions'], ['documents', 'Documents'], ['questions', 'Open questions'], ['sources', 'Sources']];
const BASIS: Record<string, [string, string]> = { doc: ['Documented', 'follow'], dev: ['Device', 'follow'], rep: ['Reported', 'reported'], calc: ['Calculated', 'follow'] };
export const Basis = ({ b }: { b: string }) => { const [l, c] = BASIS[b] ?? [b, 'follow']; return <span className={`pill ${c}`}>{l}</span>; };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Records({ route, overview }: { route: Route; overview: Overview }) {
  const tab = route.q.get('tab') ?? 'about';
  const { data } = useApi<RecordsData>('/api/records');
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Records</h1>
          <p>Who you are on paper, what's been diagnosed, every document, and what still needs confirming.</p>
        </div>
      </div>
      <div className="seg" role="tablist" aria-label="Records sections" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => go('/records', { tab: k }, true)}>{l}{k === 'questions' && data ? ` (${data.toConfirm.length})` : ''}</button>)}
      </div>
      {!data && <p className="muted">Loading…</p>}
      {tab === 'about' && <AboutYou />}
      {data && tab === 'conditions' && <Conditions data={data} />}
      {tab === 'documents' && <Documents q0={route.q.get('q') ?? ''} />}
      {data && tab === 'questions' && <Questions data={data} />}
      {data && tab === 'sources' && <Sources data={data} overview={overview} />}
    </div>
  );
}

function Conditions({ data }: { data: RecordsData }) {
  return (
    <section className="card">
      <table>
        <thead><tr><th>Condition</th><th>Since</th><th>Status</th><th>Basis</th></tr></thead>
        <tbody>{data.conditions.map(c => (
          <tr key={c.name}>
            <td><b style={{ fontWeight: 600 }}>{c.name}</b></td>
            <td className="muted" style={{ whiteSpace: 'nowrap' }}>{c.since}</td>
            <td>{c.status}</td>
            <td style={{ width: 1 }}><Basis b={c.reported ? 'rep' : 'doc'} /></td>
          </tr>
        ))}</tbody>
      </table>
      <p className="small muted" style={{ margin: '10px 0 0' }}><b style={{ fontWeight: 600 }}>Documented</b> means a report or clinical note says so. <b style={{ fontWeight: 600 }}>Reported</b> means you said so and no document on file confirms it yet.</p>
    </section>
  );
}

function Documents({ q0 }: { q0: string }) {
  const [q, setQ] = useState(q0);
  const [debounced, setDebounced] = useState(q0);
  const [kind, setKind] = useState('All');
  useEffect(() => { const id = setTimeout(() => setDebounced(q.trim()), 250); return () => clearTimeout(id); }, [q]);
  const { data, loading } = useApi<DocsData>(`/api/documents${debounced ? `?q=${encodeURIComponent(debounced)}` : ''}`);
  const kinds = useMemo(() => {
    const c = new Map<string, number>();
    for (const d of data?.docs ?? []) c.set(cap(d.kind), (c.get(cap(d.kind)) ?? 0) + 1);
    return [...c].sort((a, b) => b[1] - a[1]);
  }, [data]);
  if (!data) return <p className="muted">Loading…</p>;
  const snip = new Map((data.hits ?? []).map(h => [h.file, h.snippet]));
  const order = data.hits ? new Map(data.hits.map((h, i) => [h.file, i])) : null;
  let rows = data.docs.filter(d => kind === 'All' || cap(d.kind) === kind);
  if (order) rows = rows.filter(d => order.has(d.file)).sort((a, b) => order.get(a.file)! - order.get(b.file)!);
  return (
    <section className={`card${loading ? ' loading' : ''}`}>
      <div className="toolbar" style={{ marginBottom: 10 }}>
        <input className="input" type="search" placeholder="Search the text of every document, like insulina or apnea" value={q} onChange={e => setQ(e.target.value)} style={{ flex: 1, minWidth: 240 }} aria-label="Search documents" />
        <select className="input" value={kind} onChange={e => setKind(e.target.value)} aria-label="Document type">
          <option value="All">All types ({data.docs.length})</option>
          {kinds.map(([k, n]) => <option key={k} value={k}>{k} ({n})</option>)}
        </select>
      </div>
      <p className="small muted" style={{ margin: '0 0 6px' }}>{order ? `${rows.length} document${rows.length === 1 ? '' : 's'} mention “${debounced}”.` : `${rows.length} documents, newest first. Duplicate copies are merged.`}</p>
      <div>
        {rows.map(d => (
          <button key={d.file} onClick={() => openDoc(d.file)} className="doc-row">
            <span className="small muted num" style={{ whiteSpace: 'nowrap' }}>{d.date ? fmtDate(d.date) : 'Undated'}</span>
            <span style={{ minWidth: 0 }}>
              <b style={{ fontWeight: 600 }}>{d.title ?? d.kind}</b>
              <span className="small muted" style={{ display: 'block' }}>{cap(d.kind)}{d.issuer ? ` · ${d.issuer}` : ''}{d.facts ? ` · ${d.facts} fact${d.facts === 1 ? "" : "s"} read` : d.extract === 'results table' ? ' · results in Labs' : ''}{d.copies ? ` · ${d.copies} cop${d.copies > 1 ? 'ies' : 'y'}` : ''}</span>
              {snip.get(d.file) && <span className="small" style={{ display: 'block', color: 'var(--ink-2)', marginTop: 2 }}><Snippet s={snip.get(d.file)!} /></span>}
            </span>
          </button>
        ))}
        {!rows.length && <div className="empty">No documents match.</div>}
      </div>
    </section>
  );
}

/** Snippets come from the search index with [[…]] around matches; rendered as text, never as HTML. */
function Snippet({ s }: { s: string }) {
  const parts = s.replace(/\s+/g, ' ').split(/(\[\[.*?\]\])/g);
  return <>{parts.map((p, i) => p.startsWith('[[') ? <mark key={i} style={{ background: 'color-mix(in srgb, var(--warning) 35%, transparent)', color: 'inherit', borderRadius: 3, padding: '0 1px' }}>{p.slice(2, -2)}</mark> : <span key={i}>{p}</span>)}</>;
}

function Questions({ data }: { data: RecordsData }) {
  return (
    <div className="grid g2">
      {data.toConfirm.map(c => (
        <section key={c.title} className="card">
          <h2 style={{ fontSize: 15.5 }}>{c.title}</h2>
          <p className="small" style={{ margin: '4px 0 0', color: 'var(--ink-2)' }}>{c.text}</p>
        </section>
      ))}
    </div>
  );
}

function Sources({ data, overview }: { data: RecordsData; overview: Overview }) {
  const { data: prof } = useApi<ProfileData>('/api/profile');
  return (
    <div className="grid g2" style={{ alignItems: 'start' }}>
      {prof && (
        <section className="card" style={{ gridColumn: '1 / -1' }}>
          <div className="card-head"><h2>Where your profile facts come from</h2><span className="small muted">facts shown in About you</span></div>
          <div className="table-wrap"><table>
            <thead><tr><th>Fact</th><th>Value</th><th>How it's known</th><th>Source</th></tr></thead>
            <tbody>
              {prof.facts.map(f => (
                <tr key={f.key}><td style={{ whiteSpace: 'nowrap' }}>{f.label}</td><td><b style={{ fontWeight: 600 }}>{f.value}</b></td><td style={{ whiteSpace: 'nowrap' }}>{BASIS_LABEL[f.basis]}</td>
                  <td className="small" style={{ color: 'var(--ink-2)' }}>{f.source}{f.as_of ? ` As of ${fmtDate(f.as_of)}.` : ''} {f.source_file && <DocLink file={f.source_file}>Document</DocLink>}</td></tr>
              ))}
              {prof.surgeries.map(x => (
                <tr key={x.name}><td style={{ whiteSpace: 'nowrap' }}>Surgery</td><td><b style={{ fontWeight: 600 }}>{x.name}</b></td><td>{BASIS_LABEL[x.basis]}</td>
                  <td className="small" style={{ color: 'var(--ink-2)' }}>{x.source} {x.source_file && <DocLink file={x.source_file}>Document</DocLink>}</td></tr>
              ))}
            </tbody>
          </table></div>
        </section>
      )}
      {prof && prof.devices.length > 0 && (
        <section className="card">
          <div className="card-head"><h2>Devices and apps</h2><span className="small muted">records each one wrote</span></div>
          <table>
            <thead><tr><th>Device or app</th><th>From</th><th>To</th><th className="num">Records</th></tr></thead>
            <tbody>{prof.devices.map(d => (
              <tr key={d.name}><td>{d.name}<div className="small muted">{d.source}</div></td><td className="num" style={{ whiteSpace: 'nowrap' }}>{d.first ? fmtDate(d.first) : '—'}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{d.last ? fmtDate(d.last) : '—'}</td>
                <td className="num">{d.records != null ? `${d.records.toLocaleString('en-US')}${d.unit ? ' ' + d.unit : ''}` : '—'}</td></tr>
            ))}</tbody>
          </table>
        </section>
      )}
      <section className="card">
        <div className="card-head"><h2>Measured data</h2></div>
        <table>
          <thead><tr><th>Source</th><th>From</th><th>To</th><th className="num">Measures</th></tr></thead>
          <tbody>{overview.coverage.map(c => (
            <tr key={c.source}><td>{c.source}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.first)}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(c.last)}</td><td className="num">{c.measures}</td></tr>
          ))}</tbody>
        </table>
      </section>
      <section className="card">
        <div className="card-head"><h2>Originals in the archive</h2><span className="small muted">checksummed copies</span></div>
        <table>
          <thead><tr><th>Collection</th><th className="num">Files</th><th className="num">Size</th></tr></thead>
          <tbody>{data.archives.map(a => (
            <tr key={a.collection}><td>{a.what}</td><td className="num">{a.files.toLocaleString('en-US')}</td><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtNum(a.bytes / 1e6, 0)} MB</td></tr>
          ))}</tbody>
        </table>
        {data.archives[0]?.verified && <p className="small muted" style={{ margin: '8px 0 0' }}>Every file was read back and its checksum matched on {fmtDate(data.archives[0].verified.slice(0, 10))}.</p>}
      </section>
      <section className="card">
        <div className="card-head"><h2>Left out on purpose</h2></div>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-2)' }}>{data.excluded.map(x => <li key={x}>{x}</li>)}</ul>
      </section>
      <section className="card">
        <div className="card-head"><h2>Your own notes</h2><span className="small muted">kept separate from documents</span></div>
        <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--ink-2)' }}>{data.notes.map(n => <li key={n.file}>{n.file} <span className="muted small">· {fmtNum(n.chars / 1000, 0)}K characters</span></li>)}</ul>
      </section>
    </div>
  );
}
