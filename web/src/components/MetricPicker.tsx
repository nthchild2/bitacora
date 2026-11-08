import { useMemo, useState } from 'react';
import type { Metric } from '../lib/api';
import { fmtMonth } from '../lib/format';

const ORDER = ['Heart', 'Sleep', 'Sleep apnea', 'Body', 'Activity', 'Respiratory', 'Metabolic', 'Lipids', 'Liver', 'Kidney', 'Blood count', 'Hormones', 'Minerals', 'Pancreas', 'Immune', 'Clotting', 'Mobility', 'Environment'];

export function MetricPicker({ metrics, selected, colors, onToggle, max }: {
  metrics: Metric[]; selected: string[]; colors: Record<string, string>; onToggle: (id: string) => void; max: number;
}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const nf = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const groups = useMemo(() => {
    const qq = nf(q.trim());
    const m = new Map<string, Metric[]>();
    for (const x of metrics) {
      if (qq && !nf(`${x.label} ${x.group} ${x.source} ${x.id}`).includes(qq)) continue;
      (m.get(x.group) ?? m.set(x.group, []).get(x.group)!).push(x);
    }
    const rank = (g: string) => { const i = ORDER.indexOf(g); return i < 0 ? 99 : i; };
    return [...m].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]));
  }, [metrics, q]);
  const full = selected.length >= max;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8, minHeight: 0 }}>
      <input className="input" type="search" placeholder={`Search ${metrics.length} measures`} value={q} onChange={e => setQ(e.target.value)} aria-label="Search measures" />
      {full && <p className="small muted" style={{ margin: 0 }}>Up to {max} at once. Remove one to add another.</p>}
      <div style={{ overflow: 'auto', minHeight: 0, display: 'flex', flexDirection: 'column', gap: 2, paddingRight: 4 }}>
        {groups.map(([g, items]) => {
          const isOpen = q ? true : open[g] ?? items.some(i => selected.includes(i.id));
          const nSel = items.filter(i => selected.includes(i.id)).length;
          return (
            <div key={g}>
              <button className="btn ghost" style={{ width: '100%', justifyContent: 'space-between', padding: '5px 6px', color: 'var(--ink-2)' }} onClick={() => setOpen(o => ({ ...o, [g]: !isOpen }))} aria-expanded={isOpen}>
                <span style={{ fontWeight: 650 }}>{isOpen ? '▾' : '▸'} {g}</span>
                <span className="small muted">{nSel ? `${nSel} of ` : ''}{items.length}</span>
              </button>
              {isOpen && items.map(m => {
                const on = selected.includes(m.id);
                return (
                  <button key={m.id} onClick={() => onToggle(m.id)} disabled={!on && full} aria-pressed={on}
                    style={{ display: 'grid', gridTemplateColumns: '14px 1fr', gap: 8, alignItems: 'start', width: '100%', textAlign: 'left', border: 0, cursor: !on && full ? 'not-allowed' : 'pointer',
                      background: on ? 'var(--surface)' : 'transparent', boxShadow: on ? 'inset 0 0 0 1px var(--ring)' : 'none', borderRadius: 8, padding: '6px 8px', opacity: !on && full ? 0.5 : 1 }}>
                    <span className="key" style={{ marginTop: 9, background: on ? colors[m.id] : 'var(--surface-3)' }} />
                    <span style={{ minWidth: 0 }}>
                      <span style={{ display: 'block', fontWeight: on ? 650 : 500, fontSize: 14 }}>{m.label}</span>
                      <span className="small muted">{m.kind === 'points' ? `${m.n} result${m.n === 1 ? '' : 's'}` : `${m.n.toLocaleString('en-US')} days`} · {fmtMonth(m.first)}–{fmtMonth(m.last)}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          );
        })}
        {!groups.length && <p className="small muted">Nothing matches “{q}”.</p>}
      </div>
    </div>
  );
}
