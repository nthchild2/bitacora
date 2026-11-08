const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const DAY = 864e5;

/** "2026-11-07" -> UTC ms at noon, so day boundaries never shift with time zones. */
export const t = (d: string) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1 || 0, +d.slice(8, 10) || 15, 12);
export const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
export const fmtDate = (d: string | number) => { const s = typeof d === 'number' ? iso(d) : d; return `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`; };
export const fmtMonth = (d: string | number) => { const s = typeof d === 'number' ? iso(d) : d; return `${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`; };
export const fmtShort = (d: string | number) => { const s = typeof d === 'number' ? iso(d) : d; return `${+s.slice(8, 10)} ${MON[+s.slice(5, 7) - 1]}`; };

export function fmtNum(v: number | null | undefined, decimals?: number): string {
  if (v == null || !Number.isFinite(v)) return '–';
  const a = Math.abs(v);
  const d = decimals ?? (a >= 100 ? 0 : a >= 10 ? 1 : 2);
  return v.toLocaleString('en-US', { minimumFractionDigits: Math.min(d, a >= 1000 ? 0 : d), maximumFractionDigits: a >= 1000 ? 0 : d });
}
export function fmtCompact(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 0 : 1) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(0) + 'K';
  return v.toLocaleString('en-US', { maximumFractionDigits: a < 10 ? 2 : a < 100 ? 1 : 0 });
}
export function ago(d: string, today: string): string {
  const days = Math.round((t(today) - t(d)) / DAY);
  if (days < 1) return 'today';
  if (days < 2) return 'yesterday';
  if (days < 60) return `${days} days ago`;
  const m = Math.round(days / 30.44);
  return m < 24 ? `${m} months ago` : `${(m / 12).toFixed(1)} years ago`;
}
export const SLOTS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
