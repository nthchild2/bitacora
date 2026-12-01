import { useEffect, useRef, useState } from 'react';
import { fmtDate, PageHead } from 'vault-kit/ui';
import { post } from '../lib/intake';
import type { AboutEntry, AboutEntryRef, AboutQuestion, AboutSection, AboutState, SaidChoice, SaidProposal, SaidReview } from '../lib/api';
import { Proposals, changed, value, type ProposalRow } from '../components/Proposals';

// About you, the guided flow: what only the person knows, asked section by section. They answer in their own words; the answer is read
// into proposals, each with the words it came from, and they tick, edit and add them. Rules then ask what is still missing, one question
// at a time. Everything goes through the local intake helper (/intake/about/*) and is kept as "You said"; the vault is rebuilt behind it,
// and the flow never waits for that.

const call = (path: string, body: unknown = {}, signal?: AbortSignal) =>
  post(`/intake/about/${path}`, { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal });
const forget = (id: string) => void post(`/intake/about/cancel?id=${encodeURIComponent(id)}`, {});
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const MARK: Record<AboutSection['state'], string> = { done: '✓', partly: '●', 'not started': '○' };
const READING = 'Reading your answer… (about ten seconds)';
const READING_PASTE = 'Reading your text… a long one takes a while: about three minutes for each page.';

// each kind's fields, as an edit shows them
const LIST: [string, string][] = [['text', 'Text']];
const FIELDS: Record<string, [string, string][]> = {
  fact: [['value', 'Value']],
  condition: [['name', 'Name'], ['status', 'Status'], ['since', 'Since'], ['basis', 'Diagnosed or suspected'], ['treated_with', 'Treated with']],
  medication: [['name', 'Name'], ['dose', 'Dose'], ['how_often', 'How often'], ['start', 'Start'], ['changed', 'This dose since'], ['stop', 'Stop'], ['still', 'Still taking it'], ['why_stopped', 'Why it stopped'], ['by', 'Prescribed by']],
  procedure: [['name', 'Name'], ['date', 'Date'], ['where', 'Where'], ['by', 'Done by'], ['why', 'Why']],
  symptom: [['area', 'Area'], ['item', 'What you notice'], ['how_long', 'How long'], ['better_worse', 'Better or worse with']],
  effect: [['treatment', 'Medicine'], ['area', 'Area'], ['effect', 'Effect'], ['note', 'Note']],
  care_team: [['name', 'Name'], ['role', 'Role'], ['where', 'Where']],
  goal: LIST, question: LIST, test_wanted: LIST, idea: LIST, unknown: LIST,
  event: [['title', 'What happened'], ['date', 'Date'], ['category', 'Kind']],
};
// what says which entry it is: an entry already added keeps it (to change it, it is removed and added again)
const IDENTITY: Record<string, string[]> = { fact: ['key'], condition: ['name'], medication: ['name'], procedure: ['name'], symptom: ['area', 'item'],
  effect: ['treatment', 'area'], care_team: ['name'], goal: ['text'], question: ['text'], test_wanted: ['text'], idea: ['text'], unknown: ['text'], event: ['title', 'date'] };
const CHOICES: Record<string, string[]> = { status: ['active', 'being looked into', 'past'], basis: ['diagnosed', 'suspected'], still: ['yes', 'no'],
  effect: ['better', 'worse', 'mixed', 'none', 'unclear'], category: ['illness', 'injury', 'visit', 'procedure', 'other'] };
const DATE_FIELDS = new Set(['start', 'stop', 'date', 'since']);
// what a review can say and an entry's own edit can't: a change of dose with its date is told as a new answer
const REVIEW_ONLY = new Set(['changed']);

