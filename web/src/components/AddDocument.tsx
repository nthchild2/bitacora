import { useEffect, useRef, useState } from 'react';
import { fmtDate, href } from 'vault-kit/ui';
import type { DocAdded, DocChoice, DocDetails, DocKind, DocNeedsDate, DocProposal, DocReview, DocValue } from '../lib/api';

// choose: nothing picked · reading: the helper is reading the file (about half a minute), or with a date comparing what it read again
// review: what it would add, waiting for choices and a yes; `checking` while it is compared again as of a changed date
// date: the document gives no date, so one is chosen and the upload reviewed again · lab: a lab report, which Labs adds
// adding: the pipeline is running · done: added, waiting for the API to see it · error: message
type Step =
  | { s: 'choose' }
  | { s: 'reading'; date?: string }
  | { s: 'review'; r: DocReview; checking?: string; note?: string }
  | { s: 'date'; r: DocNeedsDate; note?: string }
  | { s: 'lab'; name: string }
  | { s: 'adding'; r: DocReview }
  | { s: 'done'; r: DocAdded; late: boolean }
  | { s: 'error'; msg: string };

/** One proposal as the person leaves it: unticked, its edit open, the values typed into it (by field), how it is settled. */
interface Row { off?: boolean; open?: boolean; vals?: Record<string, string>; settle?: 'document' | 'on_file' }
type Details = Pick<DocDetails, 'kind' | 'title' | 'author' | 'issuer'>;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDate = (d: string) => DAY.test(d) && d >= '1900';
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const str = (v: DocValue | undefined) => (v == null ? '' : String(v));
/** A date as the app shows it; a year or a month (a surgery's, a condition's) or a date with a time stays as written. */
const day = (v: DocValue | undefined) => { const s = str(v); return DAY.test(s) ? fmtDate(s) : s; };
const num = (v: DocValue | undefined) => (v == null || v === '' ? '–' : String(Math.round(Number(v) * 10) / 10));
const dose = (s: DocValue | undefined) => str(s).toLowerCase().replace(/μ/g, 'µ').replace(/mcg/g, 'µg').replace(/\s+/g, '');

