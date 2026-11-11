import { useMemo, useState, type PointerEvent, type ReactNode } from 'react';
import { useApi } from '../lib/api';
import { fmtDate, fmtMonth, fmtNum } from '../lib/format';
import { go, type Route } from '../lib/router';
import { Badge, PageHead, Segmented } from '../components/ui';
import { useWidth } from '../charts/useWidth';

interface Item {
  id: string; origin: string; activity: string; start: string; end: string; minutes: number; device: string | null;
  km: number | null; kcal: number | null; kcalAll: number | null; steps: number | null; bpm: number | null; bpmMin: number | null; bpmMax: number | null;
  indoor: boolean | null; tempC: number | null; humidity: number | null; ascentM: number | null; mets: number | null;
  shape: number[] | null; points: number;
}
interface RouteData { t: number[]; lat: number[]; lon: number[]; ele: (number | null)[]; speed: (number | null)[]; acc: (number | null)[] }
interface Detail extends Item {
  missing?: boolean; source: string | null; route: RouteData | null; heart: [number, number][]; effort?: { score: number; estimated: boolean } | null;
  zones: { zone: number; min: number | null; max: number | null; minutes: number }[];
  events: { type: string; t: number; minutes: number | null }[];
  laps: { activity: string | null; t: number; seconds: number | null; metres: number | null; calories: number | null; bpm: number | null; bpmMax: number | null; points: number }[];
  stats: { type: string; unit: string | null; sum: number | null; average: number | null; minimum: number | null; maximum: number | null }[];
  meta: { key: string; value: string }[];
}

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const words = (s: string) => s.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^(.)(.*)$/, (_, a, b) => a + b.toLowerCase());
const clock = (local: string) => local.slice(11, 16);
const weekday = (local: string) => DAYS[new Date(local.slice(0, 10) + 'T12:00:00Z').getUTCDay()];
const span = (min: number) => { const m = Math.round(min); return m >= 60 ? `${Math.floor(m / 60).toLocaleString('en-US')} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`; };
const elapsed = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
const GAP = 15;   // seconds without a point before a line is broken, so a pause is never drawn as movement
/** The break for one route: 15 seconds, or longer for a recorder that only notes a position every so often. */
function gapOf(t: number[]): number {
  const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
  return Math.max(GAP, 4 * (d[d.length >> 1] ?? 0));
}
const SHOWN = 150;   // workouts listed before asking for more

