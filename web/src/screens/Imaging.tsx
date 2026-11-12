import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum } from '../lib/format';
import { href } from '../lib/router';
import { DocLink } from '../components/DocPanel';
import { Odontogram } from '../charts/Odontogram';
import { Icon, PageHead } from '../components/ui';

interface Study { id: string; title: string; date: string; modality: string; report_file: string | null; summary: string | null; has_report: number; rot_dir: string | null; rot_n: number | null; rot_label: string | null }
interface SeriesRow { study: string; idx: number; dir: string; name: string; what: string | null; plane: string | null; n: number; orig: number | null; thick: number | null }
interface Extra { study: string | null; kind: string; path: string; title: string; note: string | null }
export interface Tooth { tooth: string; finding: string; treatment: string; kind: string; source_file: string | null; source_title: string | null }
interface StudyListRow { date: string; type: string; name: string; result: string; source_file: string | null; state: string | null }
interface FileSeries { date: string; series: string | null; number: string | null; modality: string | null; n: number; rows: number | null; cols: number | null; pixel: string | null; slice: string | null }
interface Volume3d { date: string; modality: string; title: string | null; study: string | null; studyId: string | null }
interface ImagingData { studies: Study[]; series: SeriesRow[]; extras: Extra[]; dental: Tooth[]; studyList: StudyListRow[]; files?: FileSeries[] }

const src = (study: string, dir: string, i: number) => `/files/imaging/${study}/${dir}/${String(i).padStart(4, '0')}.jpg`;
const STATE: Record<string, [string, string]> = { watch: ['pill low', 'Finding'], ok: ['pill ok', 'Clear'], missing: ['pill follow', 'No result on file'] };
const mm = (s: string | null) => { const x = parseFloat((s ?? '').split('\\')[0]); return Number.isFinite(x) ? `${fmtNum(x, x < 1 ? 2 : 1)} mm` : '–'; };