// the groups of the review, in their order: To settle (what disagrees with the record) comes last
const GROUPS: [string, (p: DocProposal) => boolean][] = [
  ['Medications', p => p.kind === 'medication' && p.compare !== 'disagrees'],
  ['Conditions', p => p.kind === 'condition' && p.compare !== 'disagrees'],
  ['Surgeries and procedures', p => p.kind === 'procedure' && p.compare !== 'disagrees'],
  ['Vitals', p => p.kind === 'vital' && p.compare !== 'disagrees'],
  ['Ordered, not registered', p => p.kind === 'order' && p.compare !== 'disagrees'],
  ['To settle', p => p.compare === 'disagrees'],
];
// each kind's fields, as the edit shows them
const FIELDS: Record<DocKind, [string, string][]> = {
  medication: [['name', 'Name'], ['dose', 'Dose'], ['how_often', 'How often'], ['start', 'Start'], ['stop', 'Stop']],
  condition: [['name', 'Name'], ['status', 'Status'], ['since', 'Since']],
  procedure: [['name', 'Name'], ['date', 'Date'], ['by', 'Done by'], ['where', 'Where']],
  vital: [['time', 'When'], ['systolic', 'Systolic (mmHg)'], ['diastolic', 'Diastolic (mmHg)'], ['pulse', 'Pulse (bpm)'], ['temp_c', 'Temperature (°C)'], ['weight_kg', 'Weight (kg)'], ['height_cm', 'Height (cm)']],
  order: [['test', 'Test'], ['by', 'Ordered by'], ['date', 'Date']],
};
const DATES = new Set(['start', 'stop', 'date', 'since', 'time']);
const NUMBERS = new Set(['systolic', 'diastolic', 'pulse', 'temp_c', 'weight_kg', 'height_cm']);
const STATUS = ['active', 'being looked into', 'past'];
const KINDS = ['clinical note', 'prescription', 'imaging report', 'procedure report', 'other'];
const KEPT: Record<string, string> = { finding: 'Finding', recommendation: 'Recommendation', note: 'Note' };
// what the helper takes: the file's own type when it is one of these, else the one its extension names (browsers may give HEIC none)
const TYPES: Record<string, string> = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic' };
const typeOf = (f: File) => (Object.values(TYPES).includes(f.type) ? f.type : TYPES[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? f.type);

/** A field's value with the person's edit, if any, as text. */
const value = (p: DocProposal, row: Row, k: string) => (row.vals?.[k] !== undefined ? row.vals[k].trim() : str(p.fields[k]));
/** The fields the person changed, in the record's form (a measurement a number, an emptied field null), or null when none was. */
function changed(p: DocProposal, row: Row): Record<string, DocValue> | null {
  const out: Record<string, DocValue> = {};
  for (const [k, raw] of Object.entries(row.vals ?? {})) {
    const v = raw.trim();
    if (v === str(p.fields[k])) continue;
    out[k] = v === '' ? null : NUMBERS.has(k) && Number.isFinite(Number(v)) ? Number(v) : v;
  }
  return Object.keys(out).length ? out : null;
}
/** A medication whose stop date, as edited, is before its start (the document's date when it gives none). */
function backwards(p: DocProposal, row: Row, docDate: string) {
  if (p.kind !== 'medication') return false;
  const stop = value(p, row, 'stop'), start = value(p, row, 'start') || docDate;
  return isDate(stop) && isDate(start) && stop < start;
}
/** The two sides of a proposal to settle, as its buttons say them: what the document says, and what is on file. */
function sides(p: DocProposal, row: Row, docDate: string): [string, string] {
  const o = p.on_file ?? {}, v = (k: string) => value(p, row, k);
  if (p.kind === 'medication') {
    if (dose(v('dose')) && dose(o.dose) && dose(v('dose')) !== dose(o.dose)) return [v('dose'), str(o.dose)];
    return [`from ${day(v('start') || docDate)}`, `from ${day(o.start)}`];
  }
  if (p.kind === 'procedure') return [day(v('date') || docDate), day(o.date)];
  if (p.kind === 'vital') {
    const differs = (k: string) => v(k) !== '' && o[k] != null && Math.abs(Number(v(k)) - Number(o[k])) > 1e-9;
    const mine: string[] = [], theirs: string[] = [];
    if (differs('systolic') || differs('diastolic')) { mine.push(`${num(v('systolic'))}/${num(v('diastolic'))}`); theirs.push(`${num(o.systolic)}/${num(o.diastolic)}`); }
    if (differs('weight_kg')) { mine.push(`${num(v('weight_kg'))} kg`); theirs.push(`${num(o.weight_kg)} kg`); }
    if (mine.length) return [mine.join(', '), theirs.join(', ')];
  }
  if (p.kind === 'condition' && o.state != null) return [v('status'), str(o.state)];
  return ['what the document says', "what's on file"];
}

const GONE = 'Could not reach the intake helper (npm run dev).';
/** A message for a failed answer; the helper's own {error} always wins over these. */
function failure(status: number, body: { error?: string }): string {
  if (body.error) return body.error;
  if (status === 404) return 'This review expired. Choose the file again.';
  if (status === 409) return 'Another report or document is being added. Try again in a moment.';
  if (status >= 500) return GONE; // the dev proxy answers a stopped helper with a bare 5xx
  return `The helper answered ${status}.`;
}

export async function post(url: string, init: RequestInit): Promise<{ ok: boolean; status: number; body: any }> {
  try {
    const res = await fetch(url, { method: 'POST', ...init });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: res.ok ? body : { ...body, error: failure(res.status, body) } };
  } catch {
    return { ok: false, status: 0, body: { error: GONE } };
  }
}

