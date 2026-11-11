import { useEffect, useState } from 'react';
import { useApi } from '../lib/api';
import { DAY, fmtDate, fmtMonth, iso, t } from '../lib/format';
import { go, href, type Route } from '../lib/router';
import { timeTicks } from '../charts/axis';
import { useWidth } from '../charts/useWidth';
import { BasisIcon, BasisLegend, BasisMark } from '../components/Basis';
import { openDoc } from '../components/DocPanel';
import { BASIS_LABEL, type Basis } from '../lib/profile';
import { PageHead } from '../components/ui';

interface Rx {
  name: string; group: string | null; kind: 'span' | 'point' | 'undated'; start: string | null; end: string | null;
  startUnknown: boolean; startApprox: boolean; endApprox: boolean; basis: Basis; note: string | null; current: boolean;
}
interface Equipment { name: string; detail: string | null; basis: Basis; first?: string | null; last?: string | null; items?: number | null; unit?: string | null }
type Effect = 'better' | 'worse' | 'mixed' | 'unclear' | 'none';
interface EffectRow { treatment: string; cells: Record<string, { effect: Effect; note: string | null }> }
interface DocMed { date: string | null; drug: string; dose: string | null; route: string | null; frequency: string | null; duration: string | null; status: string | null; document: string | null; author: string | null; file: string }
interface MedsData { today: string; treatments: Rx[]; equipment: Equipment[]; effects: { areas: string[]; rows: EffectRow[] }; documents: DocMed[] }

const RANGES: [string, string, number | null][] = [['all', 'All', null], ['5y', '5 years', 5], ['2y', '2 years', 2], ['1y', '1 year', 1]];
const GLYPH: Record<Effect, string> = { better: '▲', worse: '▼', mixed: '±', unclear: '?', none: '–' };
const WORD: Record<Effect, string> = { better: 'Better', worse: 'Worse', mixed: 'Mixed', unclear: 'Unclear', none: 'No change' };

const ongoing = (x: Rx) => x.kind === 'span' && (x.current || !x.end);
const startText = (x: Rx) => (x.startUnknown ? `by ${fmtMonth(x.start!)}` : x.startApprox ? `about ${fmtMonth(x.start!)}` : fmtDate(x.start!));
const endText = (x: Rx) => (ongoing(x) ? 'now' : x.endApprox ? `about ${fmtMonth(x.end!)}` : fmtDate(x.end!));
const when = (x: Rx) => (x.kind === 'undated' ? 'Dates unknown' : x.kind === 'point' ? fmtDate(x.start!) : `${startText(x)} – ${endText(x)}`);
function duration(x: Rx, today: string): string {
  if (x.kind !== 'span' || !x.start) return '';
  const days = Math.max(1, Math.round((t(ongoing(x) ? today : x.end!) - t(x.start)) / DAY));
  const m = Math.round(days / 30.44);
  const s = days < 14 ? `${days} days` : days < 60 ? `${Math.round(days / 7)} weeks` : m < 24 ? `${m} months` : `${(m / 12).toFixed(1)} years`;
  return x.startUnknown ? `at least ${s}` : s;
}
const effectsFor = (x: Rx, rows: EffectRow[]) => rows.filter(r => x.name.toLowerCase().includes(r.treatment.toLowerCase()));

