import { useMemo, useState } from 'react';
import { scaleBand, scaleLinear } from 'd3-scale';
import { useApi } from '../lib/api';
import { fmtShort, SLOTS } from '../lib/format';
import { DocLink } from '../components/DocPanel';
import { useWidth } from '../charts/useWidth';

interface Item { date: string; kind: string; title: string; text: string | null; file: string | null; reported: number }

// eight groups at most, in a fixed order, so each keeps its colour whatever is filtered
const GROUPS: { key: string; label: string; kinds: string[] }[] = [
  { key: 'visits', label: 'Visits', kinds: ['visit'] },
  { key: 'labs', label: 'Tests and labs', kinds: ['lab'] },
  { key: 'imaging', label: 'Imaging', kinds: ['imaging'] },
  { key: 'meds', label: 'Medications', kinds: ['medication', 'treatment'] },
  { key: 'health', label: 'Diagnoses and events', kinds: ['diagnosis', 'illness', 'injury', 'procedure'] },
  { key: 'sleep', label: 'Sleep', kinds: ['sleep'] },
  { key: 'docs', label: 'Other documents', kinds: ['document'] },
  { key: 'paper', label: 'Insurance and invoices', kinds: ['paperwork'] },
];
const groupOf = (kind: string) => GROUPS.findIndex(g => g.kinds.includes(kind));
const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function Timeline() {
  const { data } = useApi<Item[]>('/api/timeline');
  const [on, setOn] = useState<Set<string>>(() => new Set(GROUPS.filter(g => g.key !== 'paper').map(g => g.key)));
  const [basis, setBasis] = useState<'all' | 'doc' | 'rep'>('all');
  const [q, setQ] = useState('');
  const nf = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const items = useMemo(() => {
    const qq = nf(q.trim());
    return (data ?? []).filter(it => {
      const g = groupOf(it.kind);
      if (g < 0 || !on.has(GROUPS[g].key)) return false;
      if (basis === 'doc' && it.reported) return false;
      if (basis === 'rep' && !it.reported) return false;
      return !qq || nf(`${it.title} ${it.text ?? ''}`).includes(qq);
    });
  }, [data, on, basis, q]);
  if (!data) return <div className="page"><h1>Timeline</h1><p className="muted">Loading…</p></div>;
  const counts = GROUPS.map(g => data.filter(it => g.kinds.includes(it.kind)).length);
  const toggle = (k: string) => setOn(s => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  const byYear = new Map<string, Item[]>();
  for (const it of items) (byYear.get(it.date.slice(0, 4)) ?? byYear.set(it.date.slice(0, 4), []).get(it.date.slice(0, 4))!).push(it);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Timeline</h1>
          <p>Everything that happened, newest first: visits, results, scans, medication changes and diagnoses. Each entry opens the document it came from.</p>
        </div>
      </div>
      <div className="toolbar">
        <input className="input" type="search" placeholder="Filter entries" value={q} onChange={e => setQ(e.target.value)} style={{ width: 220 }} aria-label="Filter entries" />
        <div className="seg" role="group" aria-label="Basis">
          {([['all', 'All'], ['doc', 'Documented'], ['rep', 'Reported by you']] as const).map(([k, l]) => <button key={k} aria-pressed={basis === k} onClick={() => setBasis(k)}>{l}</button>)}
        </div>
      </div>
      <div className="toolbar" style={{ gap: 6 }} role="group" aria-label="Kinds of entry">
        {GROUPS.map((g, i) => (
          <button key={g.key} className="btn" aria-pressed={on.has(g.key)} onClick={() => toggle(g.key)}
            style={on.has(g.key) ? { color: 'var(--ink)', boxShadow: 'inset 0 0 0 1.5px var(--ink-3)' } : { opacity: 0.6 }}>
            <span className="dot" style={{ background: on.has(g.key) ? SLOTS[i] : 'var(--surface-3)' }} />{g.label} <span className="muted">{counts[i]}</span>
          </button>
        ))}
      </div>

      <section className="card"><Density items={items} /></section>

      <section className="card" style={{ padding: '6px 18px 14px' }}>
        {[...byYear].map(([y, its]) => {
          let lastMonth = '';
          return (
            <div key={y} id={`y-${y}`}>
              <h2 className="tl-year">{y} <span className="small muted" style={{ fontWeight: 500 }}>{its.length} entr{its.length === 1 ? 'y' : 'ies'}</span></h2>
              {its.map((it, i) => {
                const m = it.date.slice(5, 7), g = groupOf(it.kind);
                const showMonth = m !== lastMonth; lastMonth = m;
                return (
                  <div key={i}>
                    {showMonth && <div id={`m-${it.date.slice(0, 7)}`} className="tl-month">{MON[+m - 1]}</div>}
                    <article className="tl-item">
                      <span className="small muted num tl-date">{fmtShort(it.date)}</span>
                      <span className="dot" style={{ background: SLOTS[g], marginTop: 7 }} aria-hidden />
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', flexWrap: 'wrap' }}>
                          <b style={{ fontWeight: 600 }}>{it.title}</b>
                          {it.reported ? <span className="pill reported">Reported</span> : null}
                        </div>
                        {it.text && <div className="small" style={{ color: 'var(--ink-2)' }}>{it.text}</div>}
                        <div className="small muted">{GROUPS[g].label}{it.file && /\.pdf$/i.test(it.file) ? <> · <DocLink file={it.file}>Source</DocLink></> : it.file && /\.md$/.test(it.file) ? ' · your notes' : it.file === 'cpap' ? ' · CPAP machine' : ''}</div>
                      </div>
                    </article>
                  </div>
                );
              })}
            </div>
          );
        })}
        {!items.length && <div className="empty">Nothing matches these filters.</div>}
      </section>
    </div>
  );
}

