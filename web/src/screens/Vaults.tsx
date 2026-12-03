import { useEffect, useRef, useState } from 'react';
import { fmtDate, PageHead } from 'vault-kit/ui';

// The vaults this app can show, and starting a new one from a person's exports: each file is uploaded and checked on its own, then the
// pipeline's intake builds the vault in its own folder while this page follows it. Everything goes through the local intake helper.
export interface VaultInfo { id: string; name: string; path: string; own: boolean; built: string | null; read: string[] }
interface ExportFile { name: string; kind: 'apple' | 'cpap' | 'cpap_earlier' | 'fit'; label: string; bytes: number }
interface Job {
  id: string; name: string; state: 'running' | 'done' | 'failed' | 'none'; step: number; steps: number; now: string | null; log: string[];
  result: { id: string; name: string; read: string[]; left_out: string[]; home_time_zone: string } | null; error: string | null; needs: 'tz' | null;
}
interface Upload { key: number; name: string; loaded: number; total: number; error?: string }

const GONE = 'Could not reach the intake helper (npm run dev).';
const size = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b >= 1e6 ? `${Math.round(b / 1e6)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);
const STEP_NAMES: Record<string, string> = {
  'loaders/build_db.py load': 'Reading your exports into the vault',
  'pipeline/ah/all.py': 'Working out days and nights from Apple Health', 'pipeline/ah/ecg.py': 'Working out ECGs', 'pipeline/ah/routes.py': 'Working out workout routes',
  'pipeline/cpap/str.py': 'Working out the CPAP’s daily summary', 'pipeline/cpap/full.py': 'Working out the CPAP’s nights', 'pipeline/spo2/agg.py': 'Matching blood oxygen to sleep',
  'pipeline/img/us2jpg.py': 'Making scan previews', 'pipeline/build2.py': 'Putting the record together', 'loaders/build_db.py record': 'Writing the record into the vault',
};

export async function helper<T>(path: string, body?: unknown): Promise<{ ok: boolean; status: number; body: T & { error?: string } }> {
  try {
    const res = await fetch(path, { method: 'POST', headers: body === undefined ? {} : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const j = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body: res.ok ? j : { ...j, error: j.error ?? (res.status >= 500 ? GONE : `The helper answered ${res.status}.`) } };
  } catch { return { ok: false, status: 0, body: { error: GONE } as T & { error: string } }; }
}

/** Opens a vault and reloads the page, which keeps what it asked the API for its life; `then` is the screen to open it on. */
export async function openVault(id: string, then?: string) {
  const r = await helper('/intake/vaults/open', { id });
  if (!r.ok) return alert(r.body.error);
  if (then) location.hash = '#' + then;
  location.reload();
}

/** Sends one file to the helper with progress (fetch can't report an upload's progress). */
function send(file: File, batch: string | null, progress: (loaded: number) => void): Promise<{ status: number; body: any }> {
  return new Promise(ok => {
    const x = new XMLHttpRequest();
    x.open('POST', `/intake/exports/file${batch ? `?batch=${batch}` : ''}`);
    x.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    x.upload.onprogress = e => progress(e.loaded);
    x.onload = () => { let body: any = {}; try { body = JSON.parse(x.responseText); } catch { /* none */ } ok({ status: x.status, body: x.status >= 500 && !body.error ? { error: GONE } : body }); };
    x.onerror = () => ok({ status: 0, body: { error: GONE } });
    x.send(file);
  });
}

export function Vaults() {
  const [vaults, setVaults] = useState<{ current: string; vaults: VaultInfo[] } | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const load = async () => { const r = await helper<{ current: string; vaults: VaultInfo[] }>('/intake/vaults'); if (r.ok) setVaults(r.body); else setListError(r.body.error ?? GONE); };
  useEffect(() => { void load(); }, []);

  return (
    <div className="page vaults">
      <PageHead title="Vaults" sub="Each vault is one person’s record. Yours opens every time the app starts; a vault built here lives in its own folder and never touches yours." />
      <section className="surface">
        <header><h2>Open a vault</h2></header>
        {listError && <p className="addlab-warn">{listError}</p>}
        {vaults && <div className="vault-list">{vaults.vaults.map(v => (
          <div key={v.id} className={v.id === vaults.current ? 'on' : ''}>
            <div><b>{v.name}</b><small className="muted">{v.own ? v.path : `${v.built ? `Built ${fmtDate(v.built.slice(0, 10))}` : 'Built here'}${v.read.length ? ` · ${v.read.join(' · ')}` : ''}`}</small></div>
            {v.id === vaults.current ? <span className="muted small">Open now</span> : <button className="chipbtn" onClick={() => openVault(v.id)}>Open</button>}
          </div>))}</div>}
      </section>
      <NewVault onBuilt={load} />
    </div>
  );
}

function NewVault({ onBuilt }: { onBuilt: () => void }) {
  const [batch, setBatch] = useState<string | null>(null);
  const [files, setFiles] = useState<ExportFile[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [name, setName] = useState('');
  const [tz, setTz] = useState('');
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const batchRef = useRef<string | null>(null);
  const queue = useRef(Promise.resolve());
  const keys = useRef(0);

  // a build already running (the page was reloaded during one) is followed from here
  useEffect(() => { void helper<Job>('/intake/exports/status').then(r => { if (r.ok && r.body.state === 'running') setJob(r.body); }); }, []);
  useEffect(() => {
    if (job?.state !== 'running') return;
    const t = setInterval(async () => {
      const r = await helper<Job>('/intake/exports/status');
      if (!r.ok) return;
      setJob(r.body);
      if (r.body.state === 'done') { setBatch(null); batchRef.current = null; setFiles([]); onBuilt(); }
    }, 1500);
    return () => clearInterval(t);
  }, [job?.state]);

  // files go up one after another, so the first one's answer gives the batch the rest join
  function add(list: FileList | File[]) {
    setError(null);
    for (const f of Array.from(list)) {
      const key = ++keys.current;
      setUploads(u => [...u, { key, name: f.name, loaded: 0, total: f.size }]);
      queue.current = queue.current.then(async () => {
        const r = await send(f, batchRef.current, loaded => setUploads(u => u.map(x => (x.key === key ? { ...x, loaded } : x))));
        if (r.status === 200) {
          batchRef.current = r.body.batch; setBatch(r.body.batch); setFiles(r.body.files);
          setUploads(u => u.filter(x => x.key !== key));
        } else setUploads(u => u.map(x => (x.key === key ? { ...x, error: r.body.error ?? `The helper answered ${r.status}.` } : x)));
      });
    }
  }

  async function remove(f: ExportFile) {
    if (!batch) return;
    const r = await helper<{ files: ExportFile[] }>('/intake/exports/remove', { batch, name: f.name });
    if (r.ok) setFiles(r.body.files); else setError(r.body.error ?? GONE);
  }

  async function build() {
    setError(null);
    const r = await helper<Job>('/intake/exports/build', { batch, name, tz: tz || undefined });
    if (r.ok) setJob(r.body); else setError(r.body.error ?? GONE);
  }

  const hasApple = files.some(f => f.kind === 'apple');
  const busy = uploads.some(u => !u.error) || job?.state === 'running';
  const askTz = files.length > 0 && (!hasApple || job?.needs === 'tz');
  // without an Apple export nothing names the home time zone: offer this computer's
  useEffect(() => { if (askTz && !tz) setTz(Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''); }, [askTz]);

  if (job?.state === 'running') return (
    <section className="surface">
      <header><h2>Building {job.name}</h2></header>
      <div className="vault-bar"><span style={{ width: `${Math.round((100 * Math.max(job.step - 0.5, 0)) / job.steps)}%` }} /></div>
      <p className="muted small">Step {Math.max(job.step, 1)} of {job.steps}: {STEP_NAMES[job.now ?? ''] ?? job.now ?? 'Keeping the files'}. A large Apple export takes several minutes; you can leave this page and come back.</p>
      {job.log.length > 0 && <details><summary className="muted small">What the pipeline is saying</summary><pre className="vault-log">{job.log.slice(-12).join('\n')}</pre></details>}
    </section>
  );

  return (
    <section className="surface">
      <header><h2>Start a vault from exports</h2></header>
      {job?.state === 'done' && job.result && <div className="vault-done">
        <p><b>{job.result.name} is ready.</b> Read: {job.result.read.join('; ') || 'nothing'}. Home time zone: {job.result.home_time_zone}.</p>
        {job.result.left_out.length > 0 && <ul className="muted small">{job.result.left_out.map(x => <li key={x}>Left out: {x}</li>)}</ul>}
        <div className="addlab-actions"><button className="chipbtn" onClick={() => openVault(job.result!.id, '/about')}>Open and tell us about you</button>
          <button className="chipbtn ghost" onClick={() => openVault(job.result!.id)}>Open {job.result.name}</button>
          <button className="chipbtn ghost" onClick={() => setJob(null)}>Start another</button></div>
      </div>}
      {job?.state === 'failed' && <p className="addlab-warn">The build stopped: {job.error}{job.needs === 'tz' ? ' Give the home time zone below and build again.' : ''}</p>}
      {job?.state !== 'done' && <>
        <p className="muted">Give the files as the apps hand them over. Each is checked as it arrives, and kept in the new vault’s folder as given.</p>
        <ul className="muted small vault-kinds">
          <li><b>Apple Health</b>: in the Health app, your picture › Export All Health Data. The zip it makes (export.zip).</li>
          <li><b>A ResMed CPAP card</b>: copy the SD card to a folder and zip it. The card keeps about 13 months of nightly summaries, so add older copies of the card, or of its STR.edf file, to keep the nights before that.</li>
          <li><b>Google Fit</b>: the zip Google Takeout makes, with Fit chosen.</li>
        </ul>
        <div className={`vault-drop${over ? ' over' : ''}`} onClick={() => input.current?.click()}
          onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
          onDrop={e => { e.preventDefault(); setOver(false); if (e.dataTransfer.files.length) add(e.dataTransfer.files); }}>
          <input ref={input} type="file" multiple accept=".zip,application/zip" hidden onChange={e => { if (e.target.files?.length) add(e.target.files); e.target.value = ''; }} />
          Drop zips here, or <u>choose files</u>
        </div>
        {(files.length > 0 || uploads.length > 0) && <div className="addlab-list">
          {files.map(f => <div key={f.name}><span>{f.label}</span><b>{size(f.bytes)}</b><small>{f.name} · <a href="#" onClick={e => { e.preventDefault(); void remove(f); }}>Remove</a></small></div>)}
          {uploads.map(u => <div key={u.key}><span>{u.name}</span><b>{u.error ? '' : `${Math.floor((100 * u.loaded) / Math.max(u.total, 1))}%`}</b>
            {u.error ? <em>{u.error} <a href="#" onClick={e => { e.preventDefault(); setUploads(x => x.filter(y => y.key !== u.key)); }}>Dismiss</a></em> : <small>Uploading {size(u.loaded)} of {size(u.total)}, then checking</small>}</div>)}
        </div>}
        <label className="addlab-date">Name <input value={name} maxLength={80} placeholder="Whose record this is" onChange={e => setName(e.target.value)} /></label>
        {askTz && <label className="addlab-date">Home time zone <input value={tz} placeholder={Intl.DateTimeFormat().resolvedOptions().timeZone} onChange={e => setTz(e.target.value)} />
          <span className="muted small">{hasApple ? '' : 'Only an Apple export names it.'}</span></label>}
        {error && <p className="addlab-warn">{error}</p>}
        <div className="addlab-actions">
          <button className="chipbtn" disabled={!files.length || !name.trim() || busy || (askTz && !tz)} onClick={build}>Build the vault</button>
        </div>
        <p className="muted small">Once it’s built, documents and lab reports can be added from its Documents and Labs screens, and your own history from About you.</p>
      </>}
    </section>
  );
}
