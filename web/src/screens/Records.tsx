import { useEffect, useMemo, useRef, useState } from 'react';
import { fmtDate, go, href, PageHead, Segmented, useApi, type Route } from 'vault-kit/ui';
import type { Order, Overview, ToSettle } from '../lib/api';
import { AddDocument } from '../components/AddDocument';
import { post } from '../lib/intake';
import { DocLink, openDoc } from '../components/DocPanel';
import { Sources } from './Sources';

interface DocRow { file: string; kind: string; date: string | null; issuer: string | null; author: string | null; title: string | null; claim: string | null; extract: string | null; facts: number; copies: number }
interface DocsData { docs: DocRow[]; hits: { file: string; snippet: string }[] | null; settle: ToSettle[] }
interface Note { file: string; chars: number; text: string | null }
interface Check { topic: string; history: string; record: string; kind: string }
const COUNTED: Record<string, string> = { conflict: 'differ', partial: 'agree in part', filled: 'gaps filled', missing: 'not in your history' };
const CHECK: Record<string, [string, string]> = { conflict: ['pill low', 'Differs'], partial: ['pill follow', 'Partly agrees'], filled: ['pill ok', 'Gap filled'], missing: ['pill high', 'Not in your history'] };
interface StudyRow { date: string; type: string; name: string; result: string | null; source_file: string | null; state: string | null }
interface StudiesData { studies: StudyRow[]; loose: { kind: string; path: string; title: string; note: string | null }[]; orders: Order[] }
type Tab = 'documents' | 'studies' | 'appointments' | 'insurance' | 'notes' | 'sources';
const TABS: Tab[] = ['documents', 'studies', 'appointments', 'insurance', 'notes', 'sources'];
interface Appt { date: string; time: string | null; who: string; what: string | null; place: string | null; status: string; basis: string | null; source: string }
interface ClaimLine { invoice: string | null; category: string | null; outcome: string | null; note: string | null; date: string | null; title: string | null; file: string | null }
interface Claim { folio: string; kind: string | null; received: string | null; issued: string | null; diagnosis: string | null; hospital: string | null; procedure: string | null; doctor: string | null; notAuthorised: string | null;
  submissions: { date: string | null; documents: number }[]; requests: { date: string | null; reason: string | null }[]; lines: ClaimLine[] }
interface Imported { items: { id: string; category: string; date: string; title: string; certainty: string | null; status: string; placed: string; note: string | null }[];
  conflicts: { topic: string; record: string; imported: string; left: string; settled: string | null }[]; corrections: { topic: string; was: string; now: string; basis: string }[] }
/** How sure an appointment is, as a pill: held, planned with no sign of how it ended, probable, or cancelled. */
const SURE = (s: string): [string, string] => (/cancel/i.test(s) ? ['pill follow', 'Cancelled'] : /completed|took place/i.test(s) ? ['pill ok', 'Held'] : /probable/i.test(s) ? ['pill low', 'Probable'] : /moved/i.test(s) ? ['pill follow', 'Moved']
  : /enquiry|looked up|offered/i.test(s) ? ['pill follow', cap(s)] : ['pill reported', 'Planned, outcome not known']);
const OUTCOME: Record<string, string> = { paid: 'pill ok', refused: 'pill high', 'held back': 'pill low' };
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
        <Segmented label="Section" value={tab} options={[['documents', 'Documents'], ['studies', 'Studies'], ['appointments', 'Appointments'], ['insurance', 'Insurance'], ['notes', 'Your notes'], ['sources', 'Sources']]} onChange={k => go('/records', { tab: k === 'documents' ? undefined : k }, true)} />
        <AddDocument />
      </PageHead>
      {tab === 'documents' && <Documents q0={route.q.get('q') ?? ''} />}
      {tab === 'studies' && <Studies />}
      {tab === 'appointments' && <Appointments />}
      {tab === 'insurance' && <Insurance />}
      {tab === 'notes' && <><Notes /><HistoryCheck /><ImportCheck /></>}
      {tab === 'sources' && <><Sources /><ImportItems /></>}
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
      {data.settle.length > 0 && (
        <section className="surface">
          <header><h2>To settle</h2><span>{data.settle.length}</span></header>
          <ul className="small" style={{ margin: 0, paddingLeft: 20 }}>
            {data.settle.map((x, i) => (
              // what a document says against the record, or (with no file) what the person said in About you
              <li key={i}>{x.topic}: your record says {x.onFile ?? 'nothing'}, {x.file
                ? <><DocLink file={x.file}>{x.file.split('/').pop()}</DocLink> says {x.document ?? 'nothing'}</>
                : <>you said {x.document ?? 'nothing'} in <a href={href('/about')}>About you</a></>}</li>
            ))}
          </ul>
        </section>
      )}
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
  if (!data.studies.length && !data.loose.length) return data.orders?.length ? <Orders orders={data.orders} /> : <section className="surface empty">No studies in this record.</section>;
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
    <>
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
                <span className="im-end">{s.state && STATE[s.state] && <i className={STATE[s.state][0]}>{STATE[s.state][1]}</i>}{s.source_file && /\.(pdf|jpe?g|png)$/i.test(s.source_file) ? <DocLink file={s.source_file}>Report</DocLink> : null}</span>
              </div>
            ))}
          </div>
        );
      })}
      {stray.length > 0 && <div className="im-type"><h3>Other pictures · {stray.length}</h3>{stray.map(x => <Loose key={x.path} x={x} />)}</div>}
    </section>
    <Orders orders={data.orders ?? []} />
    </>
  );
}