/** The two sides of a proposal that disagrees with what is on file: the first thing they differ in, as its buttons say it. */
function sides(p: SaidProposal, row: ProposalRow): [string, string] {
  for (const [k] of FIELDS[p.kind] ?? []) {
    const mine = value(p, row, k), theirs = p.on_file?.fields[k];
    if (mine && theirs && mine.toLowerCase() !== String(theirs).toLowerCase()) return [mine, String(theirs)];
  }
  return ['what you said now', "what's on file"];
}
/** A medicine whose stop, as edited, is before its start. */
const backwards = (p: SaidProposal, row: ProposalRow) => {
  if (p.kind !== 'medication') return null;
  const start = value(p, row, 'start'), stop = value(p, row, 'stop');
  return DAY.test(start) && DAY.test(stop) && stop < start ? 'The stop date is before the start.' : null;
};

export function About() {
  const [state, setState] = useState<AboutState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState<string | null>(null);   // the section chosen; the first one not done until one is
  const alive = useRef(true);
  const tries = useRef(0);            // how many times in a row the vault was found behind
  const pending = useRef(false);      // an answer is being read, or its review is open: leaving the section loses it
  async function load() {
    const r = await call('state');
    if (!alive.current) return;
    if (r.ok) { setState(r.body as AboutState); setError(null); } else setError(r.body.error);
  }
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, []);
  // the vault is rebuilt behind the answers: look again until it has caught up
  const behind = !!state && (state.rebuilding || (state.seq > state.built_seq && !state.rebuild_error));
  useEffect(() => {
    if (!behind) { tries.current = 0; return; }
    if (++tries.current > 200) return;   // five minutes: a rebuild that hasn't ended by then is not waited for; the next answer looks again
    const t = setTimeout(() => void load(), 1500);
    return () => clearTimeout(t);
  }, [state, behind]);
  const choose = (id: string) => {
    if (pending.current && !confirm('Leave this section? The answer being read, or what was read from it, will be lost.')) return;
    setAt(id);
  };

  const section = state?.sections.find(s => s.id === at) ?? state?.sections.find(s => s.state !== 'done') ?? state?.sections[0];
  return (
    <div className="page">
      <PageHead title="About you" sub="What only you know, in your own words. Everything you add is marked You said." />
      {error && <section className="surface"><p className="addlab-warn">{error}</p></section>}
      {!state && !error && <p className="muted">Loading…</p>}
      {state && section && <div className="about-grid">
        <nav className="about-sections" aria-label="Sections">
          {state.sections.map(s => <button key={s.id} className={s.state === 'done' ? 'done' : undefined} aria-current={s.id === section.id} onClick={() => { if (s.id !== section.id) choose(s.id); }}>
            <i aria-hidden="true">{MARK[s.state]}</i><span>{s.title}</span><span className="sr-only">, {s.state}</span>
          </button>)}
        </nav>
        <Section key={section.id} s={section} state={state} reload={load} pending={pending} />
      </div>}
    </div>
  );
}

