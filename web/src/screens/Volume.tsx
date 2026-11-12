import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtNum } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { PageHead, Segmented } from '../components/ui';

interface VolumeSeries { date: string; number: string; series: string; modality: string; n: number; rows: number; cols: number; study: string | null; title: string | null; studyId: string | null }
interface Head {
  id: string; date: string; number: string; series: string; modality: string | null; study: string | null;
  dims: [number, number, number]; spacing: [number, number, number]; dir: number[]; oriented: boolean;
  range: [number, number]; unit: string; peak?: number; hist: number[]; slices: number;
  source: { rows: number; cols: number; pixel: [number, number]; step: number }; factors: [number, number, number]; uneven: boolean; tilt: number;
}
type V3 = [number, number, number];
type Win = [number, number];
type PaneId = 'axial' | 'sagittal' | 'coronal' | '3d';
type Plane = Exclude<PaneId, '3d'>;
type Layout = 'all' | PaneId;
type Mode = 'shaded' | 'mip';

// Patient directions: x runs to the patient's left, y to the back, z to the head.
// Each slice pane is drawn the way radiology shows it: the patient's right on the screen's left, and the front or the head at the top.
const PLANES: Record<Plane, { name: string; n: V3; right: V3; up: V3; edges: [string, string, string, string]; color: V3 }> = {
  axial: { name: 'Axial', n: [0, 0, 1], right: [1, 0, 0], up: [0, -1, 0], edges: ['R', 'L', 'A', 'P'], color: [1, 0.76, 0.25] },
  coronal: { name: 'Coronal', n: [0, 1, 0], right: [1, 0, 0], up: [0, 0, 1], edges: ['R', 'L', 'H', 'F'], color: [0.4, 0.86, 0.55] },
  sagittal: { name: 'Sagittal', n: [1, 0, 0], right: [0, 1, 0], up: [0, 0, 1], edges: ['A', 'P', 'H', 'F'], color: [0.42, 0.72, 1] },
};
const ORDER: PaneId[] = ['axial', 'sagittal', 'coronal', '3d'];
const FRONT = { right: [1, 0, 0] as V3, up: [0, 0, 1] as V3, fwd: [0, 1, 0] as V3 }; // facing the patient, head up
const css = (c: V3) => `rgb(${c.map(x => Math.round(x * 255)).join(' ')})`;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a: V3): V3 => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const axisOf = (v: V3) => (Math.abs(v[0]) > 0.5 ? 0 : Math.abs(v[1]) > 0.5 ? 1 : 2);
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

/** A 16-bit half-float back to a number: how the block stores each value over 0..1. */
const half = (h: number) => { const e = (h >> 10) & 31, m = h & 1023; return e === 0 ? (m / 1024) * 2 ** -14 : (1 + m / 1024) * 2 ** (e - 15); };

/** What the histogram says about a block: where air ends, where dense tissue starts, and the spread of what lies between. */
function analyse(h: Head) {
  const hist = h.hist, t = (v: number) => clamp((v - h.range[0]) / (h.range[1] - h.range[0]), 0, 1);
  const otsu = (from: number) => {
    let total = 0, sumAll = 0;
    for (let i = from; i < 256; i++) { total += hist[i]; sumAll += i * hist[i]; }
    let w = 0, s = 0, best = from, bestVar = -1;
    for (let i = from; i < 255; i++) {
      w += hist[i]; s += i * hist[i];
      if (!w || w === total) continue;
      const m0 = s / w, m1 = (sumAll - s) / (total - w), between = w * (total - w) * (m0 - m1) ** 2;
      if (between > bestVar) { bestVar = between; best = i + 1; }
    }
    return best;
  };
  const pct = (p: number, from: number) => {
    let total = 0; for (let i = from; i < 256; i++) total += hist[i];
    let acc = 0; for (let i = from; i < 256; i++) { acc += hist[i]; if (acc >= p * total) return (i + 0.5) / 256; }
    return 1;
  };
  const hu = h.unit === 'HU';
  // in Hounsfield units air and bone sit at known values; otherwise the histogram's own two splits stand in for them
  const air = hu ? Math.round(t(-500) * 256) : otsu(0), dense = otsu(air) / 256, top = pct(0.995, hu ? air : 1);
  const slices: Win = [hu ? pct(0.02, air) : pct(0.02, 0), top];
  const from = hu ? Math.max(t(200), dense) : dense;
  const shaded: Win = [from, Math.min(1, from + (hu ? t(300) - t(0) : 0.35 * Math.max(top - from, 0.02)))];
  const mip: Win = [air / 256, pct(0.9995, 0)];
  if (h.modality === 'PT') {
    // on a PET the brain and bladder outshine everything else many times over: a window that ends at five times
    // the 90th percentile of the body's own values lets the organs show, and the brightest spots simply read as white
    const body: Win = [0, Math.min(1, 5 * pct(0.9, 1))];
    return { slices: body, shaded, mip: body, t };
  }
  return { slices, shaded, mip, t };
}