export function Medications({ route }: { route: Route }) {
  const { data } = useApi<MedsData>('/api/medications');
  if (!data) return <><PageHead title="Medications" /><p className="muted">Loading…</p></>;
  const current = data.treatments.filter(x => x.current).sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  const undated = data.treatments.filter(x => x.kind === 'undated');
  const used = new Set<Basis>([...data.treatments.map(x => x.basis), ...data.equipment.map(e => e.basis)]);
  return (
    <div className="page">
      <PageHead title="Medications">
        <BasisLegend used={used} />
      </PageHead>

      <div className="grid rx-top">
        <section className="surface">
          <div className="surface-head"><h2>Current</h2><span className="small muted">{current.length}</span></div>
          {current.map(m => (
            <div key={m.name} className="kv-row">
              <span style={{ minWidth: 0 }}><b style={{ fontWeight: 600 }}>{m.name}</b>{m.group && <span className="small muted"> · {m.group}</span>}</span>
              <span className="small muted kv-right" style={{ whiteSpace: 'nowrap' }}>since {m.startApprox ? `about ${fmtMonth(m.start!)}` : fmtDate(m.start!)}<BasisMark b={m.basis} style={{ marginLeft: 8 }} /></span>
            </div>
          ))}
          {!current.length && <p className="muted small">None.</p>}
        </section>
        {data.equipment.length > 0 && (
          <section className="surface">
            <div className="surface-head"><h2>Equipment</h2></div>
            {data.equipment.map(e => (
              <div key={e.name} className="kv-row">
                <span style={{ minWidth: 0 }}><b style={{ fontWeight: 600 }}>{e.name}</b>{e.detail && <span className="small muted" style={{ display: 'block' }}>{e.detail}</span>}</span>
                <span className="small muted kv-right">
                  {e.items != null && <span className="num">{e.items.toLocaleString('en-US')} {e.unit}</span>}
                  {e.first && <span style={{ whiteSpace: 'nowrap' }}>&nbsp;· {fmtDate(e.first)} – {fmtDate(e.last ?? e.first)}</span>}
                  <BasisMark b={e.basis} style={{ marginLeft: 8 }} />
                </span>
              </div>
            ))}
          </section>
        )}
      </div>

      <History data={data} route={route} />

      {undated.length > 0 && (
        <section className="surface">
          <div className="surface-head"><h2>Dates unknown</h2><span className="small muted">{undated.length}</span></div>
          {undated.map(x => (
            <div key={x.name} className="kv-row" style={{ alignItems: 'baseline' }}>
              <span style={{ minWidth: 0 }}>
                <b style={{ fontWeight: 600 }}>{x.name}</b>
                {x.note && <span className="small" style={{ display: 'block', color: 'var(--ink-2)' }}>{x.note}</span>}
                <Effects list={effectsFor(x, data.effects.rows)} />
              </span>
              <BasisMark b={x.basis} />
            </div>
          ))}
        </section>
      )}

      {data.effects.rows.length > 0 && <EffectsTable areas={data.effects.areas} rows={data.effects.rows} />}

      {data.documents.length > 0 && <DocMeds docs={data.documents} />}
    </div>
  );
}

