import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate } from '../lib/format';
import { DocLink } from '../components/DocPanel';
import { Odontogram } from '../charts/Odontogram';

interface Study { id: string; title: string; date: string; modality: string; report_file: string | null; summary: string | null; has_report: number; rot_dir: string | null; rot_n: number | null; rot_label: string | null }
interface SeriesRow { study: string; idx: number; dir: string; name: string; what: string | null; plane: string | null; n: number; orig: number | null; thick: number | null }
interface Extra { study: string | null; kind: string; path: string; title: string; note: string | null }
export interface Tooth { tooth: string; finding: string; treatment: string; kind: string; source_file: string | null; source_title: string | null }
interface StudyListRow { date: string; type: string; name: string; result: string; source_file: string | null; state: string | null }
interface ImagingData { studies: Study[]; series: SeriesRow[]; extras: Extra[]; dental: Tooth[]; studyList: StudyListRow[] }

const src = (study: string, dir: string, i: number) => `/files/imaging/${study}/${dir}/${String(i).padStart(4, '0')}.jpg`;

export function Imaging() {
  const { data } = useApi<ImagingData>('/api/imaging');
  if (!data) return <div className="page"><h1>Imaging</h1><p className="muted">Loading…</p></div>;
  const pano = data.extras.find(e => e.kind === 'panoramic');
  const xray = data.extras.find(e => e.kind === 'xray');
  const xrays = data.studyList.filter(s => s.type === 'X-ray');
  return (
    <div className="page" style={{ maxWidth: 1480 }}>
      <div className="page-head">
        <div>
          <h1>Imaging</h1>
          <p>Your scans as preview images, with your radiologists' reports alongside. Previews are reduced to 640 pixels and long series are thinned, so use the original files for any medical decision.</p>
        </div>
      </div>
      {data.studies.length > 0 && <Viewer data={data} />}

      {(data.dental.length > 0 || pano) && (
        <div className="grid g2" style={{ alignItems: 'start' }}>
          {data.dental.length > 0 && (
            <section className="card">
              <div className="card-head"><h2>Dental</h2><span className="small muted">{data.dental[0].source_title}</span></div>
              <Odontogram teeth={data.dental} />
              <table style={{ marginTop: 8 }}><tbody>{data.dental.map(t => (
                <tr key={t.tooth}><td style={{ whiteSpace: 'nowrap', width: 1 }}><b style={{ fontWeight: 650 }}>Tooth {t.tooth}</b></td><td>{t.finding}</td><td className="muted">{t.treatment}</td></tr>
              ))}</tbody></table>
              <p className="small muted" style={{ margin: '8px 0 0' }}>Teeth are numbered the dental way (FDI): the first digit is the quarter of the mouth, the second counts back from the front. <DocLink file={data.dental[0].source_file}>Open the quote</DocLink></p>
            </section>
          )}
          {pano && (
            <section className="card dark-media">
              <div className="card-head"><h2>{pano.title}</h2></div>
              <img src={`/files/imaging/${pano.path}`} alt={pano.title} style={{ width: '100%', display: 'block', borderRadius: 6 }} />
              <p className="small" style={{ margin: '8px 0 0', opacity: 0.75 }}>{pano.note}</p>
            </section>
          )}
        </div>
      )}

      {(xray || xrays.length > 0) && (
        <section className="card">
          <div className="card-head"><h2>X-rays</h2><span className="small muted">Reports for most X-rays are on file, but not the images</span></div>
          <div style={{ display: 'grid', gridTemplateColumns: xray ? 'minmax(0, 320px) minmax(0, 1fr)' : '1fr', gap: 16, alignItems: 'start' }} className="xray-grid">
            {xray && <a href={`/files/imaging/${xray.path}`} target="_blank" rel="noreferrer" style={{ background: '#000', borderRadius: 8, display: 'block' }}><img src={`/files/imaging/${xray.path}`} alt={xray.title} style={{ width: '100%', maxHeight: 360, objectFit: 'contain', display: 'block' }} /></a>}
            <div className="table-wrap"><table>
              <thead><tr><th>Date</th><th>Study</th><th>Report says</th><th>Image</th></tr></thead>
              <tbody>
                {xray && <tr><td className="muted">Undated</td><td>Chest</td><td className="muted">{xray.note}</td><td>Screenshot</td></tr>}
                {xrays.map((s, i) => <tr key={i}><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(s.date)}</td><td>{s.name}</td><td>{s.result} <DocLink file={s.source_file}>Report</DocLink></td><td className="muted">Not on file</td></tr>)}
              </tbody>
            </table></div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head"><h2>All imaging and specialist studies</h2><span className="small muted">{data.studyList.length} studies</span></div>
        <div className="table-wrap"><table>
          <thead><tr><th>Date</th><th>Type</th><th>Study</th><th>Result</th><th></th></tr></thead>
          <tbody>{data.studyList.map((s, i) => (
            <tr key={i}><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(s.date)}</td><td>{s.type}</td><td>{s.name}</td><td>{s.result}</td><td className="small">{s.source_file && s.source_file !== 'IMGDATA' ? <DocLink file={s.source_file}>Report</DocLink> : null}</td></tr>
          ))}</tbody>
        </table></div>
      </section>
    </div>
  );
}