const sameOrder = (a: Order, b: Order) => a.test === b.test && a.date === b.date;
/** What was ordered and has no result yet, with a way to clear an order that will never be done; settled ones sit below, collapsed. */
function Orders({ orders }: { orders: Order[] }) {
  const [busy, setBusy] = useState<Order | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = useRef(0);
  useEffect(() => () => { run.current++; }, []);
  if (!orders.length) return null;
  const open = orders.filter(o => o.state === 'open');
  const closed = orders.filter(o => o.state !== 'open');
  async function clear(o: Order) {
    const me = ++run.current;
    setBusy(o); setError(null);
    const { ok, body } = await post('/intake/orders/clear', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ test: o.test, date: o.date }) });
    if (me !== run.current) return;
    if (!ok) { setBusy(null); return setError(body.error); }
    // The page caches /api/studies for its life, so look at it directly until the order has left the open list, then reload.
    for (let i = 0; i < 45; i++) {
      try {
        const d: StudiesData = await (await fetch('/api/studies', { cache: 'no-store' })).json();
        if (me !== run.current) return;
        const now = d.orders?.find(x => sameOrder(x, o));
        if (!now || now.state !== 'open') return location.reload();
      } catch { /* the API may be reopening the vault; try again */ }
      await new Promise(res => setTimeout(res, 2000));
      if (me !== run.current) return;
    }
    setBusy(null);
    setError('The order is cleared, but this page has not caught up yet. Reload it in a moment.');
  }
  const link = (o: Order) => (o.file ? <DocLink file={o.file}>Document</DocLink> : null);
  return (
    <>
      {open.length > 0 && (
        <section className="surface">
          <header><h2>Ordered, not registered</h2><span>{open.length}</span></header>
          {error && <p className="small" role="alert">{error}</p>}
          {open.map(o => (
            <div key={`${o.test}|${o.date}`} className="im-row">
              <time>{o.date ? fmtDate(o.date) : 'Undated'}</time>
              <span><b>{o.test}</b>{o.by && <small>Ordered by {o.by}</small>}</span>
              <span className="im-end">{link(o)}<button className="chipbtn" aria-label={`Clear order ${o.test}${o.date ? ` of ${fmtDate(o.date)}` : ''}`} disabled={busy !== null} onClick={() => void clear(o)}>{busy && sameOrder(busy, o) ? 'Clearing…' : 'Clear'}</button></span>
            </div>
          ))}
        </section>
      )}
      {closed.length > 0 && (
        <section className="surface">
          <details className="im-files">
            <summary>Registered and cleared orders · {closed.length}</summary>
            {closed.map((o, i) => (
              <div key={i} className="im-row">
                <time>{o.date ? fmtDate(o.date) : 'Undated'}</time>
                <span><b>{o.test}</b><small>{o.state === 'registered' ? `Registered${o.registeredBy ? ` by ${o.registeredBy}` : ''}${o.registeredOn ? ` on ${fmtDate(o.registeredOn)}` : ''}` : 'Cleared'}{o.by ? ` · ordered by ${o.by}` : ''}</small></span>
                <span className="im-end">{link(o)}</span>
              </div>
            ))}
          </details>
        </section>
      )}
    </>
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

/** Every appointment on record, newest first, with how sure each one is and where it is known from. */
function Appointments() {
  const { data } = useApi<Appt[]>('/api/appointments');
  const [sure, setSure] = useState('All');
  const [year, setYear] = useState<string | null>(null);
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.length) return <section className="surface empty">No appointments in this record.</section>;
  const label = (a: Appt) => SURE(a.status)[1];
  const kinds = [...data.reduce((m, a) => m.set(label(a), (m.get(label(a)) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]);
  const bySure = data.filter(a => sure === 'All' || label(a) === sure);
  const years = [...new Set(data.map(a => a.date.slice(0, 4)))].sort().reverse();
  const most = Math.max(1, ...years.map(y => bySure.filter(a => a.date.startsWith(y)).length));
  const rows = bySure.filter(a => !year || a.date.startsWith(year));
  const groups: [string, Appt[]][] = [];
  for (const a of rows) { const y = a.date.slice(0, 4); if (groups[groups.length - 1]?.[0] === y) groups[groups.length - 1][1].push(a); else groups.push([y, [a]]); }
  return (
    <>
      <section className="surface dc-top">
        <div className="dc-years" role="group" aria-label="Year">
          {years.map(y => { const n = bySure.filter(a => a.date.startsWith(y)).length; return (
            <button key={y} aria-pressed={year === y} disabled={!n} onClick={() => setYear(year === y ? null : y)} title={`${n} appointments`}><i style={{ height: `${Math.max(n ? 6 : 0, (n / most) * 100)}%` }} /><b>{n}</b><span>{y}</span></button>); })}
        </div>
        <div className="dc-kinds" role="group" aria-label="How sure">
          <button className="chipbtn" aria-pressed={sure === 'All'} onClick={() => setSure('All')}>All<span>{data.length}</span></button>
          {kinds.map(([k, n]) => <button key={k} className="chipbtn" aria-pressed={sure === k} onClick={() => setSure(sure === k ? 'All' : k)}>{k}<span>{n}</span></button>)}
        </div>
      </section>
      <section className="surface">
        {groups.map(([y, as]) => (
          <div key={y} className="dc-group">
            <h3>{y}<span>{as.length}</span></h3>
            <div className="dc-list">
              {as.map((a, i) => (
                <div key={i} className="dc-row ap-row">
                  <time><b>{+a.date.slice(8, 10)}</b>{MON[+a.date.slice(5, 7) - 1]}</time>
                  <span className="dc-what"><b>{a.who}</b><small>{[a.time, a.what && cap(a.what), a.place].filter(Boolean).join(' · ')}</small><small className="muted">{[a.source, a.basis].filter(Boolean).join(' · ')}</small></span>
                  <span className="dc-read"><i className={SURE(a.status)[0]} style={{ fontStyle: 'normal' }}>{SURE(a.status)[1]}</i></span>
                </div>
              ))}
            </div>
          </div>
        ))}
        {!rows.length && <div className="empty">No appointments match.</div>}
      </section>
    </>
  );
}

/** What was claimed from an insurer, folio by folio: what was sent, what was asked for, and how each line was settled. */
function Insurance() {
  const { data } = useApi<Claim[]>('/api/claims');
  if (!data) return <p className="muted">Loading…</p>;
  if (!data.length) return <section className="surface empty">No insurance claims in this record.</section>;
  return (
    <>
      {data.map(c => (
        <section key={c.folio} className="surface">
          <header><h2>{cap(c.kind ?? 'Claim')}</h2><span>{[c.received && `received ${fmtDate(c.received)}`, c.issued && `issued ${fmtDate(c.issued)}`].filter(Boolean).join(' · ')}</span></header>
          <div className="kv-row"><span className="muted">Folio</span><span className="kv-right num">{c.folio}</span></div>
          {c.diagnosis && <div className="kv-row"><span className="muted">Diagnosis</span><span className="kv-right">{c.diagnosis}</span></div>}
          {c.hospital && <div className="kv-row"><span className="muted">Hospital</span><span className="kv-right">{c.hospital}</span></div>}
          {c.doctor && <div className="kv-row"><span className="muted">Treating doctor</span><span className="kv-right">{c.doctor}</span></div>}
          {c.procedure && <div className="kv-row in-long"><span className="muted">Authorised</span><span>{c.procedure}</span></div>}
          {c.notAuthorised && <div className="kv-row in-long"><span className="muted">Not authorised</span><span>{c.notAuthorised}</span></div>}
          {c.submissions.length > 0 && <div className="kv-row"><span className="muted">Sent</span><span className="kv-right">{c.submissions.map(s => `${s.documents} ${s.documents === 1 ? 'document' : 'documents'}${s.date ? ` on ${fmtDate(s.date)}` : ''}`).join(' · ')}</span></div>}
          {c.requests.map((r, i) => <div key={i} className="kv-row in-long"><span className="muted">Asked for{r.date ? ` · ${fmtDate(r.date)}` : ''}</span><span>{r.reason}</span></div>)}
          {c.lines.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 12 }}><table>
              <thead><tr><th>Invoice</th><th>What</th><th>Insurer's category</th><th>Outcome</th><th>Insurer's note</th></tr></thead>
              <tbody>{c.lines.map((l, i) => (
                <tr key={i}><td style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{l.file ? <DocLink file={l.file}>{l.invoice}</DocLink> : l.invoice}</td>
                  <td>{l.title ?? ''}{l.date && <div className="muted small">{fmtDate(l.date)}</div>}</td><td>{l.category ?? ''}</td>
                  <td>{l.outcome && <i className={OUTCOME[l.outcome] ?? 'pill follow'} style={{ fontStyle: 'normal' }}>{cap(l.outcome)}</i>}</td><td className="muted">{l.note ?? ''}</td></tr>
              ))}</tbody>
            </table></div>
          )}
        </section>
      ))}
    </>
  );
}

