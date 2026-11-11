import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi, type Overview } from '../lib/api';
import { go, type Route } from '../lib/router';
import { openDoc } from '../components/DocPanel';
import { Sources } from './Sources';
import { PageHead, Segmented } from '../components/ui';

interface DocRow { file: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null; extract: string | null; facts: number; copies: number }
interface DocsData { docs: DocRow[]; hits: { file: string; snippet: string }[] | null }
interface Note { file: string; chars: number; text: string | null }
type Tab = 'documents' | 'notes' | 'sources';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The colour a kind of document wears, by the part of care it belongs to. */
const tone = (kind: string) => (/lab/i.test(kind) ? 'var(--c-lab)' : /imaging|scan|x-ray|mri/i.test(kind) ? 'var(--c-air)' : /sleep|neuro/i.test(kind) ? 'var(--c-sleep)' : /prescription|order|note|report/i.test(kind) ? 'var(--c-heart)' : /insur|invoice|settlement|form/i.test(kind) ? 'var(--text-3)' : 'var(--c-body)');

/** Everything on paper: each document with what was read from it, your own notes, and where all the data comes from. */
export function Records({ route }: { route: Route; overview: Overview }) {
  const tab: Tab = route.q.get('tab') === 'sources' ? 'sources' : route.q.get('tab') === 'notes' ? 'notes' : 'documents';
  return (
    <div className="page">
      <PageHead title="Documents">
        <Segmented label="Section" value={tab} options={[['documents', 'Documents'], ['notes', 'Your notes'], ['sources', 'Sources']]} onChange={k => go('/records', { tab: k === 'documents' ? undefined : k }, true)} />
      </PageHead>
      {tab === 'documents' && <Documents q0={route.q.get('q') ?? ''} />}
      {tab === 'notes' && <Notes />}
      {tab === 'sources' && <Sources />}
    </div>
  );
}

function Documents({ q0 }: { q0: string }) {
  const [q, setQ] = useState(q0);
  const [debounced, setDebounced] = useState(q0);
  const [kind, setKind] = useState('All');
  const [year, setYear] = useState<string | null>(null);
  useEffect(() => { setQ(q0); setDebounced(q0); }, [q0]);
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
  const yearOf = (d: DocRow) => d.date?.slice(0, 4) ?? 'Undated';
  const byKind = data.docs.filter(d => (kind === 'All' || cap(d.kind) === kind) && (!order || order.has(d.file)));
  const years = [...new Set(data.docs.map(yearOf))].sort().reverse();
  const most = Math.max(1, ...years.map(y => byKind.filter(d => yearOf(d) === y).length));
  let rows = byKind.filter(d => !year || yearOf(d) === year);
  if (order) rows = [...rows].sort((a, b) => order.get(a.file)! - order.get(b.file)!);
  const groups: [string, DocRow[]][] = [];
  if (order) groups.push([`${rows.length} mention “${debounced}”`, rows]);
  else for (const d of rows) { const y = yearOf(d); if (groups[groups.length - 1]?.[0] === y) groups[groups.length - 1][1].push(d); else groups.push([y, [d]]); }
  return (
    <>
      <section className="surface dc-top">
        <input className="textfield dc-search" type="search" placeholder="Search the text of every document" value={q} onChange={e => setQ(e.target.value)} aria-label="Search documents" />
        <div className="dc-years" role="group" aria-label="Year">
          {years.map(y => {
            const n = byKind.filter(d => yearOf(d) === y).length;
            return (
              <button key={y} aria-pressed={year === y} disabled={!n} onClick={() => setYear(year === y ? null : y)} title={`${n} documents`}>
                <i style={{ height: `${Math.max(n ? 6 : 0, (n / most) * 100)}%` }} /><b>{n}</b><span>{y}</span>
              </button>
            );
          })}
        </div>
        <div className="dc-kinds" role="group" aria-label="Kind of document">
          <button className="chipbtn" aria-pressed={kind === 'All'} onClick={() => setKind('All')}>All<span>{data.docs.length}</span></button>
          {kinds.map(([k, n]) => <button key={k} className="chipbtn" aria-pressed={kind === k} onClick={() => setKind(kind === k ? 'All' : k)}><i style={{ background: tone(k) }} />{k}<span>{n}</span></button>)}
        </div>
      </section>
      <section className={`surface${loading ? ' loading' : ''}`}>
        {groups.map(([label, ds]) => (
          <div key={label} className="dc-group">
            <h3>{label}{!order && <span>{ds.length}</span>}</h3>
            <div className="dc-list">
              {ds.map(d => (
                <button key={d.file} onClick={() => openDoc(d.file)} className="dc-row">
                  <time>{d.date ? <><b>{+d.date.slice(8, 10)}</b>{MON[+d.date.slice(5, 7) - 1]}{order ? ` ${d.date.slice(0, 4)}` : ''}</> : '—'}</time>
                  <span className="dc-what">
                    <b>{d.title ?? cap(d.kind)}</b>
                    <small><i style={{ background: tone(d.kind) }} />{cap(d.kind)}{d.issuer ? ` · ${d.issuer}` : ''}{d.author && d.author !== d.issuer ? ` · ${d.author}` : ''}</small>
                    {snip.get(d.file) && <em><Snippet s={snip.get(d.file)!} /></em>}
                  </span>
                  <span className="dc-read">{d.facts ? `${d.facts} fact${d.facts === 1 ? '' : 's'}` : d.extract === 'results table' ? 'Results in Labs' : ''}{d.copies ? <small>{d.copies + 1} copies</small> : null}</span>
                </button>
              ))}
            </div>
          </div>
        ))}
        {!rows.length && <div className="empty">No documents match.</div>}
      </section>
    </>
  );
}