/** Entries per month, so busy periods stand out. Click a month to jump to it. */
function Density({ items }: { items: Item[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<string | null>(null);
  if (!items.length) return <div ref={ref} />;
  const first = items[items.length - 1].date.slice(0, 7), last = items[0].date.slice(0, 7);
  const months: string[] = [];
  for (let y = +first.slice(0, 4), m = +first.slice(5, 7); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? (y++, m = 1) : m++) months.push(`${y}-${String(m).padStart(2, '0')}`);
  const count = new Map<string, number>();
  for (const it of items) count.set(it.date.slice(0, 7), (count.get(it.date.slice(0, 7)) ?? 0) + 1);
  const H = 64, x = scaleBand<string>().domain(months).range([0, w]).paddingInner(0.18);
  const max = Math.max(...count.values());
  const y = scaleLinear().domain([0, max]).range([0, H - 4]);
  const bw = Math.min(24, x.bandwidth());
  return (
    <div ref={ref}>
      <div className="card-head" style={{ marginBottom: 4 }}><h3>Entries per month</h3><span className="small muted">{hover ? `${MON[+hover.slice(5) - 1]} ${hover.slice(0, 4)}: ${count.get(hover) ?? 0}` : `busiest month: ${max}`}</span></div>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H + 18} role="img" aria-label="Number of timeline entries per month">
          {months.map(m => {
            const n = count.get(m) ?? 0, h = Math.max(n ? 2 : 0, y(n)), x0 = (x(m) ?? 0) + (x.bandwidth() - bw) / 2;
            return (
              <g key={m} onPointerEnter={() => setHover(m)} onPointerLeave={() => setHover(null)} style={{ cursor: n ? 'pointer' : 'default' }}
                onClick={() => n && document.getElementById(`m-${m}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                <rect x={x(m)} y={0} width={x.bandwidth()} height={H} fill="transparent" />
                {n > 0 && <path d={`M${x0},${H} v${-(h - Math.min(2, h))} q0,${-Math.min(2, h)} ${Math.min(2, bw / 2)},${-Math.min(2, h)} h${bw - 2 * Math.min(2, bw / 2)} q${Math.min(2, bw / 2)},0 ${Math.min(2, bw / 2)},${Math.min(2, h)} v${h - Math.min(2, h)} z`} fill={hover === m ? 'var(--accent-ink)' : 'var(--accent)'} />}
              </g>
            );
          })}
          <line className="baseline" x1={0} x2={w} y1={H + 0.5} y2={H + 0.5} />
          {months.filter(m => m.endsWith('-01')).map(m => <text key={m} x={(x(m) ?? 0) + 1} y={H + 14}>{m.slice(0, 4)}</text>)}
        </svg>
      )}
    </div>
  );
}
