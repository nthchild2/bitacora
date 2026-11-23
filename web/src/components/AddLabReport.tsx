import { useRef, useState } from 'react';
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

async function post(url: string, init: RequestInit): Promise<{ ok: boolean; body: any }> {
  try {
    const res = await fetch(url, { method: 'POST', ...init });
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, body: res.ok ? body : { ...body, error: body.error ?? `The helper answered ${res.status}.` } };
  } catch {
    return { ok: false, body: { error: 'Could not reach the intake helper. Is it running (npm run dev)?' } };
  }
}

/** Adds a lab-report PDF to the vault through the local intake helper: pick, review what was read, confirm. */
export function AddLabReport() {
  const [step, setStep] = useState<Step>({ s: 'choose' });
  const [open, setOpen] = useState(false);
  const [date, setDate] = useState('');
  const file = useRef<File | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const close = () => { setOpen(false); setStep({ s: 'choose' }); setDate(''); file.current = null; if (input.current) input.current.value = ''; };

  async function review(f: File, d?: string) {
    setStep({ s: 'reviewing' });
    const { ok, body } = await post(`/intake/lab-report/review${d ? `?date=${d}` : ''}`, {
      headers: { 'Content-Type': 'application/pdf', 'X-File-Name': encodeURIComponent(f.name) }, body: f,
    });
    if (ok) { setDate((body as LabReview).date); setStep({ s: 'review', r: body }); }
    else setStep({ s: 'error', msg: body.error, needsDate: body.needs === 'date' });
  }

  async function add(r: LabReview) {
    setStep({ s: 'adding', r });
    const { ok, body } = await post('/intake/lab-report/add', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: r.id, date }) });
    if (!ok) return setStep({ s: 'error', msg: body.error, needsDate: false });
    const added = body as LabAdded;
    setStep({ s: 'done', r: added, late: false });
    // The page caches /api/labs for its life, so look at it directly until the new file shows, then reload.
    for (let i = 0; i < 45; i++) {
      await new Promise(res => setTimeout(res, 2000));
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
          {step.s === 'reviewing' && <p className="muted">Reading {file.current?.name}…</p>}

          {(step.s === 'review' || step.s === 'adding') && (() => {
            const r = step.r, busy = step.s === 'adding';
            return <>
              <h2>{r.name}</h2>
              <p className="muted small">{r.pages} page{r.pages === 1 ? '' : 's'} · {r.read.length} result{r.read.length === 1 ? '' : 's'} read</p>
              {r.known && <p className="addlab-warn">Already in your vault.</p>}
              <label className="addlab-date">Sample date <input type="date" value={date} disabled={busy} onChange={e => setDate(e.target.value)} /></label>
              <div className="addlab-list">
                {r.read.map(x => <div key={x.key + x.line} title={x.line}><span>{x.test}</span><b>{x.raw}{x.unit ? ` ${x.unit}` : ''}</b></div>)}
              </div>
              {r.unmatched.length > 0 && <details><summary className="muted small">{r.unmatched.length} line{r.unmatched.length === 1 ? '' : 's'} not read</summary>
                <ul className="muted small">{r.unmatched.map((l, i) => <li key={i}>{l}</li>)}</ul></details>}
              {busy ? <p className="muted">Adding… this takes about a minute</p> : <div className="addlab-actions">
                <button className="chipbtn" disabled={r.known || !isDate(date)} onClick={() => add(r)}>Add to vault</button>
                <button className="chipbtn ghost" onClick={close}>Cancel</button>
              </div>}
            </>;
          })()}

          {step.s === 'done' && <>
            <p><b>Added {step.r.added} results</b> from {step.r.name}.</p>
            <p className="muted small">{step.late ? 'They are in the vault, but this page has not seen them yet. Reload it.' : 'Updating this page…'}</p>
            {step.late && <div className="addlab-actions"><button className="chipbtn" onClick={() => location.reload()}>Reload</button></div>}
          </>}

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