/** Every workout, and for the one picked: its route, how speed, altitude and heart rate ran through it, and everything else recorded. */
export function Workouts({ route }: { route: Route }) {
  const { data } = useApi<Item[]>('/api/workouts');
  const kind = route.q.get('a') ?? 'All', from = route.q.get('s') ?? 'All', routed = route.q.get('r') === '1';
  const [shown, setShown] = useState(SHOWN);
  const set = (next: { a?: string; s?: string; r?: boolean; id?: string }) => {
    const s = { a: kind, s: from, r: routed, id: route.q.get('id') ?? undefined, ...next };
    if (!('id' in next) || next.id == null) setShown(SHOWN);
    go('/workouts', { a: s.a === 'All' ? undefined : s.a, s: s.s === 'All' ? undefined : s.s, r: s.r ? '1' : undefined, id: s.id ?? undefined }, true);
  };
  if (!data) return <><PageHead title="Workouts" /><p className="muted">Loading…</p></>;
  if (!data.length) return <div className="page"><PageHead title="Workouts" /><section className="surface empty">No workouts in this record.</section></div>;
  const origins = [...new Set(data.map(w => w.origin))];
  const pool = data.filter(w => from === 'All' || w.origin === from);
  const tally = new Map<string, { n: number; min: number; km: number }>();
  for (const w of pool) { const x = tally.get(w.activity) ?? tally.set(w.activity, { n: 0, min: 0, km: 0 }).get(w.activity)!; x.n++; x.min += w.minutes; x.km += w.km ?? 0; }
  const kinds = [...tally.keys()].sort((a, b) => tally.get(b)!.n - tally.get(a)!.n);
  const list = pool.filter(w => (kind === 'All' || w.activity === kind) && (!routed || w.shape));
  const picked = list.find(w => w.id === route.q.get('id')) ?? list.find(w => w.shape) ?? list[0];
  const months: [string, Item[]][] = [];
  for (const w of list.slice(0, shown)) { const m = w.start.slice(0, 7); if (months[months.length - 1]?.[0] === m) months[months.length - 1][1].push(w); else months.push([m, [w]]); }
  return (
    <div className="page">
      <PageHead title="Workouts" sub={`${data.length.toLocaleString('en-US')} workouts · ${data.filter(w => w.shape).length.toLocaleString('en-US')} with a route · ${fmtDate(data[data.length - 1].start.slice(0, 10))} – ${fmtDate(data[0].start.slice(0, 10))}`} />
      <section className="surface">
        <div className="statline">
          {kinds.map(k => {
            const x = tally.get(k)!;
            return <div key={k}><span className="caption">{words(k)}</span><b>{x.n.toLocaleString('en-US')}</b><span className="small muted">{span(x.min)}{x.km > 0 ? ` · ${fmtNum(x.km, 0)} km` : ''}</span></div>;
          })}
        </div>
      </section>
      <section className="surface workbar">
        <Segmented label="Activity" value={kinds.includes(kind) ? kind : 'All'} options={[['All', 'All'], ...kinds.map(k => [k, words(k)] as [string, string])]} onChange={a => set({ a, id: undefined })} />
        <div className="wk-filters">
          {origins.length > 1 && <Segmented label="Source" value={from} options={[['All', 'Every source'], ...origins.map(o => [o, o] as [string, string])]} onChange={s => set({ s, a: 'All', id: undefined })} />}
          <button className="chipbtn" aria-pressed={routed} onClick={() => set({ r: !routed, id: undefined })}>With a route</button>
        </div>
      </section>
      <div className="wk-cols">
        <section className="surface wk-list" aria-label="Workouts">
          {months.map(([m, ws]) => (
            <div key={m}>
              <h3>{fmtMonth(m + '-15')}</h3>
              {ws.map(w => (
                <button key={w.id} className="wk-row" aria-pressed={w.id === picked?.id} onClick={() => set({ id: w.id })}>
                  <Thumb shape={w.shape} />
                  <span><b>{words(w.activity)}</b><span>{weekday(w.start).slice(0, 3)} {+w.start.slice(8, 10)} · {clock(w.start)}</span></span>
                  <span className="r"><b>{w.km != null ? `${fmtNum(w.km, w.km < 10 ? 2 : 1)} km` : span(w.minutes)}</b><span>{w.km != null ? span(w.minutes) : w.bpm ? `${w.bpm} bpm` : ''}</span></span>
                </button>
              ))}
            </div>
          ))}
          {list.length > shown && <button className="chipbtn wk-morebtn" onClick={() => setShown(n => n + 300)}>Show more · {(list.length - shown).toLocaleString('en-US')} earlier</button>}
          {list.length === 0 && <p className="empty">No workouts match.</p>}
        </section>
        {picked && <One key={picked.id} item={picked} />}
      </div>
    </div>
  );
}

const Thumb = ({ shape }: { shape: number[] | null }) => (
  <svg className="wk-thumb" viewBox="0 0 44 44" aria-hidden>
    {shape ? <polyline points={shape.map((v, i) => (4 + v * 36).toFixed(1) + (i % 2 ? ' ' : ',')).join('')} /> : <circle cx="22" cy="22" r="2.5" />}
  </svg>
);