/** Where an import or a paper disagrees with the record: both sides, and how the pair was left or what settled it. */
function ImportCheck() {
  const { data } = useApi<Imported>('/api/imported');
  if (!data || (!data.conflicts.length && !data.corrections.length)) return null;
  return (
    <>
      {data.conflicts.length > 0 && (
        <section className="surface">
          <header><h2>Open questions</h2><span>{[`${data.conflicts.filter(r => !r.settled).length} open`, data.conflicts.some(r => r.settled) && `${data.conflicts.filter(r => r.settled).length} settled`].filter(Boolean).join(' · ')}</span></header>
          <div className="table-wrap"><table className="hc hc4">
            <thead><tr><th>Topic</th><th>The record had</th><th>The other source says</th><th>Now</th></tr></thead>
            <tbody>{data.conflicts.map((r, i) => <tr key={i}><td><b style={{ fontWeight: 650 }}>{r.topic}</b></td><td>{r.record}</td><td>{r.imported}</td>
              <td className={r.settled ? undefined : 'muted'}>{r.settled ? <><i className="pill ok" style={{ fontStyle: 'normal' }}>Settled</i><div style={{ marginTop: 4 }}>{r.settled}</div></> : r.left}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
      {data.corrections.length > 0 && (
        <section className="surface">
          <header><h2>Corrected</h2><span>{data.corrections.length}</span></header>
          <div className="table-wrap"><table className="hc hc4">
            <thead><tr><th>Topic</th><th>Was</th><th>Now</th><th>Shown by</th></tr></thead>
            <tbody>{data.corrections.map((r, i) => <tr key={i}><td><b style={{ fontWeight: 650 }}>{r.topic}</b></td><td>{r.was}</td><td>{r.now}</td><td className="muted">{r.basis}</td></tr>)}</tbody>
          </table></div>
        </section>
      )}
    </>
  );
}

/** Every item brought in from another collection, with what was done with it. */
function ImportItems() {
  const { data } = useApi<Imported>('/api/imported');
  const [open, setOpen] = useState(false);
  if (!data?.items.length) return null;
  const count = (s: string) => data.items.filter(x => x.status === s).length;
  const states = [...new Set(data.items.map(x => x.status))];
  const cats = [...new Set(data.items.map(x => x.category))];
  return (
    <section className="surface">
      <header><h2>Brought in from another collection</h2><span>{data.items.length} items · {states.map(s => `${count(s)} ${s}`).join(' · ')}</span></header>
      <div className="table-wrap"><table>
        <thead><tr><th>Kind</th><th className="num">Items</th><th>Where they went</th></tr></thead>
        <tbody>{cats.map(c => { const xs = data.items.filter(x => x.category === c); return (
          <tr key={c}><td><b style={{ fontWeight: 650 }}>{cap(c)}</b></td><td className="num">{xs.length}</td><td>{[...new Set(xs.flatMap(x => x.placed.split('; ')))].join(' · ')}</td></tr>); })}</tbody>
      </table></div>
      <button className="chipbtn" style={{ marginTop: 12 }} onClick={() => setOpen(o => !o)}>{open ? 'Hide the items' : `Show all ${data.items.length}`}</button>
      {open && (
        <div className="table-wrap" style={{ marginTop: 12 }}><table>
          <thead><tr><th>Date</th><th>Item</th><th>Status</th><th>Where it went</th></tr></thead>
          <tbody>{data.items.map(x => (
            <tr key={x.id}><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(x.date)}</td><td><b style={{ fontWeight: 650 }}>{x.title}</b>{(x.note || x.certainty) && <div className="muted small">{x.note ?? x.certainty}</div>}</td>
              <td style={{ whiteSpace: 'nowrap' }}><i className={x.status === 'imported' ? 'pill ok' : 'pill low'} style={{ fontStyle: 'normal' }}>{cap(x.status)}</i></td><td>{x.placed}</td></tr>
          ))}</tbody>
        </table></div>
      )}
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
