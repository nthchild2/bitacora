import { useEffect, useMemo, useState } from 'react';
import { useApi, type Overview } from '../lib/api';
import { fmtDate } from '../lib/format';
import { go, type Route } from '../lib/router';
import { openDoc } from '../components/DocPanel';
import { Sources } from './Sources';

interface DocRow { file: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null; extract: string | null; facts: number; copies: number }
interface DocsData { docs: DocRow[]; hits: { file: string; snippet: string }[] | null }

const TABS: [string, string][] = [['documents', 'Documents'], ['sources', 'Sources']];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Records({ route, overview }: { route: Route; overview: Overview }) {
  const tab = route.q.get('tab') === 'sources' ? 'sources' : 'documents';
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Documents</h1>
          <p>Every report, note and form in your records, and where your data comes from.</p>
        </div>
      </div>
      <div className="seg" role="tablist" aria-label="Document sections" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} aria-pressed={tab === k} onClick={() => go('/records', { tab: k }, true)}>{l}</button>)}
      </div>
      {tab === 'documents' && <Documents q0={route.q.get('q') ?? ''} />}
      {tab === 'sources' && <Sources />}
    </div>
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