function One({ item }: { item: Item }) {
  const { data } = useApi<Detail>(`/api/workout?id=${encodeURIComponent(item.id)}`);
  const [at, setAt] = useState<number | null>(null);   // seconds into the workout under the pointer
  const d = data && !data.missing && data.id === item.id ? data : undefined;
  const hours = item.minutes / 60;
  const figs: [string, ReactNode, string?][] = [];
  if (item.km != null) figs.push(['Distance', fmtNum(item.km, 2), 'km']);
  figs.push(['Time', span(item.minutes)]);
  if (item.km != null && hours > 0) figs.push(['Average speed', fmtNum(item.km / hours, 1), 'km/h']);
  if (item.bpm != null) figs.push(['Heart rate', item.bpm, item.bpmMin != null && item.bpmMax != null ? `bpm · ${item.bpmMin}–${item.bpmMax}` : 'bpm']);
  if (item.kcal != null) figs.push(['Active energy', fmtNum(item.kcal, 0), 'kcal']);
  if (item.kcalAll != null) figs.push(['Energy', fmtNum(item.kcalAll, 0), 'kcal']);
  if (item.steps != null) figs.push(['Steps', fmtNum(item.steps, 0)]);
  if (item.ascentM != null) figs.push(['Climb', fmtNum(item.ascentM, 0), 'm']);
  if (item.tempC != null) figs.push(['Weather', fmtNum(item.tempC, 0), item.humidity != null ? `°C · ${item.humidity}% humidity` : '°C']);
  if (item.mets != null) figs.push(['Effort', fmtNum(item.mets, 1), 'METs']);
  if (d?.effort) figs.push(['Effort score', fmtNum(d.effort.score, 0), d.effort.estimated ? 'of 10 · by the watch' : 'of 10 · set by you']);
  return (
    <section className="surface wk-detail">
      <div className="surface-head">
        <div>
          <div className="caption"><Badge icon="steps" color="var(--c-move)" />{weekday(item.start)} {fmtDate(item.start.slice(0, 10))} · {clock(item.start)}–{clock(item.end)}</div>
          <h2>{words(item.activity)}{item.indoor ? ' · indoors' : ''}</h2>
        </div>
        <span>{[item.origin, item.device].filter((x, i, a) => x && a.indexOf(x) === i).join(' · ')}</span>
      </div>
      <div className="wk-figs">{figs.map(([l, v, u]) => <div key={l}><span>{l}</span><b>{v}</b>{u && <small>{u}</small>}</div>)}</div>
      {!d && <p className="muted">Loading…</p>}
      {d?.route && <RouteMap r={d.route} at={at} start={item.start} />}
      {d && (d.route || d.heart.length > 0) && <Profiles d={d} at={at} onAt={setAt} />}
      {d && d.zones.some(z => z.minutes > 0) && <Zones zones={d.zones} />}
      {d && (d.events.length > 0 || d.laps.length > 0 || d.stats.length > 0 || d.meta.length > 0) && (
        <details className="wk-more">
          <summary>Everything recorded</summary>
          {d.events.length > 0 && <>
            <h3>Segments and marks · {d.events.length}</h3>
            <div className="table-wrap"><table><thead><tr><th>Kind</th><th className="num">Starts at</th><th className="num">Lasts</th></tr></thead>
              <tbody>{d.events.map((e, i) => <tr key={i}><td>{e.type}</td><td className="num">{elapsed(Math.max(0, e.t))}</td><td className="num">{e.minutes != null ? `${fmtNum(e.minutes, 1)} min` : '–'}</td></tr>)}</tbody></table></div>
          </>}
          {d.laps.length > 0 && <>
            <h3>Laps · {d.laps.length}</h3>
            <div className="table-wrap"><table><thead><tr><th>Activity</th><th className="num">Starts at</th><th className="num">Lasts</th><th className="num">Distance</th><th className="num">Energy</th><th className="num">Heart rate</th><th className="num">Points</th></tr></thead>
              <tbody>{d.laps.map((l, i) => <tr key={i}><td>{l.activity}</td><td className="num">{l.t < 0 ? `−${elapsed(-l.t)}` : elapsed(l.t)}</td><td className="num">{l.seconds != null ? elapsed(l.seconds) : '–'}</td>
                <td className="num">{l.metres != null ? `${fmtNum(l.metres / 1000, 2)} km` : '–'}</td><td className="num">{l.calories != null ? `${fmtNum(l.calories, 0)} kcal` : '–'}</td>
                <td className="num">{l.bpm != null ? `${fmtNum(l.bpm, 0)}${l.bpmMax != null ? ` · max ${fmtNum(l.bpmMax, 0)}` : ''}` : '–'}</td><td className="num">{l.points.toLocaleString('en-US')}</td></tr>)}</tbody></table></div>
          </>}
          {d.stats.length > 0 && <>
            <h3>Totals</h3>
            <div className="table-wrap"><table><thead><tr><th>Measure</th><th className="num">Total</th><th className="num">Average</th><th className="num">Lowest</th><th className="num">Highest</th><th>Unit</th></tr></thead>
              <tbody>{d.stats.map(s => <tr key={s.type}><td>{words(s.type)}</td>{[s.sum, s.average, s.minimum, s.maximum].map((x, i) => <td key={i} className="num">{x == null ? '–' : fmtNum(x, 2)}</td>)}<td className="muted">{s.unit}</td></tr>)}</tbody></table></div>
          </>}
          {d.meta.length > 0 && <>
            <h3>Details</h3>
            {d.meta.map(m => <div key={m.key} className="kv-row"><span>{words(m.key.replace(/^HK(MetadataKey)?/, ''))}</span><span className="num">{m.value}</span></div>)}
          </>}
        </details>
      )}
    </section>
  );
}

