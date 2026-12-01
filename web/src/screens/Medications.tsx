import { useEffect, useState } from 'react';
import { Badge, DAY, fmtDate, fmtMonth, fmtShort, go, href, iso, PageHead, Segmented, t, timeTicks, useApi, useWidth, type Route } from 'vault-kit/ui';
import { BasisIcon, BasisLegend, BasisMark } from '../components/Basis';
import { openDoc } from '../components/DocPanel';
import { BASIS_LABEL, type Basis } from '../lib/profile';
import { groupColor } from '../lib/groups';

interface Rx {
  name: string; group: string | null; kind: 'span' | 'point' | 'undated'; start: string | null; end: string | null;
  startUnknown: boolean; startApprox: boolean; endApprox: boolean; basis: Basis; note: string | null; current: boolean;
  /** from a document added to the record; null for a course without one */
  dose: string | null; howOften: string | null;
}
interface Equipment { name: string; detail: string | null; basis: Basis; first?: string | null; last?: string | null; items?: number | null; unit?: string | null }
type Effect = 'better' | 'worse' | 'mixed' | 'unclear' | 'none';
interface EffectRow { treatment: string; cells: Record<string, { effect: Effect; note: string | null }> }
interface DocMed { date: string | null; drug: string; dose: string | null; route: string | null; frequency: string | null; duration: string | null; status: string | null; document: string | null; author: string | null; file: string }
interface Purchase { date: string; item: string; quantity: string | null; seller: string; basis: string; file: string | null; note: string | null }
interface MedsData { today: string; treatments: Rx[]; equipment: Equipment[]; effects: { areas: string[]; rows: EffectRow[] }; documents: DocMed[]; purchases?: Purchase[] }

const RANGES: [string, string, number | null][] = [['all', 'All', null], ['5y', '5 years', 5], ['2y', '2 years', 2], ['1y', '1 year', 1]];
const GLYPH: Record<Effect, string> = { better: '▲', worse: '▼', mixed: '±', unclear: '?', none: '–' };
const WORD: Record<Effect, string> = { better: 'Better', worse: 'Worse', mixed: 'Mixed', unclear: 'Unclear', none: 'No change' };

/** Dose text compared loosely: spacing, case and the micro sign. */
const norm = (t: string) => t.toLowerCase().replace(/\s+/g, ' ').replace(/[µμ]/g, 'u').replace(/\bmcg\b/g, 'ug').trim();
/** The course's name, then its dose and how often when a document gave them, leaving out a dose the name already ends with. */
const withDose = (x: Rx) => {
  const dose = x.dose?.trim() ?? '', often = x.howOften?.trim() ?? '';
  const name = norm(x.name), d = norm(dose);
  // the name ends with the dose as a whole word: "Clonazepam 0.5 mg" doesn't end with "5 mg", the digit before it being "0."
  const inName = !!d && name.endsWith(d) && !/[a-z0-9.,]/.test(name.slice(0, name.length - d.length).slice(-1));
  const text = [inName ? '' : dose, often].filter(Boolean).join(', ');
  return text ? `${x.name} · ${text}` : x.name;
};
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

const tint = (c: string) => ({ ['--c' as string]: c });