/** Scans to look through slice by slice, what each report says, the teeth, and every imaging and specialist study on file. */
export function Imaging() {
  const { data } = useApi<ImagingData>('/api/imaging');
  const { data: volumes } = useApi<Volume3d[]>('/api/volumes');
  const [sid, setSid] = useState<string | null>(null);
  if (!data) return <><PageHead title="Imaging" /><p className="muted">Loading…</p></>;
  const pano = data.extras.find(e => e.kind === 'panoramic');
  const xray = data.extras.find(e => e.kind === 'xray');
  const study = data.studies.find(s => s.id === sid) ?? data.studies[0];
  const loose = [...new Set((volumes ?? []).filter(v => !v.studyId).map(v => v.date))];
  const dates = data.studyList.map(s => s.date).sort();
  const types = [...new Set(data.studyList.map(s => s.type))];
  return (
    <div className="page">
      <PageHead title="Imaging" sub={[data.studies.length ? `${data.studies.length} scans to look through` : null, `${data.studyList.length} studies on file`, dates.length ? `${fmtDate(dates[0])} – ${fmtDate(dates[dates.length - 1])}` : null].filter(Boolean).join(' · ')} />

      {(data.studies.length > 0 || loose.length > 0) && (
        <div className="im-studies" role="group" aria-label="Scan">
          {[...data.studies.map(s => ({ date: s.date, s, d: null as string | null })), ...loose.map(d => ({ date: d, s: null as Study | null, d }))].sort((a, b) => b.date.localeCompare(a.date)).map(({ s, d }) => {
            if (s) {
              const ss = data.series.filter(x => x.study === s.id), first = ss[0];
              return (
                <button key={s.id} className="im-study" aria-pressed={s.id === study?.id} onClick={() => setSid(s.id)}>
                  {first && <img src={src(s.id, first.dir, Math.floor(first.n / 2))} alt="" loading="lazy" />}
                  <span><b>{s.title}</b><small>{fmtDate(s.date)} · {s.modality} · {ss.length} series</small></span>
                </button>
              );
            }
            // a scan that can be turned in 3D but has no slice pictures of its own: its card opens the 3D view
            const vs = (volumes ?? []).filter(v => !v.studyId && v.date === d);
            return (
              <a key={d} className="im-study" href={href('/imaging/3d', { date: d! })}>
                <i className="im-cube" aria-hidden><Icon name="scan" /></i>
                <span><b>{vs[0].title ?? vs[0].study ?? vs[0].modality}</b><small>{fmtDate(d!)} · {[...new Set(vs.map(v => (v.modality === 'PT' ? 'PET' : v.modality)))].join(' and ')} · {vs.length} series in 3D</small></span>
              </a>
            );
          })}
        </div>
      )}
      {study && <Viewer key={study.id} study={study} series={data.series.filter(s => s.study === study.id)} files={(data.files ?? []).filter(f => f.date === study.date)} has3d={!!volumes?.some(v => v.studyId === study.id)} />}

      {(data.dental.length > 0 || pano) && (
        <div className="grid g2" style={{ alignItems: 'start' }}>
          {data.dental.length > 0 && (
            <section className="surface">
              <header><h2>Teeth</h2><span>{data.dental[0].source_title}{data.dental[0].source_file && <> · <DocLink file={data.dental[0].source_file}>Quote</DocLink></>}</span></header>
              <Odontogram teeth={data.dental} />
              <div className="table-wrap" style={{ marginTop: 10 }}><table>
                <thead><tr><th>Tooth</th><th>Finding</th><th>Treatment quoted</th></tr></thead>
                <tbody>{data.dental.map(x => <tr key={x.tooth}><td style={{ whiteSpace: 'nowrap' }}><b style={{ fontWeight: 650 }}>{x.tooth}</b></td><td>{x.finding}</td><td className="muted">{x.treatment}</td></tr>)}</tbody>
              </table></div>
            </section>
          )}
          {pano && (
            <section className="surface im-dark">
              <header><h2>{pano.title}</h2></header>
              <a href={`/files/imaging/${pano.path}`} target="_blank" rel="noreferrer"><img src={`/files/imaging/${pano.path}`} alt={pano.title} /></a>
            </section>
          )}
        </div>
      )}

      <section className="surface">
        <header><h2>Every imaging and specialist study</h2><span>{data.studyList.length}</span></header>
        {types.map(type => {
          const rows = data.studyList.filter(s => s.type === type);
          return (
            <div key={type} className="im-type">
              <h3>{type} · {rows.length}</h3>
              {type === 'X-ray' && xray && (
                <div className="im-row">
                  <time>Undated</time>
                  <span><b>{xray.title}</b></span>
                  <a className="im-thumb" href={`/files/imaging/${xray.path}`} target="_blank" rel="noreferrer"><img src={`/files/imaging/${xray.path}`} alt={xray.title} loading="lazy" /></a>
                </div>
              )}
              {rows.map((s, i) => (
                <div key={i} className="im-row">
                  <time>{fmtDate(s.date)}</time>
                  <span><b>{s.name}</b><small>{s.result}</small></span>
                  <span className="im-end">{s.state && STATE[s.state] && <i className={STATE[s.state][0]}>{STATE[s.state][1]}</i>}{s.source_file && s.source_file !== 'IMGDATA' ? <DocLink file={s.source_file}>Report</DocLink> : null}</span>
                </div>
              ))}
            </div>
          );
        })}
      </section>
    </div>
  );
}