function Viewer({ data }: { data: ImagingData }) {
  const [sid, setSid] = useState(data.studies[0].id);
  const study = data.studies.find(s => s.id === sid)!;
  const series = useMemo(() => data.series.filter(s => s.study === sid), [data.series, sid]);
  const [si, setSi] = useState(0);
  const [rot, setRot] = useState(false);
  const cur = rot && study.rot_dir ? { dir: study.rot_dir, n: study.rot_n ?? 1, name: study.rot_label ?? '3D', what: 'Built from the scan for orientation, not diagnosis', orig: null } : series[si] ?? series[0];
  const [slice, setSlice] = useState(0);
  const [bright, setBright] = useState(100), [contrast, setContrast] = useState(100), [invert, setInvert] = useState(false);
  const [cmp, setCmp] = useState(false), [si2, setSi2] = useState(1);
  const [playing, setPlaying] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);

  useEffect(() => { setSi(0); setRot(false); setSi2(1); }, [sid]);
  useEffect(() => { setSlice(rot ? 0 : Math.floor((cur?.n ?? 1) / 2)); }, [sid, si, rot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing || !cur) return;
    const id = setInterval(() => setSlice(s => (s + 1) % cur.n), rot ? 110 : 140);
    return () => clearInterval(id);
  }, [playing, cur?.n, rot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // keep the next few slices warm so scrolling is smooth
    if (!cur) return;
    for (const k of [slice + 1, slice + 2, slice - 1]) if (k >= 0 && k < cur.n) { const im = new Image(); im.src = src(sid, cur.dir, k); }
  }, [slice, cur?.dir, sid]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = paneRef.current; if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); setSlice(s => Math.max(0, Math.min((cur?.n ?? 1) - 1, s + (e.deltaY > 0 ? 1 : -1)))); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [cur?.n]);
  if (!cur) return null;
  const s2 = series[Math.min(si2, series.length - 1)];
  const j = s2 ? Math.round((slice / Math.max(cur.n - 1, 1)) * (s2.n - 1)) : 0;
  const filter = `brightness(${bright}%) contrast(${contrast}%)${invert ? ' invert(1)' : ''}`;
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { setSlice(s => Math.max(0, s - 1)); e.preventDefault(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { setSlice(s => Math.min(cur.n - 1, s + 1)); e.preventDefault(); }
    if (e.key === ' ') { setPlaying(p => !p); e.preventDefault(); }
  };

  return (
    <section className="viewer" aria-label="Scan viewer">
      <aside className="viewer-studies">
        {data.studies.map(s => {
          const n = data.series.filter(x => x.study === s.id).length;
          return (
            <button key={s.id} className="viewer-study" aria-pressed={s.id === sid} onClick={() => { setSid(s.id); setPlaying(false); }}>
              <b>{s.title}</b>
              <span>{fmtDate(s.date)} · {s.modality} · {n} series</span>
            </button>
          );
        })}
        <p className="viewer-note">Previews only. Your DICOM originals are untouched in their folders.</p>
      </aside>
      <div className="viewer-main">
        <div>
          <h2 style={{ fontSize: 19, color: '#f0efec' }}>{study.title}<span style={{ fontWeight: 500, color: '#a3a29a' }}>, {fmtDate(study.date)}</span></h2>
          <p style={{ margin: '4px 0 0', color: '#c3c2b7', fontSize: 14, maxWidth: '80ch' }}>
            {study.summary} {study.report_file ? <DocLink file={study.report_file}>Read the report</DocLink> : null}
          </p>
        </div>
        <div className="viewer-thumbs" role="group" aria-label="Series">
          {series.map((se, i) => (
            <button key={se.dir} className="viewer-thumb" aria-pressed={!rot && i === si} onClick={() => { setRot(false); setSi(i); }} title={se.what ?? se.name}>
              <img loading="lazy" src={src(sid, se.dir, Math.floor(se.n / 2))} alt="" />
              <span>{se.name}</span>
            </button>
          ))}
        </div>
        <div ref={paneRef} className={`viewer-panes${cmp && !rot ? ' two' : ''}`}>
          <div className="viewer-pane" tabIndex={0} onKeyDown={onKey} aria-label={`${cur.name}, slice ${slice + 1} of ${cur.n}. Use arrow keys to move through slices.`}>
            <img src={src(sid, cur.dir, slice)} alt={`${cur.name}, slice ${slice + 1}`} style={{ filter }} draggable={false} />
            <div className="viewer-ov">{cur.name}{cur.what ? ` · ${cur.what}` : ''}</div>
            <div className="viewer-ov br">{slice + 1} / {cur.n}{cur.orig && cur.orig > cur.n ? ` (of ${cur.orig})` : ''}</div>
          </div>
          {cmp && !rot && s2 && (
            <div className="viewer-pane">
              <img src={src(sid, s2.dir, j)} alt={`${s2.name}, matching position`} style={{ filter }} draggable={false} />
              <div className="viewer-ov">{s2.name}</div>
              <div className="viewer-ov br">{j + 1} / {s2.n}</div>
            </div>
          )}
        </div>
        <div className="viewer-ctl">
          <button className="vbtn" onClick={() => setPlaying(p => !p)} aria-pressed={playing}>{playing ? '❚❚ Stop' : '▶ Play'}</button>
          <input type="range" min={0} max={cur.n - 1} value={slice} onChange={e => setSlice(+e.target.value)} aria-label="Slice" style={{ flex: 1, minWidth: 160 }} />
          <span className="num" style={{ color: '#c3c2b7', minWidth: 70, textAlign: 'right' }}>{slice + 1} / {cur.n}</span>
        </div>
        <div className="viewer-ctl">
          <label>Brightness <input type="range" min={40} max={180} value={bright} onChange={e => setBright(+e.target.value)} /></label>
          <label>Contrast <input type="range" min={40} max={220} value={contrast} onChange={e => setContrast(+e.target.value)} /></label>
          <button className="vbtn" aria-pressed={invert} onClick={() => setInvert(v => !v)}>Invert</button>
          {(bright !== 100 || contrast !== 100 || invert) && <button className="vbtn" onClick={() => { setBright(100); setContrast(100); setInvert(false); }}>Reset</button>}
          {series.length > 1 && !rot && <button className="vbtn" aria-pressed={cmp} onClick={() => setCmp(c => !c)}>Side by side</button>}
          {cmp && !rot && <select className="vsel" value={si2} onChange={e => setSi2(+e.target.value)} aria-label="Second series">{series.map((se, i) => <option key={se.dir} value={i}>{se.name}</option>)}</select>}
          {study.rot_dir && <button className="vbtn" aria-pressed={rot} onClick={() => { setRot(r => !r); setPlaying(!rot); if (!rot) setCmp(false); }}>{study.rot_label}</button>}
          <span style={{ marginLeft: 'auto', color: '#8f8e87', fontSize: 12 }}>Scroll or use ↑ ↓ to move through slices · Space plays</span>
        </div>
      </div>
    </section>
  );
}