export function Medications({ route }: { route: Route }) {
  const { data } = useApi<MedsData>('/api/medications');
  if (!data) return <><PageHead title="Medications" /><p className="muted">Loading…</p></>;
  const T = t(data.today), since = T - 183 * DAY;
  const current = data.treatments.filter(x => x.current).sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));
  const undated = data.treatments.filter(x => x.kind === 'undated');
  const dated = data.treatments.filter(x => x.kind !== 'undated' && x.start);
  const used = new Set<Basis>([...data.treatments.map(x => x.basis), ...data.equipment.map(e => e.basis)]);
  // (one taken now with no known start is among what is taken, but has no place in "longest running" or "latest start")
  const begun = current.filter(x => x.start);
  const longest = begun.reduce<Rx | null>((a, x) => (!a || x.start! < a.start! ? x : a), null), latest = begun[0] ?? null;
  const spans = data.treatments.filter(x => x.kind === 'span' && x.start);
  const started = spans.filter(x => !x.startUnknown && t(x.start!) >= since).length;
  const stopped = spans.filter(x => !ongoing(x) && x.end && t(x.end) >= since).length;
  const oneOffs = data.treatments.filter(x => x.kind === 'point' && x.start && t(x.start) >= since).length;
  const first = dated.reduce<string | null>((a, x) => (!a || x.start! < a ? x.start! : a), null);

  return (
    <div className="page">
      <PageHead title="Medications" sub={`${data.treatments.length} treatments on record${first ? ` · since ${fmtMonth(first)}` : ''}`}>
        <BasisLegend used={used} />
      </PageHead>

      <div className="cols-hero">
        <section className="surface hero" style={{ ['--c-page' as string]: 'var(--brand)' }}>
          <div className="top">
            <div>
              <div className="caption"><Badge icon="pill" color="var(--hero-accent)" />Taking now</div>
              <div className="big">{current.length}<small>{current.length === 1 ? 'treatment' : 'treatments'}</small></div>
            </div>
            <div className="herofigs">
              {longest && <div className="herofig"><span>Longest running</span><b>{duration(longest, data.today)}</b><small>{longest.name}</small></div>}
              {latest && <div className="herofig"><span>Latest start</span><b>{latest.startApprox ? fmtMonth(latest.start!) : fmtShort(latest.start!)}</b><small>{latest.name}</small></div>}
              <div className="herofig"><span>Last 6 months</span><b>{started} started</b><small>{stopped} stopped{oneOffs ? ` · ${oneOffs} one-off${oneOffs === 1 ? '' : 's'}` : ''}</small></div>
            </div>
          </div>
          <div className="rx-now">
            {current.map(m => (
              <div key={m.name} className="rx-nowrow" style={tint(groupColor(m.group))}>
                <i aria-hidden />
                <span className="rx-nowname"><b title={withDose(m)}>{withDose(m)}</b>{m.group && <small>{m.group}</small>}</span>
                <span className="rx-nowsince">{!m.start ? 'start not known' : `since ${m.startApprox ? `about ${fmtMonth(m.start)}` : fmtDate(m.start)}`}<small>{duration(m, data.today)}</small></span>
                <BasisMark b={m.basis} />
              </div>
            ))}
            {!current.length && <p className="small">Nothing current.</p>}
          </div>
        </section>

        <div className="rx-side">
          {data.equipment.length > 0 && (
            <section className="surface">
              <header><h2>Equipment</h2><span>{data.equipment.length}</span></header>
              {data.equipment.map(e => (
                <div key={e.name} className="kv-row rx-equip">
                  <span><b>{e.name}</b>{e.detail && <small>{e.detail}</small>}</span>
                  <span className="rx-equipright">
                    {e.items != null && <b className="num">{e.items.toLocaleString('en-US')} {e.unit}</b>}
                    {e.first && <small>{fmtDate(e.first)} – {fmtDate(e.last ?? e.first)}</small>}
                  </span>
                  <BasisMark b={e.basis} />
                </div>
              ))}
            </section>
          )}
          {undated.length > 0 && (
            <section className="surface">
              <header><h2>Dates unknown</h2><span>{undated.length}</span></header>
              {undated.map(x => <Undated key={x.name} x={x} fx={effectsFor(x, data.effects.rows)} />)}
            </section>
          )}
        </div>
      </div>

      <History data={data} route={route} />

      {data.effects.rows.length > 0 && <EffectsTable areas={data.effects.areas} rows={data.effects.rows} />}

      {data.documents.length > 0 && <DocMeds docs={data.documents} />}

      {(data.purchases?.length ?? 0) > 0 && <Purchases list={data.purchases!} />}
    </div>
  );
}