function Section({ s, state, reload, pending }: { s: AboutSection; state: AboutState; reload: () => Promise<void>; pending: { current: boolean } }) {
  const [review, setReview] = useState<{ r: SaidReview; rows: Record<number, ProposalRow>; note?: string } | null>(null);
  const [reading, setReading] = useState<null | 'answer' | 'paste'>(null);
  const [busy, setBusy] = useState(false);                  // a write is on its way
  const [note, setNote] = useState<string | null>(null);    // why the last thing asked was refused
  const [text, setText] = useState('');                     // the answer being written to the opening question, or to "Anything else?"
  const [paste, setPaste] = useState<string | null>(null);  // the long text, while its box is open
  const [more, setMore] = useState(false);
  const ctl = useRef<AbortController | null>(null);
  const kept = useRef<string | null>(null);                 // the helper's id of the review on screen, dropped if it isn't added
  pending.current = !!review || !!reading;
  useEffect(() => {
    // a review nobody will add is dropped by the helper: when the section is left, and when the tab is closed (the page's last word)
    const bye = () => { if (kept.current) navigator.sendBeacon(`/intake/about/cancel?id=${encodeURIComponent(kept.current)}`); };
    window.addEventListener('pagehide', bye);
    return () => { window.removeEventListener('pagehide', bye); pending.current = false; ctl.current?.abort(); if (kept.current) forget(kept.current); };
  }, []);

  async function read(section: string, words: string, about: { question?: string; entry?: AboutEntryRef } = {}) {
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    setNote(null); setReading(section === 'paste' ? 'paste' : 'answer');
    const r = await call('read', { section, text: words, ...about }, mine.signal);
    if (mine.signal.aborted) { if (r.ok && typeof r.body.id === 'string') forget(r.body.id); return; }   // cancelled, or the section was left
    setReading(null);
    if (!r.ok) return setNote(r.body.error);
    kept.current = r.body.id;
    setReview({ r: r.body as SaidReview, rows: {} });
  }
  const stopReading = () => { ctl.current?.abort(); setReading(null); };
  const dropReview = () => { if (kept.current) forget(kept.current); kept.current = null; setReview(null); };

  async function add() {
    if (!review) return;
    const { r, rows } = review;
    const choices: SaidChoice[] = r.proposals.filter(p => !rows[p.n]?.off).map(p => {
      const fields = changed(p, rows[p.n] ?? {}), settle = p.compare === 'disagrees' ? (rows[p.n]?.settle as SaidChoice['settle']) : undefined;
      return { n: p.n, take: true, ...(fields ? { fields } : {}), ...(settle ? { settle } : {}) };
    });
    setBusy(true);
    const a = await call('add', { id: r.id, choices });
    setBusy(false);
    if (a.ok) { kept.current = null; setReview(null); setText(''); setPaste(null); setMore(false); return reload(); }
    if (a.status === 404) { kept.current = null; setReview(null); return setNote(a.body.error); }
    // an edit, or an answer added meanwhile, makes a line differ from what is on file: it comes back compared again, to settle
    const settle: SaidProposal[] = Array.isArray(a.body.settle) ? a.body.settle : [];
    if (!settle.length) return setReview({ ...review, note: a.body.error });
    const by = new Map(settle.map(q => [q.n, q]));
    setReview({ note: 'This now differs from what is on file: choose how to settle it under To settle.',
      r: { ...r, proposals: r.proposals.map(p => { const q = by.get(p.n); return q ? { ...p, compare: q.compare, on_file: q.on_file, says: q.says } : p; }) },
      rows: Object.fromEntries(Object.entries(rows).map(([n, x]) => [n, by.has(Number(n)) ? { ...x, settle: undefined } : x])) });
  }

  /** One of the flow's small writes (a follow-up answered or closed, a correction, a section done): true when it was taken. */
  async function write(path: string, body: unknown) {
    setBusy(true); setNote(null);
    const r = await call(path, body);
    setBusy(false);
    if (!r.ok) { setNote(r.body.error); return false; }
    await reload();
    return true;
  }

  const q = s.next, opening = !s.answered && !s.note;
  const taken = review ? review.r.proposals.filter(p => !review.rows[p.n]?.off) : [];
  const unsettled = taken.some(p => p.compare === 'disagrees' && !review!.rows[p.n]?.settle);
  const stuck = !!review && taken.some(p => backwards(p, review.rows[p.n] ?? {}));
  const groups: [string, (p: SaidProposal) => boolean][] = [
    ...state.sections.map(x => [x.title, (p: SaidProposal) => p.section === x.id && p.compare !== 'disagrees'] as [string, (p: SaidProposal) => boolean]),
    ['To settle', p => p.compare === 'disagrees'],
  ];
  const answerBox = (label: string, id: string) => <>
    <label className="about-q" htmlFor={id}>{label}</label>
    <textarea id={id} rows={3} value={text} disabled={!!reading || busy} onChange={e => setText(e.target.value)} />
    <div className="about-actions">
      <button className="chipbtn" disabled={!text.trim() || !!reading || busy} onClick={() => void read(s.id, text)}>Read my answer</button>
      {s.id === 'about' && paste === null && <button className="chipbtn ghost" disabled={!!reading || busy} onClick={() => setPaste('')}>Paste a long text</button>}
    </div>
  </>;

  return (
    <section className="surface about-main" aria-labelledby="about-section">
      <h2 id="about-section">{s.title}</h2>
      {s.id === 'about' && state.device.length > 0 && <div className="about-entries">
        {state.device.map(d => <DeviceFact key={d.key} d={d} busy={busy} save={v => write('fill', { entry: { kind: 'fact', key: d.key }, field: 'value', value: v })} />)}
      </div>}
      {s.note && <p className="muted">{s.note}</p>}

      {!review && opening && <div>{answerBox(s.opening, 'about-answer')}</div>}
      {!review && paste !== null && <div>
        <label className="about-q" htmlFor="about-paste">Paste what you have written about your health: notes, or a conversation about it.</label>
        <textarea id="about-paste" rows={10} value={paste} disabled={!!reading || busy} onChange={e => setPaste(e.target.value)} />
        <p className="muted small">Up to 60,000 characters. It is read section by section, which takes about three minutes for each page.</p>
        <div className="about-actions">
          <button className="chipbtn" disabled={!paste.trim() || !!reading || busy} onClick={() => void read('paste', paste)}>Read my text</button>
          <button className="chipbtn ghost" disabled={!!reading} onClick={() => setPaste(null)}>Close</button>
        </div>
      </div>}
      {reading && <p className="muted">{reading === 'paste' ? READING_PASTE : READING} <button className="adddoc-edit" onClick={stopReading}>Cancel</button></p>}

      {review && <div>
        <p className="about-q">{review.r.proposals.length ? 'This is what we read. Untick what is wrong, or edit it.' : 'Nothing was read from that.'}</p>
        <Proposals proposals={review.r.proposals} groups={groups} fields={FIELDS} choices={CHOICES} rows={review.rows} words disabled={busy}
          put={(n, x) => setReview(v => v && { ...v, rows: { ...v.rows, [n]: { ...v.rows[n], ...x } } })}
          sides={sides} settleValues={['said', 'on_file']} warn={backwards} empty="Try saying it another way, or go on to the questions below." />
        {review.r.dropped > 0 && <p className="muted small">{review.r.dropped === 1 ? "1 thing read wasn't in your words and was left out." : `${review.r.dropped} things read weren't in your words and were left out.`}</p>}
        {review.r.unread.parts > 0 && <p className="addlab-warn">{review.r.unread.parts} of {review.r.unread.of} parts could not be read.</p>}
        {review.r.unread.sections.length > 0 && <p className="addlab-warn">Some of it could not be read for: {review.r.unread.sections.map(id => state.sections.find(x => x.id === id)?.title ?? id).join(', ')}.</p>}
        {review.note && <p className="addlab-warn">{review.note}</p>}
        {unsettled && <p className="muted small">Choose how to settle each ticked line under To settle.</p>}
        <div className="about-actions">
          <button className="chipbtn" disabled={busy || unsettled || stuck} onClick={() => void add()}>{taken.length ? 'Add these' : 'Add none of it'}</button>
          <button className="chipbtn ghost" disabled={busy} onClick={dropReview}>Cancel</button>
        </div>
      </div>}

      {s.entries.length > 0 && <div className="about-entries">
        {s.entries.map(e => <Entry key={`${e.kind}:${e.key}`} e={e} busy={busy}
          save={fields => write('correct', { entry: { kind: e.kind, key: e.key }, fields })}
          remove={() => write('correct', { entry: { kind: e.kind, key: e.key }, withdraw: true })} />)}
      </div>}

      {/* kept while its answer is read and reviewed, so that what was typed is still there when a read fails or is cancelled */}
      {q && q.entry && <div hidden={!!review || !!reading}><Ask key={`${q.entry.kind}:${q.entry.key}:${q.field}`} q={q} busy={busy}
        fill={v => write('fill', { entry: q.entry, field: q.field, value: v })}
        close={how => write('close', { entry: q.entry, field: q.field, how })}
        read={words => read(s.id, words, { question: q.question, entry: q.entry! })} /></div>}

      {!review && !reading && s.answered && !s.note && (more
        ? <div>{answerBox('Anything else?', 'about-more')}</div>
        : <div className="about-actions"><button className="chipbtn ghost" disabled={busy} onClick={() => setMore(true)}>Add more</button></div>)}

      {s.answers.length > 0 && <details className="about-said">
        <summary className="muted small">What you wrote here ({s.answers.length}) <i>▸</i></summary>
        {s.answers.map(a => <div key={a.seq}>
          <small>{fmtDate(a.said)}{a.question && a.question !== s.opening ? ` · ${a.question}` : ''} · {a.added === 1 ? '1 thing added' : `${a.added} things added`}</small>
          <p>{a.text}</p>
        </div>)}
      </details>}

      {note && <p className="addlab-warn" role="alert">{note}</p>}
      {s.state !== 'done' && !review && !reading && <div className="about-actions about-end">
        <button className="chipbtn ghost" disabled={busy} onClick={() => void write('done', { section: s.id })}>Nothing more here</button>
      </div>}
      {state.rebuild_error
        ? <p className="muted small">Your answers are kept, but the screens could not be updated: {state.rebuild_error.replace(/\.$/, '')}. They will be updated after your next answer.</p>
        : (state.rebuilding || state.seq > state.built_seq) && <p className="muted small">Updating your screens…</p>}
    </section>
  );
}