/** Snippets come from the search index with [[…]] around matches; rendered as text, never as HTML. */
function Snippet({ s }: { s: string }) {
  const parts = s.replace(/\s+/g, ' ').split(/(\[\[.*?\]\])/g);
  return <>{parts.map((p, i) => (p.startsWith('[[') ? <mark key={i}>{p.slice(2, -2)}</mark> : <span key={i}>{p}</span>))}</>;
}

const NOTE_TITLE = (file: string) => cap(file.split('/').pop()!.replace(/\.md$/, '').replace(/[-_]/g, ' ').replace(/\b(\d{4}) (\d{2}) (\d{2})\b/, (_, y, m, d) => `· ${+d} ${MON[+m - 1]} ${y}`));
/** What you wrote or told, kept as you gave it. */
function Notes() {
  const { data } = useApi<Note[]>('/api/notes');
  const [open, setOpen] = useState<Note | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open && ref.current && !ref.current.open) ref.current.showModal(); }, [open]);
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.length) return <section className="surface empty">No notes in this record.</section>;
  const first = (n: Note) => (n.text ?? '').split('\n').map(l => l.replace(/^#+\s*/, '').trim()).filter(l => l && !/^[-=]+$/.test(l)).slice(0, 2).join(' · ');
  return (
    <section className="surface">
      <header><h2>Your notes</h2><span>{data.length}</span></header>
      <div className="dc-list">
        {data.map(n => (
          <button key={n.file} className="dc-row" onClick={() => setOpen(n)}>
            <time>—</time>
            <span className="dc-what"><b>{NOTE_TITLE(n.file)}</b><small>{first(n)}</small></span>
            <span className="dc-read">{Math.round(n.chars / 1000).toLocaleString('en-US')}k characters</span>
          </button>
        ))}
      </div>
      {open && (
        <dialog ref={ref} className="panel" aria-labelledby="note-title" onClose={() => setOpen(null)} onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
          <div className="panel-body" style={{ position: 'relative' }}>
            <button className="chipbtn ghost panel-close" onClick={() => ref.current?.close()} aria-label="Close">✕</button>
            <div><div className="small muted">{open.file}</div><h2 id="note-title" style={{ fontSize: 21, marginTop: 2, paddingRight: 36 }}>{NOTE_TITLE(open.file)}</h2></div>
            <div className="doctext" style={{ maxHeight: '64vh', fontSize: 13.5 }}>{open.text}</div>
          </div>
        </dialog>
      )}
    </section>
  );
}