/** What was bought, from invoices and order emails. A purchase shows buying, not taking. */
function Purchases({ list }: { list: Purchase[] }) {
  return (
    <section className="surface">
      <div className="surface-head"><h2>Bought</h2><span>{list.length} {list.length === 1 ? 'item' : 'items'} · {fmtDate(list[list.length - 1].date)} – {fmtDate(list[0].date)}</span></div>
      <div className="table-wrap"><table>
        <thead><tr><th>When</th><th>Item</th><th>Amount</th><th>From</th><th>Known from</th></tr></thead>
        <tbody>{list.map((p, i) => (
          <tr key={i}><td className="num" style={{ whiteSpace: 'nowrap' }}>{fmtDate(p.date)}</td><td><b>{p.item}</b>{p.note && <div className="muted small">{p.note}</div>}</td><td>{p.quantity ?? ''}</td><td>{p.seller}</td>
            <td style={{ whiteSpace: 'nowrap' }}>{p.file ? <a href="#" onClick={e => { e.preventDefault(); openDoc(p.file!); }}>{p.basis.charAt(0).toUpperCase() + p.basis.slice(1)}</a> : p.basis.charAt(0).toUpperCase() + p.basis.slice(1)}</td></tr>
        ))}</tbody>
      </table></div>
    </section>
  );
}