/** A fact the exports gave, shown instead of asked for; Edit puts the person's own value over it. */
function DeviceFact({ d, busy, save }: { d: AboutState['device'][number]; busy: boolean; save: (v: string) => Promise<boolean> }) {
  const [v, setV] = useState<string | null>(null);
  const shown = d.key === 'birth_date' && DAY.test(d.value) ? fmtDate(d.value) : d.key === 'height_cm' ? `${d.value} cm` : d.value;
  return <div className="about-entry">
    <span>{d.label}: {shown}, from {d.source}</span>
    <button className="adddoc-edit" aria-pressed={v !== null} aria-label={`Edit: ${d.label}`} onClick={() => setV(v === null ? '' : null)}>Edit</button>
    {v !== null && <form className="about-inline" onSubmit={e => { e.preventDefault(); void save(v).then(ok => { if (ok) setV(null); }); }}>
      <input aria-label={`Your ${d.label.toLowerCase()}`} value={v} onChange={e => setV(e.target.value)} placeholder={d.key === 'birth_date' ? 'e.g. 14 March 1988' : d.key === 'height_cm' ? 'in centimetres' : ''} />
      <button className="chipbtn" disabled={busy || !v.trim()}>Save</button>
    </form>}
  </div>;
}

/** One entry the person added in the flow: its line, when it was said, and a way to correct it or remove it. */
function Entry({ e, busy, save, remove }: { e: AboutEntry; busy: boolean; save: (fields: Record<string, string | null>) => Promise<boolean>; remove: () => Promise<boolean> }) {
  const [vals, setVals] = useState<Record<string, string> | null>(null);
  const fields = (FIELDS[e.kind] ?? []).filter(([k]) => !IDENTITY[e.kind]?.includes(k) && !REVIEW_ONLY.has(k));
  const edits = () => Object.fromEntries(Object.entries(vals ?? {}).map(([k, v]) => [k, v.trim()]).filter(([k, v]) => v !== (e.fields[k] ?? '')).map(([k, v]) => [k, v === '' ? null : v]));
  return <div className="about-entry">
    <span>{e.says}</span>
    {fields.length > 0 && <button className="adddoc-edit" aria-pressed={!!vals} aria-label={`Edit: ${e.says}`} onClick={() => setVals(vals ? null : {})}>Edit</button>}
    <button className="adddoc-edit" disabled={busy} aria-label={`Remove: ${e.says}`} onClick={() => { if (confirm(`Remove ${e.says}?`)) void remove(); }}>Remove</button>
    <small>You said, {fmtDate(e.said)}{e.unknown.length > 0 && <> · not known: {e.unknown.map(k => (FIELDS[e.kind]?.find(([f]) => f === k)?.[1] ?? k.replace(/_/g, ' ')).toLowerCase()).join(', ')}</>}</small>
    {vals && <form className="about-edit" onSubmit={ev => { ev.preventDefault(); const f = edits(); if (!Object.keys(f).length) return setVals(null); void save(f).then(ok => { if (ok) setVals(null); }); }}>
      <div className="adddoc-fields">
        {fields.map(([k, label]) => {
          const v = vals[k] ?? e.fields[k] ?? '', among = CHOICES[k], set = (x: string) => setVals({ ...vals, [k]: x });
          return <label key={k}>{label}{among
            ? <select value={v} onChange={ev => set(ev.target.value)}>{!among.includes(v) && <option value="">—</option>}{among.map(c => <option key={c} value={c}>{cap(c)}</option>)}</select>
            : <input value={v} placeholder={DATE_FIELDS.has(k) ? 'e.g. 2022, March 2025' : undefined} onChange={ev => set(ev.target.value)} />}</label>;
        })}
      </div>
      <div className="about-actions"><button className="chipbtn" disabled={busy}>Save</button><button type="button" className="chipbtn ghost" onClick={() => setVals(null)}>Cancel</button></div>
    </form>}
  </div>;
}

