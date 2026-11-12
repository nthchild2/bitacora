import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi, type Overview } from '../lib/api';
import { go, type Route } from '../lib/router';
import { DocLink, openDoc } from '../components/DocPanel';
import { fmtDate } from '../lib/format';
import { Sources } from './Sources';
import { PageHead, Segmented } from '../components/ui';

interface DocRow { file: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null; extract: string | null; facts: number; copies: number }
interface DocsData { docs: DocRow[]; hits: { file: string; snippet: string }[] | null }
interface Note { file: string; chars: number; text: string | null }
interface Check { topic: string; history: string; record: string; kind: string }
const COUNTED: Record<string, string> = { conflict: 'differ', partial: 'agree in part', filled: 'gaps filled', missing: 'not in your history' };
const CHECK: Record<string, [string, string]> = { conflict: ['pill low', 'Differs'], partial: ['pill follow', 'Partly agrees'], filled: ['pill ok', 'Gap filled'], missing: ['pill high', 'Not in your history'] };
interface StudyRow { date: string; type: string; name: string; result: string | null; source_file: string | null; state: string | null }
interface StudiesData { studies: StudyRow[]; loose: { kind: string; path: string; title: string; note: string | null }[] }
type Tab = 'documents' | 'studies' | 'notes' | 'sources';
const TABS: Tab[] = ['documents', 'studies', 'notes', 'sources'];
const STATE: Record<string, [string, string]> = { watch: ['pill low', 'Finding'], ok: ['pill ok', 'Clear'], missing: ['pill follow', 'No result on file'] };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** The colour a kind of document wears, by the part of care it belongs to. */
const tone = (kind: string) => (/lab/i.test(kind) ? 'var(--c-lab)' : /imaging|scan|x-ray|mri/i.test(kind) ? 'var(--c-air)' : /sleep|neuro/i.test(kind) ? 'var(--c-sleep)' : /prescription|order|note|report/i.test(kind) ? 'var(--c-heart)' : /insur|invoice|settlement|form/i.test(kind) ? 'var(--text-3)' : 'var(--c-body)');

/** Everything on paper: each document with what was read from it, every study with its result, your own notes, and where all the data comes from. */
export function Records({ route }: { route: Route; overview: Overview }) {
  const tab: Tab = TABS.find(t => t === route.q.get('tab')) ?? 'documents';
  return (
    <div className="page">
      <PageHead title="Documents">
        <Segmented label="Section" value={tab} options={[['documents', 'Documents'], ['studies', 'Studies'], ['notes', 'Your notes'], ['sources', 'Sources']]} onChange={k => go('/records', { tab: k === 'documents' ? undefined : k }, true)} />
      </PageHead>
      {tab === 'documents' && <Documents q0={route.q.get('q') ?? ''} />}
      {tab === 'studies' && <Studies />}
      {tab === 'notes' && <><Notes /><HistoryCheck /></>}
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
/** Every imaging and specialist study, kind by kind, newest first: what it was, what it found, and its report. */
function Studies() {
  const { data } = useApi<StudiesData>('/api/studies');
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.studies.length && !data.loose.length) return <section className="surface empty">No studies in this record.</section>;
  const types = [...new Set(data.studies.map(s => s.type))];
  // a loose picture goes under its own kind of study when that kind is listed, and at the end otherwise
  const kindOf = (k: string) => types.find(t => t.toLowerCase().replace(/[^a-z]/g, '') === k.toLowerCase().replace(/[^a-z]/g, ''));
  const stray = data.loose.filter(x => !kindOf(x.kind));
  const Loose = ({ x }: { x: StudiesData['loose'][number] }) => (
    <div className="im-row">
      <time>Undated</time>
      <span><b>{x.title}</b></span>
      <a className="im-thumb" href={`/files/imaging/${x.path}`} target="_blank" rel="noreferrer"><img src={`/files/imaging/${x.path}`} alt={x.title} loading="lazy" /></a>
    </div>
  );
  return (
    <section className="surface">
      <header><h2>Every imaging and specialist study</h2><span>{data.studies.length}</span></header>
      {types.map(type => {
        const rows = data.studies.filter(s => s.type === type);
        return (
          <div key={type} className="im-type">
            <h3>{type} · {rows.length}</h3>
            {data.loose.filter(x => kindOf(x.kind) === type).map(x => <Loose key={x.path} x={x} />)}
            {rows.map((s, i) => (
              <div key={i} className="im-row">
                <time>{fmtDate(s.date)}</time>
                <span><b>{s.name}</b><small>{s.result}</small></span>
                <span className="im-end">{s.state && STATE[s.state] && <i className={STATE[s.state][0]}>{STATE[s.state][1]}</i>}{s.source_file && /\.pdf$/i.test(s.source_file) ? <DocLink file={s.source_file}>Report</DocLink> : null}</span>
              </div>
            ))}
          </div>
        );
      })}
      {stray.length > 0 && <div className="im-type"><h3>Other pictures · {stray.length}</h3>{stray.map(x => <Loose key={x.path} x={x} />)}</div>}
    </section>
  );
}

function Snippet({ s }: { s: string }) {
  const parts = s.replace(/\s+/g, ' ').split(/(\[\[.*?\]\])/g);
  return <>{parts.map((p, i) => (p.startsWith('[[') ? <mark key={i}>{p.slice(2, -2)}</mark> : <span key={i}>{p}</span>))}</>;
}

const NOTE_TITLE = (file: string) => cap(file.split('/').pop()!.replace(/\.md$/, '').replace(/[-_]/g, ' ').replace(/\b(\d{4}) (\d{2}) (\d{2})\b/, (_, y, m, d) => `· ${+d} ${MON[+m - 1]} ${y}`));
/** What you wrote or told, kept as you gave it. */
/** Your own account of your history, topic by topic, beside what the documents and devices show for the same topic. */
function HistoryCheck() {
  const { data } = useApi<Check[]>('/api/history-check');
  if (!data?.length) return null;
  const kinds = Object.keys(CHECK).filter(k => data.some(r => r.kind === k));
  return (
    <section className="surface">
      <header><h2>Your history against the record</h2><span>{kinds.map(k => `${data.filter(r => r.kind === k).length} ${COUNTED[k]}`).join(' · ')}</span></header>
      <div className="table-wrap"><table className="hc">
        <thead><tr><th>Topic</th><th>Your history</th><th>Documents and devices</th><th /></tr></thead>
        <tbody>{data.map((r, i) => (
          <tr key={i}><td><b style={{ fontWeight: 650 }}>{r.topic}</b></td><td>{r.history}</td><td>{r.record}</td><td style={{ whiteSpace: 'nowrap' }}>{CHECK[r.kind] && <i className={CHECK[r.kind][0]} style={{ fontStyle: 'normal' }}>{CHECK[r.kind][1]}</i>}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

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