/** Whether routes are drawn over a street map. Off until a person switches it on, because the map images come from OpenStreetMap. */
function useStreets(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => { try { return localStorage.getItem('workouts.streets') === '1'; } catch { return false; } });
  return [on, v => { setOn(v); try { localStorage.setItem('workouts.streets', v ? '1' : '0'); } catch { /* private mode */ } }];
}

/** The route as recorded: every point joined to the next by a straight line, in true proportions, north up.
 *  On its own it is only the shape, and nothing leaves this computer; with the street map switched on it is drawn over the streets. */
function RouteMap({ r, at, start }: { r: RouteData; at: number | null; start: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [streets, setStreets] = useStreets();
  const geo = useMemo(() => {
    const n = r.lat.length, mid = (Math.min(...r.lat) + Math.max(...r.lat)) / 2;
    const kx = 111320 * Math.cos((mid * Math.PI) / 180), ky = 110540;   // metres in a degree of longitude and of latitude here
    const lon0 = Math.min(...r.lon), lat1 = Math.max(...r.lat);
    const xs = r.lon.map(v => (v - lon0) * kx), ys = r.lat.map(v => (lat1 - v) * ky);
    const acc = r.acc.filter((a): a is number => a != null).sort((a, b) => a - b);
    return { n, xs, ys, wide: Math.max(...xs), tall: Math.max(...ys), acc: acc.length ? acc[acc.length >> 1] : null };
  }, [r]);
  const h = Math.round(Math.min(480, Math.max(260, w * 0.52))), pad = 26;
  const k = Math.min((w - 2 * pad) / Math.max(geo.wide, 1), (h - 2 * pad) / Math.max(geo.tall, 1));
  const ox = (w - geo.wide * k) / 2, oy = (h - geo.tall * k) / 2;
  const px = (i: number) => ox + geo.xs[i] * k, py = (i: number) => oy + geo.ys[i] * k;
  const gap = gapOf(r.t);
  let path = '';
  if (!streets) for (let i = 0; i < geo.n; i++) path += `${i === 0 || r.t[i] - r.t[i - 1] > gap ? 'M' : 'L'}${px(i).toFixed(1)} ${py(i).toFixed(1)}`;
  const bar = [5000, 2000, 1000, 500, 200, 100, 50, 20, 10, 5, 2, 1].find(m => m * k <= 130) ?? 1;
  let near = -1;
  if (at != null) { let lo = 0, hi = geo.n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.t[m] < at) lo = m + 1; else hi = m; } near = lo > 0 && at - r.t[lo - 1] < r.t[lo] - at ? lo - 1 : lo; if (Math.abs(r.t[near] - at) > gap) near = -1; }
  const last = geo.n - 1, t0 = new Date(Date.parse(start.replace(' ', 'T') + 'Z'));
  const at2 = (sec: number) => new Date(t0.getTime() + sec * 1000).toISOString().slice(11, 16);
  return (
    <div ref={ref} className="wk-map">
      {w > 0 && streets && <Streets r={r} w={w} h={h} near={near} gap={gap} />}
      {w > 0 && !streets && (
        <svg width={w} height={h} role="img" aria-label="The route of this workout, north up">
          <path className="under" d={path} /><path className="line" d={path} />
          <circle className="end" cx={px(last)} cy={py(last)} r={6} />
          <circle className="start" cx={px(0)} cy={py(0)} r={6} />
          {near >= 0 && <circle className="here" cx={px(near)} cy={py(near)} r={7} />}
          <g transform={`translate(${pad - 8},${h - 16})`}><path className="bar" d={`M0 -5V0H${bar * k}V-5`} /><text x={bar * k + 8} y={1}>{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</text></g>
          <g transform={`translate(${w - pad - 2},${pad - 2})`}><path className="north" d="M0 14V-6M-4 0L0 -6L4 0" /><text x={0} y={28} textAnchor="middle">N</text></g>
        </svg>
      )}
      <div className="legend">
        <span><i className="wk-dot start" />Start · {at2(r.t[0])}</span><span><i className="wk-dot end" />End · {at2(r.t[last])}</span>
        <span>{geo.n.toLocaleString('en-US')} points</span>{geo.acc != null && <span>Position within {fmtNum(geo.acc, 0)} m (median)</span>}
        <button className="chipbtn wk-streets" aria-pressed={streets} onClick={() => setStreets(!streets)} title="Draws the route over streets. The map images for this area are fetched from OpenStreetMap the first time and kept on this computer.">Street map</button>
      </div>
    </div>
  );
}