const HU_SLICES: [string, Win][] = [['Soft tissue', [-160, 240]], ['Bone', [-500, 1500]], ['Lung', [-1350, 150]]];
const HU_SHADED: [string, Win, V3][] = [['Bone', [200, 500], [0.93, 0.89, 0.8]], ['Skin', [-300, -100], [0.88, 0.72, 0.62]]];
const NEUTRAL: V3 = [0.92, 0.9, 0.86];

const VERT = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;

// One program draws every pane. A slice pane samples the block on a plane; the 3D pane walks a ray through it for each pixel.
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D;
uniform sampler3D uVol;
uniform int uMode;                       // 0 slice, 1 brightest value along the ray, 2 shaded
uniform vec2 uRes, uOrigin;
uniform mat3 uToTex;                     // millimetres in the patient, from the block's centre, to texture offsets
uniform vec3 uRight, uUp, uFwd, uCenter, uCross, uTint, uLineV, uLineH;
uniform float uScale, uRadius, uCut, uStep, uDensity, uLines, uPad;
uniform vec2 uWin;
uniform vec3 uVox;
out vec4 o;
float vol(vec3 t) { return texture(uVol, t).r; }
void main() {
  vec2 px = gl_FragCoord.xy - uOrigin - 0.5 * uRes;
  vec3 p = uCenter + (px.x * uRight + px.y * uUp) * uScale;
  float span = max(uWin.y - uWin.x, 1e-5);
  if (uMode == 0) {
    vec3 t = 0.5 + uToTex * p, col = vec3(0.0);
    if (all(greaterThanEqual(t, vec3(0.0))) && all(lessThanEqual(t, vec3(1.0)))) col = vec3(clamp((vol(t) - uWin.x) / span, 0.0, 1.0));
    if (uLines > 0.5) {
      vec2 d = vec2(dot(p - uCross, uRight), dot(p - uCross, uUp)) / uScale;
      vec2 room = 0.5 * uRes - abs(px);     // the lines stop short of the pane's edge, where the direction letters sit
      if (abs(d.x) < 0.75 && abs(d.y) > 12.0 && room.y > uPad) col = mix(col, uLineV, 0.8);
      if (abs(d.y) < 0.75 && abs(d.x) > 12.0 && room.x > uPad) col = mix(col, uLineH, 0.8);
    }
    o = vec4(col, 1.0); return;
  }
  vec3 ro = 0.5 + uToTex * (p - uFwd * uRadius), rd = uToTex * uFwd;
  rd = mix(rd, vec3(1e-7), lessThan(abs(rd), vec3(1e-7)));
  vec3 t0 = (vec3(0.0) - ro) / rd, t1 = (vec3(1.0) - ro) / rd, lo = min(t0, t1), hi = max(t0, t1);
  float tn = max(max(lo.x, lo.y), max(lo.z, uCut)), tf = min(min(hi.x, hi.y), hi.z);
  if (tn >= tf) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float t = tn + uStep * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  if (uMode == 1) {
    float m = 0.0;
    for (int i = 0; i < 3072; i++) { if (t > tf) break; m = max(m, vol(ro + rd * t)); t += uStep; }
    o = vec4(vec3(clamp((m - uWin.x) / span, 0.0, 1.0)), 1.0); return;
  }
  vec3 acc = vec3(0.0), light = normalize(-uFwd + 0.4 * uUp - 0.3 * uRight), mid = normalize(light - uFwd);
  float a = 0.0;
  for (int i = 0; i < 3072; i++) {
    if (t > tf || a > 0.985) break;
    vec3 q = ro + rd * t;
    float s = smoothstep(uWin.x, uWin.y, vol(q));
    if (s > 0.004) {
      vec3 n = -uFwd;
      if (!(uCut > 0.0 && t < uCut + uStep * 1.5)) { // a face made by the cut is lit flat; everywhere else the surface's own slope lights it
        vec3 g = vec3(vol(q + vec3(uVox.x, 0.0, 0.0)) - vol(q - vec3(uVox.x, 0.0, 0.0)), vol(q + vec3(0.0, uVox.y, 0.0)) - vol(q - vec3(0.0, uVox.y, 0.0)), vol(q + vec3(0.0, 0.0, uVox.z)) - vol(q - vec3(0.0, 0.0, uVox.z))) / uVox * uToTex; // per voxel to per millimetre: blocks are rarely as finely cut along one axis as another
        float gl = length(g);
        if (gl > 1e-7) n = -g / gl;
      }
      vec3 c = uTint * (0.2 + 0.8 * max(dot(n, light), 0.0)) + 0.16 * pow(max(dot(n, mid), 0.0), 28.0);
      float al = 1.0 - pow(1.0 - s, uStep * uDensity);
      acc += (1.0 - a) * al * c; a += (1.0 - a) * al;
    }
    t += uStep;
  }
  o = vec4(acc, 1.0);
}`;

let kept: { id: string; data: Uint16Array } | null = null; // the last block loaded, so leaving and coming back does not fetch it again
function useVoxels(id: string | null) {
  const [state, setState] = useState<{ id: string; data: Uint16Array } | null>(kept && kept.id === id ? kept : null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    if (kept?.id === id) { setState(kept); return; }
    let live = true; setError(null);
    fetch(`/api/volume/data?id=${id}`).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); })
      .then(b => { kept = { id, data: new Uint16Array(b) }; if (live) setState(kept); })
      .catch(e => { if (live) setError(String(e)); });
    return () => { live = false; };
  }, [id]);
  return { data: state && state.id === id ? state.data : null, error };
}

/** A scan as a block you can cut through in three planes and turn in 3D. Offered only for series with thin, closely spaced slices. */
export function Volume({ route }: { route: Route }) {
  const { data: list } = useApi<VolumeSeries[]>('/api/volumes');
  const date = route.q.get('date'), number = route.q.get('n'), series = route.q.get('s');
  const cur = list?.find(s => s.date === date && s.number === number && s.series === series) ?? list?.find(s => s.date === date) ?? list?.[0];
  const { data: got, error } = useApi<Head | { error: string }>(cur ? `/api/volume?date=${cur.date}&number=${encodeURIComponent(cur.number)}&series=${encodeURIComponent(cur.series)}` : null);
  const head = got && 'id' in got && cur && got.date === cur.date && got.number === cur.number && got.series === cur.series ? got : null;
  const problem = got && 'error' in got ? got.error : error ? 'The scan could not be prepared.' : null;
  const vox = useVoxels(head?.id ?? null);
  const studies = useMemo(() => [...new Set((list ?? []).map(s => s.date))], [list]);
  const title = cur ? (cur.title ?? cur.study ?? cur.modality) : null;

  return (
    <div className="page">
      <PageHead title="3D view" sub={cur ? [title, fmtDate(cur.date), cur.series || `Series ${cur.number}`, `${cur.n.toLocaleString('en-US')} slices`].filter(Boolean).join(' · ') : undefined}>
        <a className="chipbtn" href={href('/imaging')}>‹ Imaging</a>
      </PageHead>
      {list && list.length === 0 && <section className="surface"><p className="muted">No scan here has slices thin and close enough for 3D.</p></section>}
      {cur && (
        <section className="surface im-dark vol" aria-label="3D scan viewer">
          {list && list.length > 1 && (
            <div className="vol-bar">
              <select className="chipbtn" aria-label="Series" value={`${cur.date}|${cur.number}|${cur.series}`}
                onChange={e => { const [d, n, s] = e.target.value.split('|'); go('/imaging/3d', { date: d, n, s }); }}>
                {studies.map(d => {
                  const ss = list.filter(s => s.date === d);
                  return <optgroup key={d} label={`${ss[0].title ?? ss[0].study ?? ss[0].modality} · ${fmtDate(d)}`}>{ss.map(s => <option key={s.number + s.series} value={`${s.date}|${s.number}|${s.series}`}>{s.series || `Series ${s.number}`} · {s.n} slices</option>)}</optgroup>;
                })}
              </select>
            </div>
          )}
          {head && vox.data
            ? <VolumeView key={head.id} head={head} data={vox.data} route={route} />
            : <div className="vol-wait" role="status">{problem ?? vox.error ?? (head ? 'Loading the scan…' : 'Preparing the scan…')}</div>}
        </section>
      )}
    </div>
  );
}

function VolumeView({ head, data, route }: { head: Head; data: Uint16Array; route: Route }) {
  const geo = useMemo(() => {
    const D: V3[] = [head.dir.slice(0, 3) as V3, head.dir.slice(3, 6) as V3, head.dir.slice(6, 9) as V3];
    const size = head.dims.map((n, k) => n * head.spacing[k]) as V3;
    const toTex = new Float32Array(9); // column-major: row k is D[k] / size[k]
    for (let col = 0; col < 3; col++) for (let row = 0; row < 3; row++) toTex[col * 3 + row] = D[row][col] / size[row];
    const ext = [0, 1, 2].map(i => (Math.abs(D[0][i]) * size[0] + Math.abs(D[1][i]) * size[1] + Math.abs(D[2][i]) * size[2]) / 2) as V3; // half the block's reach along each patient axis
    const stepOf = [0, 1, 2].map(i => Math.abs(D[0][i]) * head.spacing[0] + Math.abs(D[1][i]) * head.spacing[1] + Math.abs(D[2][i]) * head.spacing[2]) as V3;
    const radius = Math.hypot(size[0], size[1], size[2]) / 2, base = Math.cbrt(head.spacing[0] * head.spacing[1] * head.spacing[2]);
    return { D, size, toTex, ext, stepOf, radius, base };
  }, [head]);
  const auto = useMemo(() => analyse(head), [head]);
  const hu = head.unit === 'HU';
  const narrow = typeof matchMedia !== 'undefined' && matchMedia('(max-width: 900px)').matches;

  const qv = route.q.get('v') as Layout | null, qm = route.q.get('m') as Mode | null;
  const [layout, setLayoutState] = useState<Layout>(qv && (qv === 'all' || ORDER.includes(qv)) ? qv : narrow ? '3d' : 'all');
  const [mode, setModeState] = useState<Mode>(qm === 'mip' || qm === 'shaded' ? qm : head.modality === 'CT' ? 'shaded' : 'mip');
  const keep = (k: string, v: string) => go('/imaging/3d', { ...Object.fromEntries(route.q), [k]: v }, true);
  const setLayout = (v: Layout) => { setLayoutState(v); keep('v', v); };
  const setMode = (v: Mode) => { setModeState(v); keep('m', v); };

  const [c, setC] = useState<V3>([0, 0, 0]);                       // the crosshair, in mm from the block's centre
  const [cam, setCam] = useState(FRONT);
  const [zoom3, setZoom3] = useState(1), [pan3, setPan3] = useState<[number, number]>([0, 0]);
  const [zoomS, setZoomS] = useState(1), [panS, setPanS] = useState<Record<Plane, [number, number]>>({ axial: [0, 0], coronal: [0, 0], sagittal: [0, 0] });
  const [winS, setWinS] = useState<Win>(auto.slices), [winShaded, setWinShaded] = useState<Win>(auto.shaded), [winMip, setWinMip] = useState<Win>(auto.mip);
  const [tint, setTint] = useState<V3>(hu ? HU_SHADED[0][2] : NEUTRAL);
  const [cut, setCut] = useState(0);
  const [moving, setMoving] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  const stage = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null);
  const panes = useRef<Partial<Record<PaneId, HTMLDivElement | null>>>({});
  const glr = useRef<{ gl: WebGL2RenderingContext; u: Record<string, WebGLUniformLocation | null> } | null>(null);
  const shown: PaneId[] = layout === 'all' ? ORDER : [layout];

  // the block goes to the graphics card once, as one 3D texture
  useEffect(() => {
    const cv = canvas.current; if (!cv) return;
    const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) { setFailed('This browser cannot draw 3D here.'); return; }
    if (Math.max(...head.dims) > (gl.getParameter(gl.MAX_3D_TEXTURE_SIZE) as number)) { setFailed('This scan is larger than this computer can draw in 3D.'); return; }
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); return s; };
    let prog: WebGLProgram, tex: WebGLTexture | null = null;
    try {
      prog = gl.createProgram()!; gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'link');
      tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_3D, tex); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, head.dims[0], head.dims[1], head.dims[2], 0, gl.RED, gl.HALF_FLOAT, data);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
    } catch (e) { console.error(e); setFailed('This scan could not be drawn in 3D on this computer.'); return; }
    gl.useProgram(prog); gl.bindVertexArray(gl.createVertexArray());
    const u: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['uVol', 'uMode', 'uRes', 'uOrigin', 'uToTex', 'uRight', 'uUp', 'uFwd', 'uCenter', 'uCross', 'uTint', 'uLineV', 'uLineH', 'uScale', 'uRadius', 'uCut', 'uStep', 'uDensity', 'uLines', 'uPad', 'uWin', 'uVox']) u[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(u.uVol, 0); gl.uniformMatrix3fv(u.uToTex, false, geo.toTex);
    gl.uniform3f(u.uVox, 1 / head.dims[0], 1 / head.dims[1], 1 / head.dims[2]);
    glr.current = { gl, u };
    setFailed(null);
    // the card's memory is given back at once when the pane is gone for good (a canvas still on the page keeps its context)
    return () => { glr.current = null; gl.deleteTexture(tex); gl.deleteProgram(prog); setTimeout(() => { if (!cv.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext(); }, 0); };
  }, [head, data, geo]);

  // where each pane looks: its centre, its screen directions, and how many millimetres one screen pixel covers
  const view = (id: PaneId, w: number, h: number) => {
    if (id === '3d') {
      const scale = (geo.radius * 1.75) / Math.max(1, Math.min(w, h)) / zoom3;
      return { right: cam.right, up: cam.up, fwd: cam.fwd, center: add(mul(cam.right, pan3[0]), cam.up, pan3[1]), scale };
    }
    const P = PLANES[id], r = axisOf(P.right), up = axisOf(P.up);
    const scale = Math.max((2 * geo.ext[r]) / Math.max(1, w), (2 * geo.ext[up]) / Math.max(1, h)) * 1.03 / zoomS;
    const center = add(add(mul(P.n, dot(c, P.n)), P.right, panS[id][0]), P.up, panS[id][1]);
    return { right: P.right, up: P.up, fwd: P.n, center, scale };
  };

  const draw = () => {
    const g = glr.current, cv = canvas.current, st = stage.current; if (!g || !cv || !st) return;
    const { gl, u } = g, dpr = Math.min(window.devicePixelRatio || 1, 2), box = st.getBoundingClientRect();
    const W = Math.max(1, Math.round(box.width * dpr)), H = Math.max(1, Math.round(box.height * dpr));
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.disable(gl.SCISSOR_TEST); gl.viewport(0, 0, W, H); gl.clearColor(0.11, 0.115, 0.14, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.SCISSOR_TEST);
    for (const id of shown) {
      const el = panes.current[id]; if (!el) continue;
      const r = el.getBoundingClientRect(), x = Math.round((r.left - box.left) * dpr), w = Math.round(r.width * dpr), h = Math.round(r.height * dpr), y = H - Math.round((r.top - box.top) * dpr) - h;
      if (w < 2 || h < 2) continue;
      const v = view(id, r.width, r.height);
      gl.viewport(x, y, w, h); gl.scissor(x, y, w, h);
      gl.uniform2f(u.uRes, w, h); gl.uniform2f(u.uOrigin, x, y);
      gl.uniform3fv(u.uRight, v.right); gl.uniform3fv(u.uUp, v.up); gl.uniform3fv(u.uFwd, v.fwd); gl.uniform3fv(u.uCenter, v.center);
      gl.uniform1f(u.uScale, v.scale / dpr);
      if (id === '3d') {
        const win = mode === 'mip' ? winMip : winShaded;
        gl.uniform1i(u.uMode, mode === 'mip' ? 1 : 2); gl.uniform2f(u.uWin, win[0], win[1]);
        gl.uniform1f(u.uRadius, geo.radius); gl.uniform1f(u.uCut, cut * 2 * geo.radius);
        gl.uniform1f(u.uStep, geo.base * (moving ? 1.3 : 0.6)); gl.uniform1f(u.uDensity, 2.4 / geo.base);
        gl.uniform3fv(u.uTint, tint);
      } else {
        const P = PLANES[id], other = (axis: number) => (Object.values(PLANES).find(q => axisOf(q.n) === axis) ?? P).color;
        gl.uniform1i(u.uMode, 0); gl.uniform2f(u.uWin, winS[0], winS[1]); gl.uniform3fv(u.uCross, c); gl.uniform1f(u.uLines, 1); gl.uniform1f(u.uPad, 30 * dpr);
        gl.uniform3fv(u.uLineV, other(axisOf(P.right))); gl.uniform3fv(u.uLineH, other(axisOf(P.up)));
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
  };
  const drawRef = useRef(draw); drawRef.current = draw;
  useEffect(() => { const id = requestAnimationFrame(() => drawRef.current()); return () => cancelAnimationFrame(id); });
  useEffect(() => {
    const st = stage.current; if (!st) return;
    const ro = new ResizeObserver(() => drawRef.current()); ro.observe(st);
    return () => ro.disconnect();
  }, []);

  // pointer: in a slice pane it places the crosshair; in the 3D pane it turns the block; with Shift it slides the picture
  const drag = useRef<{ id: PaneId; x: number; y: number; pan: boolean } | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const spread = () => { const [a, b] = [...fingers.current.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  const still = useRef<number | undefined>(undefined);
  const settle = () => { clearTimeout(still.current); still.current = window.setTimeout(() => setMoving(false), 160); };
  const place = (id: Plane, e: React.PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), v = view(id, r.width, r.height), P = PLANES[id];
    const p = add(add(v.center, P.right, (e.clientX - r.left - r.width / 2) * v.scale), P.up, (r.height / 2 - (e.clientY - r.top)) * v.scale);
    setC(q => { const out = [...q] as V3; for (const a of [axisOf(P.right), axisOf(P.up)]) out[a] = clamp(p[a], -geo.ext[a], geo.ext[a]); return out; });
  };
  const down = (id: PaneId) => (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.current.size > 1) { drag.current = null; return; } // a second finger starts a pinch
    drag.current = { id, x: e.clientX, y: e.clientY, pan: e.shiftKey || e.button === 1 };
    if (id === '3d') setMoving(true); else if (!drag.current.pan) place(id, e);
  };
  const move = (id: PaneId) => (e: React.PointerEvent) => {
    if (fingers.current.size === 2 && fingers.current.has(e.pointerId)) {
      const before = spread(); fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const k = before > 0 ? spread() / before : 1;
      if (id === '3d') { setMoving(true); setZoom3(z => clamp(z * k, 0.4, 12)); } else setZoomS(z => clamp(z * k, 1, 12));
      return;
    }
    const d = drag.current; if (!d || d.id !== id) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y; d.x = e.clientX; d.y = e.clientY;
    const r = e.currentTarget.getBoundingClientRect(), v = view(id, r.width, r.height);
    if (id === '3d') {
      if (d.pan) setPan3(p => [p[0] - dx * v.scale, p[1] + dy * v.scale]);
      else setCam(k => {
        const a = dx * 0.008, b = dy * 0.008;
        // the block turns with the hand: sideways about the screen's up, then up and down about its right
        const right = norm(add(mul(k.right, Math.cos(a)), k.fwd, -Math.sin(a))), f1 = add(mul(k.fwd, Math.cos(a)), k.right, Math.sin(a));
        const f2 = add(mul(f1, Math.cos(b)), k.up, -Math.sin(b)), fwd = norm(add(f2, right, -dot(f2, right)));
        return { right, up: cross(mul(fwd, -1), right), fwd };
      });
    } else if (d.pan) setPanS(p => ({ ...p, [id]: [p[id][0] - dx * v.scale, p[id][1] + dy * v.scale] }));
    else place(id, e);
  };
  const up = (e: React.PointerEvent) => { fingers.current.delete(e.pointerId); drag.current = null; try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ } settle(); };
  const stepSlice = (id: Plane, by: number) => { const a = axisOf(PLANES[id].n); setC(q => { const out = [...q] as V3; out[a] = clamp(q[a] + by * geo.stepOf[a], -geo.ext[a], geo.ext[a]); return out; }); };
  const wheelRef = useRef<(id: PaneId, e: WheelEvent) => void>(() => {});
  wheelRef.current = (id, e) => {
    e.preventDefault();
    if (id === '3d') { setMoving(true); setZoom3(z => clamp(z * Math.exp(-e.deltaY * 0.0016), 0.4, 12)); settle(); }
    else if (e.ctrlKey || e.metaKey) setZoomS(z => clamp(z * Math.exp(-e.deltaY * 0.008), 1, 12));
    else stepSlice(id, e.deltaY > 0 ? -1 : 1);
  };
  useEffect(() => {
    const offs = shown.map(id => { const el = panes.current[id]; if (!el) return () => {}; const f = (e: WheelEvent) => wheelRef.current(id, e); el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f); });
    return () => offs.forEach(f => f());
  }, [layout]); // eslint-disable-line react-hooks/exhaustive-deps
  const reset = () => { setCam(FRONT); setZoom3(1); setPan3([0, 0]); setZoomS(1); setPanS({ axial: [0, 0], coronal: [0, 0], sagittal: [0, 0] }); setC([0, 0, 0]); setCut(0); };
  const key = (id: Plane) => (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { stepSlice(id, 1); e.preventDefault(); }
    if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { stepSlice(id, -1); e.preventDefault(); }
  };

  // what the crosshair sits on
  const value = useMemo(() => {
    const idx = [0, 1, 2].map(k => Math.floor((0.5 + dot(geo.D[k], c) / geo.size[k]) * head.dims[k]));
    if (idx.some((i, k) => i < 0 || i >= head.dims[k])) return null;
    return head.range[0] + half(data[idx[0] + idx[1] * head.dims[0] + idx[2] * head.dims[0] * head.dims[1]]) * (head.range[1] - head.range[0]);
  }, [c, geo, head, data]);
  const unit = head.unit ? ` ${head.unit}` : '';
  const units = (t: number) => `${Math.round(head.range[0] + t * (head.range[1] - head.range[0])).toLocaleString('en-US')}${unit}`;
  const toT = (w: Win): Win => [auto.t(w[0]), auto.t(w[1])];
  const same = (a: Win, b: Win) => Math.abs(a[0] - b[0]) < 1e-4 && Math.abs(a[1] - b[1]) < 1e-4;
  const where = (axis: number, pos: string, neg: string) => `${c[axis] >= 0 ? pos : neg} ${fmtNum(Math.abs(c[axis]), 1)}`;
  const win3 = mode === 'mip' ? winMip : winShaded, setWin3 = mode === 'mip' ? setWinMip : setWinShaded;
  const gizmo: [string, V3][] = [['L', [1, 0, 0]], ['A', [0, -1, 0]], ['H', [0, 0, 1]]];

  return (
    <>
      <div className="vol-bar">
        <Segmented label="Panes" value={layout} options={[['all', 'All'], ['3d', '3D'], ['axial', 'Axial'], ['coronal', 'Coronal'], ['sagittal', 'Sagittal']]} onChange={setLayout} />
        <Segmented label="3D drawing" value={mode} options={[['shaded', 'Shaded'], ['mip', 'Brightest']]} onChange={setMode} />
        <button className="chipbtn" onClick={reset}>Reset view</button>
      </div>
      {failed ? <div className="vol-wait" role="alert">{failed}</div> : (
        <div ref={stage} className={`vol-stage${layout === 'all' ? '' : ' one'}`}>
          <canvas ref={canvas} aria-hidden />
          {shown.map(id => id === '3d' ? (
            <div key={id} ref={el => { panes.current[id] = el; }} className="vol-pane three" onPointerDown={down(id)} onPointerMove={move(id)} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => { setCam(FRONT); setZoom3(1); setPan3([0, 0]); }}
              title="Drag to turn, scroll to zoom, Shift-drag to slide" aria-label={`3D view, ${mode === 'mip' ? 'brightest value along each line of sight' : 'shaded surfaces'}`}>
              <span className="vol-name">3D · {mode === 'mip' ? 'Brightest' : 'Shaded'}</span>
              {head.oriented && (
                <svg className="vol-gizmo" viewBox="-30 -30 60 60" aria-label="Patient directions: L left, A front, H head">
                  {gizmo.map(([name, e]) => { const x = dot(e, cam.right) * 20, y = -dot(e, cam.up) * 20, back = dot(e, cam.fwd) > 0.15; return <g key={name} opacity={back ? 0.45 : 1}><line x1={0} y1={0} x2={x} y2={y} /><text x={x * 1.32} y={y * 1.32}>{name}</text></g>; })}
                </svg>
              )}
            </div>
          ) : (
            <div key={id} ref={el => { panes.current[id] = el; }} className="vol-pane" tabIndex={0} onKeyDown={key(id)} onPointerDown={down(id)} onPointerMove={move(id)} onPointerUp={up} onPointerCancel={up}
              onDoubleClick={() => { setZoomS(1); setPanS(p => ({ ...p, [id]: [0, 0] })); }}
              title="Click to place the crosshair, scroll through slices, pinch or Ctrl-scroll to zoom, Shift-drag to slide" aria-label={`${PLANES[id].name} slice. Arrow keys move through slices.`}>
              <span className="vol-name"><i style={{ background: css(PLANES[id].color) }} />{head.oriented ? PLANES[id].name : `Plane ${ORDER.indexOf(id) + 1}`}</span>
              {head.oriented && PLANES[id].edges.map((l, i) => <span key={i} className={`vol-edge e${i}`}>{l}</span>)}
              <span className="vol-pos">{fmtNum(c[axisOf(PLANES[id].n)], 1)} mm</span>
            </div>
          ))}
        </div>
      )}
      <div className="vol-ctl">
        <div className="vol-row">
          <span className="vol-label">Slices</span>
          <RangeHist hist={head.hist} value={winS} onChange={setWinS} label="Slice brightness range" />
          <span className="vol-val">{units(winS[0])} – {units(winS[1])}</span>
          {hu && <span className="vol-chips">{HU_SLICES.map(([name, w]) => <button key={name} className="chipbtn" aria-pressed={same(winS, toT(w))} onClick={() => setWinS(toT(w))}>{name}</button>)}</span>}
        </div>
        <div className="vol-row">
          <span className="vol-label">3D</span>
          <RangeHist hist={head.hist} value={win3} onChange={w => { setMoving(true); setWin3(w); settle(); }} label={mode === 'mip' ? '3D brightness range' : '3D surface thresholds'} />
          <span className="vol-val">{units(win3[0])} – {units(win3[1])}</span>
          {hu && mode === 'shaded' && <span className="vol-chips">{HU_SHADED.map(([name, w, t]) => <button key={name} className="chipbtn" aria-pressed={same(winShaded, toT(w))} onClick={() => { setWinShaded(toT(w)); setTint(t); }}>{name}</button>)}</span>}
        </div>
        {layout !== 'all' && layout !== '3d' && (() => { const a = axisOf(PLANES[layout].n); return (
          <div className="vol-row">
            <span className="vol-label">Slice</span>
            <input type="range" min={-geo.ext[a]} max={geo.ext[a]} step={geo.stepOf[a]} value={c[a]} onChange={e => setC(q => { const out = [...q] as V3; out[a] = +e.target.value; return out; })} aria-label={`${PLANES[layout].name} slice position`} />
            <span className="vol-val">{fmtNum(c[a], 1)} mm</span>
          </div>
        ); })()}
        <div className="vol-row">
          <span className="vol-label">Cut</span>
          <input type="range" min={0} max={1} step={0.002} value={cut} onChange={e => { setMoving(true); setCut(+e.target.value); settle(); }} aria-label="Cut into the 3D view from the front" />
          <span className="vol-val">{fmtNum(cut * 2 * geo.radius, 0)} mm</span>
        </div>
      </div>
      <dl className="vol-facts">
        <div><dt>At the crosshair</dt><dd>{value == null ? '–' : `${Math.round(value).toLocaleString('en-US')}${unit}`}{head.oriented && ` · ${where(0, 'L', 'R')} · ${where(1, 'P', 'A')} · ${where(2, 'H', 'F')} mm from centre`}</dd></div>
        <div><dt>Block</dt><dd>{head.dims.join(' × ')} voxels of {head.spacing.map(s => fmtNum(s, 2)).join(' × ')} mm</dd></div>
        <div><dt>From</dt><dd>{head.slices.toLocaleString('en-US')} slices of {head.source.cols} × {head.source.rows}, {fmtNum(head.source.step, 2)} mm apart{head.factors.some(f => f > 1) ? ` · averaged ${head.factors.join(' × ')}` : ''}</dd></div>
        {head.peak != null && head.peak > head.range[1] * 1.001 && <div><dt>Brightest voxel</dt><dd>{Math.round(head.peak).toLocaleString('en-US')}{unit}</dd></div>}
        {head.uneven && <div><dt>Spacing</dt><dd>Varies between slices</dd></div>}
        {head.tilt > 0.5 && <div><dt>Gantry tilt</dt><dd>{fmtNum(head.tilt, 1)}°, not corrected</dd></div>}
        {!head.oriented && <div><dt>Orientation</dt><dd>Not stated by the scan</dd></div>}
      </dl>
    </>
  );
}

/** Two handles over the histogram of the block's values: everything between them is spread from dark to bright. */
function RangeHist({ hist, value, onChange, label }: { hist: number[]; value: Win; onChange: (w: Win) => void; label: string }) {
  const path = useMemo(() => {
    const logs = hist.map(n => Math.log1p(n)), top = Math.max(...logs, 1);
    return `M0 30 ${logs.map((v, i) => `L${i} ${(30 - (v / top) * 28).toFixed(1)} L${i + 1} ${(30 - (v / top) * 28).toFixed(1)}`).join(' ')} L256 30 Z`;
  }, [hist]);
  return (
    <span className="vol-range">
      <svg viewBox="0 0 256 30" preserveAspectRatio="none" aria-hidden>
        <path d={path} className="h" />
        <rect x={value[0] * 256} y={0} width={Math.max(0.5, (value[1] - value[0]) * 256)} height={30} className="sel" />
      </svg>
      <input type="range" min={0} max={1} step={0.001} value={value[0]} aria-label={`${label}, lower end`} onChange={e => onChange([Math.min(+e.target.value, value[1] - 0.002), value[1]])} />
      <input type="range" min={0} max={1} step={0.001} value={value[1]} aria-label={`${label}, upper end`} onChange={e => onChange([value[0], Math.max(+e.target.value, value[0] + 0.002)])} />
    </span>
  );
}