/** Medicines named in documents, grouped under the document that names them. */
function DocMeds({ docs }: { docs: DocMed[] }) {
  const groups: DocMed[][] = [];
  for (const d of docs) {
    const g = groups.find(k => k[0].file === d.file && k[0].document === d.document);
    if (g) g.push(d); else groups.push([d]);
  }
  const span = (g: DocMed[]) => { const ds = g.map(d => d.date).filter(Boolean).sort() as string[]; return !ds.length ? 'Undated' : ds[0] === ds[ds.length - 1] ? fmtDate(ds[0]) : `${fmtDate(ds[0])} – ${fmtDate(ds[ds.length - 1])}`; };
  return (
    <section className="surface">
      <div className="surface-head"><h2>In documents</h2><span className="small muted">{docs.length}</span></div>
      <div className="table-wrap">
        <table className="rx-docs">
          <thead><tr><th>Medicine</th><th>Dose</th><th>How often</th><th>For</th><th>Status</th></tr></thead>
          {groups.map(g => (
            <tbody key={g[0].file + g[0].document}>
              <tr className="rx-doc">
                <td colSpan={5}>
                  <span className="num muted">{span(g)}</span> · <a href="#" onClick={e => { e.preventDefault(); openDoc(g[0].file); }}>{g[0].document ?? g[0].file}</a>
                  {g[0].author && <span className="muted"> · {g[0].author}</span>}
                </td>
              </tr>
              {g.map((d, i) => (
                <tr key={i}>
                  <td><b style={{ fontWeight: 600 }}>{d.drug}</b>{d.route && <span className="muted small"> · {d.route}</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{d.dose ?? ''}</td>
                  <td>{d.frequency ?? ''}</td>
                  <td>{d.duration ?? ''}</td>
                  <td>{d.status ?? ''}</td>
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </section>
  );
}

function Effects({ list }: { list: EffectRow[] }) {
  const items = list.flatMap(r => Object.entries(r.cells).map(([area, c]) => ({ area, ...c })));
  if (!items.length) return null;
  return (
    <span style={{ display: 'flex', flexDirection: 'column', gap: 1, marginTop: 4 }}>
      {items.map(c => (
        <span key={c.area} className="small"><span className={`rx-fx ${c.effect}`}><i aria-hidden>{GLYPH[c.effect]}</i>{c.area}: {WORD[c.effect].toLowerCase()}</span>{c.note && <span className="muted"> · {c.note}</span>}</span>
      ))}
    </span>
  );
}

/** Every dated course on one time axis: a bar for a period, a diamond for a one-off. */
function History({ data, route }: { data: MedsData; route: Route }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [open, setOpen] = useState<string | null>(null);
  const [tip, setTip] = useState<{ x: number; y: number; rx: Rx } | null>(null);
  // the hover card is fixed to the window, so it has to go when the page scrolls under the pointer
  useEffect(() => { const off = () => setTip(null); addEventListener('scroll', off, true); return () => removeEventListener('scroll', off, true); }, []);
  const today = t(data.today);
  const dated = data.treatments.filter(x => x.kind !== 'undated' && x.start);
  const first = Math.min(...dated.map(x => t(x.start!)));
  const range = route.q.get('r') ?? ((today - first) / DAY > 5.5 * 365 ? '5y' : 'all');
  const view = route.q.get('view') ?? 'chart';
  const set = (patch: Record<string, string>) => go('/medications', { ...Object.fromEntries(route.q.entries()), ...patch }, true);
  const years = RANGES.find(r => r[0] === range)?.[2];
  const from = years ? today - years * 365.25 * DAY : first - 45 * DAY;
  const to = today + (today - from) * 0.02;
  const endOf = (x: Rx) => (x.kind === 'point' ? t(x.start!) : ongoing(x) ? to : t(x.end!));
  const shown = dated.filter(x => endOf(x) >= from);
  const hidden = dated.length - shown.length;
  const groups: [string, Rx[]][] = [];
  for (const x of shown) {
    const g = x.group ?? 'Other';
    let e = groups.find(k => k[0] === g);
    if (!e) groups.push((e = [g, []]));
    e[1].push(x);
  }
  for (const g of groups) g[1].sort((a, b) => a.start!.localeCompare(b.start!));
  const label = Math.round(Math.min(290, Math.max(150, w * 0.36))), trackW = Math.max(60, w - label - 12);
  const pct = (ms: number) => ((Math.min(Math.max(ms, from), to) - from) / (to - from)) * 100;
  const ticks = w > 0 ? timeTicks(from, to, trackW).filter(k => k.t > from && k.t < to) : [];
  const key = (x: Rx) => `${x.name}|${x.start}`;
  const fx = data.effects.rows;

  return (
    <section className="surface">
      <div className="surface-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
        <h2>History</h2>
        <div className="rx-controls">
          {view === 'chart' && (
            <div className="segmented" role="group" aria-label="Period">
              {RANGES.map(([id, l]) => <button key={id} aria-pressed={range === id} onClick={() => set({ r: id })}>{l}</button>)}
            </div>
          )}
          <div className="segmented" role="group" aria-label="View">
            <button aria-pressed={view === 'chart'} onClick={() => set({ view: 'chart' })}>Chart</button>
            <button aria-pressed={view === 'table'} onClick={() => set({ view: 'table' })}>Table</button>
          </div>
        </div>
      </div>

      {view === 'table' ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Treatment</th><th>Area</th><th>From</th><th>To</th><th>Length</th><th>Known from</th></tr></thead>
            <tbody>
              {[...data.treatments].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? '')).map(x => (
                <tr key={key(x)}>
                  <td><b style={{ fontWeight: 600 }}>{x.name}</b>{x.note && <span className="small" style={{ display: 'block', color: 'var(--ink-2)', maxWidth: 620 }}>{x.note}</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.group ?? ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.kind === 'undated' ? 'Unknown' : x.kind === 'point' ? fmtDate(x.start!) : startText(x)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.kind === 'span' ? endText(x) : ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{duration(x, data.today)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><span style={{ display: 'inline-flex', gap: 6, alignItems: 'center', color: 'var(--ink-2)' }}><BasisIcon b={x.basis} size={14} />{BASIS_LABEL[x.basis]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="legend" aria-label="How to read the chart">
            <span><i className="rx-key bar" />Documented or measured</span>
            <span><i className="rx-key bar said" />You said</span>
            <span><i className="rx-key dot" />One-off</span>
            <span><i className="rx-key lead" />Start unknown</span>
          </div>
          <div ref={ref} className="rx-chart" style={{ ['--rx-label' as string]: `${label}px` }} onMouseLeave={() => setTip(null)}>
            {w > 0 && (
              <>
                <div className="rx-axis"><div /><div>{ticks.map(k => <span key={k.t} style={{ left: `${pct(k.t)}%`, fontWeight: k.major ? 600 : 400 }}>{k.label}</span>)}</div></div>
                <div className="rx-body">
                  <div className="rx-grid" aria-hidden>
                    {ticks.map(k => <i key={k.t} style={{ left: `${pct(k.t)}%` }} />)}
                    <i className="today" style={{ left: `${pct(today)}%` }} />
                  </div>
                  {groups.map(([g, rows]) => (
                    <div key={g}>
                      <h3 className="rx-group">{g}</h3>
                      {rows.map(x => {
                        const k = key(x), isOpen = open === k, said = x.basis === 'reported';
                        const a = t(x.start!), l = pct(a), r = pct(endOf(x));
                        const list = effectsFor(x, fx);
                        return (
                          <div key={k}>
                            <button className="rx-row" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : k)}
                              onMouseEnter={e => setTip({ x: e.clientX, y: e.clientY, rx: x })} onMouseMove={e => setTip({ x: e.clientX, y: e.clientY, rx: x })} onMouseLeave={() => setTip(null)}>
                              <span className="rx-name">{x.name}</span>
                              <span className="rx-track">
                                {x.kind === 'point'
                                  ? <i className={`rx-dot${said ? ' said' : ''}`} style={{ left: `${l}%` }} />
                                  : <>
                                    {x.startUnknown && a > from && <i className="rx-lead" style={{ left: `${l}%` }} />}
                                    <i className={`rx-bar${said ? ' said' : ''}${x.startUnknown || a < from ? ' open-l' : ''}${ongoing(x) ? ' open-r' : ''}`} style={{ left: `${l}%`, width: `${Math.max(0, r - l)}%` }} />
                                  </>}
                              </span>
                            </button>
                            {isOpen && (
                              <div className="rx-detail">
                                <div><b style={{ fontWeight: 600 }}>{x.name}</b></div>
                                <div className="small" style={{ color: 'var(--ink-2)', display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                                  <span>{[when(x), duration(x, data.today)].filter(Boolean).join(' · ')}</span>
                                  <span style={{ display: 'inline-flex', gap: 5, alignItems: 'center' }}>· <BasisIcon b={x.basis} size={14} />{BASIS_LABEL[x.basis]}</span>
                                </div>
                                {x.note && <div style={{ maxWidth: 760 }}>{x.note}</div>}
                                <Effects list={list} />
                                <a className="chipbtn" style={{ marginTop: 2 }} href={href('/compare', {
                                  from: iso(a - (x.kind === 'point' ? 45 : 30) * DAY),
                                  ...(ongoing(x) ? {} : { to: iso(t(x.kind === 'point' ? x.start! : x.end!) + (x.kind === 'point' ? 45 : 30) * DAY) }),
                                  hl: x.name,
                                })}>Chart this period →</a>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          {hidden > 0 && <p className="small muted" style={{ margin: '10px 0 0' }}>{hidden} earlier · <a href="#" onClick={e => { e.preventDefault(); set({ r: 'all' }); }}>Show all</a></p>}
          {tip && open !== key(tip.rx) && (
            <div className="tip" style={{ left: Math.min(tip.x + 14, innerWidth - 300), top: Math.min(tip.y + 16, innerHeight - 90), maxWidth: 280 }}>
              <div style={{ fontWeight: 650 }}>{tip.rx.name}</div>
              <div className="t-date" style={{ margin: '2px 0 0' }}>{[when(tip.rx), duration(tip.rx, data.today)].filter(Boolean).join(' · ')}</div>
              <div className="t-date" style={{ margin: 0 }}>{[tip.rx.group, BASIS_LABEL[tip.rx.basis]].filter(Boolean).join(' · ')}</div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

function EffectsTable({ areas, rows }: { areas: string[]; rows: EffectRow[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Effects you reported</h2>
        <div className="legend" style={{ margin: 0 }}>
          {(Object.keys(GLYPH) as Effect[]).map(e => <span key={e} className={`rx-fx ${e}`}><i aria-hidden>{GLYPH[e]}</i>{WORD[e]}</span>)}
        </div>
      </div>
      <div className="table-wrap">
        <table className="rx-fxtable">
          <thead><tr><th>Treatment</th>{areas.map(a => <th key={a}>{a}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => {
              const isOpen = open === r.treatment;
              return [
                <tr key={r.treatment} className="rx-fxrow" onClick={() => setOpen(isOpen ? null : r.treatment)}>
                  <td><button className="rx-fxbtn" aria-expanded={isOpen}><span className="cond-caret" aria-hidden>{isOpen ? '▾' : '▸'}</span><b style={{ fontWeight: 600 }}>{r.treatment}</b></button></td>
                  {areas.map(a => {
                    const c = r.cells[a];
                    return <td key={a} title={c?.note ?? undefined}>{c && <span className={`rx-fx ${c.effect}`}><i aria-hidden>{GLYPH[c.effect]}</i>{WORD[c.effect]}</span>}</td>;
                  })}
                </tr>,
                isOpen && <tr key={r.treatment + ':d'}><td colSpan={areas.length + 1} style={{ paddingLeft: 30, background: 'var(--surface-2)' }}><Effects list={[r]} /></td></tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
