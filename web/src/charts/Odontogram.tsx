import { useState } from 'react';
import type { Tooth } from '../screens/Imaging';
import { useWidth } from 'vault-kit/ui';

const UP = [18, 17, 16, 15, 14, 13, 12, 11, 21, 22, 23, 24, 25, 26, 27, 28];
const LO = [48, 47, 46, 45, 44, 43, 42, 41, 31, 32, 33, 34, 35, 36, 37, 38];
// meaning carried by colour and a mark and a word: extraction (✕), treatment needed (●), watch (○)
const KIND: Record<string, { fill: string; label: string }> = {
  extract: { fill: 'var(--critical)', label: 'Extraction recommended' },
  caries: { fill: 'var(--warning)', label: 'Treatment needed' },
  watch: { fill: 'var(--s1)', label: 'Watch' },
};

/** Tooth chart (FDI numbering), viewed as a dentist faces you: your right is on the left. */
export function Odontogram({ teeth }: { teeth: Tooth[] }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [tip, setTip] = useState<{ x: number; y: number; t: Tooth | null; n: number } | null>(null);
  const by = new Map(teeth.map(t => [+t.tooth, t]));
  const H = 168, cw = w / 16;
  const size = (n: number) => { const u = n % 10; return Math.min(cw * 0.84, 30) * (u >= 6 ? 1 : u >= 4 ? 0.84 : 0.7); };
  const tooth = (n: number, i: number, top: boolean) => {
    const t = by.get(n), k = t ? KIND[t.kind] : null;
    const x = i * cw + cw / 2, s = size(n), y = top ? 46 : H - 50;
    return (
      <g key={n} tabIndex={0} role="img" aria-label={`Tooth ${n}${t ? `: ${t.finding}, ${t.treatment}` : ': nothing noted'}`}
        onPointerMove={e => setTip({ x: e.clientX, y: e.clientY, t: t ?? null, n })} onPointerLeave={() => setTip(null)}
        onFocus={e => { const r = (e.target as Element).getBoundingClientRect(); setTip({ x: r.right, y: r.bottom, t: t ?? null, n }); }} onBlur={() => setTip(null)}>
        <rect x={x - s / 2} y={y - s / 2} width={s} height={s * 1.12} rx={s * 0.3} fill={k ? k.fill : 'var(--surface-2)'} stroke={k ? 'var(--surface)' : 'var(--ring)'} strokeWidth={k ? 2 : 1} />
        {t?.kind === 'extract' && <path d={`M${x - s * 0.28} ${y - s * 0.26}L${x + s * 0.28} ${y + s * 0.4}M${x + s * 0.28} ${y - s * 0.26}L${x - s * 0.28} ${y + s * 0.4}`} stroke="#fff" strokeWidth={2} strokeLinecap="round" />}
        {t?.kind === 'caries' && <circle cx={x} cy={y + s * 0.06} r={s * 0.16} fill="#0b0b0b" />}
        {t?.kind === 'watch' && <circle cx={x} cy={y + s * 0.06} r={s * 0.16} fill="none" stroke="#fff" strokeWidth={2} />}
        <text x={x} y={top ? y - s / 2 - 6 : y + s * 0.62 + 14} textAnchor="middle" style={{ fontSize: 10.5, fill: t ? 'var(--ink)' : 'var(--muted)', fontWeight: t ? 700 : 400 }}>{n}</text>
      </g>
    );
  };
  return (
    <div ref={ref}>
      {w > 0 && (
        <svg className="chart-svg" width={w} height={H} aria-label="Tooth chart from the dental quote">
          <line x1={w / 2} x2={w / 2} y1={12} y2={H - 12} className="gridline" />
          <line x1={0} x2={w} y1={H / 2} y2={H / 2} className="gridline" />
          <text x={2} y={H / 2 - 6}>Your right</text>
          <text x={w - 2} y={H / 2 - 6} textAnchor="end">Your left</text>
          <text x={2} y={H / 2 + 14}>Upper above, lower below</text>
          {UP.map((n, i) => tooth(n, i, true))}
          {LO.map((n, i) => tooth(n, i, false))}
        </svg>
      )}
      <div className="small" style={{ display: 'flex', gap: 14, flexWrap: 'wrap', color: 'var(--ink-2)' }}>
        {Object.entries(KIND).filter(([k]) => teeth.some(t => t.kind === k)).map(([k, v]) => (
          <span key={k} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 12, height: 12, borderRadius: 3, background: v.fill, display: 'inline-block' }} />{v.label}</span>
        ))}
      </div>
      {tip && <div className="tip" style={{ left: tip.x + 12, top: tip.y + 12 }}><b style={{ fontWeight: 650 }}>Tooth {tip.n}</b><div className="small" style={{ color: 'var(--ink-2)' }}>{tip.t ? `${tip.t.finding}. ${tip.t.treatment}.` : 'Nothing noted in the quote.'}</div></div>}
    </div>
  );
}
