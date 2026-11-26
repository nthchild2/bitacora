import { useEffect, useRef, useState } from 'react';
import type { LabAdded, LabReview } from '../lib/api';

// choose: nothing picked · reviewing: the helper is reading the PDF · review: values shown, waiting for a yes
// adding: the pipeline is running (about a minute) · done: added, waiting for the API to see it · error: message
type Step =
  | { s: 'choose' }
  | { s: 'reviewing' }
  | { s: 'review'; r: LabReview }
  | { s: 'adding'; r: LabReview }
  | { s: 'done'; r: LabAdded; late: boolean }
  | { s: 'error'; msg: string; needsDate: boolean };

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
/** The range the vault would store, as numbers: a misread decimal comma shows up here, not in the report's own line. */
const range = (lo: number | null, hi: number | null) => lo !== null && hi !== null ? `${lo}–${hi}` : hi !== null ? `≤ ${hi}` : lo !== null ? `≥ ${lo}` : '';

const GONE = 'Could not reach the intake helper (npm run dev).';
/** A message for a failed answer; the helper's own {error} always wins over these. */
function failure(status: number, body: { error?: string }): string {
  if (body.error) return body.error;
  if (status === 404) return 'This review expired. Choose the file again.';
  if (status === 409) return 'Another report is being added. Try again in a minute.';
  if (status >= 500) return GONE; // the dev proxy answers a stopped helper with a bare 5xx
  return `The helper answered ${status}.`;
}

async function post(url: string, init: RequestInit): Promise<{ ok: boolean; body: any }> {
  try {
    const res = await fetch(url, { method: 'POST', ...init });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, body: res.ok ? body : { ...body, error: failure(res.status, body) } };
  } catch {
    return { ok: false, body: { error: GONE } };
  }
}