/** One scan: its series as thumbnails, the picked series slice by slice, and the original files it was made from. */
function Viewer({ study, series, files, has3d }: { study: Study; series: SeriesRow[]; files: FileSeries[]; has3d: boolean }) {
  const sid = study.id;
  const [si, setSi] = useState(0);
  const [rot, setRot] = useState(false);
  const cur = rot && study.rot_dir ? { dir: study.rot_dir, n: study.rot_n ?? 1, name: study.rot_label ?? '3D', what: null as string | null, orig: null as number | null } : series[si] ?? series[0];
  const [slice, setSlice] = useState(0);
  const [bright, setBright] = useState(100), [contrast, setContrast] = useState(100), [invert, setInvert] = useState(false);
  const [cmp, setCmp] = useState(false), [si2, setSi2] = useState(1);
  const [playing, setPlaying] = useState(false);
  const paneRef = useRef<HTMLDivElement>(null);
  const images = useMemo(() => files.reduce((s, f) => s + f.n, 0), [files]);

  useEffect(() => { setSlice(rot ? 0 : Math.floor((cur?.n ?? 1) / 2)); }, [si, rot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing || !cur) return;
    const id = setInterval(() => setSlice(s => (s + 1) % cur.n), rot ? 110 : 140);
    return () => clearInterval(id);
  }, [playing, cur?.n, rot]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // keep the next few slices warm so moving through them is smooth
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
    <section className="surface im-dark im-viewer" aria-label="Scan viewer">
      <header>
        <div><h2>{study.title}</h2><p>{fmtDate(study.date)} · {study.modality}{study.summary ? ` · ${study.summary}` : ''}</p></div>
        <span className="im-links">{has3d && <a className="chipbtn" href={href('/imaging/3d', { date: study.date })}>3D view</a>}{study.report_file && <DocLink file={study.report_file}>Read the report</DocLink>}</span>
      </header>
      <div className="im-thumbs" role="group" aria-label="Series">
        {series.map((se, i) => (
          <button key={se.dir} aria-pressed={!rot && i === si} onClick={() => { setRot(false); setSi(i); }} title={se.what ?? se.name}>
            <img loading="lazy" src={src(sid, se.dir, Math.floor(se.n / 2))} alt="" /><span>{se.name}</span>
          </button>
        ))}
        {study.rot_dir && <button aria-pressed={rot} onClick={() => { setRot(true); setPlaying(true); setCmp(false); }}><img loading="lazy" src={src(sid, study.rot_dir, 0)} alt="" /><span>{study.rot_label}</span></button>}
      </div>
      <div ref={paneRef} className={`im-panes${cmp && !rot ? ' two' : ''}`}>
        <div className="im-pane" tabIndex={0} onKeyDown={onKey} title="Scroll or use the arrow keys to move through slices; space plays" aria-label={`${cur.name}, slice ${slice + 1} of ${cur.n}. Use arrow keys to move through slices.`}>
          <img src={src(sid, cur.dir, slice)} alt={`${cur.name}, slice ${slice + 1}`} style={{ filter }} draggable={false} />
          <div className="im-ov">{cur.name}{cur.what ? ` · ${cur.what}` : ''}</div>
          <div className="im-ov br">{slice + 1} / {cur.n}{cur.orig && cur.orig > cur.n ? ` · every ${Math.round(cur.orig / cur.n)}th of ${cur.orig}` : ''}</div>
        </div>
        {cmp && !rot && s2 && (
          <div className="im-pane">
            <img src={src(sid, s2.dir, j)} alt={`${s2.name}, matching position`} style={{ filter }} draggable={false} />
            <div className="im-ov">{s2.name}</div>
            <div className="im-ov br">{j + 1} / {s2.n}</div>
          </div>
        )}
      </div>
      <div className="im-ctl">
        <button className="chipbtn" onClick={() => setPlaying(p => !p)} aria-pressed={playing}>{playing ? '❚❚ Stop' : '▶ Play'}</button>
        <input type="range" min={0} max={cur.n - 1} value={slice} onChange={e => setSlice(+e.target.value)} aria-label="Slice" style={{ flex: 1, minWidth: 160 }} />
        <span className="num">{slice + 1} / {cur.n}</span>
      </div>
      <div className="im-ctl">
        <label>Brightness <input type="range" min={40} max={180} value={bright} onChange={e => setBright(+e.target.value)} /></label>
        <label>Contrast <input type="range" min={40} max={220} value={contrast} onChange={e => setContrast(+e.target.value)} /></label>
        <button className="chipbtn" aria-pressed={invert} onClick={() => setInvert(x => !x)}>Invert</button>
        {(bright !== 100 || contrast !== 100 || invert) && <button className="chipbtn" onClick={() => { setBright(100); setContrast(100); setInvert(false); }}>Reset</button>}
        {series.length > 1 && !rot && <button className="chipbtn" aria-pressed={cmp} onClick={() => setCmp(c => !c)}>Side by side</button>}
        {cmp && !rot && <select className="chipbtn" value={si2} onChange={e => setSi2(+e.target.value)} aria-label="Second series">{series.map((se, i) => <option key={se.dir} value={i}>{se.name}</option>)}</select>}
      </div>
      {files.length > 0 && (
        <details className="im-files">
          <summary>Original image files · {images.toLocaleString('en-US')} in {files.length} series</summary>
          <div className="table-wrap"><table>
            <thead><tr><th className="num">#</th><th>Series</th><th className="num">Images</th><th className="num">Size</th><th className="num">Pixel</th><th className="num">Slice</th></tr></thead>
            <tbody>{files.map((f, i) => (
              <tr key={i}><td className="num">{f.number}</td><td>{f.series || '–'}</td><td className="num">{f.n.toLocaleString('en-US')}</td><td className="num">{f.cols && f.rows ? `${f.cols} × ${f.rows}` : '–'}</td><td className="num">{mm(f.pixel)}</td><td className="num">{mm(f.slice)}</td></tr>
            ))}</tbody>
          </table></div>
          <a href={href('/data', { t: 'dicom_files', q: study.date.replace(/-/g, '') })}>Every file of this scan ›</a>
        </details>
      )}
    </section>
  );
}
