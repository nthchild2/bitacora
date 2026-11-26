import { useEffect, useRef, useState } from 'react';
import { fmtDate, fmtNum, get } from 'vault-kit/ui';
import type { Doc } from '../lib/api';

export const openDoc = (file: string) => dispatchEvent(new CustomEvent('open-doc', { detail: file }));
export function DocLink({ file, children }: { file: string | null | undefined; children?: React.ReactNode }) {
  if (!file) return null;
  return <a href="#" onClick={e => { e.preventDefault(); openDoc(file); }}>{children ?? 'Source'}</a>;
}

const TYPES: [string, string][] = [['diagnosis', 'Diagnoses'], ['impression', 'Conclusions'], ['finding', 'Findings'], ['measurement', 'Measurements'], ['vital', 'Vital signs'],
  ['medication', 'Medicines'], ['procedure', 'Procedures'], ['recommendation', 'Recommendations'], ['test_ordered', 'Tests ordered'], ['encounter', 'Visit'],
  ['history', 'History'], ['claim', 'Insurance claim'], ['purchase', 'Billed items'], ['note', 'Notes']];

/** A line read from a document added to the record that the person left out: kept with the document, never a fact of the record. */
const leftOut = (fields: string) => { try { return JSON.parse(fields || '{}')?.left_out === true; } catch { return false; } };

export function DocPanel() {
  const ref = useRef<HTMLDialogElement>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [file, setFile] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const f = (e as CustomEvent<string>).detail; setFile(f); setDoc(null);
      ref.current?.showModal();
      get<Doc>(`/api/doc?file=${encodeURIComponent(f)}`).then(setDoc).catch(() => setDoc({ missing: true } as Doc));
    };
    const close = () => ref.current?.close();
    addEventListener('open-doc', on); addEventListener('hashchange', close);
    return () => { removeEventListener('open-doc', on); removeEventListener('hashchange', close); };
  }, []);
  const groups = doc && !doc.missing ? TYPES.map(([k, l]) => [l, doc.facts.filter(f => f.type === k)] as const).filter(([, xs]) => xs.length) : [];
  return (
    <dialog ref={ref} className="panel" aria-labelledby="doc-title" onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
      <div className="panel-body" style={{ position: 'relative' }}>
        <button className="chipbtn ghost panel-close" onClick={() => ref.current?.close()} aria-label="Close">✕</button>
        {!doc && <p className="muted">Loading…</p>}
        {doc?.missing && <><h2 id="doc-title">{file}</h2><p className="muted">This file isn't described in the vault yet.</p></>}
        {doc && !doc.missing && (
          <>
            <div>
              <div className="small muted">{doc.date ? fmtDate(doc.date) : 'Undated'} · {doc.kind}{doc.claim ? ` · claim: ${doc.claim}` : ''}</div>
              <h2 id="doc-title" style={{ fontSize: 21, marginTop: 2, paddingRight: 36 }}>{doc.title ?? doc.file}</h2>
              {(doc.issuer || doc.author) && <div className="small" style={{ color: 'var(--ink-2)', marginTop: 2 }}>{[doc.issuer, doc.author].filter(Boolean).join(' · ')}</div>}
            </div>
            {groups.map(([l, xs]) => (
              <section key={l}>
                <h3 style={{ marginBottom: 4 }}>{l}</h3>
                <ul className="facts">{xs.map((f, i) => { const out = leftOut(f.fields); return <li key={i} className={out ? 'muted' : undefined}>{f.text}{out && <small> · read, left out when added</small>}{f.raw ? <div className="quote">“{f.raw}”{f.verified ? '' : ' (not found in the text)'}</div> : null}</li>; })}</ul>
              </section>
            ))}
            {doc.results.length > 0 && (
              <section>
                <h3 style={{ marginBottom: 4 }}>Results ({doc.results.length})</h3>
                <div className="table-wrap"><table><tbody>{doc.results.map((r, i) => (
                  <tr key={i}><td>{r.test}</td><td className="num"><b style={{ fontWeight: 650 }}>{r.value_num != null ? fmtNum(r.value_num) : r.value_text}</b> <span className="muted">{r.unit}</span></td>
                    <td className="muted small">{r.ref}</td><td>{r.flag === 'high' ? <span className="pill high">▲ High</span> : r.flag === 'low' ? <span className="pill low">▼ Low</span> : r.flag ? <span className="pill follow">{r.flag}</span> : null}</td></tr>
                ))}</tbody></table></div>
              </section>
            )}
            {doc.text && <details><summary>Full text{doc.text_source && doc.text_source !== 'embedded text' ? ` (${doc.text_source})` : ''}</summary><div className="doctext">{doc.text}</div></details>}
            <p className="small muted" style={{ margin: 0 }}>The original file is kept in the vault's archive.</p>
          </>
        )}
      </div>
    </dialog>
  );
}