/** Adds a lab-report PDF to the vault through the local intake helper: pick, review what was read, confirm. */
export function AddLabReport() {
  const [step, setStep] = useState<Step>({ s: 'choose' });
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const file = useRef<File | null>(null);
  const input = useRef<HTMLInputElement>(null);

  // Each review or add takes a number; an answer that arrives after the panel was closed or a newer file chosen is dropped.
  const run = useRef(0);
  const ctl = useRef<AbortController | null>(null);

  const close = () => { run.current++; ctl.current?.abort(); setOpen(false); setStep({ s: 'choose' }); setDate(''); file.current = null; if (input.current) input.current.value = ''; };
  // leaving the screen drops whatever is still to come: a late answer, and the wait to reload after an add
  useEffect(() => () => { run.current++; ctl.current?.abort(); }, []);

  async function review(f: File, d?: string) {
    const me = ++run.current;
    ctl.current?.abort(); ctl.current = new AbortController();
    setStep({ s: 'reviewing' });
    const { ok, body } = await post(`/intake/lab-report/review${d ? `?date=${d}` : ''}`, {
      headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(f.name) }, body: f, signal: ctl.current.signal,
    });
    if (me !== run.current) return;
    if (ok) { setDate((body as LabReview).date); setStep({ s: 'review', r: body }); }
    else setStep({ s: 'error', msg: body.error, needsDate: body.needs === 'date' });
  }

  async function add(r: LabReview) {
    const me = ++run.current;
    setStep({ s: 'adding', r });
    const { ok, body } = await post('/intake/lab-report/add', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, date }) });
    if (me !== run.current) return;
    if (!ok) return setStep({ s: 'error', msg: body.error, needsDate: false });
    const added = body as LabAdded;
    setStep({ s: 'done', r: added, late: false });
    if (added.added === 0) return; // nothing new for the page to wait for
    // The page caches /api/labs for its life, so look at it directly until the new file shows, then reload.
    for (let i = 0; i < 45; i++) {
      await new Promise(res => setTimeout(res, 2000));
      if (me !== run.current) return;
      try {
        const labs = await (await fetch('/api/labs', { cache: 'no-store' })).json();
        if (labs.points?.some((p: { source_file: string | null }) => p.source_file === added.name)) return location.reload();
      } catch { /* the API may be reopening the vault; try again */ }
    }
    setStep({ s: 'done', r: added, late: true });
  }

  return (
    <>
      <input ref={input} type="file" accept="application/pdf" hidden
        onChange={e => { const f = e.target.files?.[0]; if (f) { file.current = f; setOpen(true); void review(f); } }} />
      <button className="chipbtn" onClick={() => input.current?.click()}>Add a lab report</button>
      {open && (
        <dialog className="surface addlab" ref={el => { if (el && !el.open) el.showModal(); }} onCancel={e => { if (step.s === 'adding') e.preventDefault(); else close(); }}>
          {step.s === 'reviewing' && <>
            <p className="muted">Reading {file.current?.name}…</p>
            <div className="addlab-actions"><button className="chipbtn ghost" onClick={close}>Cancel</button></div>
          </>}

          {(step.s === 'review' || step.s === 'adding') && (() => {
            const r = step.r, busy = step.s === 'adding';
            // what won't be added was worked out for the date reviewed; with another date the add works it out again and says so when done
            const why = new Map(date === r.date ? (r.not_added ?? []).map(x => [x.key, x.reason]) : []);
            const fresh = r.read.filter(x => !why.has(x.key)).length; // what the add would put in the vault
            const skipped = r.skipped ?? [];
            return <>
              <h2>{r.name}</h2>
              <p className="muted small">{count(r.pages, 'page')} · {count(r.read.length, 'result')} read{why.size > 0 && ` · ${fresh} new`}</p>
              {r.known ? <p className="addlab-warn">Already in your vault{r.same_as && r.same_as !== r.name ? `, as ${r.same_as}` : ''}.</p>
                : fresh === 0 && <p className="addlab-warn">{r.read.length ? 'Nothing to add: the vault already has every value read here.' : 'No values were read from this report.'}</p>}
              <label className="addlab-date">Sample date <input type="date" value={date} disabled={busy} onChange={e => setDate(e.target.value)} /></label>
              <div className="addlab-list">
                {r.read.map(x => <div key={x.key + x.line}>
                  <span>{x.test}</span>
                  <b>{x.value}{x.unit ? ` ${x.unit}` : ''}{range(x.lo, x.hi) && <span> · {range(x.lo, x.hi)}</span>}</b>
                  <small>{x.line}</small>
                  {x.loose && <em>Words stand between the name and the value: check that this line is {x.test}.</em>}
                  {why.has(x.key) && <em>Not added: {why.get(x.key)}.</em>}
                </div>)}
              </div>
              <p className="muted small">Results in words, such as urinalysis or serology, are not read yet.</p>
              {skipped.length > 0 && <details><summary className="muted small">{count(skipped.length, 'line')} skipped</summary>
                <ul className="muted small">{skipped.map((x, i) => <li key={i}>{x.line} ({x.test}: {x.reason})</li>)}</ul></details>}
              {r.unmatched.length > 0 && <details><summary className="muted small">{count(r.unmatched.length, 'line')} not read</summary>
                <ul className="muted small">{r.unmatched.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
              {busy ? <p className="muted">Adding… this takes about a minute</p> : <div className="addlab-actions">
                {!r.known && fresh > 0 && <button className="chipbtn" disabled={!isDate(date)} onClick={() => add(r)}>Add to vault</button>}
                <button className="chipbtn ghost" onClick={close}>{r.known || fresh === 0 ? 'Close' : 'Cancel'}</button>
              </div>}
            </>;
          })()}

          {step.s === 'done' && (() => {
            const r = step.r, missed = r.not_added ?? [];
            return <>
              <p>{r.added === 0 ? <b>Nothing was added</b> : <b>Added {r.added < r.read.length ? `${r.added} of ${r.read.length} results` : count(r.added, 'result')}</b>} from {r.name}.</p>
              {missed.length > 0 && <ul className="muted small">{missed.map(x => <li key={x.key}>{x.test}: not added, {x.reason}.</li>)}</ul>}
              {r.added === 0 ? <div className="addlab-actions"><button className="chipbtn ghost" onClick={close}>Close</button></div> : <>
                <p className="muted small">{step.late ? 'They are in the vault, but this page has not seen them yet. Reload it.' : 'Updating this page…'}</p>
                {step.late && <div className="addlab-actions"><button className="chipbtn" onClick={() => location.reload()}>Reload</button></div>}
              </>}
            </>;
          })()}

          {step.s === 'error' && <>
            <p className="addlab-warn">{step.msg}</p>
            {step.needsDate && <label className="addlab-date">Sample date <input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>}
            <div className="addlab-actions">
              {step.needsDate && <button className="chipbtn" disabled={!isDate(date) || !file.current} onClick={() => review(file.current!, date)}>Review again</button>}
              <button className="chipbtn ghost" onClick={close}>Close</button>
            </div>
          </>}
        </dialog>
      )}
    </>
  );
}