/** Reads a medical document (a PDF or a photo) into the record through the local intake helper: pick, review what it would add, choose, confirm. */
export function AddDocument() {
  const [step, setStep] = useState<Step>({ s: 'choose' });
  const [open, setOpen] = useState(false);
  // the document's date in the panel: the one reviewed, or one it is being changed to (then everything is compared again as of it)
  const [date, setDate] = useState('');
  const [rows, setRows] = useState<Record<number, Row>>({});
  const [details, setDetails] = useState<Partial<Details>>({}); // the document's details as edited
  const [editDoc, setEditDoc] = useState(false);
  const file = useRef<File | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const dateNow = useRef(date);
  dateNow.current = date;

  // Each review or add takes a number; an answer that arrives after the panel was closed or a newer review asked for is dropped.
  const run = useRef(0);
  const ctl = useRef<AbortController | null>(null);

  const close = () => {
    // once added, the page must still show the new document: the panel goes and the wait goes on, reloading when the API has it (at once
    // when it gave up waiting)
    if (step.s === 'done') { if (step.late) return location.reload(); setOpen(false); if (input.current) input.current.value = ''; return; }
    run.current++; ctl.current?.abort(); setOpen(false); setStep({ s: 'choose' }); setDate(''); setRows({}); setDetails({}); setEditDoc(false);
    file.current = null; if (input.current) input.current.value = '';
  };
  // leaving the screen drops whatever is still to come: a late answer, and the wait to reload after an add
  useEffect(() => () => { run.current++; ctl.current?.abort(); }, []);
  const row = (n: number): Row => rows[n] ?? {};
  const put = (n: number, x: Partial<Row>) => setRows(m => ({ ...m, [n]: { ...m[n], ...x } }));

  /** Reviews the file chosen, or (with an id) the upload again as of a date. `from` is the step it is asked from, kept when the helper is busy. */
  async function review(how: { file: File } | { id: string; date: string }, from?: Step) {
    const me = ++run.current;
    ctl.current?.abort(); ctl.current = new AbortController();
    const signal = ctl.current.signal, prev = from?.s === 'review' ? from.r : null;
    if ('file' in how) setStep({ s: 'reading' });
    else setStep(prev ? { s: 'review', r: prev, checking: how.date } : { s: 'reading', date: how.date });
    const { ok, status, body } = 'file' in how
      ? await post('/intake/document/review', { headers: { 'Content-Type': typeOf(how.file), 'X-File-Name': encodeURIComponent(how.file.name) }, body: how.file, signal })
      : await post(`/intake/document/review?id=${encodeURIComponent(how.id)}&date=${how.date}`, { signal });
    if (me !== run.current) return;
    if (ok && body.lab === true) return setStep({ s: 'lab', name: body.name });
    if (ok) {
      const r = body as DocReview;
      // what was ticked, edited and settled stays with each line the new review still has; a settling only while it still disagrees
      setRows(m => {
        const out: Record<number, Row> = {};
        for (const p of r.proposals) {
          const was = prev?.proposals.find(q => q.n === p.n && q.kind === p.kind && q.quote === p.quote);
          if (was && m[p.n]) out[p.n] = { ...m[p.n], settle: p.compare === 'disagrees' ? m[p.n].settle : undefined };
        }
        return out;
      });
      if ('file' in how || dateNow.current === how.date) setDate(r.doc.date ?? '');
      return setStep({ s: 'review', r });
    }
    if (body.needs === 'date') { setRows({}); setDate(''); return setStep({ s: 'date', r: body as DocNeedsDate }); }
    // a comparison as of another date that failed leaves the review as it was (its date back to the one reviewed), saying why; only an
    // expired upload ends it. From the date step, only a busy helper keeps it
    if (from?.s === 'review' && status !== 404) { setDate(from.r.doc.date ?? ''); return setStep({ s: 'review', r: from.r, note: body.error }); }
    if (from?.s === 'date' && status === 409) return setStep({ s: 'date', r: from.r, note: body.error });
    setStep({ s: 'error', msg: body.error });
  }

  // a date changed on the review is compared again as of it, once the person stops typing and no other comparison is running
  useEffect(() => {
    if (step.s !== 'review' || step.checking || !isDate(date) || date === step.r.doc.date) return;
    const t = setTimeout(() => void review({ id: step.r.id, date }, step), 700);
    return () => clearTimeout(t);
  }, [step, date]);

  const docOf = (r: DocReview): DocDetails => ({ ...r.doc, ...details, date: r.doc.date });
  const choicesOf = (r: DocReview): DocChoice[] => r.proposals.filter(p => !row(p.n).off).map(p => {
    const fields = changed(p, row(p.n)), settle = p.compare === 'disagrees' ? row(p.n).settle : undefined;
    return { n: p.n, take: true, ...(fields ? { fields } : {}), ...(settle ? { settle } : {}) };
  });

  async function add(r: DocReview) {
    const me = ++run.current;
    setStep({ s: 'adding', r });
    const { ok, status, body } = await post('/intake/document/add', {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, doc: docOf(r), choices: choicesOf(r) }),
    });
    if (me !== run.current) return;
    // a refused add keeps the upload, so the review stays to change the choices and add again; an expired one is gone
    if (!ok) return setStep(status === 404 ? { s: 'error', msg: body.error } : { s: 'review', r, note: body.error });
    const added = body as DocAdded;
    setStep({ s: 'done', r: added, late: false });
    // The page caches /api/documents for its life, so look at it directly until the new document shows, then reload.
    const name = added.file.normalize('NFC');
    for (let i = 0; i < 45; i++) {
      await new Promise(res => setTimeout(res, 2000));
      if (me !== run.current) return;
      try {
        const docs = await (await fetch('/api/documents', { cache: 'no-store' })).json();
        if (docs.docs?.some((d: { file: string }) => d.file.normalize('NFC') === name)) return location.reload();
      } catch { /* the API may be reopening the vault; try again */ }
    }
    setStep({ s: 'done', r: added, late: true });
  }

  const titled = ['lab', 'date', 'review', 'adding'].includes(step.s);
  return (
    <>
      <input ref={input} type="file" accept=".pdf,.jpg,.jpeg,.png,.heic" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) { file.current = f; setRows({}); setDetails({}); setEditDoc(false); setOpen(true); void review({ file: f }); } }} />
      <button className="chipbtn" onClick={() => input.current?.click()}>Add a document</button>
      {open && (
        <dialog className="surface addlab adddoc" aria-labelledby={titled ? 'adddoc-title' : undefined} aria-label={titled ? undefined : 'Add a document'} ref={el => { if (el && !el.open) el.showModal(); }} onCancel={e => { if (step.s === 'adding') e.preventDefault(); else close(); }}>
          {step.s === 'reading' && <>
            <p className="muted">{step.date ? `Comparing what was read with the record as of ${fmtDate(step.date)}…` : `Reading ${file.current?.name}… (about half a minute)`}</p>
            <div className="addlab-actions"><button className="chipbtn ghost" onClick={close}>Cancel</button></div>
          </>}

          {step.s === 'lab' && <>
            <h2 id="adddoc-title">{step.name}</h2>
            <p>This is a lab report. Add it from <a href={href('/labs')} onClick={close}>Labs</a>.</p>
            <div className="addlab-actions"><button className="chipbtn ghost" onClick={close}>Close</button></div>
          </>}

          {step.s === 'date' && <>
            <h2 id="adddoc-title">{step.r.doc.title || file.current?.name}</h2>
            <p className="addlab-warn">{step.r.error}</p>
            {step.r.proposals.length > 0 && <p className="muted small">{count(step.r.proposals.length, 'change')} read from it {step.r.proposals.length === 1 ? 'is' : 'are'} compared with the record as of the date you choose.</p>}
            <label className="addlab-date">Document date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
            {step.note && <p className="addlab-warn">{step.note}</p>}
            <div className="addlab-actions">
              <button className="chipbtn" disabled={!isDate(date)} onClick={() => review({ id: step.r.id, date }, step)}>Review with this date</button>
              <button className="chipbtn ghost" onClick={close}>Cancel</button>
            </div>
          </>}

          {(step.s === 'review' || step.s === 'adding') && (() => {
            const r = step.r, busy = step.s === 'adding', checking = step.s === 'review' && !!step.checking;
            const note = step.s === 'review' ? step.note : undefined;
            const d = docOf(r), docDate = r.doc.date ?? '';
            const taken = r.proposals.filter(p => !row(p.n).off);
            const unsettled = taken.some(p => p.compare === 'disagrees' && !row(p.n).settle);
            const stuck = taken.some(p => backwards(p, row(p.n), docDate));
            const dated = date === docDate && !checking;
            const kept = r.kept.length;
            return <>
              <h2 id="adddoc-title">{d.title || r.name}</h2>
              <p className="adddoc-meta">
                {cap(d.kind ?? 'document')} · <input type="date" aria-label="The document's date" value={date} disabled={busy || r.known} onChange={e => setDate(e.target.value)} />
                {d.author && <> · {d.author}</>}{d.issuer && d.issuer !== d.author && <> · {d.issuer}</>}
                {!r.known && <> · <button className="adddoc-edit" aria-pressed={editDoc} aria-label="Edit the document's details" disabled={busy} onClick={() => setEditDoc(o => !o)}>Edit</button></>}
              </p>
              {editDoc && !r.known && <fieldset className="adddoc-fields" disabled={busy}>
                <label>Kind<select value={d.kind ?? ''} onChange={e => setDetails(x => ({ ...x, kind: (e.target.value || null) as DocDetails['kind'] }))}>
                  {!d.kind && <option value="">—</option>}
                  {[...KINDS, ...(d.kind && !KINDS.includes(d.kind) ? [d.kind] : [])].map(k => <option key={k} value={k}>{cap(k)}</option>)}
                </select></label>
                {(['title', 'author', 'issuer'] as const).map(k => <label key={k}>{{ title: 'Title', author: 'Author', issuer: 'Issued by' }[k]}
                  <input value={d[k] ?? ''} onChange={e => setDetails(x => ({ ...x, [k]: e.target.value.trim() ? e.target.value : null }))} /></label>)}
              </fieldset>}
              <p className="muted small">{r.name} · {count(r.pages, 'page')}{r.text_source === 'ocr' ? ' · text recognised in the picture' : ''}
                {checking && step.s === 'review' && <> · Comparing with the record as of {fmtDate(step.checking!)}…</>}
                {!checking && !isDate(date) && <> · Choose the document's date.</>}</p>
              {r.known && <p className="addlab-warn">Already in the vault{r.same_as ? ` as ${r.same_as}` : ''}.</p>}
              {r.unread.parts > 0 && <p className="addlab-warn">{r.unread.parts} of {r.unread.of} parts could not be read.</p>}

              <fieldset className="adddoc-list" disabled={busy || r.known}>
                {GROUPS.map(([title, is]) => {
                  const ps = r.proposals.filter(is);
                  if (!ps.length) return null;
                  const settling = title === 'To settle';
                  return <div key={title} className="adddoc-group">
                    <h3>{title}</h3>
                    {ps.map(p => {
                      const x = row(p.n), edited = changed(p, x), [mine, theirs] = settling ? sides(p, x, docDate) : ['', ''];
                      const says = (p.says || str(p.fields.name ?? p.fields.test) || cap(p.kind)).replace(/\b\d{4}-\d{2}-\d{2}\b/g, s => fmtDate(s));
                      return <div key={p.n} className={`adddoc-row${x.off ? ' off' : ''}`}>
                        <input type="checkbox" checked={!x.off} onChange={e => put(p.n, { off: !e.target.checked })} aria-label={`Add: ${says}`} />
                        <span className="adddoc-says">{says}</span>
                        <button className="adddoc-edit" aria-pressed={!!x.open} aria-label={`Edit: ${says}`} onClick={() => put(p.n, { open: !x.open })}>Edit</button>
                        <small>“{p.quote}”</small>
                        {settling && <div className="adddoc-settle" role="radiogroup" aria-label="How to settle it">
                          <label><input type="radio" name={`settle-${p.n}`} checked={x.settle === 'document'} onChange={() => put(p.n, { settle: 'document' })} />Use {mine}</label>
                          <label><input type="radio" name={`settle-${p.n}`} checked={x.settle === 'on_file'} onChange={() => put(p.n, { settle: 'on_file' })} />Keep {theirs}</label>
                        </div>}
                        {x.open && <div className="adddoc-fields">
                          {FIELDS[p.kind].map(([k, label]) => {
                            const v = value(p, x, k), was = str(p.fields[k]);
                            const set = (s: string) => put(p.n, { vals: { ...x.vals, [k]: s } });
                            return <label key={k}>{label}{k === 'status'
                              ? <select value={v} onChange={e => set(e.target.value)}>{!STATUS.includes(v) && <option value="">—</option>}{STATUS.map(s => <option key={s} value={s}>{cap(s)}</option>)}</select>
                              : <input type={DATES.has(k) ? (was === '' || DAY.test(was) ? 'date' : 'text') : NUMBERS.has(k) ? 'number' : 'text'} step={NUMBERS.has(k) ? 'any' : undefined}
                                  value={v} onChange={e => set(e.target.value)} />}</label>;
                          })}
                        </div>}
                        {!x.off && backwards(p, x, docDate) && <em>The stop date is before the start.</em>}
                        {edited && !backwards(p, x, docDate) && <em className="calm">Changed: it is compared with the record again when added.</em>}
                      </div>;
                    })}
                  </div>;
                })}
                {!r.proposals.length && <p className="muted small">Nothing was read that changes the record.</p>}
              </fieldset>

              {kept > 0 && <details className="adddoc-kept">
                <summary className="muted small">{kept} more line{kept === 1 ? ' was' : 's were'} read but not used (notes and findings) <i>▸</i></summary>
                <ul className="muted small">{r.kept.map(k => <li key={k.n}><b>{KEPT[k.kind] ?? cap(k.kind)}:</b> {k.says}{k.quote && k.quote !== k.says && <small> “{k.quote}”</small>}</li>)}</ul>
              </details>}
              {r.dropped > 0 && <p className="muted small">{r.dropped === 1 ? "1 thing read wasn't found in the document's text and was left out." : `${r.dropped} things read weren't found in the document's text and were left out.`}</p>}

              {note && <p className="addlab-warn">{note}</p>}
              {busy ? <p className="muted">Adding… this takes about a minute</p> : <>
                {!r.known && unsettled && <p className="muted small">Choose how to settle each ticked line under To settle.</p>}
                {!r.known && r.proposals.length > 0 && !taken.length && <p className="muted small">Nothing is ticked: the document is kept with your documents and the record doesn't change.</p>}
                <div className="addlab-actions">
                  {!r.known && <button className="chipbtn" disabled={!dated || unsettled || stuck} onClick={() => add(r)}>Add to record</button>}
                  <button className="chipbtn ghost" onClick={close}>{r.known ? 'Close' : 'Cancel'}</button>
                </div>
              </>}
            </>;
          })()}

          {step.s === 'done' && <>
            <p><b>Added to the record: {count(step.r.added, 'change')}.</b></p>
            <p className="muted small">{step.r.file} is with your documents. {step.late ? 'This page has not seen it yet. Reload it.' : 'Updating this page…'}</p>
            <div className="addlab-actions">{step.late ? <button className="chipbtn" onClick={() => location.reload()}>Reload</button> : <button className="chipbtn ghost" onClick={close}>Close</button>}</div>
          </>}

          {step.s === 'error' && <>
            <p className="addlab-warn">{step.msg}</p>
            <div className="addlab-actions"><button className="chipbtn ghost" onClick={close}>Close</button></div>
          </>}
        </dialog>
      )}
    </>
  );
}