// the map's own way of flattening the globe: 0 to 1 across the world, west to east and north to south
const mercX = (lon: number) => (lon + 180) / 360;
const mercY = (lat: number) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const TILE = 256;

/** The route over a street map that can be dragged and zoomed. The map is made of square images, each fetched once through this app and kept. */
function Streets({ r, w, h, near, gap }: { r: RouteData; w: number; h: number; near: number; gap: number }) {
  const world = useMemo(() => {
    const x = r.lon.map(mercX), y = r.lat.map(mercY);
    return { x, y, x0: Math.min(...x), x1: Math.max(...x), y0: Math.min(...y), y1: Math.max(...y) };
  }, [r]);
  const fitted = () => {
    let z = 18;
    while (z > 2 && ((world.x1 - world.x0) * TILE * 2 ** z > w - 80 || (world.y1 - world.y0) * TILE * 2 ** z > h - 80)) z--;
    return { z, cx: (world.x0 + world.x1) / 2, cy: (world.y0 + world.y1) / 2 };
  };
  const [view, setView] = useState(fitted);
  const [drag, setDrag] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const size = TILE * 2 ** view.z, left = view.cx * size - w / 2, top = view.cy * size - h / 2;
  const sx = (i: number) => world.x[i] * size - left, sy = (i: number) => world.y[i] * size - top;
  let path = '';
  for (let i = 0; i < world.x.length; i++) path += `${i === 0 || r.t[i] - r.t[i - 1] > gap ? 'M' : 'L'}${sx(i).toFixed(1)} ${sy(i).toFixed(1)}`;
  // on a sharp screen the squares one level finer are drawn at half size, so the streets stay crisp
  const finer = typeof devicePixelRatio === 'number' && devicePixelRatio > 1.5 && view.z < 19 ? 1 : 0, tz = view.z + finer, n = 2 ** tz, ts = TILE / 2 ** finer;
  const tiles: { key: string; x: number; y: number; l: number; t: number }[] = [];
  for (let ty = Math.floor(top / ts); ty <= Math.floor((top + h) / ts); ty++) {
    if (ty < 0 || ty >= n) continue;
    for (let tx = Math.floor(left / ts); tx <= Math.floor((left + w) / ts); tx++) tiles.push({ key: `${tz}/${tx}/${ty}`, x: ((tx % n) + n) % n, y: ty, l: Math.round(tx * ts - left), t: Math.round(ty * ts - top) });
  }
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * view.cy))) * 180) / Math.PI;
  const perPx = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / size;   // metres across one pixel at the middle of the view
  const bar = [50000, 20000, 10000, 5000, 2000, 1000, 500, 200, 100, 50, 20, 10].find(m => m / perPx <= 120) ?? 10;
  const zoom = (d: number) => setView(v => ({ ...v, z: Math.min(19, Math.max(2, v.z + d)) }));
  const down = (e: PointerEvent<HTMLDivElement>) => { if ((e.target as HTMLElement).closest('button, a')) return; try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the drag still works while the pointer stays over the map */ } setDrag({ x: e.clientX, y: e.clientY, cx: view.cx, cy: view.cy }); };
  const move = (e: PointerEvent<HTMLDivElement>) => { if (drag) setView(v => ({ ...v, cx: drag.cx - (e.clientX - drag.x) / size, cy: drag.cy - (e.clientY - drag.y) / size })); };
  const end = world.x.length - 1;
  return (
    <div className="wk-street" style={{ height: h }} onPointerDown={down} onPointerMove={move} onPointerUp={() => setDrag(null)} onPointerCancel={() => setDrag(null)}>
      <div className="wk-tiles">{tiles.map(t => <img key={t.key} src={`/api/tile?z=${tz}&x=${t.x}&y=${t.y}`} alt="" draggable={false} style={{ left: t.l, top: t.t, width: ts, height: ts }} />)}</div>
      <svg width={w} height={h} role="img" aria-label="The route of this workout over a street map, north up">
        <path className="under" d={path} /><path className="line" d={path} />
        <circle className="end" cx={sx(end)} cy={sy(end)} r={6} />
        <circle className="start" cx={sx(0)} cy={sy(0)} r={6} />
        {near >= 0 && <circle className="here" cx={sx(near)} cy={sy(near)} r={7} />}
      </svg>
      <div className="wk-zoom">
        <button onClick={() => zoom(1)} disabled={view.z >= 19} aria-label="Zoom in">+</button>
        <button onClick={() => zoom(-1)} disabled={view.z <= 2} aria-label="Zoom out">−</button>
        <button onClick={() => setView(fitted())} aria-label="Fit the whole route" title="Fit the whole route">⤢</button>
      </div>
      <div className="wk-scale"><i style={{ width: bar / perPx }} />{bar >= 1000 ? `${bar / 1000} km` : `${bar} m`}</div>
      <a className="wk-credit" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
    </div>
  );
}

