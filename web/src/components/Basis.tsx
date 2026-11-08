import { BASIS_HINT, BASIS_LABEL, type Basis } from '../lib/profile';

export function BasisIcon({ b, size = 15 }: { b: Basis; size?: number }) {
  const p: Record<Basis, React.ReactNode> = {
    documented: <><path d="M7 3h7l4 4v14H7z" /><path d="M14 3v4h4M10 12h5M10 16h5" /></>,
    device: <><rect x="7" y="6" width="10" height="12" rx="3" /><path d="M9 6l1-3h4l1 3M9 18l1 3h4l1-3M12 10v2l1.5 1" /></>,
    reported: <path d="M5 5h14v10H10l-4 4v-4H5z" />,
    calculated: <><rect x="6" y="3" width="12" height="18" rx="2" /><path d="M9 7h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01" /></>,
    generated: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />,
  };
  return <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden style={{ fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', flex: 'none' }}>{p[b]}</svg>;
}

/** How a fact is known, as a quiet icon with its name on hover. */
export function BasisMark({ b, style }: { b: Basis; style?: React.CSSProperties }) {
  return <span className="basis-inline" role="img" aria-label={BASIS_LABEL[b]} title={`${BASIS_LABEL[b]}: ${BASIS_HINT[b]}`} style={style}><BasisIcon b={b} /></span>;
}

export function BasisLegend({ used }: { used: Set<Basis> }) {
  return (
    <div className="basis-legend" aria-label="How each fact is known">
      {(['documented', 'device', 'reported', 'calculated', 'generated'] as Basis[]).filter(b => used.has(b)).map(b => <span key={b}><BasisIcon b={b} size={14} />{BASIS_LABEL[b]}</span>)}
    </div>
  );
}