/** A follow-up question about one field of one entry, answered by its type; "I don't know" and "Skip" close it for good. */
function Ask({ q, busy, fill, close, read }: { q: AboutQuestion; busy: boolean; fill: (v: unknown) => Promise<boolean>; close: (how: 'unknown' | 'skip') => Promise<boolean>; read: (words: string) => void }) {
  const [v, setV] = useState('');
  const [cells, setCells] = useState<Record<string, string>>({});
  const closing = <>
    <button type="button" className="chipbtn ghost" disabled={busy} onClick={() => void close('unknown')}>I don't know</button>
    <button type="button" className="chipbtn ghost" disabled={busy} onClick={() => void close('skip')}>Skip</button>
  </>;
  if (q.type === 'choice') return <div className="about-ask">
    <p className="about-q">{q.question}</p>
    <div className="about-actions">{(q.choices ?? []).map(c => <button key={c} className="chipbtn" disabled={busy} onClick={() => void fill(c)}>{cap(c)}</button>)}{closing}</div>
  </div>;
  if (q.type === 'grid') return <form className="about-ask" onSubmit={e => { e.preventDefault(); void fill({ ...cells, ...(v.trim() ? { note: v.trim() } : {}) }); }}>
    <p className="about-q">{q.question}</p>
    <table className="about-table">
      <thead><tr><th />{(q.choices ?? []).map(c => <th key={c} scope="col">{cap(c)}</th>)}</tr></thead>
      <tbody>{(q.rows ?? []).map(area => <tr key={area}><th scope="row">{area}</th>
        {(q.choices ?? []).map(c => <td key={c}><input type="radio" name={`fx-${area}`} aria-label={`${area}: ${c}`} checked={cells[area] === c} onChange={() => setCells({ ...cells, [area]: c })} /></td>)}</tr>)}</tbody>
    </table>
    <input aria-label="A note about what it did" placeholder="A note, if you like" value={v} onChange={e => setV(e.target.value)} />
    <p className="muted small">A row you leave empty is skipped, and not asked again.</p>
    <div className="about-actions"><button className="chipbtn" disabled={busy || !Object.keys(cells).length}>Add</button>{closing}</div>
  </form>;
  if (q.type === 'read') return <div className="about-ask">
    <label className="about-q" htmlFor="about-follow">{q.question}</label>
    <textarea id="about-follow" rows={2} value={v} disabled={busy} onChange={e => setV(e.target.value)} />
    <div className="about-actions"><button className="chipbtn" disabled={busy || !v.trim()} onClick={() => read(v)}>Read my answer</button>{closing}</div>
  </div>;
  return <form className="about-ask" onSubmit={e => { e.preventDefault(); void fill(v).then(ok => { if (ok) setV(''); }); }}>
    <label className="about-q" htmlFor="about-follow">{q.question}</label>
    <input id="about-follow" value={v} inputMode={q.type === 'number' ? 'decimal' : undefined} disabled={busy} onChange={e => setV(e.target.value)}
      placeholder={q.type === 'date' ? 'e.g. 2022, March 2025, about two years ago' : undefined} />
    <div className="about-actions"><button className="chipbtn" disabled={busy || !v.trim()}>Add</button>{closing}</div>
  </form>;
}