interface Lane { label: string; unit: string; color: string; t: number[]; v: (number | null)[]; dots: boolean; decimals: number; note?: string; gap: number }

/** Speed, altitude and heart rate through the workout on one time axis. Lines join readings a second apart and break where there are none; heart rate is a dot per reading. */
function Profiles({ d, at, onAt }: { d: Detail; at: number | null; onAt: (t: number | null) => void }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const lanes: Lane[] = [];
  if (d.route) {
    if (d.route.speed.some(s => s != null)) lanes.push({ label: 'Speed', unit: 'km/h', color: 'var(--wk-move)', t: d.route.t, v: d.route.speed.map(s => (s == null ? null : s * 3.6)), dots: false, decimals: 1, gap: gapOf(d.route.t) });
    const none = d.route.ele.filter(e => e == null).length;
    if (none < d.route.ele.length) lanes.push({ label: 'Altitude', unit: 'm', color: 'var(--wk-alt)', t: d.route.t, v: d.route.ele, dots: false, decimals: 0, note: none ? `${none.toLocaleString('en-US')} points without altitude` : undefined, gap: gapOf(d.route.t) });
  }
  if (d.heart.length) lanes.push({ label: 'Heart rate', unit: 'bpm', color: 'var(--c-heart)', t: d.heart.map(p => p[0]), v: d.heart.map(p => p[1]), dots: true, decimals: 0, note: `${d.heart.length} readings`, gap: 90 });
  const total = Math.max(d.minutes * 60, ...lanes.map(l => l.t[l.t.length - 1] ?? 0));
  const R = 46, pw = Math.max(40, w - R), LH = 92;
  const x = (t: number) => (t / total) * pw;
  const step = [60, 120, 300, 600, 900, 1800, 3600].find(s => total / s <= 8) ?? 3600;
  const ticks = Array.from({ length: Math.floor(total / step) + 1 }, (_, i) => i * step);
  const move = (e: PointerEvent<HTMLDivElement>) => { const b = e.currentTarget.getBoundingClientRect(); const t = ((e.clientX - b.left) / pw) * total; onAt(t >= 0 && t <= total ? t : null); };
  return (
    <div ref={ref} className="wk-lanes" onPointerMove={move} onPointerLeave={() => onAt(null)}>
      {w > 0 && lanes.map(l => {
        const vals = l.v.filter((y): y is number => y != null), lo = Math.min(...vals), hi = Math.max(...vals), padY = (hi - lo || 1) * 0.08;
        const y = (val: number) => 22 + (1 - (val - (lo - padY)) / (hi - lo + 2 * padY || 1)) * (LH - 30);
        let path = '', open = false;
        if (!l.dots) for (let i = 0; i < l.t.length; i++) {
          const val = l.v[i];
          if (val == null) { open = false; continue; }
          path += `${open && l.t[i] - l.t[i - 1] <= l.gap ? 'L' : 'M'}${x(l.t[i]).toFixed(1)} ${y(val).toFixed(1)}`; open = true;
        }
        let near = -1;
        if (at != null) {
          let best = l.gap;   // how far, in seconds, a reading may be from the pointer and still be named
          for (let i = 0; i < l.t.length; i++) { const g = Math.abs(l.t[i] - at); if (g <= best && l.v[i] != null) { best = g; near = i; } else if (l.t[i] > at + best) break; }
        }
        return (
          <div key={l.label} className="wk-lane" style={{ ['--c' as string]: l.color }}>
            <div className="wk-lane-head"><b>{l.label}</b><span>{l.unit}{l.note ? ` · ${l.note}` : ''}</span>{near >= 0 && <em>{fmtNum(l.v[near]!, l.decimals)} {l.unit}</em>}</div>
            <svg className="chart-svg" width={w} height={LH} role="img" aria-label={`${l.label} through the workout, from ${fmtNum(lo, l.decimals)} to ${fmtNum(hi, l.decimals)} ${l.unit}`}>
              {[lo, hi].map((val, i) => <g key={i}><line className="gridline" x1={0} x2={pw} y1={y(val)} y2={y(val)} /><text x={pw + 8} y={y(val)} dy="0.32em">{fmtNum(val, l.decimals)}</text></g>)}
              {l.dots ? l.t.map((t, i) => <circle key={i} cx={x(t)} cy={y(l.v[i]!)} r={l.t.length > 200 ? 1.6 : 3} fill="var(--c)" />) : <path d={path} fill="none" stroke="var(--c)" strokeWidth={1.6} strokeLinejoin="round" />}
              {at != null && <line className="wk-cursor" x1={x(at)} x2={x(at)} y1={14} y2={LH} />}
              {near >= 0 && <circle cx={x(l.t[near])} cy={y(l.v[near]!)} r={4.5} fill="var(--c)" stroke="var(--card-solid)" strokeWidth={2} />}
            </svg>
          </div>
        );
      })}
      {w > 0 && (
        <svg className="chart-svg" width={w} height={20} aria-hidden>
          {ticks.map(t => <text key={t} x={x(t)} y={13} textAnchor={t === 0 ? 'start' : 'middle'}>{t === 0 ? 'Start' : `${Math.round(t / 60)} min`}</text>)}
          {at != null && <text className="wk-at" x={Math.min(pw - 4, Math.max(18, x(at)))} y={13} textAnchor="middle">{elapsed(at)}</text>}
        </svg>
      )}
    </div>
  );
}

const ZONE_MIX = [30, 46, 62, 80, 100];
function Zones({ zones }: { zones: Detail['zones'] }) {
  const total = zones.reduce((s, z) => s + z.minutes, 0);
  const tint = (i: number) => `color-mix(in srgb, var(--c-heart) ${ZONE_MIX[Math.min(i, 4)]}%, var(--fill-2))`;
  return (
    <div className="wk-zones">
      <h3>Heart-rate zones</h3>
      <div className="wk-zonebar" role="img" aria-label="Share of the workout spent in each heart-rate zone">{zones.map((z, i) => z.minutes > 0 && <i key={z.zone} style={{ width: `${(z.minutes / total) * 100}%`, background: tint(i) }} />)}</div>
      <div className="wk-zonerows">
        {zones.map((z, i) => (
          <div key={z.zone}><i className="swatch" style={{ background: tint(i) }} /><b>Zone {z.zone}</b><span>{z.min == null ? `under ${z.max}` : z.max == null ? `over ${z.min}` : `${z.min}–${z.max}`} bpm</span><span className="num">{fmtNum(z.minutes, 1)} min</span></div>
        ))}
      </div>
    </div>
  );
}