/** A treatment with no dates: its name and how many effects were reported for it; opening it shows the note and the effects. */
function Undated({ x, fx }: { x: Rx; fx: EffectRow[] }) {
  const [open, setOpen] = useState(false);
  const n = fx.reduce((a, r) => a + Object.keys(r.cells).length, 0), more = !!x.note || n > 0;
  return (
    <div className="rx-undated">
      <button className="rx-undhead" onClick={() => more && setOpen(o => !o)} aria-expanded={more ? open : undefined} style={{ cursor: more ? 'pointer' : 'default' }}>
        <span className="cond-caret" aria-hidden>{more ? (open ? '▾' : '▸') : ''}</span>
        <b>{withDose(x)}</b>
        <span>{n > 0 && `${n} effect${n === 1 ? '' : 's'}`}</span>
        <BasisMark b={x.basis} />
      </button>
      {open && <div className="rx-undbody">{x.note && <div className="rx-note">{x.note}</div>}<Effects list={fx} /></div>}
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
      <div className="surface-head"><h2>In documents</h2><span>{docs.length} medicines · {groups.length} documents</span></div>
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
                  <td><b>{d.drug}</b>{d.route && <span className="muted small"> · {d.route}</span>}</td>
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

/** One reported effect as a chip: the glyph and the word carry it, the tint only reinforces. */
const Chip = ({ e, children }: { e: Effect; children?: React.ReactNode }) => <span className={`fxchip ${e}`}><i aria-hidden>{GLYPH[e]}</i>{children ?? WORD[e]}</span>;

function Effects({ list }: { list: EffectRow[] }) {
  const items = list.flatMap(r => Object.entries(r.cells).map(([area, c]) => ({ area, ...c })));
  if (!items.length) return null;
  return (
    <span className="fxlist">
      {items.map(c => <span key={c.area}><Chip e={c.effect} /><b>{c.area}</b>{c.note && <span className="muted"> · {c.note}</span>}</span>)}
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
      <div className="surface-head">
        <h2>History</h2>
        <div className="rx-controls">
          {view === 'chart' && <Segmented label="Period" value={range} options={RANGES.map(r => [r[0], r[1]] as [string, string])} onChange={r => set({ r })} />}
          <Segmented label="View" value={view === 'table' ? 'table' : 'chart'} options={[['chart', 'Chart'], ['table', 'Table']]} onChange={v => set({ view: v })} />
        </div>
      </div>

      {view === 'table' ? (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Treatment</th><th>Area</th><th>From</th><th>To</th><th>Length</th><th>Known from</th></tr></thead>
            <tbody>
              {[...data.treatments].sort((a, b) => (b.start ?? '').localeCompare(a.start ?? '')).map(x => (
                <tr key={key(x)}>
                  <td><b>{withDose(x)}</b>{x.note && <span className="small" style={{ display: 'block', color: 'var(--text-2)', maxWidth: 620 }}>{x.note}</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.group && <span className="rowlabel"><i className="swatch" style={{ background: groupColor(x.group) }} />{x.group}</span>}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.kind === 'undated' ? 'Unknown' : x.kind === 'point' ? fmtDate(x.start!) : startText(x)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{x.kind === 'span' ? endText(x) : ''}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{duration(x, data.today)}</td>
                  <td style={{ whiteSpace: 'nowrap' }}><span className="rowlabel" style={{ color: 'var(--text-2)', gap: 6 }}><BasisIcon b={x.basis} size={14} />{BASIS_LABEL[x.basis]}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="legend rx-legend" aria-label="How to read the chart">
            <span><i className="rx-key bar" />Documented or device</span>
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
                    <div key={g} style={tint(groupColor(g === 'Other' ? null : g))}>
                      <h3 className="rx-group"><i className="swatch" style={{ background: 'var(--c)' }} />{g}<span>{rows.length}</span></h3>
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
                                <b className="rx-detailname">{x.name}</b>
                                <div className="factchips">
                                  <span className="factchip">{when(x)}</span>
                                  {duration(x, data.today) && <span className="factchip"><b>{duration(x, data.today)}</b></span>}
                                  <span className="factchip rowlabel" style={{ gap: 6 }}><BasisIcon b={x.basis} size={14} />{BASIS_LABEL[x.basis]}</span>
                                </div>
                                {x.note && <div className="rx-note">{x.note}</div>}
                                <Effects list={list} />
                                <a className="chipbtn" href={href('/compare', {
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
          {hidden > 0 && <div className="factchips" style={{ marginTop: 12 }}><span className="factchip"><b>{hidden}</b> earlier than this period</span><button className="chipbtn ghost" onClick={() => set({ r: 'all' })}>Show all</button></div>}
          {tip && open !== key(tip.rx) && (
            <div className="tip" style={{ left: Math.min(tip.x + 14, innerWidth - 300), top: Math.min(tip.y + 16, innerHeight - 90), maxWidth: 280 }}>
              <b>{tip.rx.name}</b>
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
  const count = (e: Effect) => rows.reduce((a, r) => a + Object.values(r.cells).filter(c => c.effect === e).length, 0);
  return (
    <section className="surface">
      <div className="surface-head">
        <h2>Effects you reported</h2>
        <div className="legend">{(Object.keys(GLYPH) as Effect[]).filter(e => count(e) > 0).map(e => <span key={e}><Chip e={e} />{count(e)}</span>)}</div>
      </div>
      <div className="table-wrap">
        <table className="rx-fxtable">
          <thead><tr><th>Treatment</th>{areas.map(a => <th key={a}>{a}</th>)}</tr></thead>
          <tbody>
            {rows.map(r => {
              const isOpen = open === r.treatment;
              return [
                <tr key={r.treatment} className="rx-fxrow" onClick={() => setOpen(isOpen ? null : r.treatment)}>
                  <td><button className="rx-fxbtn" aria-expanded={isOpen}><span className="cond-caret" aria-hidden>{isOpen ? '▾' : '▸'}</span><b>{r.treatment}</b></button></td>
                  {areas.map(a => { const c = r.cells[a]; return <td key={a} title={c?.note ?? undefined}>{c && <Chip e={c.effect} />}</td>; })}
                </tr>,
                isOpen && <tr key={r.treatment + ':d'} className="rx-fxopen"><td colSpan={areas.length + 1}><Effects list={[r]} /></td></tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
